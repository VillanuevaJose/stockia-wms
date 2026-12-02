import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getVentasList } from '../../../lib/queries/operaciones'
import { getActiveUserProfile } from '../../../lib/auth'
import { createClient } from '../../../lib/supabase/server'
import { Plus } from '../../../components/ui/icons'
import { VentasManager } from '../../../components/ventas/VentasManager'

export const dynamic = 'force-dynamic'

export default async function VentasPage() {
  const profile = await getActiveUserProfile()
  if (!profile) redirect('/login')

  const supabase = await createClient()
  const [ventas, { data: almacenes }] = await Promise.all([
    getVentasList(),
    supabase
      .from('almacen')
      .select('id, nombre')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false }),
  ])

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="border-b border-[#E7E5DF] pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-[28px] font-bold tracking-tight text-[#16201C] leading-[1.15]">
            Ventas, Tickets y Devoluciones
          </h1>
          <div className="flex items-center gap-3">
            <a
              href="/api/reportes/ventas?format=xlsx"
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[#E7E5DF] hover:border-[#16201C] bg-white text-[#16201C] text-[13px] font-medium transition-colors cursor-pointer"
            >
              Exportar Excel (.xlsx)
            </a>
            <Link
              href="/vendedor"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              <Plus size={14} />
              <span>Abrir Punto de Venta</span>
            </Link>
          </div>
        </div>
        <p className="text-[13px] text-[#6B7A72] mt-1">
          Historial de comprobantes electrónicos, tickets con QR SUNAT y gestión antifraude de Notas de Crédito.
        </p>
      </div>

      {/* Gestor Interactivo de Ventas */}
      <VentasManager
        ventas={ventas}
        almacenes={almacenes || []}
        userRole={profile.rol}
      />
    </div>
  )
}
