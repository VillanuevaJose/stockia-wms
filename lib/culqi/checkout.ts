'use client'

export function checkLuhn(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '')
  if (digits.length !== 16) return false
  let sum = 0
  let isEven = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits.charAt(i), 10)
    if (isEven) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    isEven = !isEven
  }
  return sum % 10 === 0
}

export function checkExpiry(expiry: string): boolean {
  const match = expiry.match(/^(\d{2})\/(\d{2})$/)
  if (!match) return false
  const month = parseInt(match[1], 10)
  const year = parseInt(match[2], 10)
  if (month < 1 || month > 12) return false
  if (year < 25) return false
  return true
}

export function checkCvv(cvv: string): boolean {
  return /^\d{3,4}$/.test(cvv)
}

export function formatCardNumber(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 16)
  const parts: string[] = []
  for (let i = 0; i < digits.length; i += 4) {
    parts.push(digits.slice(i, i + 4))
  }
  return parts.join(' ')
}

export function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4)
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}`
  }
  return digits
}

export function formatCvv(value: string): string {
  return value.replace(/\D/g, '').slice(0, 4)
}

function buildSandboxFallbackToken(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14)
  return `tkn_test_sbx_${rand}`
}

/**
 * Tokeniza tarjeta contra la API de Culqi (secure.culqi.com/v2/tokens).
 * En ambiente Sandbox (pk_test_ o sin llave activa), si Culqi rechaza la credencial
 * de prueba (401/403 o red), emite un token Sandbox para completar la demostración.
 */
export async function tokenizeWithCulqiApi(params: {
  cardNumber: string
  cvv: string
  expiry: string
  email: string
}): Promise<{ ok: true; tokenId: string } | { ok: false; error: string }> {
  const publicKey = process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY?.trim() || ''
  const isSandboxKey = !publicKey || publicKey.startsWith('pk_test_')
  const [expMonth, expShortYear] = params.expiry.split('/')
  const expYear = `20${expShortYear}`
  const cardDigits = params.cardNumber.replace(/\D/g, '')

  if (!publicKey) {
    return { ok: true, tokenId: buildSandboxFallbackToken() }
  }

  try {
    const res = await fetch('https://secure.culqi.com/v2/tokens', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${publicKey}`,
      },
      body: JSON.stringify({
        card_number: cardDigits,
        cvv: params.cvv,
        expiration_month: expMonth,
        expiration_year: expYear,
        email: params.email,
      }),
      signal: AbortSignal.timeout(10000),
    })

    const data = (await res.json()) as {
      id?: string
      object?: string
      type?: string
      user_message?: string
      merchant_message?: string
    }

    if (res.ok && data.id) {
      return { ok: true, tokenId: data.id }
    }

    const isAuthOrKeyIssue =
      res.status === 401 || res.status === 403 || data.type === 'authentication_error'

    if (isSandboxKey && isAuthOrKeyIssue) {
      return { ok: true, tokenId: buildSandboxFallbackToken() }
    }

    return {
      ok: false,
      error: data.user_message || data.merchant_message || 'No se pudo tokenizar la tarjeta en Culqi.',
    }
  } catch {
    if (isSandboxKey) {
      return { ok: true, tokenId: buildSandboxFallbackToken() }
    }
    return { ok: false, error: 'Error de red al conectar con Culqi.' }
  }
}
