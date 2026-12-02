'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../../../lib/supabase/server'
import { createAdminClient } from '../../../lib/supabase/admin'
import { invalidateFastCache } from '../../../lib/cache/fast-cache'
import { requireRoleProfile } from '../../../lib/auth'
import type { ConteoCiegoDetalleItem, SesionConteoCiego } from '../../../lib/queries/operaciones'

const conteoCiegoItemSchema = z.object({
  producto_id: z.string().uuid('ID de producto inválido'),
  cantidad_contada: z.number().min(0, 'La cantidad contada no puede ser negativa'),
})

const enviarConteoCiegoSchema = z.object({
  almacen_id: z.string().uuid().optional().nullable(),
  motivo_general: z.string().trim().min(3, 'El motivo debe tener al menos 3 caracteres').default('Auditoría física ciega'),
  conteos: z.array(conteoCiegoItemSchema).min(1, 'Ingresa al menos un producto contado'),
})

const ajusteItemSchema = z.object({
  producto_id: z.string().uuid('ID de producto inválido'),
  producto_nombre: z.string().optional(),
  sku: z.string().optional(),
  almacen_id: z.string().uuid().optional().nullable(),
  stock_sistema: z.number().optional(),
  cantidad_contada: z.number().min(0).optional(),
  diferencia: z.number().refine((n) => n !== 0, 'La diferencia no puede ser cero'),
  costo_unitario: z.number().min(0).default(0),
})

const aplicarConteoSchema = z.object({
  sesion_id: z.string().uuid().optional(),
  almacen_id: z.string().uuid().optional().nullable(),
  motivo_general: z.string().trim().min(3).default('Auditoría física ciega'),
  operario_nombre: z.string().optional(),
  total_contados: z.number().optional(),
  ajustes: z.array(ajusteItemSchema).min(1, 'Debe haber al menos un producto con diferencia para ajustar'),
})

export type ConciliacionConteoResult = {
  success: boolean
  error?: string
  requiere_aprobacion_admin?: boolean
  sesion_id?: string
  total_contados?: number
  total_con_diferencia?: number
  faltante_soles?: number
  sobrante_soles?: number
  detalles?: ConteoCiegoDetalleItem[]
}

export type ConteoResult = {
  success: boolean
  error?: string
  totalAjustados?: number
  totalFaltanteSoles?: number
  totalSobranteSoles?: number
}

function invalidarCachesInventario(negocioId: string) {
  invalidateFastCache('inventario-fisico', negocioId)
  invalidateFastCache('sesiones-conteo-ciego', negocioId)
  invalidateFastCache('dashboard-data', negocioId)
  invalidateFastCache('reabastecimiento-rop', negocioId)
  invalidateFastCache('kardex-sunat', negocioId)
  invalidateFastCache('auditoria-list', negocioId)
  invalidateFastCache('movimientos', negocioId)
  invalidateFastCache('anomalias-operativas', negocioId)

  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/productos')
  revalidatePath('/admin/auditoria')
  revalidatePath('/admin')
}

export async function procesarConteoCiegoAction(
  rawInput: z.infer<typeof enviarConteoCiegoSchema>
): Promise<ConciliacionConteoResult> {
  const parsed = enviarConteoCiegoSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Datos de conteo inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Los vendedores no tienen acceso a auditorías de inventario.' }
  }

  const supabase = await createClient()
  const negocio_id = auth.profile.negocio_id

  let almacenId = parsed.data.almacen_id || null
  let almacenNombre = 'Almacén Principal'

  if (almacenId) {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id, nombre')
      .eq('id', almacenId)
      .eq('negocio_id', negocio_id)
      .maybeSingle()
    if (!alm) return { success: false, error: 'Almacén seleccionado no válido.' }
    almacenNombre = alm.nombre
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id, nombre')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (alm) {
      almacenId = alm.id
      almacenNombre = alm.nombre
    }
  }

  if (!almacenId) {
    return { success: false, error: 'No se encontró una sede activa para auditar.' }
  }

  // Deduplicar productos contados quedándonos con el último registro enviado por producto
  const conteosDedup = new Map<string, number>()
  for (const c of parsed.data.conteos) {
    conteosDedup.set(c.producto_id, c.cantidad_contada)
  }
  const productIds = Array.from(conteosDedup.keys())

  const [{ data: productos }, { data: inventarioRows }] = await Promise.all([
    supabase
      .from('productos')
      .select('id, sku, nombre, costo, precio_soles')
      .eq('negocio_id', negocio_id)
      .in('id', productIds),
    supabase
      .from('inventario')
      .select('producto_id, stock_actual')
      .eq('almacen_id', almacenId)
      .in('producto_id', productIds),
  ])

  const mapaProd = new Map((productos || []).map((p) => [p.id, p]))
  const mapaInv = new Map((inventarioRows || []).map((r) => [r.producto_id, Number(r.stock_actual) || 0]))

  let faltanteSoles = 0
  let sobranteSoles = 0
  const detalles: ConteoCiegoDetalleItem[] = []

  for (const [productoId, cantidadContada] of conteosDedup.entries()) {
    const prod = mapaProd.get(productoId)
    if (!prod) continue

    // En conteo por sede, si no existe fila previa en inventario para esa sede, su stock teórico en esa sede es 0
    const stockSistema = mapaInv.get(productoId) ?? 0
    const costo = Math.max(0, Number(prod.costo) || 0)
    const diferencia = Math.round((cantidadContada - stockSistema) * 100) / 100
    const impactoSoles = Math.round(diferencia * costo * 100) / 100

    if (diferencia < 0) faltanteSoles += Math.abs(impactoSoles)
    else if (diferencia > 0) sobranteSoles += impactoSoles

    detalles.push({
      producto_id: productoId,
      sku: prod.sku || 'S/N',
      producto_nombre: prod.nombre,
      almacen_id: almacenId,
      stock_sistema: stockSistema,
      cantidad_contada: cantidadContada,
      diferencia,
      costo_unitario: costo,
      impacto_soles: impactoSoles,
    })
  }

  faltanteSoles = Math.round(faltanteSoles * 100) / 100
  sobranteSoles = Math.round(sobranteSoles * 100) / 100
  const totalConDiferencia = detalles.filter((d) => d.diferencia !== 0).length
  const sesionId = crypto.randomUUID()

  if (auth.profile.rol !== 'admin') {
    const adminClient = createAdminClient()
    const payloadSesion: SesionConteoCiego = {
      sesion_id: sesionId,
      estado: 'PENDIENTE',
      motivo: parsed.data.motivo_general,
      almacen_id: almacenId,
      almacen_nombre: almacenNombre,
      operario_nombre: auth.profile.nombre_completo,
      fecha_envio: new Date().toISOString(),
      total_contados: detalles.length,
      total_con_diferencia: totalConDiferencia,
      faltante_soles: faltanteSoles,
      sobrante_soles: sobranteSoles,
      detalles,
    }

    const { error: auditErr } = await adminClient.from('auditoria').insert({
      negocio_id,
      usuario_id: auth.profile.id,
      tabla: 'conteo_ciego',
      registro_id: sesionId,
      accion: 'CONTEO_CIEGO_PENDIENTE',
      datos_nuevos: JSON.parse(JSON.stringify(payloadSesion)),
    })

    if (auditErr) {
      return { success: false, error: 'No se pudo registrar la sesión de conteo ciego.' }
    }

    invalidarCachesInventario(negocio_id)

    return {
      success: true,
      requiere_aprobacion_admin: true,
      sesion_id: sesionId,
      total_contados: detalles.length,
    }
  }

  return {
    success: true,
    requiere_aprobacion_admin: false,
    sesion_id: sesionId,
    total_contados: detalles.length,
    total_con_diferencia: totalConDiferencia,
    faltante_soles: faltanteSoles,
    sobrante_soles: sobranteSoles,
    detalles,
  }
}

export async function aplicarConteoFisicoAction(
  rawInput: z.infer<typeof aplicarConteoSchema>
): Promise<ConteoResult> {
  const parsed = aplicarConteoSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Datos de conteo inválidos' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return {
      success: false,
      error: 'Solo un administrador puede aprobar diferencias y asentar ajustes en Kardex.',
    }
  }

  const supabase = await createClient()
  const adminClient = createAdminClient()
  const negocio_id = auth.profile.negocio_id
  const sesionId = parsed.data.sesion_id || crypto.randomUUID()

  // Idempotencia: si viene una sesión existente, verificar que no esté ya APROBADO o RECHAZADO
  let sesionPendiente: SesionConteoCiego | null = null
  if (parsed.data.sesion_id) {
    const { data: eventosPrevios } = await adminClient
      .from('auditoria')
      .select('accion, datos_nuevos')
      .eq('negocio_id', negocio_id)
      .eq('tabla', 'conteo_ciego')
      .eq('registro_id', parsed.data.sesion_id)
      .order('created_at', { ascending: false })
      .limit(5)

    if (eventosPrevios && eventosPrevios.length > 0) {
      const ultimoEstado = eventosPrevios[0].accion
      if (ultimoEstado === 'CONTEO_CIEGO_APROBADO') {
        return { success: false, error: 'Esta sesión de conteo ciego ya fue aprobada anteriormente.' }
      }
      if (ultimoEstado === 'CONTEO_CIEGO_RECHAZADO') {
        return { success: false, error: 'Esta sesión de conteo ciego ya fue rechazada.' }
      }
      sesionPendiente = eventosPrevios[0].datos_nuevos as unknown as SesionConteoCiego
    }
  }

  // Resolver y validar almacén principal por defecto
  let defaultAlmacenId = sesionPendiente?.almacen_id || parsed.data.almacen_id || null
  let almacenNombre = sesionPendiente?.almacen_nombre || 'Almacén Principal'

  if (defaultAlmacenId) {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id, nombre')
      .eq('id', defaultAlmacenId)
      .eq('negocio_id', negocio_id)
      .maybeSingle()
    if (!alm) return { success: false, error: 'Almacén de sesión inválido para tu empresa.' }
    almacenNombre = alm.nombre
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id, nombre')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    defaultAlmacenId = alm?.id || null
    if (alm?.nombre) almacenNombre = alm.nombre
  }

  if (!defaultAlmacenId) {
    return { success: false, error: 'No se encontró un almacén activo para registrar los ajustes.' }
  }

  // Fuente de verdad en servidor: usar detalles guardados en sesión pendiente si existe, o items validados
  const itemsFuente =
    sesionPendiente?.detalles && sesionPendiente.detalles.length > 0
      ? sesionPendiente.detalles.filter((d) => d.diferencia !== 0)
      : parsed.data.ajustes

  const productIds = Array.from(new Set(itemsFuente.map((i) => i.producto_id)))
  const almacenIds = Array.from(
    new Set(itemsFuente.map((i) => i.almacen_id || defaultAlmacenId).filter(Boolean) as string[])
  )

  // Validar que productos y almacenes pertenezcan al negocio y recalcular stock vigente en servidor
  const [{ data: prodsDb }, { data: almsDb }, { data: invDb }] = await Promise.all([
    supabase.from('productos').select('id, sku, nombre, costo').eq('negocio_id', negocio_id).in('id', productIds),
    supabase.from('almacen').select('id').eq('negocio_id', negocio_id).in('id', almacenIds),
    supabase
      .from('inventario')
      .select('almacen_id, producto_id, stock_actual')
      .in('almacen_id', almacenIds)
      .in('producto_id', productIds),
  ])

  const validProds = new Map((prodsDb || []).map((p) => [p.id, p]))
  const validAlms = new Set((almsDb || []).map((a) => a.id))
  const liveStockMap = new Map((invDb || []).map((i) => [`${i.almacen_id}:${i.producto_id}`, Number(i.stock_actual) || 0]))

  if (almacenIds.some((id) => !validAlms.has(id))) {
    return { success: false, error: 'Uno o más almacenes del conteo no pertenecen a tu empresa.' }
  }

  let totalFaltanteSoles = 0
  let totalSobranteSoles = 0
  let totalAjustados = 0
  const detallesAudit: ConteoCiegoDetalleItem[] = []

  // Agrupar por (almacenId + tipo merma/sobrante) para minimizar RPCs y asentar en Kardex
  const grupos = new Map<
    string,
    {
      almacenId: string
      esMerma: boolean
      detalles: Array<{ producto_id: string; cantidad: number; costo_unitario: number }>
    }
  >()

  for (const item of itemsFuente) {
    const prod = validProds.get(item.producto_id)
    if (!prod) {
      return { success: false, error: 'Uno o más productos no pertenecen a tu empresa.' }
    }

    const itemAlmacenId = item.almacen_id || defaultAlmacenId
    const stockSistemaActual = liveStockMap.get(`${itemAlmacenId}:${item.producto_id}`) ?? 0
    const cantidadContada =
      item.cantidad_contada !== undefined
        ? item.cantidad_contada
        : Math.max(0, stockSistemaActual + item.diferencia)

    // Recalcular diferencia real en servidor contra stock actual vivo
    const diff = Math.round((cantidadContada - stockSistemaActual) * 100) / 100
    if (diff === 0) continue

    const cantAbs = Math.abs(diff)
    const costo = Math.max(0, Number(prod.costo) || 0)
    const esMerma = diff < 0
    const impactoSoles = Math.round(diff * costo * 100) / 100

    if (esMerma) totalFaltanteSoles += cantAbs * costo
    else totalSobranteSoles += cantAbs * costo

    const key = `${itemAlmacenId}:${esMerma ? 'MERMA' : 'SOBRANTE'}`
    if (!grupos.has(key)) {
      grupos.set(key, { almacenId: itemAlmacenId, esMerma, detalles: [] })
    }
    grupos.get(key)!.detalles.push({
      producto_id: prod.id,
      cantidad: cantAbs,
      costo_unitario: costo,
    })

    detallesAudit.push({
      producto_id: prod.id,
      sku: prod.sku || 'S/N',
      producto_nombre: prod.nombre,
      almacen_id: itemAlmacenId,
      stock_sistema: stockSistemaActual,
      cantidad_contada: cantidadContada,
      diferencia: diff,
      costo_unitario: costo,
      impacto_soles: impactoSoles,
    })
    totalAjustados++
  }

  for (const grp of grupos.values()) {
    const motivo = `${parsed.data.motivo_general} (${grp.esMerma ? 'Mermas/Faltantes' : 'Sobrantes'} · ${grp.detalles.length} SKUs)`
    const { error: rpcErr } = await supabase.rpc('registrar_movimiento', {
      p_negocio_id: negocio_id,
      p_usuario_id: auth.profile.id,
      p_tipo: 'AJUSTE',
      p_motivo: motivo,
      p_almacen_origen_id: grp.esMerma ? grp.almacenId : undefined,
      p_almacen_destino_id: grp.esMerma ? undefined : grp.almacenId,
      p_detalles: grp.detalles,
      p_referencia_tipo: 'CONTEO_CIEGO',
      p_referencia_id: sesionId,
    })

    if (rpcErr) {
      return {
        success: false,
        error: `Error al asentar ajustes en Kardex: ${rpcErr.message}`,
      }
    }
  }

  totalFaltanteSoles = Math.round(totalFaltanteSoles * 100) / 100
  totalSobranteSoles = Math.round(totalSobranteSoles * 100) / 100

  const payloadAprobado: SesionConteoCiego = {
    sesion_id: sesionId,
    estado: 'APROBADO',
    motivo: sesionPendiente?.motivo || parsed.data.motivo_general,
    almacen_id: defaultAlmacenId,
    almacen_nombre: almacenNombre,
    operario_nombre: sesionPendiente?.operario_nombre || parsed.data.operario_nombre || auth.profile.nombre_completo,
    revisor_nombre: auth.profile.nombre_completo,
    fecha_envio: sesionPendiente?.fecha_envio || new Date().toISOString(),
    fecha_resolucion: new Date().toISOString(),
    total_contados: sesionPendiente?.total_contados ?? parsed.data.total_contados ?? totalAjustados,
    total_con_diferencia: totalAjustados,
    faltante_soles: totalFaltanteSoles,
    sobrante_soles: totalSobranteSoles,
    detalles: detallesAudit,
  }

  const { error: auditErr } = await adminClient.from('auditoria').insert({
    negocio_id,
    usuario_id: auth.profile.id,
    tabla: 'conteo_ciego',
    registro_id: sesionId,
    accion: 'CONTEO_CIEGO_APROBADO',
    datos_nuevos: JSON.parse(JSON.stringify(payloadAprobado)),
  })

  if (auditErr) {
    return {
      success: false,
      error: 'Ajustes aplicados en stock, pero falló el registro final de aprobación: ' + auditErr.message,
    }
  }

  invalidarCachesInventario(negocio_id)

  return {
    success: true,
    totalAjustados,
    totalFaltanteSoles,
    totalSobranteSoles,
  }
}

export async function rechazarConteoCiegoAction(params: {
  sesion_id: string
  motivo_rechazo?: string
}): Promise<{ success: boolean; error?: string }> {
  const sesionParsed = z.string().uuid().safeParse(params.sesion_id)
  if (!sesionParsed.success) {
    return { success: false, error: 'ID de sesión inválido.' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Solo un administrador puede rechazar auditorías.' }
  }

  const adminClient = createAdminClient()

  const { data: eventos } = await adminClient
    .from('auditoria')
    .select('accion, datos_nuevos')
    .eq('negocio_id', auth.profile.negocio_id)
    .eq('tabla', 'conteo_ciego')
    .eq('registro_id', params.sesion_id)
    .order('created_at', { ascending: false })
    .limit(5)

  if (!eventos || eventos.length === 0) {
    return { success: false, error: 'Sesión de conteo ciego no encontrada.' }
  }

  if (eventos[0].accion !== 'CONTEO_CIEGO_PENDIENTE') {
    return { success: false, error: 'Solo se pueden rechazar sesiones que aún están pendientes.' }
  }

  const prevData = (eventos[0].datos_nuevos || {}) as Partial<SesionConteoCiego>

  const { error } = await adminClient.from('auditoria').insert({
    negocio_id: auth.profile.negocio_id,
    usuario_id: auth.profile.id,
    tabla: 'conteo_ciego',
    registro_id: params.sesion_id,
    accion: 'CONTEO_CIEGO_RECHAZADO',
    datos_nuevos: {
      ...prevData,
      sesion_id: params.sesion_id,
      estado: 'RECHAZADO',
      motivo: params.motivo_rechazo?.trim() || prevData.motivo || 'Rechazado por administrador',
      revisor_nombre: auth.profile.nombre_completo,
      fecha_resolucion: new Date().toISOString(),
    },
  })

  if (error) {
    return { success: false, error: 'No se pudo registrar el rechazo de la sesión.' }
  }

  invalidarCachesInventario(auth.profile.negocio_id)
  return { success: true }
}
