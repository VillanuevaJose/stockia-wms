import { createClient } from '../supabase/server'
import { withFastCache } from '../cache/fast-cache'
import type {
  DashboardDataPayload,
  DistribucionCategoria,
  FlujoDiarioPoint,
  ProductoAlertaStock,
  ProductoTopValor,
  UltimoMovimiento,
} from '../../components/dashboard/types'

export type {
  DashboardKPIs,
  ProductoAlertaStock,
  UltimoMovimiento,
  FlujoDiarioPoint,
  DistribucionCategoria,
  ProductoTopValor,
  DashboardUserContext,
  DashboardDataPayload,
} from '../../components/dashboard/types'

interface ProductoQueryRow {
  id: string
  sku: string | null
  nombre: string
  costo: number | string | null
  precio_soles: number | string | null
  stock: number | string | null
  stock_minimo: number | string | null
  categoria: { nombre: string } | { nombre: string }[] | null
  inventario?: Array<{ stock_actual: number | string | null }> | null
}

function extractRelationNombre(rel: unknown, fallback = ''): string {
  if (!rel) return fallback
  if (Array.isArray(rel)) {
    const first = rel[0]
    if (first && typeof first === 'object' && 'nombre' in first && typeof first.nombre === 'string') {
      return first.nombre
    }
    return fallback
  }
  if (typeof rel === 'object' && 'nombre' in rel && typeof rel.nombre === 'string') {
    return rel.nombre
  }
  return fallback
}

function getCategoryName(cat: ProductoQueryRow['categoria']): string {
  return extractRelationNombre(cat, 'General')
}

function toLimaDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date)
}

function getLimaDayStartIso(daysAgo = 0): { dateKey: string; isoStart: string; dateObj: Date } {
  const ref = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)
  const dateKey = toLimaDateKey(ref)
  return {
    dateKey,
    isoStart: `${dateKey}T00:00:00.000-05:00`,
    dateObj: new Date(`${dateKey}T12:00:00.000-05:00`),
  }
}

export async function getDashboardData(): Promise<DashboardDataPayload> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const userId = user?.id || 'anon'
  let negocioId: string | undefined
  let rol: 'admin' | 'almacenero' | 'vendedor' = 'admin'
  let sedeNombre = 'Sede Principal'

  if (user) {
    const { data: perfil } = await supabase
      .from('usuarios')
      .select('negocio_id, rol, almacen:almacen_id(nombre)')
      .eq('id', user.id)
      .maybeSingle()

    negocioId = perfil?.negocio_id || undefined
    if (perfil?.rol === 'almacenero' || perfil?.rol === 'vendedor' || perfil?.rol === 'admin') {
      rol = perfil.rol
    }
    const nombreAlmacen = extractRelationNombre(perfil?.almacen)
    if (nombreAlmacen) sedeNombre = nombreAlmacen
  }

  return withFastCache<DashboardDataPayload>(
    `dashboard-data:${userId}`,
    20,
    async () => {
      if (sedeNombre === 'Sede Principal' && negocioId) {
        const { data: sedePrincipal } = await supabase
          .from('almacen')
          .select('nombre')
          .eq('negocio_id', negocioId)
          .eq('activo', true)
          .order('es_principal', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (sedePrincipal?.nombre) {
          sedeNombre = sedePrincipal.nombre
        }
      }

      const hoyLima = getLimaDayStartIso(0)
      const hace7Dias = getLimaDayStartIso(6)

      const [
        { data: productosRaw },
        { count: movimientosHoyCount },
        { data: movimientosRaw },
        { data: ventasRaw },
        { data: comprasRaw },
      ] = await Promise.all([
        supabase
          .from('productos')
          .select(`
            id,
            sku,
            nombre,
            costo,
            precio_soles,
            stock,
            stock_minimo,
            categoria:categoria_id (nombre),
            inventario (stock_actual)
          `)
          .eq('activo', true)
          .limit(2000),
        supabase
          .from('movimiento_inventario')
          .select('id', { count: 'exact', head: true })
          .gte('fecha', hoyLima.isoStart),
        supabase
          .from('movimiento_inventario')
          .select('id, tipo, motivo, fecha, referencia_tipo')
          .order('fecha', { ascending: false })
          .limit(8),
        supabase
          .from('venta')
          .select('fecha_emision, total, estado, devolucion(monto_total)')
          .gte('fecha_emision', hace7Dias.isoStart)
          .neq('estado', 'ANULADA')
          .limit(2000),
        supabase
          .from('compra')
          .select('fecha_emision, total, estado')
          .gte('fecha_emision', hace7Dias.isoStart)
          .neq('estado', 'CANCELADA')
          .limit(2000),
      ])

      const prods = (productosRaw || []) as ProductoQueryRow[]

      let valorTotal = 0
      const alertas: ProductoAlertaStock[] = []
      const categoriasMap = new Map<string, { skus: number; valorSoles: number }>()
      const topValorList: ProductoTopValor[] = []

      for (const p of prods) {
        const invList = Array.isArray(p.inventario) ? p.inventario : []
        const stock =
          invList.length > 0
            ? invList.reduce((acc, item) => acc + (Number(item.stock_actual) || 0), 0)
            : Number(p.stock) || 0
        const costo = Math.max(0, Number(p.costo) || 0)
        const valorProd = stock * costo
        const catNombre = getCategoryName(p.categoria)

        valorTotal += valorProd

        const actualCat = categoriasMap.get(catNombre) || { skus: 0, valorSoles: 0 }
        categoriasMap.set(catNombre, {
          skus: actualCat.skus + 1,
          valorSoles: actualCat.valorSoles + valorProd,
        })

        topValorList.push({
          id: p.id,
          sku: p.sku,
          nombre: p.nombre,
          stock,
          valorSoles: Math.round(valorProd * 100) / 100,
          categoria_nombre: catNombre,
        })

        const stockMin = Number(p.stock_minimo) || 0
        if (stock <= stockMin) {
          alertas.push({
            id: p.id,
            sku: p.sku,
            nombre: p.nombre,
            stock,
            stock_minimo: stockMin,
            categoria_nombre: catNombre,
          })
        }
      }

      alertas.sort((a, b) => a.stock - a.stock_minimo - (b.stock - b.stock_minimo))
      topValorList.sort((a, b) => b.valorSoles - a.valorSoles)

      const totalValorCategorias = valorTotal > 0 ? valorTotal : 1
      const distribucionCategorias: DistribucionCategoria[] = Array.from(categoriasMap.entries())
        .map(([categoria, stats]) => ({
          categoria,
          skus: stats.skus,
          valorSoles: Math.round(stats.valorSoles * 100) / 100,
          porcentaje: Math.round((stats.valorSoles / totalValorCategorias) * 1000) / 10,
        }))
        .sort((a, b) => b.valorSoles - a.valorSoles)
        .slice(0, 6)

      const flujoMap = new Map<string, FlujoDiarioPoint>()
      const formatterDia = new Intl.DateTimeFormat('es-PE', {
        timeZone: 'America/Lima',
        weekday: 'short',
        day: 'numeric',
      })

      for (let i = 6; i >= 0; i--) {
        const day = getLimaDayStartIso(i)
        const label = formatterDia.format(day.dateObj).replace('.', '')
        flujoMap.set(day.dateKey, {
          fecha: day.dateKey,
          etiqueta: label.charAt(0).toUpperCase() + label.slice(1),
          ventas: 0,
          compras: 0,
        })
      }

      let ventas7dTotal = 0
      for (const v of ventasRaw || []) {
        const devs = Array.isArray((v as { devolucion?: Array<{ monto_total?: number }> }).devolucion)
          ? ((v as { devolucion?: Array<{ monto_total?: number }> }).devolucion || [])
          : []
        const devMonto = devs.reduce((acc, d) => acc + (Number(d.monto_total) || 0), 0)
        const monto = Math.max(0, (Number(v.total) || 0) - devMonto)
        const key = toLimaDateKey(new Date(v.fecha_emision))
        const entry = flujoMap.get(key)
        if (entry) {
          ventas7dTotal += monto
          entry.ventas = Math.round((entry.ventas + monto) * 100) / 100
        }
      }

      let compras7dTotal = 0
      for (const c of comprasRaw || []) {
        const monto = Number(c.total) || 0
        const key = toLimaDateKey(new Date(c.fecha_emision))
        const entry = flujoMap.get(key)
        if (entry) {
          compras7dTotal += monto
          entry.compras = Math.round((entry.compras + monto) * 100) / 100
        }
      }

      return {
        kpis: {
          valorInventarioSoles: Math.round(valorTotal * 100) / 100,
          totalProductosActivos: prods.length,
          productosStockBajo: alertas.length,
          movimientosHoy: movimientosHoyCount || 0,
          ventasUltimos7DiasSoles: Math.round(ventas7dTotal * 100) / 100,
          comprasUltimos7DiasSoles: Math.round(compras7dTotal * 100) / 100,
          totalCategoriasActivas: categoriasMap.size,
        },
        alertasStock: alertas.slice(0, 8),
        ultimosMovimientos: (movimientosRaw || []) as UltimoMovimiento[],
        flujo7Dias: Array.from(flujoMap.values()),
        distribucionCategorias,
        topProductosValor: topValorList.slice(0, 6),
        userContext: {
          userId,
          rol,
          sedeNombre,
        },
      }
    },
    negocioId
  )
}
