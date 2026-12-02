import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getMovimientos, type MovimientoRow } from '../../../lib/queries/movimientos'
import { getKardexSunat131 } from '../../../lib/queries/kardex-sunat'
import { getActiveUserProfile } from '../../../lib/auth'
import { createClient } from '../../../lib/supabase/server'
import { MovimientosManager } from '../../../components/movimientos/MovimientosManager'
import { KardexSunatView } from '../../../components/kardex/KardexSunatView'

export const dynamic = 'force-dynamic'

interface MovimientosPageProps {
  searchParams: Promise<{
    tipo?: string
    q?: string
    page?: string
    tab?: string
    productoId?: string
    almacenId?: string
    periodo?: string
  }>
}

export default async function MovimientosPage({ searchParams }: MovimientosPageProps) {
  const profile = await getActiveUserProfile()
  if (!profile) redirect('/login')
  if (profile.rol === 'vendedor') redirect('/vendedor')

  const params = await searchParams
  const tab = params.tab || 'transacciones'
  const tipo = params.tipo || 'TODOS'
  const q = params.q || ''
  const rawPage = params.page ? Number.parseInt(params.page, 10) : 1
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1

  const supabase = await createClient()

  // Consultar productos, almacenes e inventario por sede en paralelo
  const [{ data: productos }, { data: almacenes }, { data: invRows }] = await Promise.all([
    supabase
      .from('productos')
      .select('id, nombre, sku, stock')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('nombre'),
    supabase
      .from('almacen')
      .select('id, nombre')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false }),
    supabase
      .from('inventario')
      .select('producto_id, almacen_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', profile.negocio_id),
  ])

  const stockPorAlmacen: Record<string, Record<string, number>> = {}
  const totalPorProducto: Record<string, number> = {}
  for (const row of invRows || []) {
    if (!row.almacen_id || !row.producto_id) continue
    if (!stockPorAlmacen[row.almacen_id]) stockPorAlmacen[row.almacen_id] = {}
    const qty = Number(row.stock_actual) || 0
    stockPorAlmacen[row.almacen_id][row.producto_id] = qty
    totalPorProducto[row.producto_id] = (totalPorProducto[row.producto_id] || 0) + qty
  }

  const productosFormatted = (productos || []).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    sku: p.sku || 'S/N',
    stock: totalPorProducto[p.id] ?? (Number(p.stock) || 0),
  }))

  const selectedProductoId = params.productoId || productosFormatted[0]?.id || ''
  const selectedAlmacenId = params.almacenId || 'TODOS'
  const selectedPeriodo = params.periodo || String(new Date().getFullYear())

  // Consulta condicional según pestaña activa
  let kardexSunatData = null
  let movimientosData: {
    movimientos: MovimientoRow[]
    total: number
    page: number
    totalPages: number
  } = { movimientos: [], total: 0, page: 1, totalPages: 1 }

  if (tab === 'sunat-13-1') {
    kardexSunatData = await getKardexSunat131({
      productoId: selectedProductoId,
      almacenId: selectedAlmacenId,
      periodo: selectedPeriodo,
    })
  } else {
    const res = await getMovimientos({
      tipo,
      q,
      page,
      pageSize: 25,
    })
    movimientosData = res
  }

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="border-b border-[#E7E5DF] pb-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#16201C] leading-[1.15]">
              Kardex y Movimientos
            </h1>
            <p className="text-[13px] text-[#6B7A72] mt-1">
              Trazabilidad transaccional y libro contable valorizado oficial de inventarios (SUNAT 13.1).
            </p>
          </div>

          {/* Selector de Pestaña Principal */}
          <div className="flex items-center gap-1 bg-[#FAFAF7] p-1 rounded-[8px] border border-[#E7E5DF] self-start sm:self-auto">
            <Link
              href="/admin/movimientos?tab=transacciones"
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] transition-colors ${
                tab !== 'sunat-13-1'
                  ? 'bg-[#16201C] text-white shadow-sm'
                  : 'text-[#6B7A72] hover:text-[#16201C]'
              }`}
            >
              Movimientos Operativos
            </Link>
            <Link
              href={`/admin/movimientos?tab=sunat-13-1${selectedProductoId ? `&productoId=${selectedProductoId}` : ''}`}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] transition-colors ${
                tab === 'sunat-13-1'
                  ? 'bg-[#16201C] text-white shadow-sm'
                  : 'text-[#6B7A72] hover:text-[#16201C]'
              }`}
            >
              Kardex Valorizado SUNAT 13.1
            </Link>
          </div>
        </div>
      </div>

      {/* Renderizado de Pestaña */}
      {tab === 'sunat-13-1' ? (
        <KardexSunatView
          data={kardexSunatData}
          productos={productosFormatted}
          almacenes={almacenes || []}
          selectedProductoId={selectedProductoId}
          selectedAlmacenId={selectedAlmacenId}
          selectedPeriodo={selectedPeriodo}
        />
      ) : (
        <MovimientosManager
          movimientos={movimientosData.movimientos}
          total={movimientosData.total}
          page={movimientosData.page}
          totalPages={movimientosData.totalPages}
          pageSize={25}
          productos={productosFormatted}
          almacenes={almacenes || []}
          stockPorAlmacen={stockPorAlmacen}
          tipoActual={tipo}
          qActual={q}
        />
      )}
    </div>
  )
}
