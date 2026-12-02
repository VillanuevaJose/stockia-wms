'use server'

import { z } from 'zod'
import { createAdminClient } from '../../lib/supabase/admin'
import { getSafeSiteUrl, requireRoleProfile } from '../../lib/auth'

export interface ConsultaInvitacionResult {
  success: boolean
  error?: string
  datos?: {
    email: string
    estado: 'pendiente' | 'activo' | 'inactivo'
    invited_at?: string | null
  }
}

// 1. Verificar estado genérico de invitación sin exponer PII ni datos internos de la empresa
export async function consultarInvitacionAction(email: string): Promise<ConsultaInvitacionResult> {
  const cleanEmail = email.trim().toLowerCase()
  const emailCheck = z.string().email().safeParse(cleanEmail)
  if (!emailCheck.success) {
    return { success: false, error: 'Ingresa un correo electrónico válido.' }
  }

  const adminClient = createAdminClient()

  const { data: usuario, error: userErr } = await adminClient
    .from('usuarios')
    .select('id, email, activo')
    .eq('email', cleanEmail)
    .maybeSingle()

  if (userErr || !usuario) {
    return {
      success: false,
      error: 'No se encontró ninguna invitación pendiente para este correo. Verifica que tu administrador te haya invitado.',
    }
  }

  const { data: authUserRes } = await adminClient.auth.admin.getUserById(usuario.id)
  const authUser = authUserRes?.user

  const isPending = Boolean(authUser && !authUser.user_metadata?.password_set && !authUser.last_sign_in_at)

  return {
    success: true,
    datos: {
      email: usuario.email,
      estado: !usuario.activo ? 'inactivo' : isPending ? 'pendiente' : 'activo',
      invited_at: authUser?.invited_at || null,
    },
  }
}

// 2. Reenviar correo oficial solo si la cuenta existe, está activa y sigue pendiente
export async function reenviarInvitacionAction(
  email: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cleanEmail = email.trim().toLowerCase()
  if (!z.string().email().safeParse(cleanEmail).success) {
    return { success: false, error: 'Correo electrónico inválido.' }
  }

  const adminClient = createAdminClient()

  const { data: usuario } = await adminClient
    .from('usuarios')
    .select('id, email, activo')
    .eq('email', cleanEmail)
    .maybeSingle()

  if (!usuario || !usuario.activo) {
    return {
      success: false,
      error: 'No existe una invitación activa y pendiente para este correo.',
    }
  }

  const { data: authUserRes } = await adminClient.auth.admin.getUserById(usuario.id)
  if (authUserRes?.user?.user_metadata?.password_set || authUserRes?.user?.last_sign_in_at) {
    return {
      success: false,
      error: 'Esta cuenta ya fue activada. Inicia sesión con tu contraseña.',
    }
  }

  const siteUrl = await getSafeSiteUrl()

  const { error } = await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
    redirectTo: `${siteUrl}/auth/callback?next=/completar-invitacion`,
  })

  if (error) {
    let friendlyError = error.message
    if (
      error.message.toLowerCase().includes('rate limit') ||
      error.message.toLowerCase().includes('rate_limit')
    ) {
      friendlyError =
        'Límite de envíos por hora alcanzado. Espera unos minutos antes de reintentar o solicita el enlace directo a tu Administrador.'
    }
    return { success: false, error: friendlyError }
  }

  return { success: true, message: 'Invitación reenviada con éxito a ' + cleanEmail }
}

// 3. Generar enlace directo de invitación (ESTRICTAMENTE solo Administrador de la misma empresa)
export async function obtenerEnlaceInvitacionAction(
  email: string
): Promise<{ success: boolean; link?: string; error?: string }> {
  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const cleanEmail = email.trim().toLowerCase()
  if (!z.string().email().safeParse(cleanEmail).success) {
    return { success: false, error: 'Correo electrónico inválido.' }
  }

  const adminClient = createAdminClient()

  // Verificar estrictamente que el colaborador pertenezca al mismo negocio del admin solicitante
  const { data: targetUser } = await adminClient
    .from('usuarios')
    .select('id, activo')
    .eq('email', cleanEmail)
    .eq('negocio_id', auth.profile.negocio_id)
    .maybeSingle()

  if (!targetUser) {
    return { success: false, error: 'El usuario indicado no pertenece a tu empresa.' }
  }

  const siteUrl = await getSafeSiteUrl()

  const { data, error } = await adminClient.auth.admin.generateLink({
    type: 'invite',
    email: cleanEmail,
    options: {
      redirectTo: `${siteUrl}/auth/callback?next=/completar-invitacion`,
    },
  })

  if (error || !data?.properties?.action_link) {
    return { success: false, error: error?.message || 'No se pudo generar el enlace de invitación.' }
  }

  return { success: true, link: data.properties.action_link }
}
