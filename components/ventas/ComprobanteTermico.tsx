'use client'

import React from 'react'
import { ShieldCheck } from '@/components/ui/icons'
import { SunatQrCode } from '@/lib/sunat/qr-sunat'
import { buildSunatQrPayload } from '@/lib/sunat/ubl-builder'
import type { DetalleVentaCompleto, DevolucionDetalleCompleto } from '@/lib/actions/ventas'

interface ComprobanteTermicoProps {
  venta: DetalleVentaCompleto
  printElementId?: string
  devoluciones?: DevolucionDetalleCompleto[]
  vuelto?: number
  isCulqiSandbox?: boolean
  isOffline?: boolean
  maskVerificationCode?: boolean
}

function maskCode(code: string): string {
  const clean = code.trim()
  if (clean.length <= 6) return `${clean.slice(0, 2)}••••`
  return `${clean.slice(0, 4)}••••${clean.slice(-2)}`
}

export function ComprobanteTermico({
  venta,
  printElementId = 'print-area',
  devoluciones = [],
  vuelto,
  isCulqiSandbox = false,
  isOffline = false,
  maskVerificationCode = true,
}: ComprobanteTermicoProps) {
  const esFactura = venta.serie.startsWith('F')
  const tipoLabel = isOffline
    ? 'COMPROBANTE PROVISIONAL OFFLINE'
    : esFactura
      ? 'FACTURA ELECTRÓNICA'
      : 'BOLETA DE VENTA ELECTRÓNICA'

  const pagoCulqi = venta.pagos.find((p) => p.metodo === 'CULQI')
  const tieneLogoValido = Boolean(
    venta.negocio.logo_url && /^https?:\/\//i.test(venta.negocio.logo_url.trim())
  )

  return (
    <div
      id={printElementId}
      className="bg-white border border-[#E7E5DF] rounded-[8px] p-4 sm:p-5 space-y-3 font-sans text-[12px] text-[#16201C] text-left max-w-[380px] mx-auto shadow-xs print:border-0 print:shadow-none print:max-w-none print:p-0"
    >
      {/* Logo de Stockia y datos fiscales */}
      <div className="text-center space-y-1 border-b border-dashed border-[#E7E5DF] pb-3">
        <div className="flex items-center justify-center gap-2.5 mb-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/stockia-logo.png"
            alt="Stockia POS"
            className="h-6 w-auto object-contain"
          />
          {tieneLogoValido && (
            <>
              <span className="text-[#E7E5DF]">|</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={venta.negocio.logo_url!}
                alt={venta.negocio.nombre}
                className="h-6 w-auto object-contain"
              />
            </>
          )}
        </div>
        <p className="text-[9px] text-[#6B7A72] uppercase tracking-wider">Comprobante Electrónico Stockia POS</p>
        <p className="font-bold text-[13px] uppercase leading-tight">{venta.negocio.nombre}</p>
        <p className="text-[11px] text-[#6B7A72]">{venta.almacen.nombre}</p>
        {venta.negocio.direccion && (
          <p className="text-[10px] text-[#6B7A72] leading-snug">{venta.negocio.direccion}</p>
        )}
        {venta.negocio.telefono && (
          <p className="text-[10px] text-[#6B7A72] tabular-nums">Tel: {venta.negocio.telefono}</p>
        )}
        <p className="text-[11px] font-medium text-[#16201C] tabular-nums">
          R.U.C. {venta.negocio.ruc || 'No registrado'}
        </p>
        <div className="pt-1.5">
          <span className="inline-block font-bold border border-[#16201C] px-2.5 py-0.5 text-[11px] tabular-nums rounded-[2px]">
            {tipoLabel}: {venta.numero_comprobante}
          </span>
        </div>
      </div>

      {/* Metadatos de operación y entrega */}
      <div className="text-[11px] space-y-1 border-b border-dashed border-[#E7E5DF] pb-2.5 tabular-nums">
        <p>
          <span className="text-[#6B7A72]">Fecha y hora:</span>{' '}
          {new Date(venta.fecha).toLocaleString('es-PE', { timeZone: 'America/Lima' })}
        </p>
        <p>
          <span className="text-[#6B7A72]">Cliente:</span> {venta.cliente.nombre}
        </p>
        {venta.cliente.documento && (
          <p>
            <span className="text-[#6B7A72]">{venta.cliente.tipo_documento || 'Doc'}:</span>{' '}
            {venta.cliente.documento}
          </p>
        )}
        <p>
          <span className="text-[#6B7A72]">Cajero:</span> {venta.vendedor.nombre}
        </p>
        <p>
          <span className="text-[#6B7A72]">Entrega:</span>{' '}
          <strong className="text-[#16201C]">
            {venta.estado === 'ANULADA'
              ? 'COMPROBANTE ANULADO / REEMBOLSADO'
              : 'ENTREGADO EN MOSTRADOR — CONFORME'}
          </strong>
        </p>
        {venta.codigo_verificacion && (
          <p>
            <span className="text-[#6B7A72]">Cód. Seguridad Ticket:</span>{' '}
            {maskVerificationCode ? (
              <strong className="text-[#16201C]">{maskCode(venta.codigo_verificacion)}</strong>
            ) : (
              <>
                <strong className="text-[#16201C] print:hidden">{venta.codigo_verificacion}</strong>
                <strong className="text-[#16201C] hidden print:inline">
                  {maskCode(venta.codigo_verificacion)}
                </strong>
              </>
            )}
          </p>
        )}
      </div>

      {/* Detalle de productos */}
      <div className="space-y-1.5 border-b border-dashed border-[#E7E5DF] pb-2.5">
        <div className="flex justify-between text-[10px] text-[#6B7A72] font-bold uppercase">
          <span>Cant × Descripción</span>
          <span>Importe</span>
        </div>
        {venta.items.length === 0 ? (
          <p className="text-[11px] text-[#6B7A72] italic">Sin detalle registrado</p>
        ) : (
          venta.items.map((item) => (
            <div key={item.id} className="text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="font-medium truncate">{item.nombre}</span>
                <span className="tabular-nums font-bold shrink-0">S/ {item.subtotal.toFixed(2)}</span>
              </div>
              <div className="text-[10px] text-[#6B7A72] tabular-nums">
                {item.cantidad} × S/ {item.precio_unitario.toFixed(2)} ({item.sku})
                {item.cantidad_devuelta > 0 && (
                  <span className="ml-2 text-[#B45309] font-semibold">
                    · Devuelto: {item.cantidad_devuelta}
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Totales SUNAT */}
      <div className="space-y-1 text-[11px] tabular-nums">
        <div className="flex justify-between text-[#6B7A72]">
          <span>Op. Gravada:</span>
          <span>S/ {venta.subtotal.toFixed(2)}</span>
        </div>
        <div className="flex justify-between text-[#6B7A72]">
          <span>I.G.V. (18%):</span>
          <span>S/ {venta.impuesto.toFixed(2)}</span>
        </div>
        <div className="flex justify-between font-bold text-[13px] border-t border-[#16201C] pt-1.5 mt-1">
          <span>TOTAL PAGADO:</span>
          <span>S/ {venta.total.toFixed(2)}</span>
        </div>
      </div>

      {/* Voucher de Pago / Culqi */}
      {venta.pagos.length > 0 && (
        <div className="bg-[#FAFAF7] border border-[#E7E5DF] p-2.5 rounded-[4px] text-[10px] space-y-1 tabular-nums">
          <span className="font-bold text-[#16201C] uppercase tracking-wider block">
            {pagoCulqi ? 'Voucher Electrónico Culqi / Pago' : 'Detalle de Pago'}
          </span>
          {venta.pagos.map((p) => (
            <div key={p.id} className="flex justify-between gap-2">
              <span className="truncate">
                {p.metodo === 'CULQI'
                  ? 'TARJETA (CULQI)'
                  : p.metodo === 'TRANSFERENCIA'
                    ? 'YAPE / PLIN / TRANSF.'
                    : p.metodo}{' '}
                {p.referencia ? `· Op: ${p.referencia}` : ''}
              </span>
              <span className="font-bold shrink-0">S/ {p.monto.toFixed(2)}</span>
            </div>
          ))}
          {vuelto !== undefined && vuelto > 0 && (
            <div className="flex justify-between text-[#2E7D32] font-semibold">
              <span>Vuelto entregado:</span>
              <span>S/ {vuelto.toFixed(2)}</span>
            </div>
          )}
          {pagoCulqi && (
            <p className="text-[9px] text-[#6B7A72] pt-0.5">
              {isCulqiSandbox
                ? 'Entorno Culqi Sandbox (simulación de pruebas; sin cargo bancario real).'
                : 'Transacción electrónica aprobada vía Culqi Gateway.'}
            </p>
          )}
        </div>
      )}

      {/* Notas de Crédito asociadas (bloqueo contra reuso) */}
      {devoluciones.length > 0 && (
        <div className="p-2.5 rounded-[4px] bg-amber-50 border border-amber-200 text-[10px] space-y-1 tabular-nums">
          <span className="font-bold text-amber-900 uppercase block">
            Notas de Crédito Asociadas (Comprobante liquidado/parcial):
          </span>
          {devoluciones.map((dev) => (
            <div key={dev.id} className="flex items-center justify-between gap-2">
              <span>
                {dev.numero_nc} · {dev.motivo_tipo} (-S/ {dev.monto_total.toFixed(2)})
              </span>
              <a
                href={`/api/comprobantes/${venta.id}/xml?devolucionId=${dev.id}`}
                download
                className="underline font-semibold text-[#16201C] print:hidden shrink-0"
              >
                XML NC
              </a>
            </div>
          ))}
        </div>
      )}

      {/* QR SUNAT Escaneable */}
      <div className="text-center space-y-1.5 pt-2.5 border-t border-dashed border-[#E7E5DF]">
        {isOffline ? (
          <p className="text-[10px] text-[#B45309] font-medium py-1">
            Comprobante en cola offline. El QR SUNAT y XML definitivo se generan al sincronizar con el servidor.
          </p>
        ) : (
          <div className="flex justify-center">
            <SunatQrCode
              value={buildSunatQrPayload({
                rucEmisor: venta.negocio.ruc,
                serie: venta.serie,
                correlativo: venta.correlativo,
                impuesto: venta.impuesto,
                total: venta.total,
                fechaIso: venta.fecha,
                clienteTipoDoc: venta.cliente.tipo_documento,
                clienteNumDoc: venta.cliente.documento,
              })}
              size={112}
            />
          </div>
        )}
        <p className="text-[9px] text-[#6B7A72] leading-tight">
          Representación impresa de la {tipoLabel}. Consulta CPE en: https://cpe.sunat.gob.pe
        </p>
      </div>

      {/* Reglas de devolución y método anti-boleta tirada */}
      <div className="pt-2 border-t border-dashed border-[#E7E5DF] text-[9px] text-[#6B7A72] space-y-1 leading-snug">
        <div className="flex items-center gap-1 font-bold text-[#16201C] text-[10px]">
          <ShieldCheck size={12} className="text-[#2A7A4C] shrink-0" />
          <span>Reglas de Devolución y Control Anti-Boleta Extraviada</span>
        </div>
        <p>
          • <strong>Plazo comercial:</strong> hasta{' '}
          <strong>{venta.negocio.politica_reembolso_dias} días</strong> calendario.{' '}
          {venta.negocio.exigir_empaque_sellado
            ? 'Por desistimiento o cambio se exige producto físico sin uso y empaque sellado original.'
            : 'Sujeto a inspección física en mostrador.'}{' '}
          Fallas de fábrica cubiertas por garantía legal INDECOPI.
        </p>
        <p>
          • <strong>Protección contra boleta tirada / encontrada:</strong> el comprobante indica mercadería entregada en mostrador; este ticket por sí solo <strong>no autoriza</strong> retirar productos ni dinero sin entrega física del artículo. El código completo se oculta del papel impreso y toda Nota de Crédito exige DNI/RUC (coincidente en boletas nominativas/facturas), validación en caja y extorno al medio de pago original. Cada canje anula el ticket en sistema.
        </p>
        {venta.negocio.politica_reembolso_texto && (
          <p className="italic">{venta.negocio.politica_reembolso_texto}</p>
        )}
      </div>
    </div>
  )
}
