import { headers } from 'next/headers'
import { createClient } from './supabase/server'
import type { RolUsuario } from '../types/database'

export interface AuthenticatedProfile {
  id: string
  negocio_id: string
  rol: RolUsuario
  almacen_id: string | null
  nombre_completo: string
  email: string
  activo: boolean
}

/**
 * Obtiene y valida la sesión y el perfil activo desde `public.usuarios` (nunca desde `user_metadata`).
 */
export async function getActiveUserProfile(): Promise<AuthenticatedProfile | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return null

  const { data: perfil } = await supabase
    .from('usuarios')
    .select('id, negocio_id, rol, almacen_id, nombre_completo, email, activo')
    .eq('id', user.id)
    .maybeSingle()

  if (!perfil || !perfil.activo || !perfil.negocio_id) {
    return null
  }

  return {
    id: perfil.id,
    negocio_id: perfil.negocio_id,
    rol: perfil.rol,
    almacen_id: perfil.almacen_id ?? null,
    nombre_completo: perfil.nombre_completo || user.email?.split('@')[0] || 'Usuario',
    email: perfil.email || user.email || '',
    activo: perfil.activo,
  }
}

export async function requireRoleProfile(
  allowedRoles: RolUsuario[]
): Promise<{ ok: true; profile: AuthenticatedProfile } | { ok: false; error: string }> {
  const profile = await getActiveUserProfile()
  if (!profile) {
    return { ok: false, error: 'Sesión inválida o cuenta desactivada.' }
  }
  if (!allowedRoles.includes(profile.rol)) {
    return { ok: false, error: 'No tienes permisos para realizar esta operación.' }
  }
  return { ok: true, profile }
}

/**
 * Construye URL base segura evitando Host Header Injection.
 */
export async function getSafeSiteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (configured) {
    try {
      const u = new URL(configured)
      if (u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost')) {
        return u.origin
      }
    } catch {
      // Ignorar URL mal formada y caer a validación de cabecera
    }
  }

  const headersList = await headers()
  const rawHost = headersList.get('x-forwarded-host') || headersList.get('host') || ''
  const host = rawHost.split(',')[0].trim()
  const validHostPattern = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/

  if (host && validHostPattern.test(host)) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1')
    const proto = isLocal ? 'http' : 'https'
    return `${proto}://${host}`
  }

  return 'http://localhost:3000'
}
