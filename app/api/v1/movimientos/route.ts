import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { validateApiKey } from '@/lib/auth/api-key'
import { createAdminClient } from '@/lib/supabase/admin'
import { invalidateFastCache } from '@/lib/cache/fast-cache'

const apiMovimientoSchema = z.object({
  tipo: z.enum(['ENTRADA', 'SALIDA', 'AJUSTE']),
  subtipo_ajuste: z.enum(['SOBRANTE', 'MERMA']).optional().default('SOBRANTE'),
  motivo: z.string().trim().min(3, 'El motivo debe tener al menos 3 caracteres'),
  almacen_id: z.string().uuid().optional(),
  referencia_externa: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1, 'El SKU es requerido'),
        cantidad: z.number().positive('La cantidad debe ser mayor a 0'),
        costo_unitario: z.number().min(0).optional(),
      })
    )
    .min(1, 'Debe incluir al menos un artículo en el movimiento'),
})

export async function POST(request: NextRequest) {
  const auth = await validateApiKey(request)
  if (!auth.valid || !auth.negocio_id) {
    return NextResponse.json({ error: auth.error }, { status: 401 })
  }

  try {
    const body = await request.json()
    const validated = apiMovimientoSchema.safeParse(body)

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Datos de movimiento inválidos', detalles: validated.error.issues },
        { status: 400 }
      )
    }

    const { tipo, subtipo_ajuste, motivo, almacen_id, referencia_externa, items } = validated.data
    const adminClient = createAdminClient()

    // 1. Resolver y verificar almacén del negocio
    let targetAlmacenId = almacen_id
    if (targetAlmacenId) {
      const { data: almCheck } = await adminClient
        .from('almacen')
        .select('id')
        .eq('id', targetAlmacenId)
        .eq('negocio_id', auth.negocio_id)
        .eq('activo', true)
        .maybeSingle()

      if (!almCheck) {
        return NextResponse.json(
          { error: 'El almacen_id especificado no pertenece a su empresa o está inactivo.' },
          { status: 404 }
        )
      }
    } else {
      const { data: alm } = await adminClient
        .from('almacen')
        .select('id')
        .eq('negocio_id', auth.negocio_id)
        .eq('activo', true)
        .order('es_principal', { ascending: false })
        .limit(1)
        .maybeSingle()
      targetAlmacenId = alm?.id
    }

    if (!targetAlmacenId) {
      return NextResponse.json({ error: 'No se encontró un almacén válido para procesar el movimiento' }, { status: 400 })
    }

    // 2. Mapear SKUs activos del negocio y consultar stock real en la sede destino
    const { data: prodsDb, error: prodErr } = await adminClient
      .from('productos')
      .select('id, sku, costo')
      .eq('negocio_id', auth.negocio_id)
      .eq('activo', true)

    if (prodErr || !prodsDb || prodsDb.length === 0) {
      return NextResponse.json({ error: 'No hay productos activos en su catálogo' }, { status: 404 })
    }

    const mapProds = new Map<string, { id: string; sku: string; costo: number }>()
    for (const p of prodsDb) {
      if (p.sku) mapProds.set(p.sku.trim().toLowerCase(), { id: p.id, sku: p.sku, costo: Number(p.costo) || 0 })
    }

    const matchedIds: string[] = []
    for (const item of items) {
      const found = mapProds.get(item.sku.toLowerCase())
      if (!found) {
        return NextResponse.json(
          { error: `El producto con SKU "${item.sku}" no existe o está inactivo en el catálogo.` },
          { status: 404 }
        )
      }
      matchedIds.push(found.id)
    }

    const { data: invRows } = await adminClient
      .from('inventario')
      .select('producto_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', auth.negocio_id)
      .eq('almacen_id', targetAlmacenId)
      .in('producto_id', matchedIds)

    const stockSedeMap = new Map(
      (invRows || []).map((r) => [r.producto_id, Number(r.stock_actual) || 0])
    )

    const esDescuento = tipo === 'SALIDA' || (tipo === 'AJUSTE' && subtipo_ajuste === 'MERMA')
    const consolidado = new Map<string, { producto_id: string; cantidad: number; costo_unitario: number; sku: string }>()

    for (const item of items) {
      const p = mapProds.get(item.sku.toLowerCase())!
      const prev = consolidado.get(p.id)
      consolidado.set(p.id, {
        producto_id: p.id,
        sku: p.sku,
        cantidad: (prev?.cantidad || 0) + item.cantidad,
        costo_unitario: item.costo_unitario ?? p.costo,
      })
    }

    const detallesParaRpc: Array<{ producto_id: string; cantidad: number; costo_unitario: number }> = []
    for (const item of consolidado.values()) {
      const stockDisponible = stockSedeMap.get(item.producto_id) ?? 0
      if (esDescuento && stockDisponible < item.cantidad) {
        return NextResponse.json(
          {
            error: `Stock insuficiente en la sede seleccionada para "${item.sku}". Disponible: ${stockDisponible}, Requerido: ${item.cantidad}`,
          },
          { status: 409 }
        )
      }

      detallesParaRpc.push({
        producto_id: item.producto_id,
        cantidad: item.cantidad,
        costo_unitario: item.costo_unitario,
      })
    }

    // 3. Ejecutar función transaccional en PostgreSQL con almacenes válidos
    const origenAlm = esDescuento ? targetAlmacenId : undefined
    const destinoAlm = !esDescuento ? targetAlmacenId : undefined

    // Obtener administrador activo para atribución de auditoría B2B
    const { data: usr } = await adminClient
      .from('usuarios')
      .select('id')
      .eq('negocio_id', auth.negocio_id)
      .eq('activo', true)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (!usr?.id) {
      return NextResponse.json(
        { error: 'La empresa no tiene un usuario activo para registrar operaciones.' },
        { status: 422 }
      )
    }

    const { data: movId, error: rpcErr } = await adminClient.rpc('registrar_movimiento', {
      p_negocio_id: auth.negocio_id,
      p_usuario_id: usr.id,
      p_tipo: tipo,
      p_motivo: `[API B2B: ${auth.nombre_clave}] ${motivo}${referencia_externa ? ` (Ref: ${referencia_externa})` : ''}`,
      p_almacen_origen_id: origenAlm,
      p_almacen_destino_id: destinoAlm,
      p_referencia_tipo: 'API_B2B',
      p_referencia_id: undefined,
      p_detalles: detallesParaRpc,
    })

    if (rpcErr) {
      return NextResponse.json({ error: 'Error al registrar el movimiento: ' + rpcErr.message }, { status: 409 })
    }

    invalidateFastCache('inventario-fisico', auth.negocio_id)
    invalidateFastCache('reabastecimiento-rop', auth.negocio_id)
    invalidateFastCache('kardex-sunat', auth.negocio_id)
    invalidateFastCache('movimientos', auth.negocio_id)
    invalidateFastCache('dashboard-data', auth.negocio_id)

    return NextResponse.json(
      {
        status: 'success',
        mensaje: `Movimiento de ${tipo} registrado correctamente vía API B2B`,
        movimiento_id: movId,
        items_procesados: detallesParaRpc.length,
        almacen_id: targetAlmacenId,
        timestamp: new Date().toISOString(),
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('[API B2B MOVIMIENTO ERROR]', error)
    return NextResponse.json({ error: 'Error interno al procesar el JSON de la solicitud' }, { status: 500 })
  }
}
