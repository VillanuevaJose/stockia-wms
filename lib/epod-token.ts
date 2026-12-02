import { createHmac, timingSafeEqual } from 'node:crypto'

function getEpodSecret(): string {
  const secret = process.env.EPOD_SIGNING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) {
    throw new Error('Configuración de firma e-POD ausente en el servidor.')
  }
  return secret
}

export function signDeliveryToken(solicitudId: string): string {
  return createHmac('sha256', getEpodSecret())
    .update(`epod:${solicitudId}`)
    .digest('hex')
    .slice(0, 32)
}

export function verifyDeliveryToken(solicitudId: string, token: string): boolean {
  if (!solicitudId || !token) return false
  try {
    const expected = signDeliveryToken(solicitudId)
    const bufA = Buffer.from(expected, 'utf8')
    const bufB = Buffer.from(token, 'utf8')
    if (bufA.length !== bufB.length) return false
    return timingSafeEqual(bufA, bufB)
  } catch {
    return false
  }
}
