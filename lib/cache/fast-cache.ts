import { createClient } from '../supabase/server'

// Cache en memoria aislado por Tenant con tope de capacidad para prevenir crecimiento sin cota
const MAX_CACHE_ENTRIES = 500
const memoryCache = new Map<string, { data: unknown; expiry: number }>()

function pruneCacheIfNeeded(now: number) {
  if (memoryCache.size < MAX_CACHE_ENTRIES) return
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.expiry <= now) {
      memoryCache.delete(key)
    }
  }
  while (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value
    if (!oldestKey) break
    memoryCache.delete(oldestKey)
  }
}

async function resolveAuthenticatedTenantId(): Promise<string> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return 'public'

    // Siempre leer negocio_id desde public.usuarios (nunca desde user_metadata editable)
    const { data: perfil } = await supabase
      .from('usuarios')
      .select('negocio_id, activo')
      .eq('id', user.id)
      .maybeSingle()

    if (perfil?.activo && perfil.negocio_id) {
      return perfil.negocio_id
    }
    return `user-${user.id}`
  } catch {
    return 'public'
  }
}

export async function withFastCache<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
  explicitTenantId?: string
): Promise<T> {
  const tenantId = explicitTenantId || (await resolveAuthenticatedTenantId())
  const scopedKey = `${tenantId}:${key}`
  const now = Date.now()
  const cached = memoryCache.get(scopedKey)

  if (cached && cached.expiry > now) {
    return cached.data as T
  }

  const freshData = await fetcher()
  pruneCacheIfNeeded(now)
  memoryCache.set(scopedKey, {
    data: freshData,
    expiry: now + ttlSeconds * 1000,
  })

  return freshData
}

export function invalidateFastCache(prefix?: string, tenantId?: string) {
  if (!prefix && !tenantId) {
    memoryCache.clear()
    return
  }

  for (const fullKey of memoryCache.keys()) {
    const sepIdx = fullKey.indexOf(':')
    const keyTenant = sepIdx >= 0 ? fullKey.slice(0, sepIdx) : ''
    const keySuffix = sepIdx >= 0 ? fullKey.slice(sepIdx + 1) : fullKey

    if (tenantId && keyTenant !== tenantId) continue
    if (!prefix || keySuffix.startsWith(prefix)) {
      memoryCache.delete(fullKey)
    }
  }
}
