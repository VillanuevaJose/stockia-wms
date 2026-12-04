'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import {
  Check,
  ExternalLink,
  Loader2,
  ShieldCheck,
  X,
} from '../../ui/icons'

export interface ActiveCulqiQrSession {
  sessionId: string
  payUrl: string
  qrDataUrl: string
  totalSoles: number
}

interface Props {
  session: ActiveCulqiQrSession | null
  onPaid: (chargeId: string) => void
  onCancel: () => void
}

export function PosCulqiQrModal({ session, onPaid, onCancel }: Props) {
  const [copied, setCopied] = useState(false)
  const completedRef = useRef(false)
  const onPaidRef = useRef(onPaid)
  const onCancelRef = useRef(onCancel)

  useEffect(() => {
    onPaidRef.current = onPaid
    onCancelRef.current = onCancel
  }, [onPaid, onCancel])

  useEffect(() => {
    if (!session) {
      completedRef.current = false
      return
    }

    let cancelled = false
    const timer = setInterval(async () => {
      if (cancelled || completedRef.current) return
      try {
        const res = await fetch(`/api/culqi/sessions?id=${session.sessionId}`, {
          cache: 'no-store',
        })
        if (!res.ok) return
        const data = (await res.json()) as {
          estado?: string
          chargeId?: string | null
        }
        if (data.estado === 'PAGADA' && data.chargeId && !completedRef.current) {
          completedRef.current = true
          onPaidRef.current(data.chargeId)
        } else if (
          (data.estado === 'EXPIRADA' || data.estado === 'CANCELADA') &&
          !completedRef.current
        ) {
          completedRef.current = true
          onCancelRef.current()
        }
      } catch {
        // Ignorar microcortes de polling
      }
    }, 2000)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [session])

  if (!session) return null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(session.payUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Silencioso si clipboard no está disponible
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#16201C]/65 backdrop-blur-[2px] font-sans"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pos-qr-title"
    >
      <div className="w-full max-w-[400px] bg-white rounded-[12px] border border-[#E7E5DF] shadow-2xl overflow-hidden">
        <div className="bg-[#16201C] text-white px-5 py-3.5 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-semibold text-[#8CD9AD]">
              <ShieldCheck size={12} />
              <span>Culqi Sandbox · Pago desde celular</span>
            </div>
            <h3 id="pos-qr-title" className="text-[15px] font-bold">
              Escanea para pagar S/ {session.totalSoles.toFixed(2)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar cobro QR"
            className="p-1.5 rounded text-[#FAFAF7]/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-center">
          <div className="inline-block p-3 bg-white border border-[#E7E5DF] rounded-[10px] shadow-xs">
            <Image
              src={session.qrDataUrl}
              alt="Código QR para pago del cliente en Culqi Sandbox"
              width={210}
              height={210}
              unoptimized
              className="mx-auto block"
            />
          </div>

          <p className="text-[12px] text-[#6B7A72] leading-relaxed">
            Pide al cliente escanear con la <strong className="text-[#16201C]">cámara normal de su celular</strong> (no directo con la app de Yape) para completar el cobro en su propio teléfono.
          </p>

          <div className="flex items-center justify-center gap-2 py-2 px-3 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] text-[12px] font-medium text-[#16201C]">
            <Loader2 size={14} className="animate-spin text-[#2A7A4C]" />
            <span>Esperando confirmación de Culqi...</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="py-2 px-3 rounded-[6px] border border-[#E7E5DF] bg-white hover:bg-[#FAFAF7] text-[12px] font-semibold text-[#16201C] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              {copied ? <Check size={13} className="text-[#2A7A4C]" /> : null}
              <span>{copied ? '¡Enlace copiado!' : 'Copiar enlace'}</span>
            </button>

            <a
              href={session.payUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2 px-3 rounded-[6px] border border-[#E7E5DF] bg-[#FAFAF7] hover:bg-[#E7E5DF]/60 text-[12px] font-semibold text-[#16201C] flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink size={13} />
              <span>Abrir enlace</span>
            </a>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 text-[12px] font-medium text-[#B42318] hover:underline cursor-pointer"
          >
            Cancelar cobro y volver al carrito
          </button>
        </div>
      </div>
    </div>
  )
}
