import { createClient } from '../supabase/server'
import { createAdminClient } from '../supabase/admin'
import { withFastCache } from '../cache/fast-cache'
import { getActiveUserProfile } from '../auth'

// ==========================================
// 1. INVENTARIO FÍSICO POR ALMACÉN
// ==========================================
export interface InventarioFisicoRow {
  id: string
  producto_id: string
  sku: string
  codigo_barras: string | null
  producto_nombre: string
  categoria: string
  almacen_id: string | null
  almacen_nombre: string
  stock_actual: number
  stock_minimo: number
  costo_unitario: number
  valor_total: number
  estado: 'OPTIMO' | 'BAJO' | 'CRITICO'
}

export async function getInventarioFisico(): Promise<{
  inventario: InventarioFisicoRow[]
  totales: { totalArticulos: number; valorTotalSoles: number; articulosEnAlerta: number }
}> {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'inventario-fisico',
    20,
    async () => {
      const supabase = await createClient()

      const [{ data: invData, error }, { data: activeProds }] = await Promise.all([
        supabase
          .from('inventario')
          .select(`
            id,
            almacen_id,
            producto_id,
            stock_actual,
            almacen:almacen_id (id, nombre),
            producto:producto_id (id, sku, codigo_barras, nombre, costo, precio_soles, stock_minimo, activo, categoria:categoria_id (nombre))
          `),
        supabase
          .from('productos')
          .select('id, sku, codigo_barras, nombre, costo, precio_soles, stock, stock_minimo, categoria:categoria_id (nombre)')
          .eq('activo', true),
      ])

      if (error || !invData || invData.length === 0) {
        interface RawProdFallback {
          id: string
          sku?: string
          codigo_barras?: string | null
          nombre: string
          costo?: number
          precio_soles?: number
          stock?: number
          stock_minimo?: number
          categoria?: { nombre?: string } | { nombre?: string }[]
        }

        const prodsAsInventario: InventarioFisicoRow[] = ((activeProds || []) as RawProdFallback[]).map((p, idx: number) => {
          const stock = Number(p.stock) || 0
          const stockMin = Number(p.stock_minimo) || 0
          const costo = Math.max(0, Number(p.costo) || 0)
          const estado: InventarioFisicoRow['estado'] =
            stock <= 0 ? 'CRITICO' : stock <= stockMin ? 'BAJO' : 'OPTIMO'

          return {
            id: `inv-${p.id || idx}`,
            producto_id: p.id,
            sku: p.sku || '',
            codigo_barras: p.codigo_barras || null,
            producto_nombre: p.nombre,
            categoria: Array.isArray(p.categoria) ? p.categoria[0]?.nombre || 'General' : p.categoria?.nombre || 'General',
            almacen_id: null,
            almacen_nombre: 'Almacén Principal',
            stock_actual: stock,
            stock_minimo: stockMin,
            costo_unitario: costo,
            valor_total: Math.round(stock * costo * 100) / 100,
            estado,
          }
        })

        const valorTotal = prodsAsInventario.reduce((acc, cur) => acc + cur.valor_total, 0)
        const enAlerta = prodsAsInventario.filter((i) => i.estado !== 'OPTIMO').length

        return {
          inventario: prodsAsInventario,
          totales: {
            totalArticulos: prodsAsInventario.reduce((acc, cur) => acc + cur.stock_actual, 0),
            valorTotalSoles: Math.round(valorTotal * 100) / 100,
            articulosEnAlerta: enAlerta,
          },
        }
      }

      interface RawInventarioQueryRow {
        id: string
        almacen_id?: string | null
        producto_id: string
        stock_actual?: number
        producto?: {
          sku?: string
          codigo_barras?: string | null
          nombre?: string
          stock_minimo?: number
          costo?: number
          precio_soles?: number
          activo?: boolean
          categoria?: { nombre?: string } | { nombre?: string }[]
        } | {
          sku?: string
          codigo_barras?: string | null
          nombre?: string
          stock_minimo?: number
          costo?: number
          precio_soles?: number
          activo?: boolean
          categoria?: { nombre?: string } | { nombre?: string }[]
        }[]
        almacen?: { id?: string; nombre?: string } | { id?: string; nombre?: string }[]
      }

      const activeInvData = (invData as RawInventarioQueryRow[]).filter((row) => {
        const prod = Array.isArray(row.producto) ? row.producto[0] : row.producto
        return prod?.activo !== false
      })

      const prodIdsConInventario = new Set(activeInvData.map((r) => r.producto_id))

      const items: InventarioFisicoRow[] = activeInvData.map((row) => {
        const prod = Array.isArray(row.producto) ? row.producto[0] || {} : row.producto || {}
        const alm = Array.isArray(row.almacen) ? row.almacen[0] || {} : row.almacen || {}
        const cat = Array.isArray(prod.categoria) ? prod.categoria[0]?.nombre || 'General' : prod.categoria?.nombre || 'General'

        const stock = Number(row.stock_actual) || 0
        const stockMin = Number(prod.stock_minimo) || 0
        const costo = Math.max(0, Number(prod.costo) || 0)
        const estado: InventarioFisicoRow['estado'] =
          stock <= 0 ? 'CRITICO' : stock <= stockMin ? 'BAJO' : 'OPTIMO'

        return {
          id: row.id,
          producto_id: row.producto_id,
          sku: prod.sku || 'S/N',
          codigo_barras: prod.codigo_barras || null,
          producto_nombre: prod.nombre || 'Producto',
          categoria: cat,
          almacen_id: row.almacen_id || alm.id || null,
          almacen_nombre: alm.nombre || 'Almacén Central',
          stock_actual: stock,
          stock_minimo: stockMin,
          costo_unitario: costo,
          valor_total: Math.round(stock * costo * 100) / 100,
          estado,
        }
      })

      // Incluir productos activos sin fila aún en inventario para evitar omisiones silenciosas
      for (const p of (activeProds || []) as Array<Record<string, unknown>>) {
        const id = String(p.id)
        if (prodIdsConInventario.has(id)) continue
        const catObj = Array.isArray(p.categoria) ? p.categoria[0] : p.categoria
        const stockMin = Number(p.stock_minimo) || 0
        const costo = Math.max(0, Number(p.costo) || 0)
        items.push({
          id: `sin-fila-${id}`,
          producto_id: id,
          sku: String(p.sku || 'S/N'),
          codigo_barras: (p.codigo_barras as string | null) || null,
          producto_nombre: String(p.nombre || 'Producto'),
          categoria: (catObj as { nombre?: string } | null)?.nombre || 'General',
          almacen_id: null,
          almacen_nombre: 'Sin stock asignado',
          stock_actual: 0,
          stock_minimo: stockMin,
          costo_unitario: costo,
          valor_total: 0,
          estado: 'CRITICO',
        })
      }

      return {
        inventario: items,
        totales: {
          totalArticulos: items.reduce((acc, cur) => acc + cur.stock_actual, 0),
          valorTotalSoles: Math.round(items.reduce((acc, cur) => acc + cur.valor_total, 0) * 100) / 100,
          articulosEnAlerta: items.filter((i) => i.estado !== 'OPTIMO').length,
        },
      }
    },
    profile?.negocio_id
  )
}

// ==========================================
// 2. CATEGORÍAS
// ==========================================
export interface CategoriaDetailRow {
  id: string
  nombre: string
  descripcion: string | null
  activo: boolean
  productos_count: number
}

export async function getCategoriasList(): Promise<CategoriaDetailRow[]> {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'categorias-list',
    30,
    async () => {
      const supabase = await createClient()

      const { data: categorias } = await supabase
        .from('categoria')
        .select('id, nombre, descripcion, activo, productos:productos (id, activo)')
        .order('nombre')

      if (!categorias || categorias.length === 0) {
        return []
      }

      interface RawCatDb {
        id: string
        nombre: string
        descripcion: string | null
        activo: boolean
        productos?: { id: string; activo?: boolean }[]
      }

      return (categorias as RawCatDb[]).map((c) => ({
        id: c.id,
        nombre: c.nombre,
        descripcion: c.descripcion,
        activo: c.activo,
        productos_count: Array.isArray(c.productos)
          ? c.productos.filter((p) => p.activo !== false).length
          : 0,
      }))
    },
    profile?.negocio_id
  )
}

// ==========================================
// 3. VENTAS Y DESPACHOS
// ==========================================
export interface VentaRow {
  id: string
  numero_comprobante: string
  cliente_nombre: string
  vendedor_nombre: string
  total: number
  monto_devuelto?: number
  estado: 'PENDIENTE' | 'PAGADA' | 'ANULADA' | 'DEVOLUCION_PARCIAL'
  fecha: string
}

export async function getVentasList(): Promise<VentaRow[]> {
  const profile = await getActiveUserProfile()
  return withFastCache(
    'ventas-list',
    20,
    async () => {
      const supabase = await createClient()

      const { data: ventas } = await supabase
        .from('venta')
        .select(`
          id,
          serie,
          correlativo,
          total,
          estado,
          created_at,
          cliente:cliente_id (nombre_o_razon_social),
          usuario:usuario_id (nombre_completo),
          devolucion (monto_total)
        `)
        .order('created_at', { ascending: false })
        .limit(100)

      if (!ventas || ventas.length === 0) {
        return []
      }

      interface RawVentaDb {
        id: string
        serie: string
        correlativo: number
        total: number
        estado: string
        created_at: string
        cliente?: { nombre_o_razon_social?: string } | { nombre_o_razon_social?: string }[]
        usuario?: { nombre_completo?: string } | { nombre_completo?: string }[]
        devolucion?: Array<{ monto_total?: number }> | null
      }

      return (ventas as RawVentaDb[]).map((v) => {
        const devs = Array.isArray(v.devolucion) ? v.devolucion : []
        const montoDevuelto =
          Math.round(devs.reduce((acc, d) => acc + (Number(d.monto_total) || 0), 0) * 100) / 100
        return {
          id: v.id,
          numero_comprobante: `${v.serie}-${String(v.correlativo).padStart(8, '0')}`,
          cliente_nombre: Array.isArray(v.cliente)
            ? v.cliente[0]?.nombre_o_razon_social || 'Cliente General'
            : v.cliente?.nombre_o_razon_social || 'Cliente General',
          vendedor_nombre: Array.isArray(v.usuario)
            ? v.usuario[0]?.nombre_completo || 'Vendedor'
            : v.usuario?.nombre_completo || 'Vendedor',
          total: Number(v.total) || 0,
          monto_devuelto: montoDevuelto,
          estado: v.estado as VentaRow['estado'],
          fecha: v.created_at,
        }
      })
    },
    profile?.negocio_id
  )
}

// ==========================================
// 4. COMPRAS Y PROVEEDORES
// ==========================================
export interface CompraRow {
  id: string
  numero_factura: string
  proveedor_nombre: string
  solicitante_nombre: string
  total: number
  estado: 'PENDIENTE' | 'RECIBIDA' | 'CANCELADA'
  fecha: string
}

export async function getComprasList(): Promise<CompraRow[]> {
  return withFastCache('compras-list', 20, async () => {
    const supabase = await createClient()

    const { data: compras } = await supabase
      .from('compra')
      .select(`
        id,
        numero_comprobante,
        total,
        estado,
        created_at,
        proveedor:proveedor_id (razon_social),
        usuario:usuario_id (nombre_completo)
      `)
      .order('created_at', { ascending: false })
      .limit(50)

    if (!compras || compras.length === 0) {
      return []
    }

    interface RawCompraDb {
      id: string
      numero_comprobante: string
      total: number
      estado: string
      created_at: string
      proveedor?: { razon_social?: string } | { razon_social?: string }[]
      usuario?: { nombre_completo?: string } | { nombre_completo?: string }[]
    }

    return (compras as RawCompraDb[]).map((c) => ({
      id: c.id,
      numero_factura: c.numero_comprobante,
      proveedor_nombre: Array.isArray(c.proveedor)
        ? c.proveedor[0]?.razon_social || 'Proveedor Oficial'
        : c.proveedor?.razon_social || 'Proveedor Oficial',
      solicitante_nombre: Array.isArray(c.usuario)
        ? c.usuario[0]?.nombre_completo || 'Encargado'
        : c.usuario?.nombre_completo || 'Encargado',
      total: Number(c.total) || 0,
      estado: c.estado as CompraRow['estado'],
      fecha: c.created_at,
    }))
  })
}

// ==========================================
// 5. ALMACENES Y SEDES
// ==========================================
export interface AlmacenDetailRow {
  id: string
  nombre: string
  codigo: string | null
  direccion: string | null
  es_principal: boolean
  activo: boolean
}

export async function getAlmacenesList(): Promise<AlmacenDetailRow[]> {
  return withFastCache('almacenes-list', 30, async () => {
    const supabase = await createClient()

    const { data: almacenes } = await supabase
      .from('almacen')
      .select('id, nombre, codigo, direccion, es_principal, activo')
      .order('es_principal', { ascending: false })

    if (!almacenes || almacenes.length === 0) {
      return []
    }

    return almacenes
  })
}

// ==========================================
// 6. USUARIOS Y ROLES
// ==========================================
export interface UsuarioRow {
  id: string
  nombre_completo: string
  email: string
  rol: 'admin' | 'almacenero' | 'vendedor'
  activo: boolean
  created_at: string
  almacen_id?: string | null
  almacen?: {
    id: string
    nombre: string
    codigo: string | null
  } | null
  is_pending?: boolean
  invited_at?: string | null
  confirmed_at?: string | null
  last_sign_in_at?: string | null
}

export async function getUsuariosList(): Promise<UsuarioRow[]> {
  return withFastCache('usuarios-list', 15, async () => {
    const supabase = await createClient()

    // Correlacionar con metadatos de autenticación (invitaciones y última conexión)
    let authMap = new Map<
      string,
      {
        invited_at?: string | null
        confirmed_at?: string | null
        last_sign_in_at?: string | null
        password_set?: boolean
      }
    >()

    try {
      const adminClient = createAdminClient()
      const { data: authData } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
      if (authData?.users) {
        authMap = new Map(
          authData.users.map((u) => [
            u.id,
            {
              invited_at: u.invited_at,
              confirmed_at: u.confirmed_at,
              last_sign_in_at: u.last_sign_in_at,
              password_set: Boolean(u.user_metadata?.password_set),
            },
          ])
        )
      }
    } catch (authErr) {
      console.warn('[AUTH LIST USERS WARNING]', authErr)
    }

    try {
      const { data: usuarios, error } = await supabase
        .from('usuarios')
        .select('id, nombre_completo, email, rol, activo, created_at, almacen_id, almacen:almacen_id(id, nombre, codigo)')
        .order('created_at', { ascending: false })

      interface RawUsuarioDb {
        id: string
        nombre_completo: string
        email: string
        rol: 'admin' | 'almacenero' | 'vendedor'
        activo: boolean
        created_at: string
        almacen_id?: string | null
        almacen?: { id: string; nombre: string; codigo: string | null } | { id: string; nombre: string; codigo: string | null }[] | null
      }

      if (!error && usuarios) {
        return (usuarios as RawUsuarioDb[]).map((u) => {
          const authInfo = authMap.get(u.id)
          // Un usuario está pendiente si fue invitado y aún no ha definido su contraseña
          const isPending = Boolean(authInfo?.invited_at && !authInfo?.password_set)
          return {
            ...u,
            almacen: Array.isArray(u.almacen) ? u.almacen[0] || null : u.almacen || null,
            is_pending: isPending,
            invited_at: authInfo?.invited_at || null,
            confirmed_at: authInfo?.confirmed_at || null,
            last_sign_in_at: authInfo?.last_sign_in_at || null,
          }
        }) as UsuarioRow[]
      }
    } catch {
      // Fallback si la migración de columna aún no se ejecutó
    }

    const { data: fallbackUsuarios } = await supabase
      .from('usuarios')
      .select('id, nombre_completo, email, rol, activo, created_at')
      .order('created_at', { ascending: false })

    return (fallbackUsuarios || []).map((u) => {
      const authInfo = authMap.get(u.id)
      return {
        ...u,
        is_pending: Boolean(authInfo?.invited_at && !authInfo?.password_set),
        invited_at: authInfo?.invited_at || null,
        confirmed_at: authInfo?.confirmed_at || null,
        last_sign_in_at: authInfo?.last_sign_in_at || null,
      }
    }) as UsuarioRow[]
  })
}

// ==========================================
// 7. AUDITORÍA DEL SISTEMA
// ==========================================
export interface AuditoriaRow {
  id: string
  tabla: string
  accion: string
  registro_id: string
  usuario_nombre: string
  created_at: string
}

export async function getAuditoriaList(): Promise<AuditoriaRow[]> {
  const profile = await getActiveUserProfile()
  if (!profile || profile.rol !== 'admin') return []

  return withFastCache(
    'auditoria-list',
    20,
    async () => {
      const supabase = await createClient()

      const { data: auditoria } = await supabase
        .from('auditoria')
        .select('id, tabla, accion, registro_id, created_at, usuario_id')
        .order('created_at', { ascending: false })
        .limit(100)

      if (!auditoria || auditoria.length === 0) {
        return []
      }

      const usuarioIds = [...new Set(auditoria.map((a) => a.usuario_id).filter(Boolean))] as string[]

      const nombreMap: Record<string, string> = {}
      if (usuarioIds.length > 0) {
        const { data: usuarios } = await supabase
          .from('usuarios')
          .select('id, nombre_completo')
          .in('id', usuarioIds)
        for (const u of usuarios ?? []) {
          if (u.id) nombreMap[u.id] = u.nombre_completo ?? 'Usuario'
        }
      }

      return auditoria.map((a) => ({
        id: a.id,
        tabla: a.tabla,
        accion: a.accion,
        registro_id: a.registro_id ?? '',
        usuario_nombre: a.usuario_id ? (nombreMap[a.usuario_id] ?? 'Sistema') : 'Sistema',
        created_at: a.created_at,
      }))
    },
    profile.negocio_id
  )
}

// ==========================================
// 8. SESIONES DE CONTEO CIEGO (BLIND CYCLE COUNTING)
// ==========================================
export interface ConteoCiegoDetalleItem {
  producto_id: string
  sku: string
  producto_nombre: string
  almacen_id: string | null
  stock_sistema: number
  cantidad_contada: number
  diferencia: number
  costo_unitario: number
  impacto_soles: number
}

export interface SesionConteoCiego {
  sesion_id: string
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO'
  motivo: string
  almacen_id: string | null
  almacen_nombre: string
  operario_nombre: string
  revisor_nombre?: string
  fecha_envio: string
  fecha_resolucion?: string
  total_contados: number
  total_con_diferencia: number
  faltante_soles: number
  sobrante_soles: number
  detalles: ConteoCiegoDetalleItem[]
}

export async function getSesionesConteoCiego(): Promise<SesionConteoCiego[]> {
  const profile = await getActiveUserProfile()
  if (!profile || profile.rol !== 'admin') return []

  return withFastCache(
    'sesiones-conteo-ciego',
    15,
    async () => {
      const supabase = await createClient()

      const { data: eventos } = await supabase
        .from('auditoria')
        .select('id, registro_id, accion, datos_nuevos, created_at')
        .eq('tabla', 'conteo_ciego')
        .order('created_at', { ascending: false })
        .limit(120)

      if (!eventos || eventos.length === 0) return []

      const sesionesMap = new Map<string, SesionConteoCiego>()

      for (const ev of eventos) {
        const payload = ev.datos_nuevos as Partial<SesionConteoCiego> | null
        const sesionId = ev.registro_id || payload?.sesion_id
        if (!sesionId || !payload) continue

        if (!sesionesMap.has(sesionId)) {
          const estado: SesionConteoCiego['estado'] =
            ev.accion === 'CONTEO_CIEGO_APROBADO'
              ? 'APROBADO'
              : ev.accion === 'CONTEO_CIEGO_RECHAZADO'
                ? 'RECHAZADO'
                : 'PENDIENTE'

          sesionesMap.set(sesionId, {
            sesion_id: sesionId,
            estado,
            motivo: payload.motivo || 'Auditoría física ciega',
            almacen_id: payload.almacen_id || null,
            almacen_nombre: payload.almacen_nombre || 'Almacén Principal',
            operario_nombre: payload.operario_nombre || 'Operario',
            revisor_nombre: payload.revisor_nombre,
            fecha_envio: payload.fecha_envio || ev.created_at,
            fecha_resolucion: estado !== 'PENDIENTE' ? ev.created_at : undefined,
            total_contados: Number(payload.total_contados) || 0,
            total_con_diferencia: Number(payload.total_con_diferencia) || 0,
            faltante_soles: Number(payload.faltante_soles) || 0,
            sobrante_soles: Number(payload.sobrante_soles) || 0,
            detalles: Array.isArray(payload.detalles) ? payload.detalles : [],
          })
        }
      }

      return Array.from(sesionesMap.values())
    },
    profile.negocio_id
  )
}
