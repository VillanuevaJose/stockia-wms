'use server'

import { createHash, randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { requireRoleProfile } from '../auth'

export interface ApiKeyRow {
  id: string
  nombre: string
  key_prefix: string
  activo: boolean
  created_at: string
  ultimo_uso_at: string | null
  revoked_at: string | null
}

export async function listarApiKeysAction(): Promise<ApiKeyRow[]> {
  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) return []

  const supabase = await createClient()
  const { data } = await supabase
    .from('api_key')
    .select('id, nombre, key_prefix, activo, created_at, ultimo_uso_at, revoked_at')
    .eq('negocio_id', auth.profile.negocio_id)
    .order('created_at', { ascending: false })

  return (data || []) as ApiKeyRow[]
}

export async function crearApiKeyAction(nombreRaw: string): Promise<{
  success: boolean
  error?: string
  rawKey?: string
  keyRow?: ApiKeyRow
}> {
  const nombre = (nombreRaw || '').trim()
  if (nombre.length < 3 || nombre.length > 60) {
    return { success: false, error: 'Ingresa un nombre descriptivo (entre 3 y 60 caracteres).' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Solo los administradores pueden generar claves B2B.' }
  }

  const rawKey = `stk_live_${randomBytes(24).toString('hex')}`
  const keyHash = createHash('sha256').update(rawKey).digest('hex')
  const keyPrefix = `${rawKey.slice(0, 15)}...`

  const supabase = await createClient()
  const { data: inserted, error } = await supabase
    .from('api_key')
    .insert({
      negocio_id: auth.profile.negocio_id,
      creado_por: auth.profile.id,
      nombre,
      key_prefix: keyPrefix,
      key_hash: keyHash,
      activo: true,
    })
    .select('id, nombre, key_prefix, activo, created_at, ultimo_uso_at, revoked_at')
    .single()

  if (error || !inserted) {
    return { success: false, error: 'No se pudo crear la API Key: ' + (error?.message || '') }
  }

  revalidatePath('/admin/configuracion')
  return {
    success: true,
    rawKey,
    keyRow: inserted as ApiKeyRow,
  }
}

export async function revocarApiKeyAction(keyId: string): Promise<{ success: boolean; error?: string }> {
  if (!z.string().uuid().safeParse(keyId).success) {
    return { success: false, error: 'Identificador de clave inválido.' }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Solo los administradores pueden revocar claves B2B.' }
  }

  const supabase = await createClient()
  const nowIso = new Date().toISOString()
  const { error } = await supabase
    .from('api_key')
    .update({ activo: false, revoked_at: nowIso })
    .eq('id', keyId)
    .eq('negocio_id', auth.profile.negocio_id)

  if (error) {
    return { success: false, error: 'Error al revocar la API Key: ' + error.message }
  }

  revalidatePath('/admin/configuracion')
  return { success: true }
}
