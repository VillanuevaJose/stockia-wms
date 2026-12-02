'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Search,
  Eye,
  Printer,
  X,
  ShoppingCart,
  Plus,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from '../ui/icons'
import type { VentaRow } from '@/lib/queries/operaciones'
import {
  obtenerDetalleVentaAction,
  obtenerDevolucionesVentaAction,
  registrarDevolucionAction,
  type DetalleVentaCompleto,
  type DevolucionDetalleCompleto,
} from '@/lib/actions/ventas'
import { SunatQrCode } from '@/lib/sunat/qr-sunat'
import { buildSunatQrPayload } from '@/lib/sunat/ubl-builder'

interface VentasManagerProps {
  ventas: VentaRow[]
  almacenes?: Array<{ id: string; nombre: string }>
  userRole?: 'admin' | 'almacenero' | 'vendedor'
}

export function VentasManager({
  ventas,
  almacenes = [],
  userRole = 'admin',
}: VentasManagerProps) {
  const router = useRouter()
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedEstado, setSelectedEstado] = useState<
    'TODOS' | 'PAGADA' | 'DEVOLUCION_PARCIAL' | 'PENDIENTE' | 'ANULADA'
  >('TODOS')
  const [selectedVenta, setSelectedVenta] = useState<DetalleVentaCompleto | null>(null)
  const [devolucionesVenta, setDevolucionesVenta] = useState<DevolucionDetalleCompleto[]>([])
  const [modalTab, setModalTab] = useState<'ticket' | 'devolucion'>('ticket')
  const [isLoadingDetalle, setIsLoadingDetalle] = useState(false)
  const [isPending, startTransition] = useTransition()

  // Estado del formulario de Devolución / Nota de Crédito
  const [devAlmacenId, setDevAlmacenId] = useState('')
  const [devMotivoTipo, setDevMotivoTipo] = useState<
    'DESISTIMIENTO' | 'CAMBIO' | 'DEFECTO_FABRICA' | 'ERROR_DESPACHO'
  >('DESISTIMIENTO')
  const [devMotivoDetalle, setDevMotivoDetalle] = useState('')
  const [devEstadoProducto, setDevEstadoProducto] = useState<
    'SELLADO_APTO' | 'ABIERTO_DEFECTUOSO' | 'DANADO_SIN_REINGRESO'
  >('SELLADO_APTO')
  const [checkComp, setCheckComp] = useState(false)
  const [checkFisico, setCheckFisico] = useState(false)
  const [checkSellado, setCheckSellado] = useState(false)
  const [solDocumento, setSolDocumento] = useState('')
  const [solNombre, setSolNombre] = useState('')
  const [codigoVerif, setCodigoVerif] = useState('')
  const [metodoReembolso, setMetodoReembolso] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'TARJETA' | 'CULQI'>('EFECTIVO')
  const [refReembolso, setRefReembolso] = useState('')
  const [cantidadesDevolver, setCantidadesDevolver] = useState<Record<string, number>>({})
  const [devFeedback, setDevFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null)

  const canEmitirNotaCredito = userRole === 'admin' || userRole === 'vendedor'

  // KPIs con cálculo estadístico y zona horaria de Perú (America/Lima)
  const ventasValidas = ventas.filter(
    (v) => v.estado === 'PAGADA' || v.estado === 'DEVOLUCION_PARCIAL'
  )
  const totalMonto = ventasValidas.reduce((acc, v) => acc + v.total, 0)
  const totalComprobantes = ventas.length
  const ticketPromedio = ventasValidas.length > 0 ? totalMonto / ventasValidas.length : 0

  const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
  const ventasHoy = ventas.filter((v) => {
    if (!v.fecha) return false
    const fechaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(
      new Date(v.fecha)
    )
    return fechaLima === hoyLima
  }).length

  const filteredVentas = ventas.filter((v) => {
    const matchesEstado = selectedEstado === 'TODOS' || v.estado === selectedEstado
    const searchLower = searchTerm.toLowerCase().trim()
    const matchesSearch =
      !searchLower ||
      v.numero_comprobante.toLowerCase().includes(searchLower) ||
      v.cliente_nombre.toLowerCase().includes(searchLower) ||
      v.vendedor_nombre.toLowerCase().includes(searchLower)
    return matchesEstado && matchesSearch
  })

  const resetDevolucionForm = (venta: DetalleVentaCompleto) => {
    setDevAlmacenId(venta.almacen_id || almacenes[0]?.id || '')
    setDevMotivoTipo('DESISTIMIENTO')
    setDevMotivoDetalle('')
    setDevEstadoProducto('SELLADO_APTO')
    setCheckComp(false)
    setCheckFisico(false)
    setCheckSellado(false)
    setSolDocumento(venta.cliente.documento || '')
    setSolNombre(venta.cliente.nombre !== 'Público General' ? venta.cliente.nombre : '')
    setCodigoVerif('')
    setMetodoReembolso('EFECTIVO')
    setRefReembolso('')
    setDevFeedback(null)

    const initialQty: Record<string, number> = {}
    for (const it of venta.items) {
      const disponible = Math.max(0, it.cantidad - it.cantidad_devuelta)
      initialQty[it.id] = disponible > 0 ? Math.min(1, disponible) : 0
    }
    setCantidadesDevolver(initialQty)
  }

  const abrirDetalle = (id: string, tab: 'ticket' | 'devolucion' = 'ticket') => {
    setIsLoadingDetalle(true)
    startTransition(async () => {
      const [res, devs] = await Promise.all([
        obtenerDetalleVentaAction(id),
        obtenerDevolucionesVentaAction(id),
      ])
      if (res.success && res.venta) {
        setSelectedVenta(res.venta)
        setDevolucionesVenta(devs)
        resetDevolucionForm(res.venta)
        setModalTab(tab)
      } else {
        alert(res.error || 'No se pudo cargar el comprobante')
      }
      setIsLoadingDetalle(false)
    })
  }

  const handlePrint = () => {
    window.print()
  }

  const handleRegistrarDevolucion = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedVenta) return
    setDevFeedback(null)

    const detalles = Object.entries(cantidadesDevolver)
      .filter(([, q]) => q > 0)
      .map(([detalle_venta_id, cantidad]) => ({ detalle_venta_id, cantidad }))

    if (detalles.length === 0) {
      setDevFeedback({ type: 'err', msg: 'Selecciona al menos una unidad a devolver.' })
      return
    }

    startTransition(async () => {
      const res = await registrarDevolucionAction({
        venta_id: selectedVenta.id,
        almacen_id: devAlmacenId || selectedVenta.almacen_id,
        motivo_tipo: devMotivoTipo,
        motivo_detalle: devMotivoDetalle,
        estado_producto: devEstadoProducto,
        checklist: {
          comprobante_presente: checkComp,
          producto_fisico_recibido: checkFisico,
          empaque_sellado: checkSellado,
        },
        solicitante_documento: solDocumento,
        solicitante_nombre: solNombre,
        codigo_verificacion: codigoVerif.trim() || undefined,
        metodo_reembolso: metodoReembolso,
        referencia_reembolso: refReembolso.trim() || undefined,
        detalles,
      })

      if (!res.success) {
        setDevFeedback({ type: 'err', msg: res.error || 'No se pudo emitir la Nota de Crédito.' })
        return
      }

      setDevFeedback({
        type: 'ok',
        msg: `Nota de Crédito ${res.numero_nc} emitida por S/ ${(res.monto_total ?? 0).toFixed(2)}. ${
          res.reingresa_stock
            ? 'Mercadería reingresada al stock vendible en Kardex 13.1.'
            : 'Registrada en cuarentena/garantía sin reingreso a stock vendible.'
        }`,
      })

      const [updatedVenta, updatedDevs] = await Promise.all([
        obtenerDetalleVentaAction(selectedVenta.id),
        obtenerDevolucionesVentaAction(selectedVenta.id),
      ])
      if (updatedVenta.success && updatedVenta.venta) {
        setSelectedVenta(updatedVenta.venta)
        resetDevolucionForm(updatedVenta.venta)
      }
      setDevolucionesVenta(updatedDevs)
      router.refresh()
    })
  }

  const estadoBadge = (estado: string) => {
    switch (estado) {
      case 'PAGADA':
        return 'text-[#2E7D32] bg-[#E8F5E9] border-[#C8E6C9]'
      case 'DEVOLUCION_PARCIAL':
        return 'text-[#B45309] bg-amber-50 border-amber-200'
      case 'PENDIENTE':
        return 'text-[#E8A33D] bg-[#FFF8E1] border-[#FFE082]'
      case 'ANULADA':
        return 'text-[#D32F2F] bg-[#FFEBEE] border-[#FFCDD2]'
      default:
        return 'text-[#6B7A72] bg-[#FAFAF7] border-[#E7E5DF]'
    }
  }

  const totalDevolucionCalculado = selectedVenta
    ? selectedVenta.items.reduce((acc, item) => {
        const q = cantidadesDevolver[item.id] || 0
        return acc + q * item.precio_unitario
      }, 0)
    : 0

  return (
    <div className="space-y-6 font-sans">
      {/* Resumen KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-[8px] border border-[#E7E5DF]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
            Total Recaudado
          </span>
          <p className="text-[20px] font-bold text-[#16201C] font-sans tabular-nums mt-1">
            S/ {totalMonto.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-[8px] border border-[#E7E5DF]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
            Comprobantes Totales
          </span>
          <p className="text-[20px] font-bold text-[#16201C] font-sans tabular-nums mt-1">
            {totalComprobantes}
          </p>
        </div>
        <div className="bg-white p-4 rounded-[8px] border border-[#E7E5DF]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
            Ticket Promedio
          </span>
          <p className="text-[20px] font-bold text-[#16201C] font-sans tabular-nums mt-1">
            S/ {ticketPromedio.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-[8px] border border-[#E7E5DF]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
            Ventas Hoy
          </span>
          <p className="text-[20px] font-bold text-[#2E7D32] font-sans tabular-nums mt-1">
            {ventasHoy}
          </p>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-[8px] border border-[#E7E5DF]">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7A72]" />
          <input
            type="text"
            placeholder="Buscar por comprobante (B001-..., F001-...), cliente o vendedor..."
            aria-label="Buscar comprobante"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-[13px] rounded-[6px] border border-[#E7E5DF] focus:border-[#16201C] focus:outline-none bg-white text-[#16201C] placeholder:text-[#6B7A72]/60"
          />
        </div>
        <div className="flex items-center gap-1 overflow-x-auto">
          {(['TODOS', 'PAGADA', 'DEVOLUCION_PARCIAL', 'PENDIENTE', 'ANULADA'] as const).map((est) => (
            <button
              key={est}
              type="button"
              onClick={() => setSelectedEstado(est)}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] transition-colors cursor-pointer whitespace-nowrap ${
                selectedEstado === est
                  ? 'bg-[#16201C] text-white'
                  : 'bg-[#FAFAF7] hover:bg-[#E7E5DF] text-[#6B7A72]'
              }`}
            >
              {est === 'TODOS'
                ? 'Todos'
                : est === 'DEVOLUCION_PARCIAL'
                  ? 'Devolución parcial'
                  : est.charAt(0) + est.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Tabla de Ventas */}
      <div className="bg-white rounded-[8px] border border-[#E7E5DF] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-[#FAFAF7] border-b border-[#E7E5DF] text-[#6B7A72] text-[11px] uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-3.5">Comprobante</th>
                <th className="py-2.5 px-3.5">Cliente</th>
                <th className="py-2.5 px-3.5">Vendedor</th>
                <th className="py-2.5 px-3.5 text-right">Total</th>
                <th className="py-2.5 px-3.5 text-center">Estado</th>
                <th className="py-2.5 px-3.5 text-right">Fecha y Hora</th>
                <th className="py-2.5 px-3.5 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5DF] text-[#16201C]">
              {filteredVentas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#6B7A72]">
                    <ShoppingCart size={28} className="mx-auto mb-2 text-[#6B7A72]/40" />
                    <p className="text-[13px] font-medium text-[#16201C]">
                      {ventas.length === 0 ? 'No hay ventas registradas aún' : 'No se encontraron comprobantes'}
                    </p>
                    <p className="text-[12px] text-[#6B7A72] mt-0.5 mb-3">
                      {ventas.length === 0
                        ? 'Las ventas emitidas desde el Punto de Venta aparecerán reflejadas aquí.'
                        : 'Intenta ajustando el término de búsqueda o el filtro de estado.'}
                    </p>
                    {ventas.length === 0 && (
                      <Link
                        href="/vendedor"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[12px] font-medium"
                      >
                        <Plus size={13} />
                        <span>Emitir primera venta</span>
                      </Link>
                    )}
                  </td>
                </tr>
              ) : (
                filteredVentas.map((v) => (
                  <tr key={v.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-2.5 px-3.5 font-sans font-semibold whitespace-nowrap tabular-nums">
                      {v.numero_comprobante}
                    </td>
                    <td className="py-2.5 px-3.5 max-w-xs truncate text-[#16201C]">
                      {v.cliente_nombre}
                    </td>
                    <td className="py-2.5 px-3.5 text-[#6B7A72] whitespace-nowrap">
                      {v.vendedor_nombre}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-sans font-bold tabular-nums">
                      S/ {v.total.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[4px] border text-[11px] font-medium ${estadoBadge(
                          v.estado
                        )}`}
                      >
                        {v.estado === 'DEVOLUCION_PARCIAL' ? 'DEVOLUCIÓN PARCIAL' : v.estado}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-sans text-[12px] text-[#6B7A72] whitespace-nowrap tabular-nums">
                      {new Date(v.fecha).toLocaleString('es-PE', {
                        timeZone: 'America/Lima',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => abrirDetalle(v.id, 'ticket')}
                          disabled={isLoadingDetalle && isPending}
                          title="Ver detalle y reimprimir ticket"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-[#16201C] bg-[#FAFAF7] hover:bg-[#E7E5DF] border border-[#E7E5DF] rounded-[4px] transition-colors cursor-pointer"
                        >
                          <Eye size={13} />
                          <span>Ticket</span>
                        </button>
                        {canEmitirNotaCredito && v.estado !== 'ANULADA' && (
                          <button
                            type="button"
                            onClick={() => abrirDetalle(v.id, 'devolucion')}
                            disabled={isLoadingDetalle && isPending}
                            title="Gestionar devolución y emitir Nota de Crédito"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-[#B45309] bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-[4px] transition-colors cursor-pointer"
                          >
                            <RotateCcw size={12} />
                            <span>Devolver</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Ticket Térmico 80mm / Devolución & Nota de Crédito */}
      {selectedVenta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Comprobante ${selectedVenta.numero_comprobante}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
        >
          <style>{`
            @media print {
              body * { visibility: hidden !important; }
              #print-area, #print-area * { visibility: visible !important; }
              #print-area {
                position: fixed !important;
                left: 0 !important;
                top: 0 !important;
                width: 80mm !important;
                margin: 0 !important;
                padding: 10px !important;
                background: white !important;
                box-shadow: none !important;
              }
            }
          `}</style>
          <div className="bg-white rounded-[10px] border border-[#E7E5DF] shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header Modal */}
            <div className="p-3.5 border-b border-[#E7E5DF] flex items-center justify-between gap-2 bg-[#FAFAF7]">
              <div className="flex items-center gap-2">
                <Printer size={16} className="text-[#16201C]" />
                <span className="text-[13px] font-bold text-[#16201C] tabular-nums">
                  Comprobante {selectedVenta.numero_comprobante}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setModalTab('ticket')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-[4px] cursor-pointer ${
                    modalTab === 'ticket'
                      ? 'bg-[#16201C] text-white'
                      : 'text-[#6B7A72] hover:text-[#16201C]'
                  }`}
                >
                  Ticket & QR
                </button>
                {canEmitirNotaCredito && (
                  <button
                    type="button"
                    onClick={() => setModalTab('devolucion')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-[4px] cursor-pointer ${
                      modalTab === 'devolucion'
                        ? 'bg-[#16201C] text-white'
                        : 'text-[#6B7A72] hover:text-[#16201C]'
                    }`}
                  >
                    Devolución / NC ({devolucionesVenta.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedVenta(null)}
                  aria-label="Cerrar modal"
                  className="text-[#6B7A72] hover:text-[#16201C] p-1 rounded hover:bg-[#E7E5DF] transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {modalTab === 'ticket' ? (
              <div
                id="print-area"
                className="p-5 overflow-y-auto space-y-4 font-sans text-[12px] text-[#16201C]"
              >
                {/* Encabezado Ticket con datos fiscales reales */}
                <div className="text-center space-y-1 border-b border-dashed border-[#E7E5DF] pb-3">
                  <p className="font-bold text-[14px] uppercase">{selectedVenta.negocio.nombre}</p>
                  <p className="text-[11px] text-[#6B7A72]">{selectedVenta.almacen.nombre}</p>
                  {selectedVenta.negocio.direccion && (
                    <p className="text-[10px] text-[#6B7A72]">{selectedVenta.negocio.direccion}</p>
                  )}
                  <p className="text-[11px] text-[#6B7A72] tabular-nums">
                    R.U.C. {selectedVenta.negocio.ruc || 'No registrado'}
                  </p>
                  <div className="pt-2">
                    <span className="font-bold border border-[#16201C] px-2 py-0.5 text-[11px] tabular-nums">
                      {selectedVenta.serie.startsWith('F')
                        ? 'FACTURA ELECTRÓNICA'
                        : 'BOLETA DE VENTA ELECTRÓNICA'}
                      : {selectedVenta.numero_comprobante}
                    </span>
                  </div>
                </div>

                {/* Metadatos */}
                <div className="text-[11px] space-y-1 border-b border-dashed border-[#E7E5DF] pb-3 tabular-nums">
                  <p>
                    <span className="text-[#6B7A72]">Fecha:</span>{' '}
                    {new Date(selectedVenta.fecha).toLocaleString('es-PE', { timeZone: 'America/Lima' })}
                  </p>
                  <p>
                    <span className="text-[#6B7A72]">Cliente:</span> {selectedVenta.cliente.nombre}
                  </p>
                  {selectedVenta.cliente.documento && (
                    <p>
                      <span className="text-[#6B7A72]">Doc:</span> {selectedVenta.cliente.documento}
                    </p>
                  )}
                  <p>
                    <span className="text-[#6B7A72]">Cajero:</span> {selectedVenta.vendedor.nombre}
                  </p>
                  <p>
                    <span className="text-[#6B7A72]">Estado:</span> {selectedVenta.estado}
                  </p>
                  {selectedVenta.codigo_verificacion && (
                    <p>
                      <span className="text-[#6B7A72]">Cód. Verificación:</span>{' '}
                      <strong>{selectedVenta.codigo_verificacion}</strong>
                    </p>
                  )}
                </div>

                {/* Tabla de Items */}
                <div className="space-y-2 border-b border-dashed border-[#E7E5DF] pb-3">
                  <div className="flex justify-between text-[10px] text-[#6B7A72] font-bold uppercase">
                    <span>Cant x Prod</span>
                    <span>Total</span>
                  </div>
                  {selectedVenta.items.length === 0 ? (
                    <p className="text-[11px] text-[#6B7A72] italic">Sin detalle registrado</p>
                  ) : (
                    selectedVenta.items.map((item) => (
                      <div key={item.id} className="text-[11px]">
                        <div className="flex justify-between">
                          <span className="font-medium truncate max-w-[240px]">{item.nombre}</span>
                          <span className="tabular-nums font-bold">S/ {item.subtotal.toFixed(2)}</span>
                        </div>
                        <div className="text-[10px] text-[#6B7A72] tabular-nums">
                          {item.cantidad} x S/ {item.precio_unitario.toFixed(2)} ({item.sku})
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

                {/* Totales */}
                <div className="space-y-1 text-[11px] pt-1 tabular-nums">
                  <div className="flex justify-between text-[#6B7A72]">
                    <span>Op. Gravada:</span>
                    <span>S/ {selectedVenta.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[#6B7A72]">
                    <span>I.G.V. (18%):</span>
                    <span>S/ {selectedVenta.impuesto.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[13px] border-t border-[#16201C] pt-1.5 mt-1">
                    <span>TOTAL:</span>
                    <span>S/ {selectedVenta.total.toFixed(2)}</span>
                  </div>
                </div>

                {/* Métodos de Pago */}
                {selectedVenta.pagos.length > 0 && (
                  <div className="bg-[#FAFAF7] p-2.5 rounded-[4px] text-[10px] space-y-1 tabular-nums">
                    <span className="font-bold text-[#6B7A72] uppercase tracking-wider block">
                      Método de Cobro:
                    </span>
                    {selectedVenta.pagos.map((p) => (
                      <div key={p.id} className="flex justify-between">
                        <span>
                          {p.metodo} {p.referencia ? `(${p.referencia})` : ''}
                        </span>
                        <span className="font-bold">S/ {p.monto.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Notas de Crédito emitidas si existen */}
                {devolucionesVenta.length > 0 && (
                  <div className="p-2.5 rounded-[4px] bg-amber-50 border border-amber-200 text-[10px] space-y-1 tabular-nums">
                    <span className="font-bold text-amber-900 uppercase block">
                      Notas de Crédito Asociadas:
                    </span>
                    {devolucionesVenta.map((dev) => (
                      <div key={dev.id} className="flex items-center justify-between">
                        <span>
                          {dev.numero_nc} · {dev.motivo_tipo} (-S/ {dev.monto_total.toFixed(2)})
                        </span>
                        <a
                          href={`/api/comprobantes/${selectedVenta.id}/xml?devolucionId=${dev.id}`}
                          download
                          className="underline font-semibold text-[#16201C]"
                        >
                          XML NC
                        </a>
                      </div>
                    ))}
                  </div>
                )}

                {/* Código QR Real Escaneable SUNAT */}
                <div className="text-center space-y-2 pt-3 border-t border-dashed border-[#E7E5DF]">
                  <div className="flex justify-center">
                    <SunatQrCode
                      value={buildSunatQrPayload({
                        rucEmisor: selectedVenta.negocio.ruc,
                        serie: selectedVenta.serie,
                        correlativo: selectedVenta.correlativo,
                        impuesto: selectedVenta.impuesto,
                        total: selectedVenta.total,
                        fechaIso: selectedVenta.fecha,
                        clienteTipoDoc: selectedVenta.cliente.tipo_documento,
                        clienteNumDoc: selectedVenta.cliente.documento,
                      })}
                      size={116}
                    />
                  </div>
                  <div className="text-[9px] text-[#6B7A72] leading-tight space-y-0.5">
                    <p className="font-bold text-[#16201C]">
                      Representación impresa de la{' '}
                      {selectedVenta.serie.startsWith('F')
                        ? 'FACTURA ELECTRÓNICA'
                        : 'BOLETA DE VENTA ELECTRÓNICA'}
                    </p>
                    <p>Plazo comercial cambios/devoluciones: {selectedVenta.negocio.politica_reembolso_dias} días con producto físico y comprobante.</p>
                    <p>Consulte validez en: https://cpe.sunat.gob.pe</p>
                  </div>
                </div>
              </div>
            ) : (
              /* Pestaña de Devolución y Nota de Crédito Antifraude */
              <div className="p-5 overflow-y-auto space-y-4 text-[12px] text-[#16201C]">
                {devFeedback && (
                  <div
                    role="status"
                    className={`p-3 rounded-[6px] border flex items-start gap-2 ${
                      devFeedback.type === 'ok'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-[#C93B3B]'
                    }`}
                  >
                    {devFeedback.type === 'ok' ? (
                      <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-[#2A7A4C]" />
                    ) : (
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    )}
                    <span>{devFeedback.msg}</span>
                  </div>
                )}

                {selectedVenta.estado === 'ANULADA' ? (
                  <div className="p-4 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] text-center text-[#6B7A72]">
                    Este comprobante ya fue anulado / devuelto en su totalidad.
                  </div>
                ) : (
                  <form id="devolucion-form" onSubmit={handleRegistrarDevolucion} className="space-y-4">
                    {/* Política comercial del negocio */}
                    <div className="p-3 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] space-y-1 text-[11px] text-[#6B7A72]">
                      <div className="flex items-center gap-1.5 font-semibold text-[#16201C]">
                        <ShieldCheck size={14} className="text-[#2A7A4C]" />
                        <span>
                          Política activa: {selectedVenta.negocio.politica_reembolso_dias} días ·{' '}
                          {selectedVenta.negocio.exigir_empaque_sellado
                            ? 'Empaque sellado obligatorio en cambio voluntario'
                            : 'Verificación física estándar'}
                        </span>
                      </div>
                      <p>
                        Control antifraude activo: ninguna persona puede reclamar reembolso solo con una boleta recogida o tirada sin entregar físicamente la mercadería, identificarse con DNI/RUC y validar el código del comprobante.
                      </p>
                    </div>

                    {/* Ítems a devolver */}
                    <div className="space-y-2">
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
                        1. Productos devueltos físicamente
                      </label>
                      <div className="divide-y divide-[#E7E5DF] border border-[#E7E5DF] rounded-[6px]">
                        {selectedVenta.items.map((item) => {
                          const restante = Math.max(0, item.cantidad - item.cantidad_devuelta)
                          return (
                            <div key={item.id} className="p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold truncate">{item.nombre}</div>
                                <div className="text-[11px] text-[#6B7A72] tabular-nums">
                                  S/ {item.precio_unitario.toFixed(2)} c/u · Disponible: {restante} de {item.cantidad}
                                </div>
                              </div>
                              <input
                                type="number"
                                min={0}
                                max={restante}
                                step="any"
                                disabled={restante <= 0}
                                value={cantidadesDevolver[item.id] ?? 0}
                                onChange={(e) => {
                                  const raw = Number(e.target.value)
                                  const clamped = Number.isFinite(raw)
                                    ? Math.min(restante, Math.max(0, raw))
                                    : 0
                                  setCantidadesDevolver((prev) => ({ ...prev, [item.id]: clamped }))
                                }}
                                aria-label={`Cantidad a devolver de ${item.nombre}`}
                                className="w-20 px-2 py-1 text-right tabular-nums border border-[#E7E5DF] rounded-[4px] bg-white disabled:opacity-40"
                              />
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Motivo y Estado Físico */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="dev-motivo-tipo" className="block text-[11px] font-semibold text-[#16201C] mb-1">
                          2. Motivo de devolución
                        </label>
                        <select
                          id="dev-motivo-tipo"
                          value={devMotivoTipo}
                          onChange={(e) => {
                            const val = e.target.value as typeof devMotivoTipo
                            setDevMotivoTipo(val)
                            if (val === 'DEFECTO_FABRICA') {
                              setDevEstadoProducto('ABIERTO_DEFECTUOSO')
                            } else {
                              setDevEstadoProducto('SELLADO_APTO')
                            }
                          }}
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 bg-white"
                        >
                          <option value="DESISTIMIENTO">Cliente ya no lo necesita (Desistimiento)</option>
                          <option value="CAMBIO">Cambio por otro producto / medida</option>
                          <option value="DEFECTO_FABRICA">Producto fallado / Garantía INDECOPI</option>
                          <option value="ERROR_DESPACHO">Error en despacho de tienda</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="dev-estado-prod" className="block text-[11px] font-semibold text-[#16201C] mb-1">
                          3. Estado del producto recibido
                        </label>
                        <select
                          id="dev-estado-prod"
                          value={devEstadoProducto}
                          onChange={(e) =>
                            setDevEstadoProducto(e.target.value as typeof devEstadoProducto)
                          }
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 bg-white"
                        >
                          <option value="SELLADO_APTO">Sellado y apto (Reingresa a stock Kardex)</option>
                          <option value="ABIERTO_DEFECTUOSO">Falla de fábrica (Cuarentena sin reingreso)</option>
                          <option value="DANADO_SIN_REINGRESO">Dañado (Merma sin reingreso a venta)</option>
                        </select>
                      </div>
                    </div>

                    {devMotivoTipo === 'DEFECTO_FABRICA' && (
                      <div className="p-2.5 rounded-[6px] bg-blue-50 border border-blue-200 text-[11px] text-blue-900">
                        Garantía legal INDECOPI: por falla de fábrica no se exige empaque sellado y la unidad pasa a cuarentena sin volver al stock vendible.
                      </div>
                    )}

                    {/* Checklist antifraude obligatorio */}
                    <div className="p-3 rounded-[6px] border border-[#E7E5DF] space-y-2 bg-[#FAFAF7]">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
                        4. Verificación presencial antifraude
                      </span>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkComp}
                          onChange={(e) => setCheckComp(e.target.checked)}
                        />
                        <span>Comprobante original validado en mostrador</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkFisico}
                          onChange={(e) => setCheckFisico(e.target.checked)}
                        />
                        <span>Producto físico entregado presencialmente (sin boleta sola)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkSellado}
                          onChange={(e) => setCheckSellado(e.target.checked)}
                        />
                        <span>
                          Empaque sellado e íntegro{' '}
                          {devMotivoTipo === 'DEFECTO_FABRICA' ? '(Opcional por garantía)' : '(Requerido)'}
                        </span>
                      </label>
                    </div>

                    {/* Identificación del solicitante y verificación */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="dev-doc" className="block text-[11px] font-semibold mb-1">
                          DNI / RUC Solicitante *
                        </label>
                        <input
                          id="dev-doc"
                          type="text"
                          required
                          minLength={6}
                          value={solDocumento}
                          onChange={(e) => setSolDocumento(e.target.value)}
                          placeholder="Ej. 45891234"
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="dev-nombre" className="block text-[11px] font-semibold mb-1">
                          Nombre Solicitante *
                        </label>
                        <input
                          id="dev-nombre"
                          type="text"
                          required
                          minLength={3}
                          value={solNombre}
                          onChange={(e) => setSolNombre(e.target.value)}
                          placeholder="Nombre completo"
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label htmlFor="dev-cod" className="block text-[11px] font-semibold mb-1">
                          Cód. Verificación Ticket
                        </label>
                        <input
                          id="dev-cod"
                          type="text"
                          value={codigoVerif}
                          onChange={(e) => setCodigoVerif(e.target.value.toUpperCase())}
                          placeholder={selectedVenta.codigo_verificacion ? 'Del ticket impreso' : 'Opcional'}
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 uppercase"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="dev-almacen" className="block text-[11px] font-semibold mb-1">
                          Sede receptora
                        </label>
                        <select
                          id="dev-almacen"
                          value={devAlmacenId}
                          onChange={(e) => setDevAlmacenId(e.target.value)}
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 bg-white"
                        >
                          {almacenes.length === 0 ? (
                            <option value={selectedVenta.almacen_id}>{selectedVenta.almacen.nombre}</option>
                          ) : (
                            almacenes.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.nombre}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="dev-metodo" className="block text-[11px] font-semibold mb-1">
                          Método reembolso
                        </label>
                        <select
                          id="dev-metodo"
                          value={metodoReembolso}
                          onChange={(e) =>
                            setMetodoReembolso(e.target.value as typeof metodoReembolso)
                          }
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5 bg-white"
                        >
                          <option value="EFECTIVO">Efectivo (Caja)</option>
                          <option value="TRANSFERENCIA">Transferencia / Yape / Plin</option>
                          <option value="TARJETA">Extorno Tarjeta</option>
                          <option value="CULQI">Reembolso Culqi</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="dev-ref" className="block text-[11px] font-semibold mb-1">
                          Referencia / Operación
                        </label>
                        <input
                          id="dev-ref"
                          type="text"
                          value={refReembolso}
                          onChange={(e) => setRefReembolso(e.target.value)}
                          placeholder="N° op. opcional"
                          className="w-full rounded-[6px] border border-[#E7E5DF] px-2.5 py-1.5"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="dev-detalle" className="block text-[11px] font-semibold mb-1">
                        Observación y sustento auditado *
                      </label>
                      <textarea
                        id="dev-detalle"
                        rows={2}
                        required
                        minLength={5}
                        value={devMotivoDetalle}
                        onChange={(e) => setDevMotivoDetalle(e.target.value)}
                        placeholder="Ej. Cliente devuelve producto sellado adquirido por error de medida..."
                        className="w-full rounded-[6px] border border-[#E7E5DF] p-2.5"
                      />
                    </div>

                    <div className="p-3 rounded-[6px] bg-[#FAFAF7] border border-[#E7E5DF] flex items-center justify-between">
                      <span className="text-[#6B7A72] font-medium">Total Nota de Crédito:</span>
                      <span className="text-[16px] font-bold tabular-nums">
                        S/ {totalDevolucionCalculado.toFixed(2)}
                      </span>
                    </div>
                  </form>
                )}

                {devolucionesVenta.length > 0 && (
                  <div className="pt-2 border-t border-[#E7E5DF] space-y-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7A72]">
                      Historial de Notas de Crédito ({devolucionesVenta.length})
                    </span>
                    <div className="space-y-1.5">
                      {devolucionesVenta.map((dev) => (
                        <div
                          key={dev.id}
                          className="p-2.5 rounded-[6px] border border-[#E7E5DF] flex items-center justify-between text-[11px] tabular-nums"
                        >
                          <div>
                            <div className="font-bold text-[#16201C]">
                              {dev.numero_nc} · -S/ {dev.monto_total.toFixed(2)}
                            </div>
                            <div className="text-[#6B7A72]">
                              Solicitante: {dev.solicitante_nombre} ({dev.solicitante_documento}) ·{' '}
                              {dev.reingresa_stock ? 'Reingresó a stock' : 'Cuarentena sin reingreso'}
                            </div>
                          </div>
                          <a
                            href={`/api/comprobantes/${selectedVenta.id}/xml?devolucionId=${dev.id}`}
                            download
                            className="px-2 py-1 rounded border border-[#E7E5DF] hover:border-[#16201C] font-semibold text-[#16201C]"
                          >
                            XML NC
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Footer Modal con acciones */}
            <div className="p-3.5 border-t border-[#E7E5DF] bg-[#FAFAF7] flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedVenta(null)}
                className="px-3 py-1.5 text-[12px] font-medium text-[#6B7A72] hover:text-[#16201C] rounded-[6px] transition-colors cursor-pointer"
              >
                Cerrar
              </button>
              {modalTab === 'ticket' ? (
                <>
                  <a
                    href={`/api/comprobantes/${selectedVenta.id}/xml`}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border border-[#E7E5DF] hover:border-[#16201C] bg-white text-[#16201C] rounded-[6px] transition-colors cursor-pointer"
                  >
                    <span>Descargar XML UBL 2.1</span>
                  </a>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium bg-[#16201C] hover:bg-[#2A3B34] text-white rounded-[6px] transition-colors cursor-pointer"
                  >
                    <Printer size={13} />
                    <span>Reimprimir Ticket</span>
                  </button>
                </>
              ) : (
                selectedVenta.estado !== 'ANULADA' && (
                  <button
                    type="submit"
                    form="devolucion-form"
                    disabled={isPending || totalDevolucionCalculado <= 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold bg-[#16201C] hover:bg-[#2A3B34] text-white rounded-[6px] disabled:opacity-40 cursor-pointer"
                  >
                    {isPending && <Loader2 size={13} className="animate-spin" />}
                    <span>Emitir Nota de Crédito y Reembolso</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
