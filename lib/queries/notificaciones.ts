import { createClient } from '../supabase/server'
import { createAdminClient } from '../supabase/admin'
import { withFastCache } from '../cache/fast-cache'
import { getAnomaliasOperativas, type AnomaliaOperativaItem } from './anomalias'
import { getLotesFefoAction, type LoteFefoRow } from '../actions/lotes'
import type { AuthenticatedProfile } from '../auth'

export type NotificationSeverity = 'alta' | 'media' | 'info'
export type NotificationKind =
  | 'AUDITORIA'
  | 'TRASLADO'
  | 'STOCK_BAJO'
  | 'LOTE_FEFO'
  | 'VENTA_ANULADA'
  | 'QR_CULQI'

export interface NotificationItem {
  id: string
  tipo: NotificationKind
  severidad: NotificationSeverity
  titulo: string
  detalle: string
  href: string
}

export interface RoleNotificationInputs {
  rol: AuthenticatedProfile['rol']
  anomalias?: AnomaliaOperativaItem[]
  traslados?: Array<{
    id: string
    estado: string
    prioridad: string
    cantidad: number
    origenNombre?: string
    destinoNombre?: string
    productoNombre?: string
  }>
  stockBajoCount?: number
  stockAgotadoCount?: number
  lotesFefo?: Pick<LoteFefoRow, 'estado_caducidad' | 'stock_lote'>[]
  anulaciones24hCount?: number
  qrPendientes?: Array<{ id: string; totalSoles: number; serie: string }>
}

/** Construye notificaciones determinísticas filtradas estrictamente por el rol del usuario. */
export function buildRoleNotifications(input: RoleNotificationInputs): NotificationItem[] {
  const items: NotificationItem[] = []
  const { rol } = input

  // 1. Auditoría y anomalías críticas (solo administrador)
  if (rol === 'admin' && input.anomalias) {
    for (const a of input.anomalias.slice(0, 3)) {
      items.push({
        id: `auditoria-${a.id}`,
        tipo: 'AUDITORIA',
        severidad: a.severidad === 'ALTA' ? 'alta' : 'media',
        titulo: a.titulo,
        detalle: a.detalle,
        href: '/admin/auditoria',
      })
    }
  }

  // 2. Traslados inter-sedes pendientes o en tránsito (administrador y almacenero)
  if ((rol === 'admin' || rol === 'almacenero') && input.traslados) {
    for (const t of input.traslados.slice(0, 4)) {
      const ruta =
        t.origenNombre && t.destinoNombre
          ? `${t.origenNombre} -> ${t.destinoNombre}`
          : 'Entre sedes'
      const urgente = t.prioridad === 'URGENTE' || t.prioridad === 'ALTA'
      items.push({
        id: `traslado-${t.id}-${t.estado}`,
        tipo: 'TRASLADO',
        severidad: urgente ? 'alta' : 'media',
        titulo: `Traslado ${t.estado.replace('_', ' ').toLowerCase()}`,
        detalle: `${t.cantidad} u. ${t.productoNombre ? `(${t.productoNombre}) · ` : ''}${ruta}`,
        href: '/admin/almacenes',
      })
    }
  }

  // 3. Lotes FEFO vencidos o próximos a vencer (administrador y almacenero)
  if ((rol === 'admin' || rol === 'almacenero') && input.lotesFefo) {
    const activos = input.lotesFefo.filter((l) => l.stock_lote > 0)
    const vencidos = activos.filter((l) => l.estado_caducidad === 'VENCIDO').length
    const porVencer = activos.filter((l) => l.estado_caducidad === 'POR_VENCER').length
    if (vencidos > 0 || porVencer > 0) {
      items.push({
        id: `fefo-${vencidos}-${porVencer}`,
        tipo: 'LOTE_FEFO',
        severidad: vencidos > 0 ? 'alta' : 'media',
        titulo: vencidos > 0 ? `${vencidos} lote(s) vencido(s)` : `${porVencer} lote(s) por vencer`,
        detalle:
          vencidos > 0 && porVencer > 0
            ? `Además hay ${porVencer} lote(s) próximos a caducar en almacén.`
            : 'Revisa prioridad FEFO en Inventario Físico.',
        href: '/admin/inventario?tab=lotes',
      })
    }
  }

  // 4. Stock bajo / agotado (ruta ajustada según rol: compras vs catálogo)
  const bajo = input.stockBajoCount || 0
  const agotado = input.stockAgotadoCount || 0
  if (bajo > 0 || agotado > 0) {
    const esVendedor = rol === 'vendedor'
    items.push({
      id: `stock-${agotado}-${bajo}`,
      tipo: 'STOCK_BAJO',
      severidad: agotado > 0 ? 'alta' : 'media',
      titulo: agotado > 0 ? `${agotado} producto(s) agotado(s)` : `${bajo} producto(s) en stock mínimo`,
      detalle: esVendedor
        ? `${bajo} con stock bajo en catálogo. Verifica disponibilidad antes de cobrar.`
        : `${bajo} artículo(s) requieren evaluación de reposición (ROP).`,
      href: esVendedor ? '/admin/productos' : '/admin/compras',
    })
  }

  // 5. Cobros QR Culqi activos esperando pago (administrador y vendedor)
  if ((rol === 'admin' || rol === 'vendedor') && input.qrPendientes) {
    for (const qr of input.qrPendientes.slice(0, 2)) {
      items.push({
        id: `qr-${qr.id}`,
        tipo: 'QR_CULQI',
        severidad: 'info',
        titulo: `Cobro QR Culqi pendiente (${qr.serie})`,
        detalle: `Esperando pago desde el celular del cliente por S/ ${qr.totalSoles.toFixed(2)}.`,
        href: '/vendedor',
      })
    }
  }

  // 6. Anulaciones o devoluciones recientes (administrador y vendedor)
  const anul24 = input.anulaciones24hCount || 0
  if ((rol === 'admin' || rol === 'vendedor') && anul24 > 0) {
    items.push({
      id: `ventas-anul-${anul24}`,
      tipo: 'VENTA_ANULADA',
      severidad: 'info',
      titulo: `${anul24} comprobante(s) devuelto(s) o anulado(s)`,
      detalle: 'Registrados en las últimas 24 horas en Ventas y Despachos.',
      href: '/admin/ventas',
    })
  }

  return items
}

export async function getNotificacionesParaUsuario(
  profile: AuthenticatedProfile
): Promise<NotificationItem[]> {
  return withFastCache(
    `notificaciones-${profile.rol}`,
    20,
    async () => {
      const supabase = await createClient()
      const canSeeWarehouse = profile.rol === 'admin' || profile.rol === 'almacenero'
      const canSeeSales = profile.rol === 'admin' || profile.rol === 'vendedor'
      const hace24hIso = new Date(Date.now() - 86_400_000).toISOString()
      const nowIso = new Date().toISOString()

      const [
        prodsRes,
        anomaliasRes,
        trasladosRes,
        lotesRes,
        anulacionesRes,
        qrRes,
      ] = await Promise.all([
        supabase
          .from('productos')
          .select('id, stock, stock_minimo')
          .eq('negocio_id', profile.negocio_id)
          .eq('activo', true)
          .limit(500),
        profile.rol === 'admin' ? getAnomaliasOperativas() : Promise.resolve(null),
        canSeeWarehouse
          ? supabase
              .from('solicitud_traslado')
              .select(
                'id, estado, prioridad, cantidad, sede_origen:almacen!solicitud_traslado_sede_origen_id_fkey(nombre), sede_destino:almacen!solicitud_traslado_sede_destino_id_fkey(nombre), producto:productos(nombre)'
              )
              .eq('negocio_id', profile.negocio_id)
              .in('estado', ['PENDIENTE', 'APROBADO', 'EN_TRANSITO'])
              .order('fecha_solicitud', { ascending: false })
              .limit(5)
          : Promise.resolve({ data: null }),
        canSeeWarehouse ? getLotesFefoAction() : Promise.resolve([]),
        canSeeSales
          ? supabase
              .from('venta')
              .select('id', { count: 'exact', head: true })
              .eq('negocio_id', profile.negocio_id)
              .in('estado', ['ANULADA', 'DEVOLUCION_PARCIAL'])
              .gte('fecha_emision', hace24hIso)
          : Promise.resolve({ count: 0 }),
        canSeeSales
          ? createAdminClient()
              .from('culqi_checkout_session')
              .select('id, total_soles, serie')
              .eq('negocio_id', profile.negocio_id)
              .eq('estado', 'PENDIENTE')
              .gt('expires_at', nowIso)
              .order('created_at', { ascending: false })
              .limit(2)
          : Promise.resolve({ data: null }),
      ])

      const productos = prodsRes.data || []
      const stockAgotadoCount = productos.filter((p) => Number(p.stock) <= 0).length
      const stockBajoCount = productos.filter(
        (p) => Number(p.stock) > 0 && Number(p.stock) <= Number(p.stock_minimo)
      ).length

      type RawTraslado = {
        id: string
        estado: string
        prioridad: string
        cantidad: number
        sede_origen?: { nombre?: string } | Array<{ nombre?: string }> | null
        sede_destino?: { nombre?: string } | Array<{ nombre?: string }> | null
        producto?: { nombre?: string } | Array<{ nombre?: string }> | null
      }

      const traslados = ((trasladosRes?.data as RawTraslado[] | null) || []).map((t) => {
        const orig = Array.isArray(t.sede_origen) ? t.sede_origen[0] : t.sede_origen
        const dest = Array.isArray(t.sede_destino) ? t.sede_destino[0] : t.sede_destino
        const prod = Array.isArray(t.producto) ? t.producto[0] : t.producto
        return {
          id: t.id,
          estado: t.estado,
          prioridad: t.prioridad,
          cantidad: Number(t.cantidad) || 0,
          origenNombre: orig?.nombre,
          destinoNombre: dest?.nombre,
          productoNombre: prod?.nombre,
        }
      })

      const qrPendientes = ((qrRes?.data as Array<{ id: string; total_soles: number; serie: string }> | null) || []).map(
        (q) => ({
          id: q.id,
          totalSoles: Number(q.total_soles) || 0,
          serie: q.serie,
        })
      )

      return buildRoleNotifications({
        rol: profile.rol,
        anomalias: anomaliasRes?.alertas,
        traslados,
        stockBajoCount,
        stockAgotadoCount,
        lotesFefo: lotesRes,
        anulaciones24hCount: anulacionesRes?.count || 0,
        qrPendientes,
      })
    },
    profile.negocio_id
  )
}
