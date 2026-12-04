'use client'

import React, { useEffect, useState } from 'react'
import {
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  X,
  Loader2,
  AlertTriangle,
} from '../ui/icons'
import { openCulqiCheckout } from '../../lib/culqi/checkout'

export interface CulqiCheckoutModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (chargeId: string) => void
  nombreNegocio?: string
  email?: string
  monto?: number
}

export function CulqiCheckoutModal({
  isOpen,
  onClose,
  onSuccess,
  nombreNegocio = 'Mi Empresa',
  email = '',
  monto = 149.0,
}: CulqiCheckoutModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isProcessing) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isProcessing, onClose])

  if (!isOpen) return null

  const handleClose = () => {
    if (!isProcessing) {
      setError(null)
      setIsProcessing(false)
      setIsSuccess(false)
      onClose()
    }
  }

  const handleOpenPasarela = () => {
    setError(null)
    void openCulqiCheckout({
      title: `Stockia WMS · ${nombreNegocio}`,
      amountSoles: monto,
      onToken: async (tokenId, tokenEmail) => {
        setIsProcessing(true)
        setError(null)
        try {
          const res = await fetch('/api/culqi/charge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'registro',
              tokenId,
              email: email || tokenEmail,
              nombreNegocio,
            }),
          })
          const payload = (await res.json()) as { chargeId?: string; error?: string }
          if (!res.ok || !payload.chargeId) {
            setError(payload.error || 'No se pudo procesar el cobro en Culqi Sandbox.')
            setIsProcessing(false)
            return
          }
          setIsSuccess(true)
          setTimeout(() => {
            onSuccess(payload.chargeId!)
          }, 500)
        } catch {
          setError('Error de conexión con el servidor al validar el cobro Culqi.')
          setIsProcessing(false)
        }
      },
      onError: (msg) => {
        setError(msg)
        setIsProcessing(false)
      },
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#16201C]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="culqi-modal-title"
    >
      <div className="relative w-full max-w-[440px] bg-white rounded-[12px] border border-[#E7E5DF] shadow-2xl overflow-hidden font-sans">
        <div className="bg-[#FAFAF7] border-b border-[#E7E5DF] px-6 py-4 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#E6EFE9] text-[#2A7A4C] text-[10px] font-semibold tracking-wider uppercase mb-1">
              <ShieldCheck className="w-3 h-3" />
              <span>Culqi Checkout · Sandbox Real</span>
            </div>
            <h2 id="culqi-modal-title" className="text-lg font-semibold tracking-tight text-[#16201C]">
              Activación de Cuenta Stockia
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isProcessing}
            className="p-1.5 rounded-md text-[#6B7A72] hover:text-[#16201C] hover:bg-[#E7E5DF]/40 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-[#16201C] text-white px-6 py-4 flex items-center justify-between">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] text-[#6B7A72] uppercase tracking-wider font-medium">
              Plan Empresa Pro · Mensual
            </p>
            <p className="text-sm font-medium truncate mt-0.5 text-[#FAFAF7]">{nombreNegocio}</p>
            {email && <p className="text-[11px] text-[#6B7A72] truncate">{email}</p>}
          </div>
          <div className="text-right shrink-0">
            <span className="text-[11px] text-[#6B7A72] block">Total prueba</span>
            <span className="text-xl font-bold tracking-tight text-white">S/ {monto.toFixed(2)}</span>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-[#FFF5F5] border border-[#FAC6C6] rounded-[8px] flex items-start gap-2.5 text-[#B42318]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed font-medium">{error}</p>
            </div>
          )}

          <div className="p-3.5 bg-[#FAFAF7] border border-[#E7E5DF] rounded-[8px] space-y-1.5 text-[12px] text-[#16201C]">
            <p className="font-semibold">Datos de prueba para Culqi Sandbox (sin cobro real):</p>
            <p className="text-[#6B7A72]">
              Tarjeta Visa: <strong className="text-[#16201C]">4111 1111 1111 1111</strong> · Vence:{' '}
              <strong className="text-[#16201C]">12/28</strong> · CVV:{' '}
              <strong className="text-[#16201C]">123</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenPasarela}
            disabled={isProcessing || isSuccess}
            className="w-full py-2.5 px-4 rounded-[8px] bg-[#16201C] hover:bg-[#23322C] text-white text-sm font-medium transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm"
          >
            {isProcessing || isSuccess ? (
              <>
                {isSuccess ? (
                  <CheckCircle2 className="w-4 h-4 text-[#8CD9AD]" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                <span>{isSuccess ? '¡Cargo aprobado en Culqi!' : 'Confirmando cargo en Culqi...'}</span>
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4" />
                <span>Abrir Culqi Checkout (S/ {monto.toFixed(2)})</span>
              </>
            )}
          </button>

          <p className="text-[11px] text-[#6B7A72] text-center leading-relaxed">
            La tokenización ocurre directo en la pasarela oficial de Culqi y el cargo queda registrado en tu CulqiPanel de pruebas.
          </p>
        </div>
      </div>
    </div>
  )
}
