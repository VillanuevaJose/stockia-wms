import { createClient } from '../supabase/server'
import { withFastCache } from '../cache/fast-cache'
import { getActiveUserProfile } from '../auth'

export interface MovimientoRow {
  id: string
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE' | 'TRANSFERENCIA'
  motivo: string
  referencia_tipo: string | null
  fecha: string
  usuario_nombre?: string
  almacen_origen_nombre?: string
  almacen_destino_nombre?: string
  total_items?: number
}

export async function getMovimientos(options?: {
  tipo?: string
  q?: string
  page?: number
  pageSize?: number
}): Promise<{
  movimientos: MovimientoRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}> {
  const profile = await getActiveUserProfile()
  const page = Number.isFinite(options?.page) && options!.page! > 0 ? Math.floor(options!.page!) : 1
  const pageSize = options?.pageSize || 15
  const safeQ = (options?.q || '').trim()
  const cacheKey = `movimientos-${options?.tipo || 'all'}-${safeQ}-${page}-${pageSize}`

  return withFastCache(
    cacheKey,
    20,
    async () => {
      const supabase = await createClient()
      const from = (page - 1) * pageSize
      const to = from + pageSize - 1

      let query = supabase
        .from('movimiento_inventario')
        .select(
          `
          id,
          tipo,
          motivo,
          referencia_tipo,
          fecha,
          usuarios:usuario_id (nombre_completo),
          almacen_origen:almacen_origen_id (nombre),
          almacen_destino:almacen_destino_id (nombre),
          detalle:detalle_movimiento (id)
        `,
          { count: 'exact' }
        )

      if (options?.tipo && options.tipo !== 'TODOS') {
        query = query.eq('tipo', options.tipo)
      }

      if (safeQ) {
        query = query.ilike('motivo', `%${safeQ.replace(/[,().*%\\]/g, ' ').trim()}%`)
      }

      const { data, count, error } = await query
        .order('fecha', { ascending: false })
        .range(from, to)

      if (error || !data || data.length === 0) {
        return {
          movimientos: [],
          total: count || 0,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        }
      }

      interface RawMovimientoItem {
        id: string
        tipo: MovimientoRow['tipo']
        motivo: string
        referencia_tipo?: string
        fecha: string
        usuarios?: { nombre_completo?: string }
        almacen_origen?: { nombre?: string }
        almacen_destino?: { nombre?: string }
        detalle?: unknown[]
      }

      const movimientos: MovimientoRow[] = data.map((item) => {
        const raw = item as unknown as RawMovimientoItem
        const origenDefault = raw.tipo === 'ENTRADA' ? 'Ingreso Externo' : '-'
        const destinoDefault = raw.tipo === 'SALIDA' ? 'Despacho Externo' : '-'

        return {
          id: raw.id,
          tipo: raw.tipo,
          motivo: raw.motivo,
          referencia_tipo: raw.referencia_tipo || null,
          fecha: raw.fecha,
          usuario_nombre: raw.usuarios?.nombre_completo || 'Operador',
          almacen_origen_nombre: raw.almacen_origen?.nombre || origenDefault,
          almacen_destino_nombre: raw.almacen_destino?.nombre || destinoDefault,
          total_items: Array.isArray(raw.detalle) ? raw.detalle.length : 1,
        }
      })

      const total = count || movimientos.length
      return {
        movimientos,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      }
    },
    profile?.negocio_id
  )
}
