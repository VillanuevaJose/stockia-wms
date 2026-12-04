'use client'

const CULQI_SCRIPT_ID = 'culqi-checkout-v4-script'
const CULQI_SCRIPT_SRC = 'https://checkout.culqi.com/js/v4'

interface CulqiWindowApi {
  publicKey: string
  settings: (cfg: { title: string; currency: string; amount: number }) => void
  options?: (opts: {
    lang?: string
    installments?: boolean
    paymentMethods?: Record<string, boolean>
  }) => void
  open: () => void
  close?: () => void
  token?: { id?: string; email?: string } | null
  error?: { user_message?: string; merchant_message?: string } | null
}

declare global {
  interface Window {
    Culqi?: CulqiWindowApi
    culqi?: () => void
  }
}

let scriptPromise: Promise<void> | null = null

export function loadCulqiCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Culqi Checkout solo funciona en el navegador.'))
  }
  if (window.Culqi) return Promise.resolve()
  if (scriptPromise) return scriptPromise

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(CULQI_SCRIPT_ID) as HTMLScriptElement | null
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => {
        scriptPromise = null
        reject(new Error('No se pudo cargar la pasarela de Culqi.'))
      }, { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = CULQI_SCRIPT_ID
    script.src = CULQI_SCRIPT_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      reject(new Error('No se pudo cargar el script de Culqi Checkout. Revisa tu conexión o bloqueador.'))
    }
    document.head.appendChild(script)
  })

  return scriptPromise
}

/** Abre el modal oficial de Culqi Checkout v4 y notifica el token generado. */
export async function openCulqiCheckout(params: {
  title: string
  amountSoles: number
  onToken: (tokenId: string, tokenEmail?: string) => void | Promise<void>
  onError: (message: string) => void
}): Promise<void> {
  const publicKey = process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY?.trim() || ''
  if (!publicKey) {
    params.onError('Falta configurar NEXT_PUBLIC_CULQI_PUBLIC_KEY para abrir Culqi.')
    return
  }

  const amountCents = Math.round(params.amountSoles * 100)
  if (!Number.isInteger(amountCents) || amountCents < 100) {
    params.onError('El monto mínimo para cobrar con Culqi es S/ 1.00.')
    return
  }

  try {
    await loadCulqiCheckoutScript()
  } catch (err) {
    params.onError(err instanceof Error ? err.message : 'No se pudo abrir Culqi Checkout.')
    return
  }

  const culqi = window.Culqi
  if (!culqi) {
    params.onError('No se inicializó Culqi Checkout en el navegador.')
    return
  }

  culqi.publicKey = publicKey
  culqi.settings({
    title: params.title.slice(0, 50),
    currency: 'PEN',
    amount: amountCents,
  })
  culqi.options?.({
    lang: 'es',
    installments: false,
    paymentMethods: {
      tarjeta: true,
      yape: true,
      bancaMovil: false,
      agente: false,
      billetera: false,
      cuotealo: false,
    },
  })

  window.culqi = () => {
    const active = window.Culqi
    if (active?.token?.id) {
      const tokenId = active.token.id
      const tokenEmail = active.token.email
      active.close?.()
      void params.onToken(tokenId, tokenEmail)
      return
    }
    const msg =
      active?.error?.user_message ||
      active?.error?.merchant_message ||
      'No se pudo autorizar el medio de pago en Culqi.'
    active?.close?.()
    params.onError(msg)
  }

  culqi.open()
}
