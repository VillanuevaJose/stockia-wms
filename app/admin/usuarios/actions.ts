'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '../../../lib/supabase/admin'
import { invalidateFastCache } from '../../../lib/cache/fast-cache'
import { getSafeSiteUrl, requireRoleProfile } from '../../../lib/auth'

const crearUsuarioSchema = z.object({
  nombre_completo: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres')
    .max(80, 'El nombre no puede exceder 80 caracteres'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'El correo institucional es requerido')
    .email('Ingresa un correo institucional válido'),
  password: z
    .string()
    .optional()
    .refine(
      (val) => {
        if (!val || val.trim().length === 0) return true
        return val.length >= 8 && /[A-Z]/.test(val) && /[a-z]/.test(val) && /[0-9]/.test(val)
      },
      {
        message: 'La contraseña debe tener al menos 8 caracteres, mayúscula, minúscula y número',
      }
    ),
  rol: z.enum(['admin', 'almacenero', 'vendedor'], {
    message: 'El rol debe ser admin, almacenero o vendedor',
  }),
  almacen_id: z.string().uuid().nullable().optional(),
})

const actualizarRolSedeSchema = z.object({
  usuarioId: z.string().uuid('ID de usuario inválido.'),
  nuevoRol: z.enum(['admin', 'almacenero', 'vendedor'], {
    message: 'Rol inválido.',
  }),
  nuevoAlmacenId: z.string().uuid('Sede inválida.').nullable(),
})

export type CrearUsuarioState = {
  success?: boolean
  error?: string
  fieldErrors?: Record<string, string>
  invited?: boolean
}

export async function crearUsuarioAction(
  prevState: CrearUsuarioState | null,
  formData: FormData
): Promise<CrearUsuarioState> {
  const rawAlmacenId = formData.get('almacen_id')
  const rawPassword = formData.get('password') ? String(formData.get('password')).trim() : ''

  const rawData = {
    nombre_completo: formData.get('nombre_completo'),
    email: formData.get('email'),
    password: rawPassword || undefined,
    rol: formData.get('rol'),
    almacen_id: rawAlmacenId && rawAlmacenId !== 'none' ? String(rawAlmacenId) : null,
  }

  const validated = crearUsuarioSchema.safeParse(rawData)
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) {
        fieldErrors[issue.path[0].toString()] = issue.message
      }
    })
    return { success: false, error: 'Corrige los errores del formulario.', fieldErrors }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Acción no autorizada. Solo un Administrador puede crear usuarios.' }
  }

  const adminClient = createAdminClient()

  // Validar que el correo no pertenezca ya a un usuario existente en otra empresa
  const { data: existingProfile } = await adminClient
    .from('usuarios')
    .select('id, negocio_id')
    .eq('email', validated.data.email)
    .maybeSingle()

  if (existingProfile) {
    return {
      success: false,
      error:
        existingProfile.negocio_id === auth.profile.negocio_id
          ? 'Ya existe un colaborador con este correo en tu empresa.'
          : 'Este correo electrónico ya está registrado en otra cuenta.',
    }
  }

  // Validar que la sede pertenezca al negocio del administrador
  if (validated.data.almacen_id) {
    const { data: alm } = await adminClient
      .from('almacen')
      .select('id')
      .eq('id', validated.data.almacen_id)
      .eq('negocio_id', auth.profile.negocio_id)
      .maybeSingle()

    if (!alm) {
      return { success: false, error: 'La sede seleccionada no pertenece a tu empresa.' }
    }
  }

  let newUserId = ''
  const isInvite = !rawPassword

  if (isInvite) {
    const siteUrl = await getSafeSiteUrl()
    const { data: inviteAuth, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
      validated.data.email,
      {
        redirectTo: `${siteUrl}/auth/callback?next=/completar-invitacion`,
        data: {
          nombre_completo: validated.data.nombre_completo,
          rol: validated.data.rol,
          almacen_id: validated.data.almacen_id || null,
          negocio_id: auth.profile.negocio_id,
          password_set: false,
        },
      }
    )

    if (inviteErr || !inviteAuth.user) {
      let friendlyError = inviteErr?.message || 'No se pudo enviar la invitación por correo.'
      if (
        inviteErr?.message?.toLowerCase().includes('rate limit') ||
        inviteErr?.message?.toLowerCase().includes('rate_limit')
      ) {
        friendlyError =
          'Se alcanzó el límite de envío de correos por hora. Puedes crear la cuenta asignando una contraseña temporal inicial.'
      }
      return { success: false, error: friendlyError }
    }
    newUserId = inviteAuth.user.id
  } else {
    const { data: newUserAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
      email: validated.data.email,
      password: rawPassword,
      email_confirm: true,
      user_metadata: {
        nombre_completo: validated.data.nombre_completo,
        rol: validated.data.rol,
        almacen_id: validated.data.almacen_id || null,
        negocio_id: auth.profile.negocio_id,
        password_set: true,
      },
    })

    if (createAuthErr || !newUserAuth.user) {
      return {
        success: false,
        error: createAuthErr?.message || 'No se pudo crear el usuario en autenticación.',
      }
    }
    newUserId = newUserAuth.user.id
  }

  const { error: insertErr } = await adminClient.from('usuarios').insert({
    id: newUserId,
    negocio_id: auth.profile.negocio_id,
    email: validated.data.email,
    nombre_completo: validated.data.nombre_completo,
    rol: validated.data.rol,
    almacen_id: validated.data.almacen_id || null,
    activo: true,
  })

  if (insertErr) {
    await adminClient.auth.admin.deleteUser(newUserId)
    return {
      success: false,
      error: 'Error al registrar el perfil del colaborador: ' + insertErr.message,
    }
  }

  invalidateFastCache('usuarios', auth.profile.negocio_id)
  revalidatePath('/admin/usuarios')
  return { success: true, invited: isInvite }
}

export async function toggleUsuarioActivoAction(usuarioId: string, nuevoEstado: boolean) {
  if (!z.string().uuid().safeParse(usuarioId).success) {
    return { success: false, error: 'ID de usuario inválido.' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Acceso denegado.' }
  }

  if (auth.profile.id === usuarioId) {
    return { success: false, error: 'No puedes desactivar tu propio usuario administrador.' }
  }

  const adminClient = createAdminClient()

  // Verificar que el registro exista y pertenezca al mismo negocio antes de tocar Auth
  const { data: updatedUser, error } = await adminClient
    .from('usuarios')
    .update({ activo: nuevoEstado, updated_at: new Date().toISOString() })
    .eq('id', usuarioId)
    .eq('negocio_id', auth.profile.negocio_id)
    .select('id')
    .maybeSingle()

  if (error) {
    return { success: false, error: error.message }
  }
  if (!updatedUser) {
    return { success: false, error: 'Colaborador no encontrado dentro de tu empresa.' }
  }

  try {
    await adminClient.auth.admin.updateUserById(usuarioId, {
      ban_duration: nuevoEstado ? 'none' : '876000h',
    })
  } catch (banErr) {
    console.warn('[AUTH BAN SYNC NOTICE]', banErr)
  }

  invalidateFastCache('usuarios', auth.profile.negocio_id)
  revalidatePath('/admin/usuarios')
  return { success: true }
}

export async function actualizarRolYSedeUsuarioAction(
  usuarioId: string,
  nuevoRol: 'admin' | 'almacenero' | 'vendedor',
  nuevoAlmacenId: string | null
): Promise<{ success: boolean; error?: string }> {
  const parsed = actualizarRolSedeSchema.safeParse({
    usuarioId,
    nuevoRol,
    nuevoAlmacenId: nuevoAlmacenId || null,
  })
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Datos inválidos.' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Acceso denegado. Solo un administrador puede modificar roles y sedes.' }
  }

  if (auth.profile.id === parsed.data.usuarioId && parsed.data.nuevoRol !== 'admin') {
    return { success: false, error: 'No puedes revocar tu propio rol de administrador.' }
  }

  const adminClient = createAdminClient()

  if (parsed.data.nuevoAlmacenId) {
    const { data: alm } = await adminClient
      .from('almacen')
      .select('id')
      .eq('id', parsed.data.nuevoAlmacenId)
      .eq('negocio_id', auth.profile.negocio_id)
      .maybeSingle()

    if (!alm) {
      return { success: false, error: 'La sede seleccionada no pertenece a tu empresa.' }
    }
  }

  const { data: targetUpdated, error: updateErr } = await adminClient
    .from('usuarios')
    .update({
      rol: parsed.data.nuevoRol,
      almacen_id: parsed.data.nuevoAlmacenId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.usuarioId)
    .eq('negocio_id', auth.profile.negocio_id)
    .select('id')
    .maybeSingle()

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }
  if (!targetUpdated) {
    return { success: false, error: 'El usuario indicado no pertenece a tu empresa.' }
  }

  // Preservar user_metadata existente (password_set, nombre_completo, negocio_id) al sincronizar rol/sede
  const { data: existingAuth } = await adminClient.auth.admin.getUserById(parsed.data.usuarioId)
  const prevMeta = existingAuth?.user?.user_metadata || {}

  await adminClient.auth.admin.updateUserById(parsed.data.usuarioId, {
    user_metadata: {
      ...prevMeta,
      rol: parsed.data.nuevoRol,
      almacen_id: parsed.data.nuevoAlmacenId,
    },
  })

  invalidateFastCache('usuarios', auth.profile.negocio_id)
  revalidatePath('/admin/usuarios')
  return { success: true }
}

export async function cancelarInvitacionUsuarioAction(
  usuarioId: string
): Promise<{ success: boolean; error?: string }> {
  const idParsed = z.string().uuid('ID de usuario inválido.').safeParse(usuarioId)
  if (!idParsed.success) {
    return { success: false, error: 'ID de usuario inválido.' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return {
      success: false,
      error: auth.error || 'Acceso denegado. Solo un administrador puede cancelar invitaciones.',
    }
  }

  if (idParsed.data === auth.profile.id) {
    return { success: false, error: 'No puedes cancelar ni eliminar tu propio usuario.' }
  }

  const adminClient = createAdminClient()

  // Verificar que el usuario pertenezca al mismo negocio y no sea administrador
  const { data: targetUser, error: targetError } = await adminClient
    .from('usuarios')
    .select('id, rol, negocio_id')
    .eq('id', idParsed.data)
    .eq('negocio_id', auth.profile.negocio_id)
    .maybeSingle()

  if (targetError || !targetUser) {
    return { success: false, error: 'Colaborador no encontrado en tu empresa.' }
  }

  if (targetUser.rol === 'admin') {
    return { success: false, error: 'No se puede eliminar la cuenta de un administrador.' }
  }

  // Solo permitir cancelación si la invitación sigue pendiente y nunca inició sesión
  const { data: authData, error: authFetchError } = await adminClient.auth.admin.getUserById(
    idParsed.data
  )

  if (authFetchError) {
    return {
      success: false,
      error: 'No se pudo verificar el estado de activación de la cuenta.',
    }
  }

  const authUser = authData?.user
  if (authUser) {
    const yaActivo =
      Boolean(authUser.user_metadata?.password_set) || Boolean(authUser.last_sign_in_at)
    if (yaActivo) {
      return {
        success: false,
        error:
          'Este colaborador ya activó o inició sesión en su cuenta. Por trazabilidad solo puedes desactivarlo.',
      }
    }
  }

  // Bloquear si existe cualquier actividad operativa registrada bajo este usuario
  const [ventasRes, comprasRes, movsRes, trasladosRes, auditoriaRes] = await Promise.all([
    adminClient.from('venta').select('id', { count: 'exact', head: true }).eq('usuario_id', idParsed.data),
    adminClient.from('compra').select('id', { count: 'exact', head: true }).eq('usuario_id', idParsed.data),
    adminClient
      .from('movimiento_inventario')
      .select('id', { count: 'exact', head: true })
      .eq('usuario_id', idParsed.data),
    adminClient
      .from('solicitud_traslado')
      .select('id', { count: 'exact', head: true })
      .or(`usuario_emisor_id.eq.${idParsed.data},usuario_receptor_id.eq.${idParsed.data}`),
    adminClient
      .from('auditoria')
      .select('id', { count: 'exact', head: true })
      .eq('usuario_id', idParsed.data),
  ])

  const checkErrors = [
    ventasRes.error,
    comprasRes.error,
    movsRes.error,
    trasladosRes.error,
    auditoriaRes.error,
  ].filter(Boolean)

  if (checkErrors.length > 0) {
    return {
      success: false,
      error: 'No se pudo verificar el historial operativo antes de cancelar la invitación.',
    }
  }

  const totalActividad =
    (ventasRes.count || 0) +
    (comprasRes.count || 0) +
    (movsRes.count || 0) +
    (trasladosRes.count || 0) +
    (auditoriaRes.count || 0)

  if (totalActividad > 0) {
    return {
      success: false,
      error:
        'Este usuario tiene actividad registrada en el sistema. Por auditoría solo puedes desactivarlo.',
    }
  }

  if (authUser) {
    const { error: deleteAuthError } = await adminClient.auth.admin.deleteUser(idParsed.data)
    if (deleteAuthError) {
      return {
        success: false,
        error: deleteAuthError.message || 'No se pudo eliminar la invitación en Auth.',
      }
    }
  }

  // Garantiza limpieza del perfil si no existía el usuario en Auth (idempotente tras CASCADE)
  const { error: deleteProfileError } = await adminClient
    .from('usuarios')
    .delete()
    .eq('id', idParsed.data)
    .eq('negocio_id', auth.profile.negocio_id)
    .neq('rol', 'admin')

  if (deleteProfileError) {
    return {
      success: false,
      error: deleteProfileError.message || 'No se pudo eliminar el perfil pendiente.',
    }
  }

  invalidateFastCache('usuarios', auth.profile.negocio_id)
  revalidatePath('/admin/usuarios')
  return { success: true }
}
