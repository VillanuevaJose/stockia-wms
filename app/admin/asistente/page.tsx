import { redirect } from 'next/navigation'
import { getActiveUserProfile } from '@/lib/auth'
import { getEmpresaContext } from '@/lib/assistant/tools'
import { AssistantChatCore } from '@/components/assistant/AssistantChatCore'
import { AssistantOrbIcon } from '@/components/ui/icons'

export const dynamic = 'force-dynamic'

export default async function AsistentePage() {
  const profile = await getActiveUserProfile()
  if (!profile) redirect('/login')

  const ctx = await getEmpresaContext(profile)

  return (
    <div className="space-y-5 font-sans">
      <div className="border-b border-[#E7E5DF] pb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-[#16201C] text-[#FAFAF7] border border-[#E8A33D] flex items-center justify-center shrink-0">
              <AssistantOrbIcon size={17} />
            </span>
            <h1 className="text-[26px] font-bold tracking-tight text-[#16201C] leading-[1.15]">
              Asistente IA de Stockia
            </h1>
          </div>
          <p className="text-[13px] text-[#6B7A72] mt-1">
            Ayuda directa para {ctx.empresaNombre} · Rol: {profile.rol} · {ctx.sedes.length}{' '}
            {ctx.sedes.length === 1 ? 'sede' : 'sedes'} activas.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 border border-[#E7E5DF] rounded-[10px] overflow-hidden shadow-xs bg-white h-[calc(100vh-225px)] min-h-[480px] flex flex-col">
          <AssistantChatCore
            userRole={profile.rol}
            initialEmpresaNombre={ctx.empresaNombre}
            variant="full"
          />
        </div>

        <aside className="lg:col-span-4 space-y-3">
          <div className="p-4 rounded-[8px] border border-[#E7E5DF] bg-white space-y-2.5">
            <h2 className="text-[13px] font-bold text-[#16201C]">
              ¿Qué puedes preguntarle?
            </h2>
            <ul className="text-[12px] text-[#6B7A72] space-y-2 leading-snug">
              <li>• Dónde entrar para vender, ver boletas, descargar archivos SUNAT o hacer devoluciones.</li>
              <li>• Cuánto vendió tu empresa hoy, en la última semana o este mes.</li>
              <li>• Qué productos tienen stock bajo o cuántas unidades hay en cada sede.</li>
              <li>• Reglas activas de cambios y devoluciones ({ctx.politicaDias} días).</li>
            </ul>
          </div>

          <div className="p-4 rounded-[8px] border border-[#E7E5DF] bg-[#FAFAF7] text-[11px] text-[#6B7A72] leading-relaxed">
            Este asistente responde únicamente sobre el uso de Stockia y los datos de{' '}
            <strong className="text-[#16201C]">{ctx.empresaNombre}</strong>. No comparte datos personales de clientes con proveedores externos.
          </div>
        </aside>
      </div>
    </div>
  )
}
