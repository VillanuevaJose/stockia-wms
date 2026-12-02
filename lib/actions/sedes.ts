'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { invalidateFastCache } from '../cache/fast-cache'
import { requireRoleProfile } from '../auth'

const crearSolicitudSchema = z.object({
  sede_origen_id: z.string().uuid('Selecciona la sede emisora válida'),
  sede_destino_id: z.string().uuid('Selecciona la sede receptora válida'),
  producto_id: z.string().uuid().optional().nullable(),
  cantidad: z.coerce.number().positive('La cantidad debe ser mayor a 0').default(1),
  prioridad: z.enum(['BAJA', 'MEDIA', 'ALTA', 'URGENTE']).default('MEDIA'),
  mensaje: z.string().trim().min(5, 'La comunicación debe contener al menos 5 caracteres'),
})

export type SolicitudResult = {
  success: boolean
  error?: string
  solicitud_id?: string
}

function invalidarCachesTraslado(negocioId: string) {
  invalidateFastCache('reabastecimiento-rop', negocioId)
  invalidateFastCache('inventario-fisico', negocioId)
  invalidateFastCache('dashboard-data', negocioId)
  invalidateFastCache('kardex-sunat', negocioId)
  invalidateFastCache('movimientos', negocioId)
  revalidatePath('/admin/almacenes')
  revalidatePath('/admin/compras')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/productos')
  revalidatePath('/admin')
}

export async function crearSolicitudSedesAction(
  data: z.infer<typeof crearSolicitudSchema>
): Promise<SolicitudResult> {
  const validated = crearSolicitudSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || 'Datos de comunicación inválidos.' }
  }

  if (validated.data.sede_origen_id === validated.data.sede_destino_id) {
    return { success: false, error: 'La sede emisora y la sede de destino deben ser diferentes.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'No autorizado para emitir solicitudes entre sedes.' }
  }

  const supabase = await createClient()
  const { profile } = auth

  if (profile.rol === 'almacenero' && profile.almacen_id && validated.data.sede_origen_id !== profile.almacen_id) {
    return { success: false, error: 'Como encargado de sede solo puedes emitir requerimientos desde tu sede asignada.' }
  }

  const [{ data: sedesOk }, prodCheck] = await Promise.all([
    supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .in('id', [validated.data.sede_origen_id, validated.data.sede_destino_id]),
    validated.data.producto_id
      ? supabase
          .from('productos')
          .select('id')
          .eq('id', validated.data.producto_id)
          .eq('negocio_id', profile.negocio_id)
          .eq('activo', true)
          .maybeSingle()
      : Promise.resolve({ data: { id: 'skip' } }),
  ])

  if (!sedesOk || sedesOk.length < 2) {
    return { success: false, error: 'Las sedes origen o destino no pertenecen a tu empresa.' }
  }

  if (validated.data.producto_id && !prodCheck.data) {
    return { success: false, error: 'El producto seleccionado no existe o está inactivo.' }
  }

  const { data: newRow, error } = await supabase
    .from('solicitud_traslado')
    .insert({
      negocio_id: profile.negocio_id,
      sede_origen_id: validated.data.sede_origen_id,
      sede_destino_id: validated.data.sede_destino_id,
      producto_id: validated.data.producto_id || null,
      cantidad: validated.data.cantidad,
      prioridad: validated.data.prioridad,
      mensaje: validated.data.mensaje,
      usuario_emisor_id: profile.id,
      estado: 'PENDIENTE',
    })
    .select('id')
    .single()

  if (error || !newRow) {
    return { success: false, error: 'Error al enviar la comunicación entre sedes: ' + (error?.message || '') }
  }

  invalidarCachesTraslado(profile.negocio_id)
  return { success: true, solicitud_id: newRow.id }
}

const responderSolicitudSchema = z.object({
  solicitud_id: z.string().uuid(),
  nuevo_estado: z.enum(['EN_TRANSITO', 'RECIBIDO', 'RECHAZADO']),
  respuesta: z.string().trim().min(3, 'Ingresa una respuesta u observación (mínimo 3 caracteres)'),
})

export async function responderSolicitudSedesAction(
  data: z.infer<typeof responderSolicitudSchema>
): Promise<SolicitudResult> {
  const validated = responderSolicitudSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || 'Datos de respuesta inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'No autorizado para responder solicitudes de traslado.' }
  }

  const supabase = await createClient()
  const { profile } = auth

  const { data: sol, error: fetchErr } = await supabase
    .from('solicitud_traslado')
    .select('id, negocio_id, sede_origen_id, sede_destino_id, producto_id, cantidad, estado')
    .eq('id', validated.data.solicitud_id)
    .eq('negocio_id', profile.negocio_id)
    .single()

  if (fetchErr || !sol) {
    return { success: false, error: 'La solicitud de traslado no existe en tu empresa.' }
  }

  const nextEstado = validated.data.nuevo_estado

  // Reglas estrictas de transición de estado y segregación por sede
  if (nextEstado === 'EN_TRANSITO') {
    if (sol.estado !== 'PENDIENTE') {
      return { success: false, error: 'Solo se pueden despachar requerimientos en estado PENDIENTE.' }
    }
    if (profile.rol === 'almacenero' && profile.almacen_id && sol.sede_destino_id !== profile.almacen_id) {
      return { success: false, error: 'Solo la sede proveedora o un administrador puede despachar este pedido.' }
    }
  } else if (nextEstado === 'RECHAZADO') {
    if (sol.estado !== 'PENDIENTE') {
      return { success: false, error: 'Solo se pueden rechazar requerimientos en estado PENDIENTE.' }
    }
    if (profile.rol === 'almacenero' && profile.almacen_id && sol.sede_destino_id !== profile.almacen_id) {
      return { success: false, error: 'Solo la sede proveedora o un administrador puede rechazar este pedido.' }
    }
  } else if (nextEstado === 'RECIBIDO') {
    if (sol.estado !== 'EN_TRANSITO') {
      return { success: false, error: 'Solo se puede confirmar recepción de mercadería que esté EN TRÁNSITO.' }
    }
    if (profile.rol === 'almacenero' && profile.almacen_id && sol.sede_origen_id !== profile.almacen_id) {
      return { success: false, error: 'Solo la sede solicitante receptora o un administrador puede confirmar la llegada.' }
    }
  }

  // Reclamación optimista atómica antes de afectar stock para evitar doble despacho/recepción concurrente
  const nowIso = new Date().toISOString()
  const { data: claimed, error: claimErr } = await supabase
    .from('solicitud_traslado')
    .update({
      estado: nextEstado,
      respuesta: validated.data.respuesta,
      usuario_receptor_id: profile.id,
      fecha_respuesta: nowIso,
      updated_at: nowIso,
    })
    .eq('id', sol.id)
    .eq('negocio_id', profile.negocio_id)
    .eq('estado', sol.estado)
    .select('id')
    .maybeSingle()

  if (claimErr || !claimed) {
    return {
      success: false,
      error: 'Esta solicitud ya fue procesada o modificada por otro operador.',
    }
  }

  // Afectación transaccional de stock en Kardex si aplica producto físico
  if (sol.producto_id && Number(sol.cantidad) > 0 && (nextEstado === 'EN_TRANSITO' || nextEstado === 'RECIBIDO')) {
    const esSalidaDespacho = nextEstado === 'EN_TRANSITO'
    const { error: rpcErr } = await supabase.rpc('registrar_movimiento', {
      p_negocio_id: sol.negocio_id,
      p_usuario_id: profile.id,
      p_tipo: esSalidaDespacho ? 'SALIDA' : 'ENTRADA',
      p_motivo: esSalidaDespacho
        ? `Despacho en tránsito inter-sedes (Guía #${sol.id.slice(0, 8).toUpperCase()})`
        : `Recepción conforme de traslado inter-sedes (Guía #${sol.id.slice(0, 8).toUpperCase()})`,
      p_almacen_origen_id: esSalidaDespacho ? sol.sede_destino_id : undefined,
      p_almacen_destino_id: esSalidaDespacho ? undefined : sol.sede_origen_id,
      p_detalles: [
        {
          producto_id: sol.producto_id,
          cantidad: Number(sol.cantidad),
          costo_unitario: 0,
        },
      ],
      p_referencia_tipo: 'SOLICITUD_TRASLADO',
      p_referencia_id: sol.id,
    })

    if (rpcErr) {
      // Revertir transición optimista para mantener consistencia
      await supabase
        .from('solicitud_traslado')
        .update({ estado: sol.estado, updated_at: new Date().toISOString() })
        .eq('id', sol.id)
        .eq('negocio_id', profile.negocio_id)

      return {
        success: false,
        error: `No se pudo registrar el movimiento de stock: ${rpcErr.message}`,
      }
    }
  }

  invalidarCachesTraslado(profile.negocio_id)
  return { success: true }
}

export async function anularSolicitudSedesAction(solicitudId: string): Promise<SolicitudResult> {
  if (!z.string().uuid().safeParse(solicitudId).success) {
    return { success: false, error: 'Identificador de solicitud inválido.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) return { success: false, error: 'No autorizado para anular solicitudes.' }

  const supabase = await createClient()
  const { profile } = auth

  const { data: sol, error: fetchErr } = await supabase
    .from('solicitud_traslado')
    .select('id, estado, usuario_emisor_id, sede_origen_id')
    .eq('id', solicitudId)
    .eq('negocio_id', profile.negocio_id)
    .single()

  if (fetchErr || !sol) {
    return { success: false, error: 'La solicitud no existe o ya fue eliminada.' }
  }

  if (sol.estado !== 'PENDIENTE') {
    return {
      success: false,
      error: 'No se puede anular un requerimiento que ya ha sido despachado en camión o completado.',
    }
  }

  if (
    profile.rol === 'almacenero' &&
    sol.usuario_emisor_id !== profile.id &&
    (!profile.almacen_id || sol.sede_origen_id !== profile.almacen_id)
  ) {
    return { success: false, error: 'Solo la sede emisora o un administrador puede anular esta solicitud.' }
  }

  const { data: deleted, error: delErr } = await supabase
    .from('solicitud_traslado')
    .delete()
    .eq('id', solicitudId)
    .eq('negocio_id', profile.negocio_id)
    .eq('estado', 'PENDIENTE')
    .select('id')

  if (delErr || !deleted || deleted.length === 0) {
    return { success: false, error: 'No se pudo anular la solicitud: ' + (delErr?.message || 'estado modificado') }
  }

  invalidarCachesTraslado(profile.negocio_id)
  return { success: true }
}
