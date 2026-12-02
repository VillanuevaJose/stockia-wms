'use client'

import React from 'react'
import { CheckCircle2, Printer, ShieldCheck, FileText } from '@/components/ui/icons'
import { ComprobanteTermico } from '../ComprobanteTermico'
import type { DetalleVentaCompleto } from '@/lib/actions/ventas'

export interface VentaExitosaData {
  venta_id?: string
  numero_comprobante?: string
  codigo_verificacion?: string
  total?: number
  vuelto?: number
  isOffline?: boolean
  comprobante: DetalleVentaCompleto
}

interface PosVentaExitosaProps {
  venta: VentaExitosaData
  metodoPago: string
  isCulqiSandbox?: boolean
  onNuevaVenta: () => void
}

export function PosVentaExitosa({
  venta,
  metodoPago,
  isCulqiSandbox = false,
  onNuevaVenta,
}: PosVentaExitosaProps) {
  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="p-4 sm:p-5 space-y-4 animate-fade-in font-sans">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #pos-print-ticket, #pos-print-ticket * { visibility: visible !important; }
          #pos-print-ticket {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 80mm !important;
            margin: 0 !important;
            padding: 8px !important;
            background: white !important;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

      {/* Confirmación rápida en caja */}
      <div className="text-center space-y-2 pb-3 border-b border-[#E7E5DF]">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E8F5E9] text-[#2E7D32] text-[12px] font-semibold border border-[#C8E6C9]">
          <CheckCircle2 size={15} />
          <span>¡Venta Registrada con Éxito!</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {venta.vuelto !== undefined && venta.vuelto > 0 && (
            <span className="text-[12px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-[5px] border border-emerald-200 tabular-nums">
              Vuelto Entregado: S/ {venta.vuelto.toFixed(2)}
            </span>
          )}
          {metodoPago === 'CULQI' && (
            <span className="text-[11px] font-medium text-[#2E7D32] bg-[#E8F5E9] px-2.5 py-1 rounded-[5px] border border-[#C8E6C9]">
              {isCulqiSandbox
                ? 'Voucher Culqi Sandbox (Modo Pruebas)'
                : 'Voucher Aprobado vía Culqi Gateway'}
            </span>
          )}
        </div>

        {venta.codigo_verificacion && (
          <div className="p-2 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] text-[11px] text-[#6B7A72] tabular-nums">
            <div className="flex items-center justify-center gap-1 font-semibold text-[#16201C]">
              <ShieldCheck size={13} className="text-[#2A7A4C]" />
              <span>Código completo en sistema: {venta.codigo_verificacion}</span>
            </div>
            <p className="text-[10px] mt-0.5 leading-snug">
              En el papelito impreso se muestra enmascarado para evitar reclamos con boletas tiradas.
            </p>
          </div>
        )}
      </div>

      {/* Acciones directas de impresión, XML y nueva venta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[6px] border border-[#16201C] bg-white hover:bg-[#FAFAF7] text-[#16201C] text-[12px] font-semibold transition-colors cursor-pointer"
        >
          <Printer size={14} />
          <span>Imprimir Ticket (80mm)</span>
        </button>

        {venta.venta_id && !venta.isOffline ? (
          <a
            href={`/api/comprobantes/${venta.venta_id}/xml`}
            download
            className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[6px] border border-[#E7E5DF] hover:border-[#16201C] bg-[#FAFAF7] text-[#16201C] text-[12px] font-medium transition-colors cursor-pointer"
          >
            <FileText size={14} />
            <span>Descargar XML UBL</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={onNuevaVenta}
            className="inline-flex items-center justify-center py-2 px-3 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[12px] font-medium transition-colors cursor-pointer"
          >
            Iniciar Nueva Venta
          </button>
        )}
      </div>

      {/* Papelito / Comprobante Electrónico Térmico 80mm completo */}
      <div className="max-h-[430px] overflow-y-auto rounded-[8px] bg-[#FAFAF7] p-2.5 border border-[#E7E5DF]">
        <ComprobanteTermico
          venta={venta.comprobante}
          printElementId="pos-print-ticket"
          vuelto={venta.vuelto}
          isCulqiSandbox={isCulqiSandbox}
          isOffline={venta.isOffline}
          maskVerificationCode
        />
      </div>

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
