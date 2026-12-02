'use client'

import { useActionState, useState } from 'react'
import { Loader2, CheckCircle2 } from '../ui/icons'
import {
  actualizarConfiguracionAction,
  type ConfiguracionState,
} from '../../app/admin/configuracion/actions'

interface Props {
  negocio: {
    id: string
    nombre: string
    ruc: string | null
    direccion: string | null
    telefono: string | null
    email: string | null
    logo_url: string | null
    politica_reembolso_dias?: number
    exigir_empaque_sellado?: boolean
    permitir_devolucion_parcial?: boolean
    politica_reembolso_texto?: string | null
  }
}

const DEFAULT_POLICY_DRAFT =
  'BORRADOR — revisión de abogado colegiado: Cambios y devoluciones por desistimiento hasta 7 días calendario presentando el comprobante original y el producto físico en su empaque sellado, sin uso y con accesorios completos. Para productos con falla de fábrica aplica garantía legal conforme al Código de Protección y Defensa del Consumidor.'

export function ConfiguracionForm({ negocio }: Props) {
  const [state, formAction, isPending] = useActionState<ConfiguracionState | null, FormData>(
    actualizarConfiguracionAction,
    null
  )

  const [nombre, setNombre] = useState(negocio.nombre || '')
  const [ruc, setRuc] = useState(negocio.ruc || '')
  const [telefono, setTelefono] = useState(negocio.telefono || '')
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({})

  const handleTelefonoChange = (val: string) => {
    if (/[^\d\s\-\+]/.test(val)) {
      setClientErrors((prev) => ({
        ...prev,
        telefono: 'Error: solo se permiten números en el teléfono.',
      }))
    } else {
      setClientErrors((prev) => {
        const next = { ...prev }
        delete next.telefono
        return next
      })
    }
    setTelefono(val.replace(/\D/g, '').slice(0, 15))
  }

  const handleRucChange = (val: string) => {
    if (/[^\d]/.test(val)) {
      setClientErrors((prev) => ({
        ...prev,
        ruc: 'Error: el RUC solo debe contener números.',
      }))
    } else {
      setClientErrors((prev) => {
        const next = { ...prev }
        delete next.ruc
        return next
      })
    }
    setRuc(val.replace(/\D/g, '').slice(0, 11))
  }

  const handleNombreChange = (val: string) => {
    setNombre(val)
    if (val.trim().length >= 2) {
      setClientErrors((prev) => {
        const next = { ...prev }
        delete next.nombre
        return next
      })
    }
  }

  const errorNombre = clientErrors.nombre || state?.fieldErrors?.nombre
  const errorRuc = clientErrors.ruc || state?.fieldErrors?.ruc
  const errorTelefono = clientErrors.telefono || state?.fieldErrors?.telefono

  return (
    <div className="max-w-2xl bg-white rounded-[8px] border border-[#E7E5DF] p-6 space-y-6 font-sans">
      {state?.error && (
        <div className="p-3 rounded-[6px] bg-[#FFF5F5] border border-[#FFD6D6] text-[13px] text-[#C53030]">
          {state.error}
        </div>
      )}

      {state?.success && (
        <div className="p-3 rounded-[6px] bg-[#E8F5E9] border border-[#C8E6C9] text-[13px] text-[#2E7D32] flex items-center gap-2">
          <CheckCircle2 size={16} />
          <span>¡Datos de la empresa actualizados exitosamente!</span>
        </div>
      )}

      <form action={formAction} className="space-y-4" noValidate>
        {/* Nombre de la Empresa */}
        <div>
          <label htmlFor="cfg-nombre" className="block text-[12px] font-medium text-[#16201C] mb-1">
            Razón Social o Nombre Comercial *
          </label>
          <input
            id="cfg-nombre"
            name="nombre"
            value={nombre}
            onChange={(e) => handleNombreChange(e.target.value)}
            onBlur={() => {
              if (!nombre.trim()) {
                setClientErrors((prev) => ({ ...prev, nombre: 'El nombre comercial es obligatorio.' }))
              } else if (nombre.trim().length < 2) {
                setClientErrors((prev) => ({ ...prev, nombre: 'Debe tener al menos 2 caracteres.' }))
              }
            }}
            required
            aria-invalid={!!errorNombre}
            className={`w-full rounded-[6px] border px-3.5 py-2 text-[13px] text-[#16201C] focus:outline-none ${
              errorNombre
                ? 'border-[#C93B3B] focus:border-[#C93B3B] focus:ring-1 focus:ring-[#C93B3B]'
                : 'border-[#E7E5DF] focus:border-[#16201C]'
            }`}
          />
          {errorNombre && (
            <p role="alert" className="text-[11px] text-[#C93B3B] mt-1 font-medium">{errorNombre}</p>
          )}
        </div>

        {/* RUC */}
        <div>
          <label htmlFor="cfg-ruc" className="block text-[12px] font-medium text-[#16201C] mb-1">
            RUC <span className="text-[#6B7A72] font-normal">(11 dígitos numéricos)</span>
          </label>
          <input
            id="cfg-ruc"
            name="ruc"
            value={ruc}
            onChange={(e) => handleRucChange(e.target.value)}
            onBlur={() => {
              if (ruc.trim() && ruc.trim().length !== 11) {
                setClientErrors((prev) => ({ ...prev, ruc: 'El RUC debe tener exactamente 11 dígitos numéricos.' }))
              }
            }}
            maxLength={11}
            inputMode="numeric"
            placeholder="20123456789"
            aria-invalid={!!errorRuc}
            className={`w-full rounded-[6px] border px-3.5 py-2 text-[13px] text-[#16201C] font-sans tabular-nums focus:outline-none ${
              errorRuc
                ? 'border-[#C93B3B] focus:border-[#C93B3B] focus:ring-1 focus:ring-[#C93B3B]'
                : 'border-[#E7E5DF] focus:border-[#16201C]'
            }`}
          />
          {errorRuc && (
            <p role="alert" className="text-[11px] text-[#C93B3B] mt-1 font-medium">{errorRuc}</p>
          )}
        </div>

        {/* Dirección */}
        <div>
          <label htmlFor="cfg-direccion" className="block text-[12px] font-medium text-[#16201C] mb-1">
            Dirección Fiscal o Sede Central
          </label>
          <input
            id="cfg-direccion"
            name="direccion"
            defaultValue={negocio.direccion || ''}
            placeholder="Av. Nicolás de Piérola 1234, Lima"
            className="w-full rounded-[6px] border border-[#E7E5DF] px-3.5 py-2 text-[13px] text-[#16201C] focus:outline-none focus:border-[#16201C]"
          />
        </div>

        {/* Teléfono y Correo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="cfg-telefono" className="block text-[12px] font-medium text-[#16201C] mb-1">
              Teléfono de Contacto
            </label>
            <input
              id="cfg-telefono"
              name="telefono"
              value={telefono}
              onChange={(e) => handleTelefonoChange(e.target.value)}
              onBlur={() => {
                if (telefono.trim() && telefono.trim().length < 7) {
                  setClientErrors((prev) => ({ ...prev, telefono: 'El teléfono debe tener entre 7 y 15 dígitos.' }))
                }
              }}
              inputMode="numeric"
              placeholder="987654321"
              aria-invalid={!!errorTelefono}
              className={`w-full rounded-[6px] border px-3.5 py-2 text-[13px] text-[#16201C] font-sans tabular-nums focus:outline-none ${
                errorTelefono
                  ? 'border-[#C93B3B] focus:border-[#C93B3B] focus:ring-1 focus:ring-[#C93B3B]'
                : 'border-[#E7E5DF] focus:border-[#16201C]'
              }`}
            />
            {errorTelefono && (
              <p role="alert" className="text-[11px] text-[#C93B3B] mt-1 font-medium">{errorTelefono}</p>
            )}
          </div>

          <div>
            <label htmlFor="cfg-email" className="block text-[12px] font-medium text-[#16201C] mb-1">
              Correo Institucional
            </label>
            <input
              id="cfg-email"
              disabled
              value={negocio.email || ''}
              className="w-full rounded-[6px] border border-[#E7E5DF] bg-[#FAFAF7] px-3.5 py-2 text-[13px] text-[#6B7A72] font-sans cursor-not-allowed"
            />
          </div>
        </div>

        {/* Logo URL */}
        <div>
          <label htmlFor="cfg-logo" className="block text-[12px] font-medium text-[#16201C] mb-1">
            URL del Logo de la Empresa <span className="text-[#6B7A72] font-normal">(Opcional, https://)</span>
          </label>
          <input
            id="cfg-logo"
            name="logo_url"
            defaultValue={negocio.logo_url || ''}
            placeholder="https://ejemplo.com/logo.png"
            className="w-full rounded-[6px] border border-[#E7E5DF] px-3.5 py-2 text-[13px] text-[#16201C] font-sans focus:outline-none focus:border-[#16201C]"
          />
          {state?.fieldErrors?.logo_url && (
            <p role="alert" className="text-[11px] text-[#C93B3B] mt-1 font-medium">
              {state.fieldErrors.logo_url}
            </p>
          )}
        </div>

        {/* Política Comercial de Cambios, Devoluciones y Reembolsos */}
        <div className="pt-4 mt-4 border-t border-[#E7E5DF] space-y-3">
          <div>
            <h3 className="text-[14px] font-bold text-[#16201C]">
              Política Comercial de Reembolsos y Devoluciones
            </h3>
            <p className="text-[12px] text-[#6B7A72]">
              Define las reglas antifraude y plazos que se validan automáticamente al emitir Notas de Crédito desde Ventas.
            </p>
          </div>

          <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
            <strong>BORRADOR — revisión de abogado colegiado:</strong> La política por defecto aplica reglas preventivas estándar. Recuerda que ante falla de fábrica o idoneidad (INDECOPI) no se puede exigir empaque sellado, y en producción real en Perú debes exhibir un <strong>Libro de Reclamaciones</strong> visible.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-dias-reembolso" className="block text-[12px] font-medium text-[#16201C] mb-1">
                Plazo comercial (días calendario)
              </label>
              <input
                id="cfg-dias-reembolso"
                name="politica_reembolso_dias"
                type="number"
                min={0}
                max={90}
                defaultValue={negocio.politica_reembolso_dias ?? 7}
                className="w-full rounded-[6px] border border-[#E7E5DF] px-3.5 py-2 text-[13px] text-[#16201C] font-sans tabular-nums focus:outline-none focus:border-[#16201C]"
              />
              {state?.fieldErrors?.politica_reembolso_dias && (
                <p role="alert" className="text-[11px] text-[#C93B3B] mt-1 font-medium">
                  {state.fieldErrors.politica_reembolso_dias}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="inline-flex items-center gap-2 text-[12px] text-[#16201C] cursor-pointer">
                <input
                  type="checkbox"
                  name="exigir_empaque_sellado"
                  defaultChecked={negocio.exigir_empaque_sellado ?? true}
                />
                <span>Exigir empaque original sellado para desistimiento/cambio</span>
              </label>
              <label className="inline-flex items-center gap-2 text-[12px] text-[#16201C] cursor-pointer">
                <input
                  type="checkbox"
                  name="permitir_devolucion_parcial"
                  defaultChecked={negocio.permitir_devolucion_parcial ?? true}
                />
                <span>Permitir devolución parcial de ítems en una boleta</span>
              </label>
            </div>
          </div>

          <div>
            <label htmlFor="cfg-politica-texto" className="block text-[12px] font-medium text-[#16201C] mb-1">
              Texto visible para el comprobante y mostrador (BORRADOR)
            </label>
            <textarea
              id="cfg-politica-texto"
              name="politica_reembolso_texto"
              rows={3}
              defaultValue={negocio.politica_reembolso_texto || DEFAULT_POLICY_DRAFT}
              className="w-full rounded-[6px] border border-[#E7E5DF] px-3.5 py-2 text-[12px] text-[#16201C] focus:outline-none focus:border-[#16201C]"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E7E5DF] flex items-center justify-end">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white text-[13px] font-medium disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isPending && <Loader2 size={14} className="animate-spin" />}
            <span>Guardar Configuración</span>
          </button>
        </div>
      </form>
    </div>
  )
}
