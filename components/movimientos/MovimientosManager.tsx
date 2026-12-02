'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, History, Search, ChevronLeft, ChevronRight, X } from '../ui/icons'
import { NuevoMovimientoDrawer } from './NuevoMovimientoDrawer'
import type { MovimientoRow } from '../../lib/queries/movimientos'

interface Props {
  movimientos: MovimientoRow[]
  total: number
  page?: number
  totalPages?: number
  pageSize?: number
  productos: { id: string; nombre: string; sku: string; stock: number }[]
  almacenes: { id: string; nombre: string }[]
  stockPorAlmacen?: Record<string, Record<string, number>>
  tipoActual: string
  qActual?: string
}

export function MovimientosManager({
  movimientos,
  total,
  page = 1,
  totalPages = 1,
  pageSize = 25,
  productos,
  almacenes,
  stockPorAlmacen,
  tipoActual,
  qActual = '',
}: Props) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchInput, setSearchInput] = useState(qActual)
  const [prevQActual, setPrevQActual] = useState(qActual)
  const router = useRouter()

  if (prevQActual !== qActual) {
    setPrevQActual(qActual)
    setSearchInput(qActual)
  }

  const tipoBadge = (tipoItem: string) => {
    switch (tipoItem) {
      case 'ENTRADA':
        return 'text-[#2E7D32]'
      case 'SALIDA':
        return 'text-[#16201C]'
      case 'AJUSTE':
        return 'text-[#E8A33D]'
      case 'TRANSFERENCIA':
        return 'text-[#1565C0]'
      default:
        return 'text-[#6B7A72]'
    }
  }

  const navigateWithParams = (nextTipo: string, nextQ: string, nextPage: number) => {
    const params = new URLSearchParams()
    if (nextTipo && nextTipo !== 'TODOS') params.set('tipo', nextTipo)
    if (nextQ.trim()) params.set('q', nextQ.trim())
    if (nextPage > 1) params.set('page', String(nextPage))
    const qs = params.toString()
    router.push(qs ? `/admin/movimientos?${qs}` : '/admin/movimientos')
  }

  const handleFilterTipo = (t: string) => {
    navigateWithParams(t, qActual, 1)
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    navigateWithParams(tipoActual, searchInput, 1)
  }

  const from = total > 0 ? (page - 1) * pageSize + 1 : 0
  const to = Math.min(page * pageSize, total)
  const safeTotalPages = Math.max(totalPages, 1)

  return (
    <div className="space-y-4 font-sans">
      {/* Barra de Filtros, Buscador y Acción */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto text-[12px]">
            {(['TODOS', 'ENTRADA', 'SALIDA', 'AJUSTE', 'TRANSFERENCIA'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => handleFilterTipo(t)}
                className={`px-3 py-1 rounded-[6px] border font-medium transition-colors cursor-pointer ${
                  tipoActual === t
                    ? 'border-[#16201C] bg-[#16201C] text-white'
                    : 'border-[#E7E5DF] bg-white text-[#6B7A72] hover:border-[#16201C] hover:text-[#16201C]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <Search size={13} className="absolute left-2.5 text-[#6B7A72] pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por motivo..."
              aria-label="Buscar movimiento por motivo"
              className="pl-8 pr-7 py-1 text-[12px] rounded-[6px] border border-[#E7E5DF] bg-white text-[#16201C] focus:outline-none focus:border-[#16201C] w-48 sm:w-56"
            />
            {qActual && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('')
                  navigateWithParams(tipoActual, '', 1)
                }}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 text-[#6B7A72] hover:text-[#16201C]"
              >
                <X size={12} />
              </button>
            )}
          </form>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[13px] font-medium transition-colors cursor-pointer self-start lg:self-auto"
        >
          <Plus size={14} />
          <span>Nuevo Movimiento</span>
        </button>
      </div>

      {/* Tabla Kardex */}
      <div className="bg-white rounded-[8px] border border-[#E7E5DF] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-[#FAFAF7] border-b border-[#E7E5DF] text-[#6B7A72] text-[11px] uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-3.5">Tipo</th>
                <th className="py-2.5 px-3.5">Motivo / Operación</th>
                <th className="py-2.5 px-3.5">Origen</th>
                <th className="py-2.5 px-3.5">Destino</th>
                <th className="py-2.5 px-3.5 text-center">Ítems</th>
                <th className="py-2.5 px-3.5">Operador</th>
                <th className="py-2.5 px-3.5 text-right">Fecha y Hora</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5DF] text-[#16201C]">
              {movimientos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#6B7A72]">
                    <History size={28} className="mx-auto mb-2 text-[#6B7A72]/40" />
                    <p className="text-[13px] font-medium text-[#16201C]">No hay movimientos registrados en el Kardex</p>
                    <p className="text-[12px] text-[#6B7A72] mt-0.5 mb-3">
                      Las entradas, compras, salidas, ventas y ajustes de stock se auditarán aquí.
                    </p>
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[12px] font-medium"
                    >
                      <Plus size={13} />
                      <span>Registrar primer movimiento</span>
                    </button>
                  </td>
                </tr>
              ) : (
                movimientos.map((mov) => (
                  <tr key={mov.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 font-sans text-[11px] font-semibold ${tipoBadge(mov.tipo)}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        {mov.tipo}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 max-w-sm truncate font-medium">
                      {mov.motivo}
                      {mov.referencia_tipo && (
                        <span className="ml-2 text-[10px] text-[#6B7A72] font-sans font-medium">
                          [{mov.referencia_tipo}]
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3.5 text-[#6B7A72] whitespace-nowrap">
                      {mov.almacen_origen_nombre}
                    </td>
                    <td className="py-2.5 px-3.5 text-[#6B7A72] whitespace-nowrap">
                      {mov.almacen_destino_nombre}
                    </td>
                    <td className="py-2.5 px-3.5 text-center font-sans font-semibold tabular-nums">
                      {mov.total_items}
                    </td>
                    <td className="py-2.5 px-3.5 text-[#6B7A72] whitespace-nowrap">
                      {mov.usuario_nombre}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-sans text-[12px] text-[#6B7A72] whitespace-nowrap tabular-nums">
                      {new Date(mov.fecha).toLocaleString('es-PE', {
                        timeZone: 'America/Lima',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="px-3.5 py-2.5 bg-[#FAFAF7] border-t border-[#E7E5DF] flex items-center justify-between text-[12px] text-[#6B7A72] tabular-nums">
          <span>
            Mostrando <strong className="text-[#16201C]">{from}</strong> a{' '}
            <strong className="text-[#16201C]">{to}</strong> de{' '}
            <strong className="text-[#16201C]">{total}</strong> movimientos
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => navigateWithParams(tipoActual, qActual, page - 1)}
              aria-label="Página anterior"
              className="p-1.5 rounded-[4px] border border-[#E7E5DF] bg-white hover:bg-[#F4F3EF] disabled:opacity-35 disabled:cursor-not-allowed text-[#16201C] cursor-pointer"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="px-2 text-[11px]">
              {page} / {safeTotalPages}
            </span>
            <button
              type="button"
              disabled={page >= safeTotalPages}
              onClick={() => navigateWithParams(tipoActual, qActual, page + 1)}
              aria-label="Página siguiente"
              className="p-1.5 rounded-[4px] border border-[#E7E5DF] bg-white hover:bg-[#F4F3EF] disabled:opacity-35 disabled:cursor-not-allowed text-[#16201C] cursor-pointer"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      <NuevoMovimientoDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        productos={productos}
        almacenes={almacenes}
        stockPorAlmacen={stockPorAlmacen}
      />
    </div>
  )
}
