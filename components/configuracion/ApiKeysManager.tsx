'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Check, CheckCircle2, KeyRound, Loader2, Plus, Trash2 } from '../ui/icons'
import {
  crearApiKeyAction,
  revocarApiKeyAction,
  type ApiKeyRow,
} from '@/lib/actions/api-keys'

interface ApiKeysManagerProps {
  initialKeys: ApiKeyRow[]
}

export function ApiKeysManager({ initialKeys }: ApiKeysManagerProps) {
  const router = useRouter()
  const [nombreNueva, setNombreNueva] = useState('')
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState(false)
  const [copiedCurlGet, setCopiedCurlGet] = useState(false)
  const [copiedCurlPost, setCopiedCurlPost] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [isPending, startTransition] = useTransition()

  const activeKeyDisplay = newlyCreatedKey || 'TU_API_KEY_GENERADA'

  const curlGetExample = `curl -X GET "https://tu-dominio.com/api/v1/inventario" \\
  -H "x-api-key: ${activeKeyDisplay}"`

  const curlPostExample = `curl -X POST "https://tu-dominio.com/api/v1/movimientos" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${activeKeyDisplay}" \\
  -d '{
    "tipo": "SALIDA",
    "motivo": "Despacho automatizado pedido web #4092",
    "items": [
      { "sku": "HER-004", "cantidad": 2 }
    ]
  }'`

  const copyToClipboard = (text: string, setCopied: (v: boolean) => void) => {
    void navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleCrearKey = (e: React.FormEvent) => {
    e.preventDefault()
    setFeedback(null)
    setNewlyCreatedKey(null)

    startTransition(async () => {
      const res = await crearApiKeyAction(nombreNueva)
      if (!res.success || !res.rawKey) {
        setFeedback({ type: 'error', message: res.error || 'No se pudo generar la clave.' })
        return
      }

      setNewlyCreatedKey(res.rawKey)
      setNombreNueva('')
      setFeedback({
        type: 'success',
        message: 'API Key generada. Cópiala ahora: por seguridad no volverá a mostrarse completa.',
      })
      router.refresh()
    })
  }

  const handleRevocar = (keyId: string, nombre: string) => {
    if (!confirm(`¿Revocar la API Key "${nombre}"? Las integraciones que la usen perderán acceso de inmediato.`)) {
      return
    }
    setFeedback(null)
    startTransition(async () => {
      const res = await revocarApiKeyAction(keyId)
      if (!res.success) {
        setFeedback({ type: 'error', message: res.error || 'No se pudo revocar la clave.' })
        return
      }
      setFeedback({ type: 'success', message: `Clave "${nombre}" revocada.` })
      router.refresh()
    })
  }

  return (
    <div className="space-y-6 font-sans">
      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-[8px] border text-[13px] flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#FAFAF7] border-[#2A7A4C] text-[#16201C]'
              : 'bg-[#FAFAF7] border-[#C93B3B] text-[#C93B3B]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={16} className="text-[#2A7A4C] shrink-0" />
          ) : (
            <AlertTriangle size={16} className="text-[#C93B3B] shrink-0" />
          )}
          <span className="font-medium">{feedback.message}</span>
        </div>
      )}

      {/* Generador y Lista de API Keys con hash SHA-256 */}
      <div className="bg-white p-5 rounded-[8px] border border-[#E7E5DF] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#16201C]">Claves de Acceso API B2B</h3>
            <p className="text-[12px] text-[#6B7A72] mt-0.5">
              Envía tu clave en la cabecera <span className="bg-[#FAFAF7] px-1.5 py-0.5 rounded border border-[#E7E5DF] text-[#16201C] font-semibold">x-api-key</span> para conectar ERPs, e-commerce o apps. Solo almacenamos su hash SHA-256 en base de datos.
            </p>
          </div>
          <span className="px-2.5 py-1 bg-[#FAFAF7] text-[#16201C] border border-[#E7E5DF] rounded-[4px] text-[11px] font-bold tabular-nums">
            {initialKeys.filter((k) => k.activo).length} ACTIVAS
          </span>
        </div>

        <form onSubmit={handleCrearKey} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={nombreNueva}
            onChange={(e) => setNombreNueva(e.target.value)}
            placeholder="Nombre de integración (ej. Tienda Shopify Lima)"
            aria-label="Nombre de la nueva API Key"
            required
            className="flex-1 rounded-[6px] border border-[#E7E5DF] px-3 py-2 text-[13px] text-[#16201C] focus:outline-none focus:border-[#16201C]"
          />
          <button
            type="submit"
            disabled={isPending || !nombreNueva.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-[13px] font-medium bg-[#16201C] hover:bg-[#2A3B34] text-white rounded-[6px] disabled:opacity-40 cursor-pointer"
          >
            {isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            <span>Generar API Key</span>
          </button>
        </form>

        {newlyCreatedKey && (
          <div className="p-3.5 rounded-[6px] bg-emerald-50 border border-emerald-200 space-y-2">
            <p className="text-[12px] font-semibold text-emerald-900">
              Guarda esta clave secreta ahora. No podrá mostrarse nuevamente:
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 text-[12px] font-semibold bg-white border border-emerald-200 px-3 py-2 rounded-[6px] text-[#16201C] select-all truncate tabular-nums">
                {newlyCreatedKey}
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(newlyCreatedKey, setCopiedKey)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-[12px] font-medium bg-[#16201C] text-white rounded-[6px] cursor-pointer"
              >
                {copiedKey ? (
                  <>
                    <Check size={14} />
                    <span>¡Copiada!</span>
                  </>
                ) : (
                  <span>Copiar Clave</span>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-[#E7E5DF] border border-[#E7E5DF] rounded-[6px]">
          {initialKeys.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-[#6B7A72]">
              Aún no has emitido claves B2B para esta empresa. Genera la primera arriba.
            </div>
          ) : (
            initialKeys.map((k) => (
              <div key={k.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <KeyRound size={14} className={k.activo ? 'text-[#2A7A4C]' : 'text-[#6B7A72]'} />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#16201C] truncate">{k.nombre}</div>
                    <div className="text-[11px] text-[#6B7A72] tabular-nums">
                      Prefijo: <strong className="text-[#16201C]">{k.key_prefix}</strong> · Creada:{' '}
                      {new Date(k.created_at).toLocaleDateString('es-PE', { timeZone: 'America/Lima' })}
                      {k.ultimo_uso_at && (
                        <>
                          {' '}
                          · Último uso:{' '}
                          {new Date(k.ultimo_uso_at).toLocaleDateString('es-PE', { timeZone: 'America/Lima' })}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {k.activo ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleRevocar(k.id, k.nombre)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-[#C93B3B] text-[11px] font-semibold hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 size={12} />
                    <span>Revocar</span>
                  </button>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-zinc-100 text-[#6B7A72] text-[11px] font-medium">
                    Revocada
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Documentación de Endpoints REST */}
      <div className="space-y-4">
        <h3 className="text-[16px] font-bold text-[#16201C]">Endpoints REST Disponibles</h3>

        {/* Endpoint 1: GET /api/v1/inventario */}
        <div className="bg-white rounded-[8px] border border-[#E7E5DF] overflow-hidden">
          <div className="p-4 border-b border-[#E7E5DF] bg-[#FAFAF7] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 bg-[#2E7D32] text-white text-[11px] font-bold rounded-[4px]">
                GET
              </span>
              <span className="text-[13px] font-bold text-[#16201C]">/api/v1/inventario</span>
            </div>
            <span className="text-[11px] text-[#6B7A72]">Formato: JSON</span>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-[12px] text-[#6B7A72]">
              Retorna el catálogo maestro consolidado, precios en Soles, stocks en tiempo real y desglose por cada almacén y sede física.
            </p>
            <div className="relative">
              <pre className="bg-[#16201C] text-[#FAFAF7] p-3.5 rounded-[6px] text-[11px] font-sans whitespace-pre-wrap break-all overflow-x-auto">
                {curlGetExample}
              </pre>
              <button
                type="button"
                onClick={() => copyToClipboard(curlGetExample, setCopiedCurlGet)}
                className="absolute top-2.5 right-2.5 px-2.5 py-1 text-[11px] font-medium bg-white/10 hover:bg-white/20 text-white rounded-[4px] transition-colors cursor-pointer"
              >
                {copiedCurlGet ? '¡Copiado!' : 'Copiar cURL'}
              </button>
            </div>
          </div>
        </div>

        {/* Endpoint 2: POST /api/v1/movimientos */}
        <div className="bg-white rounded-[8px] border border-[#E7E5DF] overflow-hidden">
          <div className="p-4 border-b border-[#E7E5DF] bg-[#FAFAF7] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 bg-[#1565C0] text-white text-[11px] font-bold rounded-[4px]">
                POST
              </span>
              <span className="text-[13px] font-bold text-[#16201C]">/api/v1/movimientos</span>
            </div>
            <span className="text-[11px] text-[#6B7A72]">Transaccional (RPC)</span>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-[12px] text-[#6B7A72]">
              Registra salidas (despachos e-commerce), entradas (compras) o ajustes físicos (subtipo SOBRANTE / MERMA), actualizando el Kardex y existencias por sede atómicamente.
            </p>
            <div className="relative">
              <pre className="bg-[#16201C] text-[#FAFAF7] p-3.5 rounded-[6px] text-[11px] font-sans whitespace-pre-wrap break-all overflow-x-auto">
                {curlPostExample}
              </pre>
              <button
                type="button"
                onClick={() => copyToClipboard(curlPostExample, setCopiedCurlPost)}
                className="absolute top-2.5 right-2.5 px-2.5 py-1 text-[11px] font-medium bg-white/10 hover:bg-white/20 text-white rounded-[4px] transition-colors cursor-pointer"
              >
                {copiedCurlPost ? '¡Copiado!' : 'Copiar cURL'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
