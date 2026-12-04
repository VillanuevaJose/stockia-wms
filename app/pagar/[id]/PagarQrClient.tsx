'use client'

import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
} from '../../../components/ui/icons'
import { openCulqiCheckout } from '../../../lib/culqi/checkout'

export interface QrSessionView {
  id: string
  empresaNombre: string
  serie: string
  items: Array<{
    producto_id: string
    nombre: string
    cantidad: number
    precio_unitario: number
  }>
  totalSoles: number
  estado: 'PENDIENTE' | 'PAGADA' | 'EXPIRADA' | 'CANCELADA'
  chargeId: string | null
}

export function PagarQrClient({ initialSession }: { initialSession: QrSessionView | null }) {
  const [session, setSession] = useState<QrSessionView | null>(initialSession)
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!session) {
    return (
      <main className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-[420px] bg-white rounded-[12px] border border-[#E7E5DF] p-6 text-center space-y-2 shadow-sm">
          <AlertTriangle size={28} className="text-[#B42318] mx-auto" />
          <h1 className="text-[16px] font-bold text-[#16201C]">Enlace de cobro no válido</h1>
          <p className="text-[13px] text-[#6B7A72]">
            Solicita al vendedor generar un nuevo código QR desde el Punto de Venta.
          </p>
        </div>
      </main>
    )
  }

  const handlePagar = () => {
    setError(null)
    void openCulqiCheckout({
      title: session.empresaNombre,
      amountSoles: session.totalSoles,
      onToken: async (tokenId, tokenEmail) => {
        setIsProcessing(true)
        setError(null)
        try {
          const res = await fetch('/api/culqi/charge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'qr-session',
              sessionId: session.id,
              tokenId,
              email: tokenEmail,
            }),
          })
          const payload = (await res.json()) as { chargeId?: string; error?: string }
          if (!res.ok || !payload.chargeId) {
            setError(payload.error || 'No se pudo aprobar el pago en Culqi Sandbox.')
            setIsProcessing(false)
            return
          }
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  estado: 'PAGADA',
                  chargeId: payload.chargeId || null,
                }
              : prev
          )
        } catch {
          setError('Error de conexión con el servidor. Reintenta en unos segundos.')
        } finally {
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
    <main className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-4 font-sans text-[#16201C]">
      <div className="w-full max-w-[430px] bg-white rounded-[14px] border border-[#E7E5DF] shadow-md overflow-hidden">
        <header className="bg-[#16201C] text-white px-5 py-4 space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8CD9AD]">
            <ShieldCheck size={13} />
            <span>Cobro directo con Culqi · Sandbox</span>
          </div>
          <h1 className="text-[17px] font-bold leading-snug truncate">{session.empresaNombre}</h1>
          <p className="text-[12px] text-[#FAFAF7]/75">Comprobante en preparación ({session.serie})</p>
        </header>

        <section className="p-5 space-y-4">
          <div className="bg-[#FAFAF7] border border-[#E7E5DF] rounded-[10px] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
              <span>Resumen de compra</span>
              <span>{session.items.length} ítems</span>
            </div>
            <ul className="divide-y divide-[#E7E5DF] text-[13px]">
              {session.items.map((item) => (
                <li key={item.producto_id} className="py-1.5 flex items-center justify-between gap-3">
                  <span className="truncate">
                    {item.cantidad} × {item.nombre}
                  </span>
                  <span className="font-semibold shrink-0">
                    S/ {(item.cantidad * item.precio_unitario).toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="pt-2 border-t border-[#E7E5DF] flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#6B7A72]">Total a pagar</span>
              <span className="text-[22px] font-bold text-[#16201C]">
                S/ {session.totalSoles.toFixed(2)}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-[8px] bg-[#FFF5F5] border border-[#FAC6C6] flex items-start gap-2 text-[#B42318] text-[12px]">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {session.estado === 'PAGADA' ? (
            <div className="p-4 rounded-[10px] bg-[#E6EFE9] border border-[#BFE0CA] text-center space-y-1.5">
              <CheckCircle2 size={28} className="text-[#2A7A4C] mx-auto" />
              <p className="text-[15px] font-bold text-[#16201C]">¡Pago aprobado en Culqi!</p>
              <p className="text-[12px] text-[#2A7A4C] font-medium">
                Operación registrada: {session.chargeId}
              </p>
              <p className="text-[12px] text-[#6B7A72]">
                El vendedor ya recibió la confirmación en caja para emitir tu comprobante.
              </p>
            </div>
          ) : session.estado !== 'PENDIENTE' ? (
            <div className="p-4 rounded-[10px] bg-[#FAFAF7] border border-[#E7E5DF] text-center space-y-1">
              <AlertTriangle size={24} className="text-[#B42318] mx-auto" />
              <p className="text-[14px] font-semibold text-[#16201C]">
                Este enlace fue {session.estado === 'CANCELADA' ? 'cancelado' : 'expirado'}
              </p>
              <p className="text-[12px] text-[#6B7A72]">
                Pídele al vendedor que genere un nuevo QR en mostrador.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-[8px] bg-[#FAFAF7] border border-[#E7E5DF] text-[11.5px] text-[#6B7A72] space-y-1">
                <p className="font-semibold text-[#16201C]">Modo Sandbox (sin cobro real):</p>
                <p>
                  Tarjeta Visa prueba: <strong className="text-[#16201C]">4111 1111 1111 1111</strong> ·{' '}
                  <strong className="text-[#16201C]">12/28</strong> · CVV{' '}
                  <strong className="text-[#16201C]">123</strong>
                </p>
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handlePagar}
                className="w-full py-3 px-4 rounded-[10px] bg-[#16201C] hover:bg-[#23322C] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
              >
                {isProcessing ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Confirmando pago en Culqi...</span>
                  </>
                ) : (
                  <>
                    <CreditCard size={16} />
                    <span>Pagar S/ {session.totalSoles.toFixed(2)} con Culqi</span>
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
