const CULQI_API_BASE = 'https://api.culqi.com/v2'

export const REGISTRO_PLAN_CENTS = 14900

export interface CulqiChargeResult {
  ok: boolean
  chargeId?: string
  amount?: number
  currencyCode?: string
  error?: string
}

export function getCulqiSecretKey(): string {
  return process.env.CULQI_SECRET_KEY?.trim() || ''
}

export function isCulqiSandboxEnv(): boolean {
  const pub = process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY?.trim() || ''
  const sec = getCulqiSecretKey()
  return !pub || !sec || pub.startsWith('pk_test_') || sec.startsWith('sk_test_')
}

interface CulqiChargeApiPayload {
  id?: string
  object?: string
  amount?: number
  currency_code?: string
  paid?: boolean
  outcome?: {
    type?: string
    user_message?: string
  }
  user_message?: string
  merchant_message?: string
}

/** Crea un cargo único en Culqi (Sandbox o Producción según CULQI_SECRET_KEY). */
export async function createCulqiCharge(params: {
  tokenId: string
  amountCents: number
  email: string
  description: string
  metadata?: Record<string, string>
}): Promise<CulqiChargeResult> {
  const secretKey = getCulqiSecretKey()
  if (!secretKey) {
    return { ok: false, error: 'Falta configurar CULQI_SECRET_KEY en el servidor.' }
  }

  if (!/^tkn_(test|live)_[A-Za-z0-9]+$/.test(params.tokenId)) {
    return { ok: false, error: 'Token de pago Culqi inválido.' }
  }

  if (!Number.isInteger(params.amountCents) || params.amountCents < 100) {
    return { ok: false, error: 'El monto mínimo para procesar con Culqi es S/ 1.00.' }
  }

  try {
    const res = await fetch(`${CULQI_API_BASE}/charges`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: params.amountCents,
        currency_code: 'PEN',
        email: params.email,
        source_id: params.tokenId,
        description: params.description.slice(0, 80),
        metadata: params.metadata,
      }),
      signal: AbortSignal.timeout(15000),
    })

    const payload = (await res.json()) as CulqiChargeApiPayload
    if (!res.ok || payload.object === 'error' || !payload.id) {
      return {
        ok: false,
        error:
          payload.user_message ||
          payload.outcome?.user_message ||
          payload.merchant_message ||
          'Culqi rechazó la operación de prueba.',
      }
    }

    return {
      ok: true,
      chargeId: payload.id,
      amount: payload.amount,
      currencyCode: payload.currency_code,
    }
  } catch {
    return {
      ok: false,
      error: 'No se pudo conectar con la API de Culqi. Reintenta en unos segundos.',
    }
  }
}

/** Verifica en Culqi que el cargo exista y cubra exactamente el monto esperado. */
export async function verifyCulqiCharge(params: {
  chargeId: string
  expectedAmountCents: number
}): Promise<CulqiChargeResult> {
  const secretKey = getCulqiSecretKey()
  if (!secretKey) {
    return { ok: false, error: 'Falta configurar CULQI_SECRET_KEY en el servidor.' }
  }

  if (!/^chr_(test|live)_[A-Za-z0-9]+$/.test(params.chargeId)) {
    return { ok: false, error: 'Identificador de cargo Culqi inválido.' }
  }

  try {
    const res = await fetch(`${CULQI_API_BASE}/charges/${params.chargeId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
      signal: AbortSignal.timeout(10000),
    })

    const payload = (await res.json()) as CulqiChargeApiPayload
    if (!res.ok || payload.object !== 'charge' || !payload.id) {
      return {
        ok: false,
        error: payload.user_message || 'No se pudo verificar el cargo en Culqi.',
      }
    }

    if (payload.currency_code !== 'PEN' || payload.amount !== params.expectedAmountCents) {
      return {
        ok: false,
        error: 'El monto del cargo verificado en Culqi no coincide con el total de la operación.',
      }
    }

    return {
      ok: true,
      chargeId: payload.id,
      amount: payload.amount,
      currencyCode: payload.currency_code,
    }
  } catch {
    return {
      ok: false,
      error: 'No se pudo validar el cargo con Culqi en este momento.',
    }
  }
}
