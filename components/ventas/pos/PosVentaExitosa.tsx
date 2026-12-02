'use client'

import React from 'react'
import { CheckCircle2, ShieldCheck } from '@/components/ui/icons'

export interface VentaExitosaData {
  numero_comprobante?: string
  codigo_verificacion?: string
  total?: number
  vuelto?: number
}

interface PosVentaExitosaProps {
  venta: VentaExitosaData
  metodoPago: string
  isCulqiSandbox?: boolean
  politicaReembolso?: {
    dias: number
    exigirSellado: boolean
    texto: string | null
  }
  onNuevaVenta: () => void
}

export function PosVentaExitosa({
  venta,
  metodoPago,
  isCulqiSandbox = false,
  politicaReembolso,
  onNuevaVenta,
}: PosVentaExitosaProps) {
  return (
    <div className="p-6 my-auto text-center space-y-4 animate-fade-in font-sans">
      <div className="w-12 h-12 rounded-full bg-[#E8F5E9] text-[#2E7D32] flex items-center justify-center mx-auto border border-[#C8E6C9]">
        <CheckCircle2 size={24} />
      </div>
      <div>
        <h4 className="text-[18px] font-bold text-[#16201C]">¡Venta Registrada con Éxito!</h4>
        <p className="text-[13px] text-[#6B7A72] mt-1">
          Comprobante N°{' '}
          <span className="font-sans font-bold text-[#16201C] tabular-nums">
            {venta.numero_comprobante}
          </span>
        </p>
        {venta.codigo_verificacion && (
          <p className="text-[11px] text-[#6B7A72] mt-1 tabular-nums">
            Código de verificación para cambios/devoluciones:{' '}
            <strong className="text-[#16201C]">{venta.codigo_verificacion}</strong>
          </p>
        )}
        <div className="text-[28px] font-bold font-sans text-[#16201C] tabular-nums mt-3">
          S/ {Number(venta.total || 0).toFixed(2)}
        </div>

        {venta.vuelto !== undefined && (
          <div className="mt-3 inline-block text-[13px] font-sans font-bold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-[6px] border border-emerald-200 tabular-nums">
            Vuelto Entregado: S/ {venta.vuelto.toFixed(2)}
          </div>
        )}

        {metodoPago === 'CULQI' && (
          <div className="mt-2 inline-block text-[11px] font-sans font-medium text-[#2E7D32] bg-[#E8F5E9] px-2.5 py-1 rounded-[4px] border border-[#C8E6C9]">
            {isCulqiSandbox
              ? 'Pago Simulado en Modo Pruebas (Culqi Sandbox)'
              : 'Transacción Aprobada vía Culqi Gateway'}
          </div>
        )}
      </div>

      {politicaReembolso && (
        <div className="text-left p-3 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] text-[11px] text-[#6B7A72] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[#16201C]">
            <ShieldCheck size={13} className="text-[#2A7A4C] shrink-0" />
            <span>Política de Cambios y Devoluciones</span>
          </div>
          <p className="leading-snug">
            Plazo comercial: <strong>{politicaReembolso.dias} días</strong> presentando este comprobante y código de verificación.{' '}
            {politicaReembolso.exigirSellado
              ? 'Para cambios voluntarios o desistimiento se exige producto físico sin uso y empaque sellado original.'
              : 'Sujeto a verificación física en tienda.'}{' '}
            Productos con falla de fábrica cuentan con garantía legal vigente.
          </p>
        </div>
      )}

      <p className="text-[12px] text-[#6B7A72]">
        El stock se ha descontado automáticamente de la base de datos y se registró la salida en el Kardex.
      </p>
      <button
        type="button"
        onClick={onNuevaVenta}
        className="w-full py-2.5 px-4 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[13px] font-medium transition-colors cursor-pointer"
      >
        Iniciar Nueva Venta
      </button>
    </div>
  )
}
