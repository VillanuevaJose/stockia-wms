import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { validateApiKey } from '@/lib/auth/api-key'
import { createAdminClient } from '@/lib/supabase/admin'

export async function GET(request: NextRequest) {
  const auth = await validateApiKey(request)
  if (!auth.valid || !auth.negocio_id) {
    return NextResponse.json({ error: auth.error }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const rawSku = searchParams.get('sku')?.trim()
  const skuFilter = rawSku ? rawSku.replace(/[\\%_,.()]/g, '') : ''
  const almacenFilter = searchParams.get('almacen_id')?.trim() || null

  if (almacenFilter && !z.string().uuid().safeParse(almacenFilter).success) {
    return NextResponse.json({ error: 'El parámetro almacen_id no tiene formato UUID válido.' }, { status: 400 })
  }

  const adminClient = createAdminClient()

  // 1. Consultar productos del negocio autenticado (aislamiento multitenant estricto)
  let prodQuery = adminClient
    .from('productos')
    .select(`
      id,
      sku,
      nombre,
      precio_soles,
      stock,
      stock_minimo,
      activo,
      categoria:categoria_id (nombre)
    `)
    .eq('negocio_id', auth.negocio_id)
    .eq('activo', true)
    .order('nombre')

  if (skuFilter) {
    prodQuery = prodQuery.ilike('sku', `%${skuFilter}%`)
  }

  const { data: productos, error: prodErr } = await prodQuery

  if (prodErr) {
    return NextResponse.json({ error: 'Error al consultar el catálogo de inventario.' }, { status: 500 })
  }

  // 2. Consultar desglose por sedes / almacenes del negocio autenticado
  let invQuery = adminClient
    .from('inventario')
    .select('producto_id, stock_actual, almacen:almacen_id!inner (id, nombre, codigo, negocio_id)')
    .eq('negocio_id', auth.negocio_id)
    .eq('almacen.negocio_id', auth.negocio_id)

  if (almacenFilter) {
    invQuery = invQuery.eq('almacen_id', almacenFilter)
  }

  const { data: invSedes } = await invQuery

  const sedesPorProducto: Record<
    string,
    Array<{ almacen_id: string; almacen_nombre: string; stock: number }>
  > = {}
  const totalPorProducto: Record<string, number> = {}

  if (invSedes) {
    for (const inv of invSedes) {
      const almRel = Array.isArray(inv.almacen) ? inv.almacen[0] : inv.almacen
      const qty = Number(inv.stock_actual) || 0
      if (!sedesPorProducto[inv.producto_id]) {
        sedesPorProducto[inv.producto_id] = []
      }
      sedesPorProducto[inv.producto_id].push({
        almacen_id: (almRel as { id?: string } | null)?.id || '',
        almacen_nombre: (almRel as { nombre?: string } | null)?.nombre || 'Sede General',
        stock: qty,
      })
      totalPorProducto[inv.producto_id] = (totalPorProducto[inv.producto_id] || 0) + qty
    }
  }

  interface CatVal {
    nombre?: string
  }

  const items = (productos || []).map((p) => {
    const catRel = Array.isArray(p.categoria) ? (p.categoria[0] as CatVal) : (p.categoria as CatVal)
    const stockTotal =
      p.id in totalPorProducto ? totalPorProducto[p.id] : Number(p.stock) || 0
    const stockMin = Number(p.stock_minimo) || 0

    return {
      id: p.id,
      sku: p.sku,
      nombre: p.nombre,
      categoria: catRel?.nombre || 'General',
      precio_venta_pe: Number(p.precio_soles) || 0,
      stock_disponible_total: stockTotal,
      stock_minimo_seguridad: stockMin,
      estado_existencia: stockTotal <= 0 ? 'AGOTADO' : stockTotal <= stockMin ? 'CRITICO' : 'DISPONIBLE',
      desglose_por_sedes: sedesPorProducto[p.id] || [],
    }
  })

  return NextResponse.json({
    status: 'success',
    autenticado_como: auth.nombre_clave,
    timestamp: new Date().toISOString(),
    total_articulos: items.length,
    datos: items,
  })
}
