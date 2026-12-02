import { createClient } from '../supabase/server'
import { withFastCache } from '../cache/fast-cache'
import { getActiveUserProfile } from '../auth'
import type { Database } from '../../types/database'

export type ProductoRow = Database['public']['Tables']['productos']['Row'] & {
  categoria?: { id: string; nombre: string } | null
  unidad_medida?: { id: string; codigo: string; nombre: string } | null
}

export interface FiltrosProductos {
  q?: string
  categoria_id?: string
  stock_bajo?: boolean
  activo?: boolean
  page?: number
  pageSize?: number
}

function sanitizeOrFilterTerm(raw: string): string {
  return raw.replace(/[,().*\\]/g, ' ').trim()
}

export async function getProductos(filtros: FiltrosProductos = {}) {
  const supabase = await createClient()

  const page = Number.isFinite(filtros.page) && filtros.page! > 0 ? Math.floor(filtros.page!) : 1
  const pageSize = filtros.pageSize || 15
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  let query = supabase
    .from('productos')
    .select(
      `
      id,
      negocio_id,
      categoria_id,
      unidad_medida_id,
      sku,
      codigo_barras,
      nombre,
      descripcion,
      costo,
      precio_venta,
      precio_soles,
      stock_minimo,
      stock,
      activo,
      created_at,
      updated_at,
      categoria:categoria_id (id, nombre),
      unidad_medida:unidad_medida_id (id, codigo, nombre),
      inventario (stock_actual)
    `,
      { count: 'exact' }
    )
    .order('nombre', { ascending: true })

  if (!filtros.stock_bajo) {
    query = query.range(from, to)
  }

  if (filtros.activo !== undefined) {
    query = query.eq('activo', filtros.activo)
  }

  if (filtros.categoria_id && filtros.categoria_id !== 'todas') {
    query = query.eq('categoria_id', filtros.categoria_id)
  }

  if (filtros.q && filtros.q.trim()) {
    const safe = sanitizeOrFilterTerm(filtros.q)
    if (safe) {
      const term = `%${safe}%`
      query = query.or(`nombre.ilike.${term},sku.ilike.${term},codigo_barras.ilike.${term}`)
    }
  }

  const { data, count, error } = await query

  if (error) {
    console.error('Error consultando productos:', error.message)
    return {
      productos: [] as ProductoRow[],
      total: 0,
      page,
      pageSize,
      totalPages: 1,
    }
  }

  let mapped: ProductoRow[] = ((data || []) as unknown as Record<string, unknown>[]).map((p) => {
    const invList = Array.isArray(p.inventario) ? (p.inventario as { stock_actual?: number }[]) : []
    const stockInventario = invList.reduce((acc, item) => acc + (Number(item.stock_actual) || 0), 0)
    const stockReal = invList.length > 0 ? stockInventario : Number(p.stock) || 0
    const cat = Array.isArray(p.categoria) ? p.categoria[0] : p.categoria
    const uni = Array.isArray(p.unidad_medida) ? p.unidad_medida[0] : p.unidad_medida

    return {
      ...(p as unknown as ProductoRow),
      categoria: (cat as { id: string; nombre: string } | null) || null,
      unidad_medida: (uni as { id: string; codigo: string; nombre: string } | null) || null,
      stock: stockReal,
      precio_venta: Number(p.precio_venta) || Number(p.precio_soles) || 0,
      created_at: String(p.created_at || ''),
    }
  })

  if (filtros.stock_bajo) {
    mapped = mapped.filter((p) => Number(p.stock) <= Number(p.stock_minimo))
    const total = mapped.length
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    return {
      productos: mapped.slice(from, to + 1),
      total,
      page,
      pageSize,
      totalPages,
    }
  }

  const total = count ?? mapped.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return {
    productos: mapped,
    total,
    page,
    pageSize,
    totalPages,
  }
}

export async function getCategorias() {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'categorias-selector',
    60,
    async () => {
      const supabase = await createClient()
      const { data } = await supabase
        .from('categoria')
        .select('id, nombre')
        .eq('activo', true)
        .order('nombre', { ascending: true })
      return data || []
    },
    profile?.negocio_id
  )
}

export async function getUnidadesMedida() {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'unidades-selector',
    60,
    async () => {
      const supabase = await createClient()
      const { data } = await supabase
        .from('unidad_medida')
        .select('id, codigo, nombre')
        .eq('activo', true)
        .order('nombre', { ascending: true })
      return data || []
    },
    profile?.negocio_id
  )
}

export async function getAlmacenes() {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'almacenes-selector',
    60,
    async () => {
      const supabase = await createClient()
      const { data } = await supabase
        .from('almacen')
        .select('id, nombre, codigo, es_principal')
        .eq('activo', true)
        .order('es_principal', { ascending: false })
        .order('nombre', { ascending: true })
      return data || []
    },
    profile?.negocio_id
  )
}
