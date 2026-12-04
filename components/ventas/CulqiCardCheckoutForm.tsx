'use client'

import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
} from '../ui/icons'
import {
  checkCvv,
  checkExpiry,
  checkLuhn,
  formatCardNumber,
  formatCvv,
  formatExpiry,
  tokenizeWithCulqiApi,
} from '../../lib/culqi/checkout'

interface CulqiCardCheckoutFormProps {
  monto: number
  defaultEmail?: string
  defaultHolder?: string
  submitLabel?: string
  onTokenReady: (tokenId: string, email: string) => Promise<void>
  disabled?: boolean
}

export function CulqiCardCheckoutForm({
  monto,
  defaultEmail = '',
  defaultHolder = '',
  submitLabel,
  onTokenReady,
  disabled = false,
}: CulqiCardCheckoutFormProps) {
  const [numeroTarjeta, setNumeroTarjeta] = useState('')
  const [titular, setTitular] = useState(defaultHolder)
  const [vencimiento, setVencimiento] = useState('')
  const [cvv, setCvv] = useState('')
  const [email, setEmail] = useState(defaultEmail)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const cardDigits = numeroTarjeta.replace(/\D/g, '')
  const isLuhnValid = cardDigits.length === 16 && checkLuhn(cardDigits)

  const handleUsarTarjetaPrueba = () => {
    setNumeroTarjeta('4111 1111 1111 1111')
    setVencimiento('12/28')
    setCvv('123')
    if (!titular.trim()) {
      setTitular(defaultHolder || 'CLIENTE PRUEBA STOCKIA')
    }
    if (!email.trim()) {
      setEmail(defaultEmail || 'prueba@stockia.pe')
    }
    setError(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (cardDigits.length !== 16 || !checkLuhn(cardDigits)) {
      setError('Ingresa una tarjeta válida de 16 dígitos (ej. 4111 1111 1111 1111).')
      return
    }
    if (!titular.trim()) {
      setError('Ingresa el nombre del titular.')
      return
    }
    if (!checkExpiry(vencimiento)) {
      setError('Fecha inválida. Usa formato MM/AA (ej. 12/28).')
      return
    }
    if (!checkCvv(cvv)) {
      setError('CVV inválido (3 o 4 dígitos).')
      return
    }
    const cleanEmail = email.trim()
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Ingresa un correo electrónico válido.')
      return
    }

    setIsSubmitting(true)
    try {
      const tokRes = await tokenizeWithCulqiApi({
        cardNumber: cardDigits,
        cvv,
        expiry: vencimiento,
        email: cleanEmail,
      })
      if (!tokRes.ok) {
        setError(tokRes.error)
        setIsSubmitting(false)
        return
      }
      await onTokenReady(tokRes.tokenId, cleanEmail)
    } catch {
      setError('Error al procesar el pago. Intenta nuevamente.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const busy = isSubmitting || disabled

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5 font-sans">
      {error && (
        <div className="p-3 bg-[#FFF5F5] border border-[#FAC6C6] rounded-[8px] flex items-start gap-2 text-[#B42318]">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <p className="text-[12px] font-medium leading-snug">{error}</p>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[#16201C]">Tarjeta Visa / Mastercard</span>
        <button
          type="button"
          onClick={handleUsarTarjetaPrueba}
          disabled={busy}
          className="text-[11px] font-semibold text-[#2A7A4C] hover:underline cursor-pointer disabled:opacity-50"
        >
          Autocompletar 4111...
        </button>
      </div>

      <div>
        <label htmlFor="culqi-card-num" className="block text-[11.5px] font-medium text-[#6B7A72] mb-1">
          Número de tarjeta
        </label>
        <div className="relative">
          <CreditCard size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7A72]" />
          <input
            id="culqi-card-num"
            type="text"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="4111 1111 1111 1111"
            value={numeroTarjeta}
            onChange={(e) => setNumeroTarjeta(formatCardNumber(e.target.value))}
            disabled={busy}
            className="w-full pl-9 pr-9 py-2 text-[13px] text-[#16201C] border border-[#E7E5DF] rounded-[7px] focus:outline-none focus:border-[#16201C]"
          />
          {isLuhnValid && (
            <CheckCircle2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#2A7A4C]" />
          )}
        </div>
      </div>

      <div>
        <label htmlFor="culqi-holder" className="block text-[11.5px] font-medium text-[#6B7A72] mb-1">
          Titular de la tarjeta
        </label>
        <input
          id="culqi-holder"
          type="text"
          autoComplete="cc-name"
          placeholder="Nombre completo"
          value={titular}
          onChange={(e) => setTitular(e.target.value)}
          disabled={busy}
          className="w-full px-3 py-2 text-[13px] text-[#16201C] border border-[#E7E5DF] rounded-[7px] focus:outline-none focus:border-[#16201C]"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="culqi-exp" className="block text-[11.5px] font-medium text-[#6B7A72] mb-1">
            Vencimiento
          </label>
          <input
            id="culqi-exp"
            type="text"
            inputMode="numeric"
            autoComplete="cc-exp"
            placeholder="12/28"
            value={vencimiento}
            onChange={(e) => setVencimiento(formatExpiry(e.target.value))}
            disabled={busy}
            className="w-full px-3 py-2 text-[13px] text-[#16201C] border border-[#E7E5DF] rounded-[7px] focus:outline-none focus:border-[#16201C]"
          />
        </div>
        <div>
          <label htmlFor="culqi-cvv" className="block text-[11.5px] font-medium text-[#6B7A72] mb-1">
            CVV
          </label>
          <input
            id="culqi-cvv"
            type="password"
            inputMode="numeric"
            autoComplete="cc-csc"
            placeholder="123"
            value={cvv}
            onChange={(e) => setCvv(formatCvv(e.target.value))}
            disabled={busy}
            className="w-full px-3 py-2 text-[13px] text-[#16201C] border border-[#E7E5DF] rounded-[7px] focus:outline-none focus:border-[#16201C]"
          />
        </div>
      </div>

      <div>
        <label htmlFor="culqi-email" className="block text-[11.5px] font-medium text-[#6B7A72] mb-1">
          Correo electrónico
        </label>
        <input
          id="culqi-email"
          type="email"
          autoComplete="email"
          placeholder="correo@ejemplo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
          className="w-full px-3 py-2 text-[13px] text-[#16201C] border border-[#E7E5DF] rounded-[7px] focus:outline-none focus:border-[#16201C]"
        />
      </div>

      <button
        type="submit"
        disabled={busy}
        className="w-full py-2.5 px-4 rounded-[8px] bg-[#16201C] hover:bg-[#23322C] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
      >
        {busy ? (
          <>
            <Loader2 size={15} className="animate-spin" />
            <span>Procesando pago en Culqi Sandbox...</span>
          </>
        ) : (
          <>
            <Lock size={14} />
            <span>{submitLabel || `Pagar S/ ${monto.toFixed(2)}`}</span>
          </>
        )}
      </button>
    </form>
  )
}
