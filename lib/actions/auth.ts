'use server'

import { redirect } from 'next/navigation'
import { createClient } from '../supabase/server'
import { createAdminClient } from '../supabase/admin'
import { loginSchema, registroSchema } from '../validations/auth'
import { invalidateFastCache } from '../cache/fast-cache'
import { getCulqiSecretKey, REGISTRO_PLAN_CENTS, verifyCulqiCharge } from '../culqi/server'

export type AuthState = {
  success?: boolean
  error?: string
  fieldErrors?: Record<string, string>
  message?: string
  requiresEmailConfirmation?: boolean
}

export async function iniciarSesionAction(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const rawData = {
    email: formData.get('email'),
    password: formData.get('password'),
  }

  const validated = loginSchema.safeParse(rawData)

  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) {
        fieldErrors[issue.path[0].toString()] = issue.message
      }
    })
    return {
      success: false,
      error: 'Por favor corrige los errores en el formulario.',
      fieldErrors,
    }
  }

  const supabase = await createClient()

  const { error } = await supabase.auth.signInWithPassword({
    email: validated.data.email,
    password: validated.data.password,
  })

  if (error) {
    return {
      success: false,
      error: 'Credenciales inválidas. Verifica tu correo y contraseña.',
    }
  }

  const { data: userAuth } = await supabase.auth.getUser()
  let targetPath = '/admin'
  if (userAuth?.user?.id) {
    const { data: perfil } = await supabase
      .from('usuarios')
      .select('rol, activo')
      .eq('id', userAuth.user.id)
      .maybeSingle()

    if (perfil && perfil.activo === false) {
      await supabase.auth.signOut()
      return {
        success: false,
        error: 'Tu cuenta ha sido desactivada por el administrador de tu empresa.',
      }
    }

    if (perfil?.rol === 'vendedor') targetPath = '/vendedor'
    else targetPath = '/admin'
  }

  redirect(targetPath)
}

export async function registrarUsuarioAction(
  prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const rawData = {
    nombre_completo: formData.get('nombre_completo'),
    nombre_negocio: formData.get('nombre_negocio'),
    ruc: formData.get('ruc') ? String(formData.get('ruc')).trim() : undefined,
    email: formData.get('email'),
    password: formData.get('password'),
    confirmarPassword: formData.get('confirmarPassword'),
    culqi_charge_id: formData.get('culqi_charge_id') ? String(formData.get('culqi_charge_id')).trim() : undefined,
  }

  const validated = registroSchema.safeParse(rawData)

  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) {
        fieldErrors[issue.path[0].toString()] = issue.message
      }
    })
    return {
      success: false,
      error: 'Revisa los campos del formulario.',
      fieldErrors,
    }
  }

  const culqiChargeId = validated.data.culqi_charge_id || null
  if (culqiChargeId && !culqiChargeId.startsWith('chr_')) {
    return {
      success: false,
      error: 'Identificador de cargo de prueba inválido.',
    }
  }

  if (culqiChargeId && getCulqiSecretKey()) {
    const check = await verifyCulqiCharge({
      chargeId: culqiChargeId,
      expectedAmountCents: REGISTRO_PLAN_CENTS,
    })
    if (!check.ok) {
      return {
        success: false,
        error: check.error || 'No se pudo validar el cargo en Culqi Sandbox.',
      }
    }
  }

  const supabase = await createClient()

  const { data, error } = await supabase.auth.signUp({
    email: validated.data.email,
    password: validated.data.password,
    options: {
      data: {
        nombre_completo: validated.data.nombre_completo,
        nombre_negocio: validated.data.nombre_negocio,
        ruc: validated.data.ruc || null,
        rol: 'admin',
        culqi_charge_id: culqiChargeId,
        password_set: true,
      },
    },
  })

  if (error) {
    const msg = error.message.toLowerCase()
    if (msg.includes('already registered') || msg.includes('already in use')) {
      return {
        success: false,
        error: 'Este correo electrónico ya está registrado. Intenta iniciar sesión.',
      }
    }
    return {
      success: false,
      error: 'No se pudo completar el registro: ' + error.message,
    }
  }

  if (data.user?.identities && data.user.identities.length === 0) {
    return {
      success: false,
      error: 'Este correo ya se encuentra registrado. Intenta iniciar sesión.',
    }
  }

  if (data.user?.id) {
    const adminClient = createAdminClient()
    try {
      const { data: rpcRes, error: rpcErr } = await adminClient.rpc('registrar_negocio_y_admin', {
        p_nombre_negocio: validated.data.nombre_negocio,
        p_ruc: validated.data.ruc || undefined,
        p_nombre_completo: validated.data.nombre_completo,
        p_user_id: data.user.id,
      })

      if (rpcErr) {
        await adminClient.auth.admin.deleteUser(data.user.id)
        return {
          success: false,
          error: 'Error al registrar la empresa: ' + rpcErr.message,
        }
      }

      const negocioId = (rpcRes as { negocio_id?: string } | null)?.negocio_id || null

      await adminClient.auth.admin.updateUserById(data.user.id, {
        email_confirm: true,
        user_metadata: {
          nombre_completo: validated.data.nombre_completo,
          rol: 'admin',
          nombre_negocio: validated.data.nombre_negocio,
          ruc: validated.data.ruc || null,
          negocio_id: negocioId,
          culqi_charge_id: culqiChargeId,
          password_set: true,
        },
      })

      if (negocioId) {
        invalidateFastCache('usuarios', negocioId)
      }
    } catch {
      await adminClient.auth.admin.deleteUser(data.user.id).catch(() => undefined)
      return {
        success: false,
        error: 'Error interno en la configuración inicial de la empresa.',
      }
    }
  }

  if (!data.session) {
    const { error: signInErr } = await supabase.auth.signInWithPassword({
      email: validated.data.email,
      password: validated.data.password,
    })

    if (signInErr) {
      return {
        success: true,
        requiresEmailConfirmation: true,
        message:
          '¡Registro exitoso! Tu empresa ha sido creada y tu usuario configurado como Administrador General. Inicia sesión para acceder a tu panel.',
      }
    }
  }

  redirect('/admin')
}

export async function cerrarSesionAction(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
