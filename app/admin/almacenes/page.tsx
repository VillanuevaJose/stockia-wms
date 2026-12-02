import { redirect } from 'next/navigation'
import { getAlmacenesList } from '../../../lib/queries/operaciones'
import { getHistorialComunicacionSedes } from '../../../lib/queries/sedes'
import { getEpodDataParaAlmacenes } from '../../../lib/actions/epod'
import { getActiveUserProfile } from '../../../lib/auth'
import { createClient } from '../../../lib/supabase/server'
import { ComunicacionSedesManager } from '../../../components/maestros/ComunicacionSedesManager'

export const dynamic = 'force-dynamic'

export default async function AlmacenesPage() {
  const profile = await getActiveUserProfile()
  if (!profile) redirect('/login')
  if (profile.rol === 'vendedor') redirect('/vendedor')

  const [almacenes, historial] = await Promise.all([
    getAlmacenesList(),
    getHistorialComunicacionSedes(),
  ])

  const epodMap = await getEpodDataParaAlmacenes(historial.map((h) => h.id))

  const supabase = await createClient()
  const { data: productos } = await supabase
    .from('productos')
    .select('id, nombre, sku')
    .eq('negocio_id', profile.negocio_id)
    .eq('activo', true)
    .order('nombre')

  return (
    <div className="space-y-6 font-sans">
      <div className="border-b border-[#E7E5DF] pb-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[28px] font-bold tracking-tight text-[#16201C] leading-[1.15]">
            Sedes, Logística e Intercomunicación
          </h1>
          <span className="font-sans text-[12px] text-[#6B7A72] tabular-nums">
            {almacenes.length} {almacenes.length === 1 ? 'sede conectada' : 'sedes conectadas'}
          </span>
        </div>
        <p className="text-[13px] text-[#6B7A72] mt-1">
          Panel de control de sedes físicas oficiales, órdenes de abastecimiento e historial de comunicación inter-sedes.
        </p>
      </div>

      <ComunicacionSedesManager
        almacenes={almacenes}
        historial={historial}
        productos={productos || []}
        userAlmacenId={profile.almacen_id}
        userRol={profile.rol}
        epodMap={epodMap}
      />
    </div>
  )
}
