'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  X,
} from '../ui/icons'
import { CulqiCardCheckoutForm } from '../ventas/CulqiCardCheckoutForm'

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

  const handleTokenReady = async (tokenId: string, cardEmail: string) => {
    setError(null)
    setIsProcessing(true)
    try {
      const res = await fetch('/api/culqi/charge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'registro',
          tokenId,
          email: cardEmail || email,
          nombreNegocio,
        }),
      })
      const payload = (await res.json()) as { chargeId?: string; error?: string }
      if (!res.ok || !payload.chargeId) {
        setError(payload.error || 'No se pudo procesar el cargo en Culqi Sandbox.')
        setIsProcessing(false)
        return
      }
      setIsSuccess(true)
      setTimeout(() => {
        onSuccess(payload.chargeId!)
      }, 450)
    } catch {
      setError('Error de conexión con el servidor al validar el cobro Culqi.')
      setIsProcessing(false)
    }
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
              <span>Culqi API · Modo Sandbox</span>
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

          {isSuccess ? (
            <div className="p-4 rounded-[10px] bg-[#E6EFE9] border border-[#BFE0CA] text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-[#2A7A4C] mx-auto" />
              <p className="text-sm font-semibold text-[#16201C]">¡Pago de prueba aprobado!</p>
              <p className="text-xs text-[#6B7A72]">Creando tu empresa y cuenta administradora...</p>
            </div>
          ) : (
            <CulqiCardCheckoutForm
              monto={monto}
              defaultEmail={email}
              defaultHolder={nombreNegocio ? nombreNegocio.toUpperCase() : 'ADMINISTRADOR STOCKIA'}
              submitLabel={`Pagar S/ ${monto.toFixed(2)} y Registrar`}
              onTokenReady={handleTokenReady}
              disabled={isProcessing}
            />
          )}
        </div>
      </div>
    </div>
  )
}
