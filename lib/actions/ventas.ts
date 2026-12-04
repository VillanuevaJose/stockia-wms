'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { createAdminClient } from '../supabase/admin'
import { invalidateFastCache } from '../cache/fast-cache'
import { getActiveUserProfile, requireRoleProfile } from '../auth'
import { getCulqiSecretKey, verifyCulqiCharge } from '../culqi/server'

const itemVentaSchema = z.object({
  producto_id: z.string().uuid(),
  cantidad: z.number().positive('La cantidad debe ser mayor a 0'),
})

const registrarVentaSchema = z.object({
  cliente_id: z.string().uuid().optional().nullable(),
  almacen_id: z.string().uuid().optional(),
  serie: z.enum(['B001', 'F001']).optional().default('B001'),
  metodo_pago: z.enum(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'CULQI', 'OTRO']),
  items: z.array(itemVentaSchema).min(1, 'Agrega al menos un producto al carrito'),
  culqi_charge_id: z.string().optional().nullable(),
  idempotency_key: z.string().uuid().optional(),
})

export type VentaResult = {
  success: boolean
  error?: string
  venta_id?: string
  serie?: string
  correlativo?: number
  numero_comprobante?: string
  codigo_verificacion?: string
  total?: number
  fecha?: string
}

function escapePostgrestLike(raw: string): string {
  return raw.replace(/[\\%_,.()]/g, '')
}

function getLimaTodayStartIso(): string {
  const limaToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  return new Date(`${limaToday}T00:00:00-05:00`).toISOString()
}

export async function registrarVentaAction(
  data: z.input<typeof registrarVentaSchema>
): Promise<VentaResult> {
  const validated = registrarVentaSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || 'Datos de venta inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return { success: false, error: 'Solo vendedores o administradores pueden emitir ventas en POS.' }
  }

  const supabase = await createClient()
  const { profile } = auth
  const negocio_id = profile.negocio_id

  // Verificar idempotencia si la venta proviene de cola Offline o reintento de red
  if (validated.data.idempotency_key) {
    const adminClient = createAdminClient()
    const { data: previa } = await adminClient
      .from('auditoria')
      .select('datos_nuevos')
      .eq('negocio_id', negocio_id)
      .eq('tabla', 'pos_idempotency')
      .eq('registro_id', validated.data.idempotency_key)
      .maybeSingle()

    if (previa?.datos_nuevos) {
      const prevPayload = previa.datos_nuevos as {
        venta_id?: string
        numero_comprobante?: string
        codigo_verificacion?: string
        total?: number
      }
      return {
        success: true,
        venta_id: prevPayload.venta_id,
        numero_comprobante: prevPayload.numero_comprobante,
        codigo_verificacion: prevPayload.codigo_verificacion,
        total: prevPayload.total,
      }
    }
  }

  // Resolver y validar almacén del negocio
  let almacen_id = validated.data.almacen_id || profile.almacen_id || ''
  if (almacen_id) {
    const { data: almOk } = await supabase
      .from('almacen')
      .select('id')
      .eq('id', almacen_id)
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .maybeSingle()
    if (!almOk) {
      return { success: false, error: 'La sede seleccionada no pertenece a tu empresa o está inactiva.' }
    }
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()

    almacen_id = alm?.id || ''
  }

  if (!almacen_id) {
    return { success: false, error: 'No se encontró un almacén activo para despachar la venta.' }
  }

  // Validar cliente y requisitos SUNAT de Factura (F001 requiere RUC de 11 dígitos)
  const serie = validated.data.serie || 'B001'
  if (validated.data.cliente_id) {
    const { data: cli } = await supabase
      .from('cliente')
      .select('id, tipo_documento, numero_documento')
      .eq('id', validated.data.cliente_id)
      .eq('negocio_id', negocio_id)
      .maybeSingle()

    if (!cli) {
      return { success: false, error: 'El cliente seleccionado no pertenece a tu empresa.' }
    }

    if (serie === 'F001') {
      const docClean = (cli.numero_documento || '').replace(/\D/g, '')
      if (cli.tipo_documento !== 'RUC' || docClean.length !== 11) {
        return { success: false, error: 'Para emitir Factura (F001) el cliente debe tener un RUC válido de 11 dígitos.' }
      }
    }
  } else if (serie === 'F001') {
    return { success: false, error: 'Selecciona un cliente con RUC válido para emitir Factura (F001).' }
  }

  // Consolidar cantidades por producto en caso de duplicados
  const qtyByProd = new Map<string, number>()
  for (const item of validated.data.items) {
    qtyByProd.set(item.producto_id, (qtyByProd.get(item.producto_id) || 0) + item.cantidad)
  }

  // Precios seguros consultados directamente en servidor (cero manipulación de precios)
  const productIds = Array.from(qtyByProd.keys())
  const [{ data: productosDb, error: prodErr }, { data: invRows }] = await Promise.all([
    supabase
      .from('productos')
      .select('id, precio_soles, stock, nombre')
      .in('id', productIds)
      .eq('negocio_id', negocio_id)
      .eq('activo', true),
    supabase
      .from('inventario')
      .select('producto_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', negocio_id)
      .eq('almacen_id', almacen_id)
      .in('producto_id', productIds),
  ])

  if (prodErr || !productosDb || productosDb.length === 0) {
    return { success: false, error: 'No se pudieron verificar los productos seleccionados.' }
  }

  const prodMap = new Map(productosDb.map((p) => [p.id, p]))
  const stockSedeMap = new Map((invRows || []).map((r) => [r.producto_id, Number(r.stock_actual) || 0]))

  const detallesPayload: Array<{ producto_id: string; cantidad: number; precio_unitario: number }> = []
  let totalCalculado = 0

  for (const [productoId, cantidad] of qtyByProd.entries()) {
    const p = prodMap.get(productoId)
    if (!p) {
      return { success: false, error: 'Uno de los productos ya no está disponible en catálogo.' }
    }
    const precio = Number(p.precio_soles) || 0
    if (precio <= 0) {
      return { success: false, error: `El producto "${p.nombre}" no tiene precio de venta configurado.` }
    }
    const stockSede = stockSedeMap.get(productoId) ?? 0
    if (stockSede < cantidad) {
      return {
        success: false,
        error: `Stock insuficiente para "${p.nombre}" en esta sede (disponible: ${stockSede}, solicitado: ${cantidad}).`,
      }
    }

    totalCalculado += precio * cantidad
    detallesPayload.push({
      producto_id: productoId,
      cantidad,
      precio_unitario: precio,
    })
  }

  // Verificar el cargo real en Culqi antes de emitir el comprobante
  if (validated.data.metodo_pago === 'CULQI' && getCulqiSecretKey()) {
    const chargeId = validated.data.culqi_charge_id?.trim() || ''
    if (!chargeId) {
      return { success: false, error: 'Falta el comprobante de pago de Culqi.' }
    }
    const check = await verifyCulqiCharge({
      chargeId,
      expectedAmountCents: Math.round(totalCalculado * 100),
    })
    if (!check.ok) {
      return { success: false, error: check.error || 'No se pudo verificar el pago en Culqi.' }
    }
  }

  // Ejecutar función transaccional atómica de venta en Supabase
  const { data: ventaResp, error: rpcErr } = await supabase.rpc('registrar_venta', {
    p_negocio_id: negocio_id,
    p_usuario_id: profile.id,
    p_cliente_id: validated.data.cliente_id || null,
    p_almacen_origen_id: almacen_id,
    p_serie: serie,
    p_detalles: detallesPayload,
    p_metodo_pago: validated.data.metodo_pago,
    p_culqi_charge_id: validated.data.culqi_charge_id || null,
  })

  if (rpcErr || !ventaResp) {
    return {
      success: false,
      error: rpcErr?.message || 'No se pudo completar el registro transaccional de la venta.',
    }
  }

  const rpcPayload = ventaResp as {
    venta_id?: string
    serie?: string
    correlativo?: number
    numero_comprobante?: string
    codigo_verificacion?: string
    total?: number
  }

  if (validated.data.idempotency_key && rpcPayload.venta_id) {
    try {
      const adminClient = createAdminClient()
      await adminClient.from('auditoria').insert({
        negocio_id,
        usuario_id: profile.id,
        tabla: 'pos_idempotency',
        registro_id: validated.data.idempotency_key,
        accion: 'VENTA_IDEMPOTENTE',
        datos_nuevos: {
          venta_id: rpcPayload.venta_id,
          numero_comprobante: rpcPayload.numero_comprobante,
          codigo_verificacion: rpcPayload.codigo_verificacion,
          total: rpcPayload.total ?? totalCalculado,
        },
      })
    } catch {
      // ignore secondary log error
    }
  }

  invalidateFastCache('ventas', negocio_id)
  invalidateFastCache('inventario', negocio_id)
  invalidateFastCache('dashboard-data', negocio_id)
  invalidateFastCache('reabastecimiento-rop', negocio_id)
  invalidateFastCache('anomalias-operativas', negocio_id)
  invalidateFastCache('kardex-sunat', negocio_id)
  revalidatePath('/vendedor')
  revalidatePath('/admin/ventas')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin')

  return {
    success: true,
    venta_id: rpcPayload.venta_id,
    serie: rpcPayload.serie || serie,
    correlativo: rpcPayload.correlativo,
    numero_comprobante: rpcPayload.numero_comprobante || `${serie}-00000001`,
    codigo_verificacion: rpcPayload.codigo_verificacion,
    total: Number(rpcPayload.total ?? totalCalculado),
    fecha: new Date().toISOString(),
  }
}

/**
 * Búsqueda de productos en tiempo real para el punto de venta
 */
export async function buscarProductosParaVentaAction(termino: string, almacenId?: string) {
  const profile = await getActiveUserProfile()
  if (!profile) return []

  const clean = escapePostgrestLike(termino.trim())
  if (!clean) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('productos')
    .select(`
      id,
      sku,
      codigo_barras,
      nombre,
      precio_soles,
      stock,
      unidad_medida:unidad_medida_id (codigo)
    `)
    .eq('negocio_id', profile.negocio_id)
    .eq('activo', true)
    .or(`nombre.ilike.%${clean}%,sku.ilike.%${clean}%,codigo_barras.ilike.%${clean}%`)
    .limit(15)

  if (error || !data) return []

  let stockMap: Record<string, number> = {}
  if (almacenId && data.length > 0) {
    const { data: invRows } = await supabase
      .from('inventario')
      .select('producto_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', profile.negocio_id)
      .eq('almacen_id', almacenId)
      .in(
        'producto_id',
        data.map((p) => p.id)
      )

    if (invRows) {
      stockMap = Object.fromEntries(
        invRows.map((r) => [r.producto_id, Number(r.stock_actual) || 0])
      )
    }
  }

  return data.map((p) => {
    const uniRel = Array.isArray(p.unidad_medida) ? p.unidad_medida[0] : p.unidad_medida
    return {
      id: p.id,
      sku: p.sku || 'S/N',
      codigo_barras: p.codigo_barras,
      nombre: p.nombre,
      precio: Number(p.precio_soles) || 0,
      stock: almacenId ? stockMap[p.id] ?? 0 : Number(p.stock) || 0,
      unidad: (uniRel as { codigo?: string } | null)?.codigo || 'UND',
    }
  })
}

export interface ResumenCaja {
  totalEfectivo: number
  totalDigital: number
  totalDevolucionesEfectivo: number
  totalVentas: number
  cantidadVentas: number
  almacenNombre?: string
}

/**
 * Consulta el resumen de cobros del turno actual (zona horaria America/Lima)
 */
export async function obtenerResumenCajaTurnoAction(almacenId?: string): Promise<ResumenCaja> {
  const profile = await getActiveUserProfile()
  if (!profile) {
    return {
      totalEfectivo: 0,
      totalDigital: 0,
      totalDevolucionesEfectivo: 0,
      totalVentas: 0,
      cantidadVentas: 0,
    }
  }

  const supabase = await createClient()
  const hoyInicioIso = getLimaTodayStartIso()
  const targetAlmacenId = almacenId || profile.almacen_id || undefined

  const [{ data: pagos }, { data: devEfectivo }, { data: almData }] = await Promise.all([
    supabase
      .from('pago')
      .select('monto, metodo, created_at, venta:venta_id(id, total, almacen_origen_id, usuario_id, estado)')
      .eq('negocio_id', profile.negocio_id)
      .gte('created_at', hoyInicioIso),
    targetAlmacenId
      ? supabase
          .from('devolucion')
          .select('monto_total')
          .eq('negocio_id', profile.negocio_id)
          .eq('almacen_id', targetAlmacenId)
          .eq('metodo_reembolso', 'EFECTIVO')
          .gte('created_at', hoyInicioIso)
      : supabase
          .from('devolucion')
          .select('monto_total')
          .eq('negocio_id', profile.negocio_id)
          .eq('metodo_reembolso', 'EFECTIVO')
          .gte('created_at', hoyInicioIso),
    targetAlmacenId
      ? supabase
          .from('almacen')
          .select('nombre')
          .eq('id', targetAlmacenId)
          .eq('negocio_id', profile.negocio_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  let brutoEfectivo = 0
  let totalDigital = 0
  const ventasUnicas = new Set<string>()

  for (const p of pagos || []) {
    const ventaRel = Array.isArray(p.venta) ? p.venta[0] : p.venta
    const venta = ventaRel as {
      id?: string
      almacen_origen_id?: string | null
      usuario_id?: string | null
      estado?: string | null
    } | null

    if (!venta?.id || venta.estado === 'ANULADA') continue
    if (targetAlmacenId && venta.almacen_origen_id && venta.almacen_origen_id !== targetAlmacenId) {
      continue
    }

    const monto = Number(p.monto) || 0
    if (p.metodo === 'EFECTIVO') {
      brutoEfectivo += monto
    } else {
      totalDigital += monto
    }
    ventasUnicas.add(venta.id)
  }

  const totalDevolucionesEfectivo = Math.round(
    (devEfectivo || []).reduce((acc, d) => acc + (Number(d.monto_total) || 0), 0) * 100
  ) / 100

  const totalEfectivoNeto = Math.round(Math.max(0, brutoEfectivo - totalDevolucionesEfectivo) * 100) / 100
  const totalDigitalRounded = Math.round(totalDigital * 100) / 100

  return {
    totalEfectivo: totalEfectivoNeto,
    totalDigital: totalDigitalRounded,
    totalDevolucionesEfectivo,
    totalVentas: Math.round((totalEfectivoNeto + totalDigitalRounded) * 100) / 100,
    cantidadVentas: ventasUnicas.size,
    almacenNombre: almData?.nombre || undefined,
  }
}

/**
 * Registra formalmente el Arqueo y Cierre de Turno en la bitácora inmutable de auditoría
 */
export async function registrarArqueoCajaAction(data: {
  monto_esperado: number
  monto_contado: number
  notas?: string
  almacen_id?: string
}) {
  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) return { success: false, error: 'No autorizado para registrar arqueo de caja.' }

  if (!Number.isFinite(data.monto_esperado) || data.monto_esperado < 0 || !Number.isFinite(data.monto_contado) || data.monto_contado < 0) {
    return { success: false, error: 'Los montos de arqueo deben ser números válidos mayores o iguales a 0.' }
  }

  const supabase = await createClient()
  const { profile } = auth

  const diferencia = Math.round((data.monto_contado - data.monto_esperado) * 100) / 100
  let estado = 'CUADRADO'
  if (diferencia < -0.01) estado = 'FALTANTE'
  else if (diferencia > 0.01) estado = 'SOBRANTE'

  const datosAntPayload = {
    monto_esperado_efectivo: data.monto_esperado,
    colaborador: profile.nombre_completo || 'Usuario',
    almacen_id: data.almacen_id || profile.almacen_id || null,
  }

  const datosNuevPayload = {
    monto_contado_fisico: data.monto_contado,
    diferencia,
    estado,
    notas: data.notas?.trim() || 'Cierre de turno diario en punto de venta',
    fecha_cierre: new Date().toISOString(),
  }

  const { error } = await supabase.from('auditoria').insert([
    {
      negocio_id: profile.negocio_id,
      usuario_id: profile.id,
      tabla: 'caja_arqueo',
      accion: 'ARQUEO_CAJA',
      datos_anteriores: datosAntPayload,
      datos_previos: datosAntPayload,
      datos_nuevos: datosNuevPayload,
    },
  ])

  if (error) {
    return { success: false, error: 'Error al registrar el arqueo: ' + error.message }
  }

  revalidatePath('/vendedor')
  revalidatePath('/admin/auditoria')

  return {
    success: true,
    diferencia,
    estado,
    mensaje:
      estado === 'CUADRADO'
        ? 'Arqueo registrado: ¡La caja cuadra perfecto!'
        : estado === 'FALTANTE'
        ? `Arqueo registrado: Faltante de S/ ${Math.abs(diferencia).toFixed(2)} reportado en auditoría.`
        : `Arqueo registrado: Sobrante de S/ ${diferencia.toFixed(2)} reportado en auditoría.`,
  }
}

export type DetalleVentaCompleto = {
  id: string
  serie: string
  correlativo: number
  numero_comprobante: string
  codigo_verificacion?: string | null
  subtotal: number
  impuesto: number
  total: number
  estado: string
  fecha: string
  almacen_id: string
  cliente: {
    nombre: string
    tipo_documento?: string | null
    documento?: string | null
  }
  vendedor: {
    nombre: string
  }
  almacen: {
    nombre: string
  }
  negocio: {
    nombre: string
    ruc: string | null
    direccion: string | null
    telefono?: string | null
    logo_url?: string | null
    politica_reembolso_dias: number
    exigir_empaque_sellado: boolean
    permitir_devolucion_parcial: boolean
    politica_reembolso_texto: string | null
  }
  items: Array<{
    id: string
    producto_id: string
    sku: string
    nombre: string
    cantidad: number
    cantidad_devuelta: number
    precio_unitario: number
    subtotal: number
  }>
  pagos: Array<{
    id: string
    metodo: string
    monto: number
    referencia?: string | null
    fecha: string
  }>
}

export async function obtenerDetalleVentaAction(
  ventaId: string
): Promise<{ success: boolean; error?: string; venta?: DetalleVentaCompleto }> {
  if (!ventaId) {
    return { success: false, error: 'ID de venta inválido.' }
  }

  const profile = await getActiveUserProfile()
  if (!profile) {
    return { success: false, error: 'Sesión no iniciada.' }
  }

  const supabase = await createClient()

  const [{ data: v, error: vErr }, { data: detalles }, { data: pagos }, { data: negocio }] =
    await Promise.all([
      supabase
        .from('venta')
        .select(`
          id,
          almacen_origen_id,
          serie,
          correlativo,
          codigo_verificacion,
          subtotal,
          impuesto,
          total,
          estado,
          fecha_emision,
          created_at,
          cliente:cliente_id (nombre_o_razon_social, tipo_documento, numero_documento),
          usuario:usuario_id (nombre_completo),
          almacen:almacen_origen_id (nombre)
        `)
        .eq('id', ventaId)
        .eq('negocio_id', profile.negocio_id)
        .single(),
      supabase
        .from('detalle_venta')
        .select(`
          id,
          producto_id,
          cantidad,
          cantidad_devuelta,
          precio_unitario,
          subtotal,
          producto:producto_id (nombre, sku)
        `)
        .eq('venta_id', ventaId),
      supabase
        .from('pago')
        .select('id, metodo, monto, referencia, referencia_externa, created_at')
        .eq('venta_id', ventaId)
        .eq('negocio_id', profile.negocio_id),
      supabase
        .from('negocio')
        .select(
          'nombre, ruc, direccion, telefono, logo_url, politica_reembolso_dias, exigir_empaque_sellado, permitir_devolucion_parcial, politica_reembolso_texto'
        )
        .eq('id', profile.negocio_id)
        .maybeSingle(),
    ])

  if (vErr || !v) {
    return { success: false, error: 'No se encontró la venta solicitada.' }
  }

  interface RelVal {
    nombre_o_razon_social?: string
    tipo_documento?: string
    numero_documento?: string
    nombre_completo?: string
    nombre?: string
    sku?: string
  }

  const getRel = (rel: unknown): RelVal | null => {
    if (!rel) return null
    if (Array.isArray(rel)) return (rel[0] as RelVal) || null
    return rel as RelVal
  }

  const clienteRel = getRel(v.cliente)
  const usuarioRel = getRel(v.usuario)
  const almacenRel = getRel(v.almacen)

  const items = (detalles || []).map((d) => {
    const prodRel = getRel(d.producto)
    return {
      id: d.id,
      producto_id: d.producto_id,
      sku: prodRel?.sku || 'S/SKU',
      nombre: prodRel?.nombre || 'Artículo sin nombre',
      cantidad: Number(d.cantidad) || 0,
      cantidad_devuelta: Number(d.cantidad_devuelta) || 0,
      precio_unitario: Number(d.precio_unitario) || 0,
      subtotal: Number(d.subtotal) || 0,
    }
  })

  const pagosFormatted = (pagos || []).map((p) => ({
    id: p.id,
    metodo: p.metodo,
    monto: Number(p.monto) || 0,
    referencia: p.referencia || p.referencia_externa,
    fecha: p.created_at,
  }))

  return {
    success: true,
    venta: {
      id: v.id,
      almacen_id: v.almacen_origen_id,
      serie: v.serie,
      correlativo: v.correlativo,
      numero_comprobante: `${v.serie}-${String(v.correlativo).padStart(8, '0')}`,
      codigo_verificacion: v.codigo_verificacion,
      subtotal: Number(v.subtotal) || 0,
      impuesto: Number(v.impuesto) || 0,
      total: Number(v.total) || 0,
      estado: v.estado,
      fecha: v.fecha_emision || v.created_at,
      cliente: {
        nombre: clienteRel?.nombre_o_razon_social || 'Público General',
        tipo_documento: clienteRel?.tipo_documento || null,
        documento: clienteRel?.numero_documento || null,
      },
      vendedor: {
        nombre: usuarioRel?.nombre_completo || 'Vendedor',
      },
      almacen: {
        nombre: almacenRel?.nombre || 'Sede Principal',
      },
      negocio: {
        nombre: negocio?.nombre || 'Empresa',
        ruc: negocio?.ruc || null,
        direccion: negocio?.direccion || null,
        telefono: negocio?.telefono || null,
        logo_url: negocio?.logo_url || null,
        politica_reembolso_dias: negocio?.politica_reembolso_dias ?? 7,
        exigir_empaque_sellado: negocio?.exigir_empaque_sellado ?? true,
        permitir_devolucion_parcial: negocio?.permitir_devolucion_parcial ?? true,
        politica_reembolso_texto: negocio?.politica_reembolso_texto || null,
      },
      items,
      pagos: pagosFormatted,
    },
  }
}

export interface DevolucionDetalleCompleto {
  id: string
  serie_nc: string
  correlativo_nc: number
  numero_nc: string
  motivo_tipo: string
  motivo_detalle: string
  estado_producto: string
  solicitante_documento: string
  solicitante_nombre: string
  metodo_reembolso: string
  referencia_reembolso: string | null
  monto_total: number
  reingresa_stock: boolean
  created_at: string
  items: Array<{
    id: string
    sku: string
    nombre: string
    cantidad: number
    precio_unitario: number
    subtotal: number
  }>
}

export async function obtenerDevolucionesVentaAction(
  ventaId: string
): Promise<DevolucionDetalleCompleto[]> {
  if (!z.string().uuid().safeParse(ventaId).success) return []
  const profile = await getActiveUserProfile()
  if (!profile) return []

  const supabase = await createClient()
  const { data: devs } = await supabase
    .from('devolucion')
    .select(`
      id,
      serie_nc,
      correlativo_nc,
      motivo_tipo,
      motivo_detalle,
      estado_producto,
      solicitante_documento,
      solicitante_nombre,
      metodo_reembolso,
      referencia_reembolso,
      monto_total,
      reingresa_stock,
      created_at,
      detalle_devolucion (
        id,
        cantidad,
        precio_unitario,
        subtotal,
        producto:producto_id (sku, nombre)
      )
    `)
    .eq('venta_id', ventaId)
    .eq('negocio_id', profile.negocio_id)
    .order('created_at', { ascending: false })

  return (devs || []).map((d) => {
    const dets = Array.isArray(d.detalle_devolucion) ? d.detalle_devolucion : []
    return {
      id: d.id,
      serie_nc: d.serie_nc,
      correlativo_nc: d.correlativo_nc,
      numero_nc: `${d.serie_nc}-${String(d.correlativo_nc).padStart(8, '0')}`,
      motivo_tipo: d.motivo_tipo,
      motivo_detalle: d.motivo_detalle,
      estado_producto: d.estado_producto,
      solicitante_documento: d.solicitante_documento,
      solicitante_nombre: d.solicitante_nombre,
      metodo_reembolso: d.metodo_reembolso,
      referencia_reembolso: d.referencia_reembolso,
      monto_total: Number(d.monto_total) || 0,
      reingresa_stock: Boolean(d.reingresa_stock),
      created_at: d.created_at,
      items: dets.map((det) => {
        const prod = Array.isArray(det.producto) ? det.producto[0] : det.producto
        const prodObj = prod as { sku?: string; nombre?: string } | null
        return {
          id: det.id,
          sku: prodObj?.sku || 'S/SKU',
          nombre: prodObj?.nombre || 'Producto',
          cantidad: Number(det.cantidad) || 0,
          precio_unitario: Number(det.precio_unitario) || 0,
          subtotal: Number(det.subtotal) || 0,
        }
      }),
    }
  })
}

const registrarDevolucionSchema = z.object({
  venta_id: z.string().uuid('Venta inválida'),
  almacen_id: z.string().uuid('Almacén de recepción inválido'),
  motivo_tipo: z.enum(['DESISTIMIENTO', 'CAMBIO', 'DEFECTO_FABRICA', 'ERROR_DESPACHO']),
  motivo_detalle: z.string().trim().min(5, 'Detalla el motivo de la devolución (mínimo 5 caracteres)'),
  estado_producto: z.enum(['SELLADO_APTO', 'ABIERTO_DEFECTUOSO', 'DANADO_SIN_REINGRESO']),
  checklist: z.object({
    comprobante_presente: z.boolean(),
    producto_fisico_recibido: z.boolean(),
    empaque_sellado: z.boolean(),
  }),
  solicitante_documento: z
    .string()
    .trim()
    .min(6, 'Ingresa el DNI, RUC o CE válido del solicitante (mínimo 6 caracteres)'),
  solicitante_nombre: z
    .string()
    .trim()
    .min(3, 'Ingresa el nombre completo del solicitante'),
  codigo_verificacion: z.string().trim().optional().nullable(),
  metodo_reembolso: z.enum(['EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'CULQI', 'OTRO']),
  referencia_reembolso: z.string().trim().optional().nullable(),
  detalles: z
    .array(
      z.object({
        detalle_venta_id: z.string().uuid(),
        cantidad: z.number().positive('La cantidad debe ser mayor a 0'),
      })
    )
    .min(1, 'Selecciona al menos un producto a devolver'),
})

export async function registrarDevolucionAction(
  data: z.infer<typeof registrarDevolucionSchema>
): Promise<{
  success: boolean
  error?: string
  numero_nc?: string
  monto_total?: number
  reingresa_stock?: boolean
  nuevo_estado_venta?: string
}> {
  const validated = registrarDevolucionSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || 'Datos de devolución inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return { success: false, error: 'Solo vendedores o administradores pueden emitir Notas de Crédito.' }
  }

  const supabase = await createClient()
  const { profile } = auth

  const { data: rpcResp, error: rpcErr } = await supabase.rpc('registrar_devolucion', {
    p_negocio_id: profile.negocio_id,
    p_usuario_id: profile.id,
    p_venta_id: validated.data.venta_id,
    p_almacen_id: validated.data.almacen_id,
    p_motivo_tipo: validated.data.motivo_tipo,
    p_motivo_detalle: validated.data.motivo_detalle,
    p_estado_producto: validated.data.estado_producto,
    p_checklist: validated.data.checklist,
    p_solicitante_documento: validated.data.solicitante_documento,
    p_solicitante_nombre: validated.data.solicitante_nombre,
    p_metodo_reembolso: validated.data.metodo_reembolso,
    p_detalles: validated.data.detalles,
    p_autorizado_por_id: profile.rol === 'admin' ? profile.id : undefined,
    p_codigo_verificacion: validated.data.codigo_verificacion || undefined,
    p_referencia_reembolso: validated.data.referencia_reembolso || undefined,
  })

  if (rpcErr || !rpcResp) {
    return {
      success: false,
      error: rpcErr?.message || 'No se pudo procesar la devolución / Nota de Crédito.',
    }
  }

  const payload = rpcResp as {
    numero_nc?: string
    monto_total?: number
    reingresa_stock?: boolean
    nuevo_estado_venta?: string
  }

  invalidateFastCache('ventas', profile.negocio_id)
  invalidateFastCache('inventario-fisico', profile.negocio_id)
  invalidateFastCache('dashboard-data', profile.negocio_id)
  invalidateFastCache('reabastecimiento-rop', profile.negocio_id)
  invalidateFastCache('kardex-sunat', profile.negocio_id)
  invalidateFastCache('movimientos', profile.negocio_id)
  invalidateFastCache('anomalias-operativas', profile.negocio_id)
  revalidatePath('/admin/ventas')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/auditoria')
  revalidatePath('/admin')
  revalidatePath('/vendedor')

  return {
    success: true,
    numero_nc: payload.numero_nc,
    monto_total: Number(payload.monto_total ?? 0),
    reingresa_stock: Boolean(payload.reingresa_stock),
    nuevo_estado_venta: payload.nuevo_estado_venta,
  }
}
