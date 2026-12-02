import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export interface ApiKeyValidationResult {
  valid: boolean
  negocio_id?: string
  api_key_id?: string
  nombre_clave?: string
  error?: string
}

export async function validateApiKey(request: NextRequest): Promise<ApiKeyValidationResult> {
  const authHeader = request.headers.get('authorization')
  const xApiKey = request.headers.get('x-api-key')

  const rawKey = xApiKey || (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null)

  if (!rawKey || rawKey.length < 16) {
    return {
      valid: false,
      error: 'Cabecera de autenticación faltante o inválida. Envíe "x-api-key" o "Authorization: Bearer <key>".',
    }
  }

  const keyHash = createHash('sha256').update(rawKey).digest('hex')
  const adminClient = createAdminClient()

  const { data: keyRow } = await adminClient
    .from('api_key')
    .select('id, negocio_id, nombre, activo, revoked_at, negocio:negocio_id(activo)')
    .eq('key_hash', keyHash)
    .eq('activo', true)
    .is('revoked_at', null)
    .maybeSingle()

  if (!keyRow || !keyRow.negocio_id) {
    return {
      valid: false,
      error: 'API Key inválida, inactiva o revocada.',
    }
  }

  const negocioRel = Array.isArray(keyRow.negocio) ? keyRow.negocio[0] : keyRow.negocio
  if ((negocioRel as { activo?: boolean } | null)?.activo === false) {
    return {
      valid: false,
      error: 'La empresa asociada a esta API Key se encuentra inactiva.',
    }
  }

  // Registrar último uso sin bloquear la respuesta
  void adminClient
    .from('api_key')
    .update({ ultimo_uso_at: new Date().toISOString() })
    .eq('id', keyRow.id)

  return {
    valid: true,
    negocio_id: keyRow.negocio_id,
    api_key_id: keyRow.id,
    nombre_clave: keyRow.nombre,
  }
}
