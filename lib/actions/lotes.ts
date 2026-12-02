'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { createAdminClient } from '../supabase/admin'
import { invalidateFastCache } from '../cache/fast-cache'
import { requireRoleProfile } from '../auth'

export interface LoteFefoRow {
  lote_id: string
  producto_id: string
  sku: string
  producto_nombre: string
  almacen_id: string | null
  almacen_nombre: string
  numero_lote: string
  fecha_vencimiento: string
  stock_lote: number
  dias_restantes: number
  estado_caducidad: 'VENCIDO' | 'POR_VENCER' | 'VIGENTE'
}

export async function getLotesFefoAction(): Promise<LoteFefoRow[]> {
  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) return []

  const adminClient = createAdminClient()
  const { data: eventos } = await adminClient
    .from('auditoria')
    .select('registro_id, datos_nuevos, created_at')
    .eq('negocio_id', auth.profile.negocio_id)
    .eq('tabla', 'producto_lotes')
    .order('created_at', { ascending: false })
    .limit(2000)

  if (!eventos || eventos.length === 0) return []

  // Registrar SIEMPRE los lote_id vistos aunque su stock actual sea <= 0 para no resucitar lotes agotados
  const seenLoteIds = new Set<string>()
  const lotesMap = new Map<string, Omit<LoteFefoRow, 'dias_restantes' | 'estado_caducidad'>>()

  for (const ev of eventos) {
    const id = ev.registro_id
    if (!id || seenLoteIds.has(id) || !ev.datos_nuevos) continue
    seenLoteIds.add(id)

    const data = ev.datos_nuevos as Partial<LoteFefoRow>
    const stock = Number(data.stock_lote) || 0
    if (stock <= 0) continue

    lotesMap.set(id, {
      lote_id: id,
      producto_id: data.producto_id || '',
      sku: data.sku || 'S/N',
      producto_nombre: data.producto_nombre || 'Producto',
      almacen_id: data.almacen_id || null,
      almacen_nombre: data.almacen_nombre || 'Principal',
      numero_lote: data.numero_lote || '',
      fecha_vencimiento: data.fecha_vencimiento || '',
      stock_lote: stock,
    })
  }

  const hoyMs = Date.now()
  const list: LoteFefoRow[] = Array.from(lotesMap.values()).map((lote) => {
    const expMs = new Date(`${lote.fecha_vencimiento}T23:59:59-05:00`).getTime()
    const dias = Math.ceil((expMs - hoyMs) / (1000 * 60 * 60 * 24))
    const estado: LoteFefoRow['estado_caducidad'] =
      dias <= 0 ? 'VENCIDO' : dias <= 30 ? 'POR_VENCER' : 'VIGENTE'

    return {
      ...lote,
      dias_restantes: dias,
      estado_caducidad: estado,
    }
  })

  list.sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento))
  return list
}

const crearLoteSchema = z.object({
  producto_id: z.string().uuid('Selecciona un producto válido'),
  almacen_id: z.string().uuid('Selecciona una sede válida').optional().nullable(),
  numero_lote: z.string().trim().min(2, 'El código de lote es obligatorio').max(60),
  fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de vencimiento inválida'),
  cantidad: z.number().positive('La cantidad del lote debe ser mayor a 0'),
  ingresar_al_stock: z.boolean().optional().default(true),
})

export async function registrarLoteFefoAction(
  rawInput: z.input<typeof crearLoteSchema>
): Promise<{ success: boolean; error?: string }> {
  const parsed = crearLoteSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Datos de lote inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const supabase = await createClient()
  const [{ data: prod }, almRes] = await Promise.all([
    supabase
      .from('productos')
      .select('id, sku, nombre, costo')
      .eq('id', parsed.data.producto_id)
      .eq('negocio_id', auth.profile.negocio_id)
      .maybeSingle(),
    parsed.data.almacen_id
      ? supabase
          .from('almacen')
          .select('id, nombre')
          .eq('id', parsed.data.almacen_id)
          .eq('negocio_id', auth.profile.negocio_id)
          .maybeSingle()
      : supabase
          .from('almacen')
          .select('id, nombre')
          .eq('negocio_id', auth.profile.negocio_id)
          .eq('activo', true)
          .order('es_principal', { ascending: false })
          .limit(1)
          .maybeSingle(),
  ])

  if (!prod) return { success: false, error: 'Producto no encontrado en tu empresa.' }
  if (!almRes.data) return { success: false, error: 'Sede / almacén no válido para tu empresa.' }

  const loteId = crypto.randomUUID()

  if (parsed.data.ingresar_al_stock) {
    const { error: movErr } = await supabase.rpc('registrar_movimiento', {
      p_negocio_id: auth.profile.negocio_id,
      p_usuario_id: auth.profile.id,
      p_tipo: 'ENTRADA',
      p_motivo: `Ingreso de Lote FEFO ${parsed.data.numero_lote} (vence ${parsed.data.fecha_vencimiento})`,
      p_almacen_origen_id: undefined,
      p_almacen_destino_id: almRes.data.id,
      p_detalles: [
        {
          producto_id: prod.id,
          cantidad: parsed.data.cantidad,
          costo_unitario: Number(prod.costo) || 0,
        },
      ],
      p_referencia_tipo: 'LOTE_FEFO',
      p_referencia_id: loteId,
    })

    if (movErr) {
      return { success: false, error: 'No se pudo ingresar el stock físico del lote: ' + movErr.message }
    }
  }

  const adminClient = createAdminClient()
  const { error } = await adminClient.from('auditoria').insert({
    negocio_id: auth.profile.negocio_id,
    usuario_id: auth.profile.id,
    tabla: 'producto_lotes',
    registro_id: loteId,
    accion: 'LOTE_REGISTRADO',
    datos_nuevos: {
      lote_id: loteId,
      producto_id: prod.id,
      sku: prod.sku || 'S/N',
      producto_nombre: prod.nombre,
      almacen_id: almRes.data.id,
      almacen_nombre: almRes.data.nombre,
      numero_lote: parsed.data.numero_lote,
      fecha_vencimiento: parsed.data.fecha_vencimiento,
      stock_lote: parsed.data.cantidad,
    },
  })

  if (error) {
    return { success: false, error: 'No se pudo registrar el lote.' }
  }

  invalidateFastCache('inventario-fisico', auth.profile.negocio_id)
  invalidateFastCache('movimientos', auth.profile.negocio_id)
  invalidateFastCache('kardex-sunat', auth.profile.negocio_id)
  invalidateFastCache('dashboard-data', auth.profile.negocio_id)
  invalidateFastCache('reabastecimiento-rop', auth.profile.negocio_id)
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/productos')
  return { success: true }
}

const despachoFefoSchema = z.object({
  producto_id: z.string().uuid(),
  almacen_id: z.string().uuid().optional().nullable(),
  cantidad_despachar: z.number().positive('La cantidad a despachar debe ser mayor a 0'),
  descontar_inventario: z.boolean().optional().default(true),
})

/**
 * Descuenta existencias en estricto orden FEFO bloqueando lotes vencidos
 * y sincronizando la salida real por sede en Kardex cuando corresponde.
 */
export async function despacharPorFefoAction(
  rawInput: z.input<typeof despachoFefoSchema>
): Promise<{
  success: boolean
  error?: string
  resumen_lotes?: Array<{ numero_lote: string; descontado: number; fecha_vencimiento: string }>
}> {
  const parsed = despachoFefoSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Datos inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const todosLotes = await getLotesFefoAction()
  const lotesElegibles = todosLotes.filter(
    (l) =>
      l.producto_id === parsed.data.producto_id &&
      l.stock_lote > 0 &&
      l.estado_caducidad !== 'VENCIDO' &&
      (!parsed.data.almacen_id || l.almacen_id === parsed.data.almacen_id)
  )

  const lotesVencidosCount = todosLotes.filter(
    (l) =>
      l.producto_id === parsed.data.producto_id &&
      l.stock_lote > 0 &&
      l.estado_caducidad === 'VENCIDO' &&
      (!parsed.data.almacen_id || l.almacen_id === parsed.data.almacen_id)
  ).length

  const disponibleTotal = lotesElegibles.reduce((acc, l) => acc + l.stock_lote, 0)
  if (disponibleTotal < parsed.data.cantidad_despachar) {
    const avisoVencidos =
      lotesVencidosCount > 0
        ? ` (existen ${lotesVencidosCount} lote(s) vencido(s) bloqueados para despacho)`
        : ''
    return {
      success: false,
      error: `Stock vigente insuficiente en lotes FEFO (disponible: ${disponibleTotal} und)${avisoVencidos}.`,
    }
  }

  let restante = parsed.data.cantidad_despachar
  const lotesAConsumir: Array<{ lote: LoteFefoRow; tomar: number; nuevoSaldo: number }> = []

  for (const lote of lotesElegibles) {
    if (restante <= 0) break
    const tomar = Math.min(restante, lote.stock_lote)
    const nuevoSaldo = Math.round((lote.stock_lote - tomar) * 100) / 100
    restante = Math.round((restante - tomar) * 100) / 100
    lotesAConsumir.push({ lote, tomar, nuevoSaldo })
  }

  const supabase = await createClient()
  if (parsed.data.descontar_inventario) {
    const porAlmacen = new Map<string, number>()
    for (const c of lotesAConsumir) {
      if (c.lote.almacen_id) {
        porAlmacen.set(c.lote.almacen_id, (porAlmacen.get(c.lote.almacen_id) || 0) + c.tomar)
      }
    }

    for (const [almId, cant] of porAlmacen.entries()) {
      const lotesStr = lotesAConsumir
        .filter((x) => x.lote.almacen_id === almId)
        .map((x) => `${x.lote.numero_lote} (${x.tomar})`)
        .join(', ')

      const { error: movErr } = await supabase.rpc('registrar_movimiento', {
        p_negocio_id: auth.profile.negocio_id,
        p_usuario_id: auth.profile.id,
        p_tipo: 'SALIDA',
        p_motivo: `Despacho FEFO Lotes: ${lotesStr}`,
        p_almacen_origen_id: almId,
        p_almacen_destino_id: undefined,
        p_detalles: [
          {
            producto_id: parsed.data.producto_id,
            cantidad: cant,
            costo_unitario: 0,
          },
        ],
        p_referencia_tipo: 'LOTE_FEFO',
        p_referencia_id: lotesAConsumir[0]?.lote.lote_id,
      })

      if (movErr) {
        return {
          success: false,
          error: 'No se pudo descontar del stock físico en almacén: ' + movErr.message,
        }
      }
    }
  }

  const adminClient = createAdminClient()
  const resumen: Array<{ numero_lote: string; descontado: number; fecha_vencimiento: string }> = []

  for (const { lote, tomar, nuevoSaldo } of lotesAConsumir) {
    await adminClient.from('auditoria').insert({
      negocio_id: auth.profile.negocio_id,
      usuario_id: auth.profile.id,
      tabla: 'producto_lotes',
      registro_id: lote.lote_id,
      accion: 'LOTE_DESCONTADO_FEFO',
      datos_nuevos: {
        lote_id: lote.lote_id,
        producto_id: lote.producto_id,
        sku: lote.sku,
        producto_nombre: lote.producto_nombre,
        almacen_id: lote.almacen_id,
        almacen_nombre: lote.almacen_nombre,
        numero_lote: lote.numero_lote,
        fecha_vencimiento: lote.fecha_vencimiento,
        stock_lote: nuevoSaldo,
      },
    })

    resumen.push({
      numero_lote: lote.numero_lote,
      descontado: tomar,
      fecha_vencimiento: lote.fecha_vencimiento,
    })
  }

  invalidateFastCache('inventario-fisico', auth.profile.negocio_id)
  invalidateFastCache('movimientos', auth.profile.negocio_id)
  invalidateFastCache('kardex-sunat', auth.profile.negocio_id)
  invalidateFastCache('dashboard-data', auth.profile.negocio_id)
  invalidateFastCache('reabastecimiento-rop', auth.profile.negocio_id)
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/productos')
  return { success: true, resumen_lotes: resumen }
}
