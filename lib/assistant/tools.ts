import { createClient } from '@/lib/supabase/server'
import { withFastCache } from '@/lib/cache/fast-cache'
import { getAnomaliasOperativas } from '@/lib/queries/anomalias'
import type { AuthenticatedProfile } from '@/lib/auth'

export interface AssistantToolDeclaration {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: Record<string, { type: string; description: string; enum?: string[] }>
    required?: string[]
  }
}

export const STOCKIA_ASSISTANT_TOOLS: AssistantToolDeclaration[] = [
  {
    name: 'consultar_guia_modulo',
    description:
      'Indica exactamente dónde está un módulo en Stockia, su ruta interna y cómo realizar una operación paso a paso.',
    parameters: {
      type: 'object',
      properties: {
        tema: {
          type: 'string',
          description: 'Módulo o acción consultada (pos, ventas, devoluciones, productos, inventario, kardex, compras, sedes, configuracion, usuarios)',
        },
      },
      required: ['tema'],
    },
  },
  {
    name: 'consultar_resumen_ventas',
    description:
      'Consulta en tiempo real cuánto se vendió en la empresa en un periodo (hoy, ayer, 7dias, mes), comprobantes válidos y monto de ventas anuladas.',
    parameters: {
      type: 'object',
      properties: {
        periodo: {
          type: 'string',
          description: 'Rango de tiempo en hora de Perú',
          enum: ['hoy', 'ayer', '7dias', 'mes'],
        },
      },
      required: ['periodo'],
    },
  },
  {
    name: 'consultar_alertas_auditoria',
    description:
      'Consulta las alertas operativas activas de Auditoría (mermas últimos 30 días, cantidad y monto exacto en S/ de ventas anuladas, y stock fantasma). Solo administrador.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'consultar_stock_producto',
    description:
      'Busca stock real por producto (nombre o SKU) desglosado por sede, o lista productos con stock bajo/crítico.',
    parameters: {
      type: 'object',
      properties: {
        busqueda: {
          type: 'string',
          description: 'Nombre o SKU del producto, o vacío/"bajo" para ver alertas de stock mínimo',
        },
      },
    },
  },
  {
    name: 'consultar_compras_y_traslados',
    description:
      'Consulta las últimas órdenes de compra o traslados entre sedes de la empresa actual.',
    parameters: {
      type: 'object',
      properties: {
        tipo: {
          type: 'string',
          description: 'Tipo de consulta operativa',
          enum: ['compras', 'traslados', 'ambos'],
        },
      },
    },
  },
  {
    name: 'consultar_empresa_y_politica',
    description:
      'Obtiene el nombre comercial de la empresa, sus sedes activas y sus reglas configuradas de devolución y reembolso.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
]

const MODULE_GUIDES: Array<{ keys: string[]; route: string; roles: string[]; guide: string }> = [
  {
    keys: ['pos', 'punto de venta', 'vender', 'cobrar', 'boleta', 'factura', 'ticket', 'culqi', 'offline', 'sin internet'],
    route: '/vendedor',
    roles: ['admin', 'vendedor'],
    guide: 'Ve al menú Compras y Ventas > Punto de Venta (/vendedor, o presiona Ctrl+Q). Ahí emites boletas/facturas, cobras en Efectivo, Yape o Tarjeta (Culqi) y vendes sin internet con cola local e idempotencia anti-duplicados.',
  },
  {
    keys: ['devolucion', 'reembolso', 'nota de credito', 'nc', 'cambio', 'boleta tirada', 'historial venta', 'sunat', 'declarar', 'impuesto', 'xml', 'cdr', 'ose', 'cobro doble', 'duplicado', 'colgo', 'arqueo'],
    route: '/admin/ventas',
    roles: ['admin', 'vendedor'],
    guide: 'Entra a Compras y Ventas > Ventas y Despachos (/admin/ventas). Ahí verificas ventas del día, descargas XML UBL 2.1 y QR (Stockia no transmite en vivo a OSE/SOL ni recibe CDR automático) o emites Notas de Crédito desde Devolver.',
  },
  {
    keys: ['producto', 'catalogo', 'sku', 'precio', 'carga masiva', 'csv'],
    route: '/admin/productos',
    roles: ['admin', 'almacenero', 'vendedor'],
    guide: 'Entra a Catálogo > Productos y Stock (/admin/productos) para revisar precios, existencias totales o registrar artículos nuevos.',
  },
  {
    keys: ['kardex', 'movimiento', 'entrada', 'salida', 'sunat 13.1', 'formato 13.1', '13.1'],
    route: '/admin/movimientos',
    roles: ['admin', 'almacenero'],
    guide: 'Entra a Operación > Kardex y Movimientos (/admin/movimientos) para ver ingresos y salidas valorizados y exportar el Formato 13.1 de SUNAT.',
  },
  {
    keys: ['inventario fisico', 'conteo', 'ciego', 'fefo', 'lote', 'vencimiento', 'vence', 'por vencer'],
    route: '/admin/inventario',
    roles: ['admin', 'almacenero'],
    guide: 'Entra a Operación > Inventario Físico (/admin/inventario) para hacer conteos de almacén y controlar lotes FEFO por fecha de vencimiento.',
  },
  {
    keys: ['compra', 'rop', 'cobertura', 'dias de cobertura', 'reposicion', 'reabastecimiento', 'proveedor', 'orden'],
    route: '/admin/compras',
    roles: ['admin', 'almacenero'],
    guide: 'Entra a Compras y Ventas > Compras y Abastecimiento (/admin/compras) para ver días de cobertura (ROP), alertas de reposición y registrar órdenes/facturas de compra a proveedores.',
  },
  {
    keys: ['sede', 'almacen', 'traslado', 'transferencia', 'otra sede', 'guia', 'epod'],
    route: '/admin/almacenes',
    roles: ['admin', 'almacenero'],
    guide: 'Entra a Administración > Almacenes y Sedes (/admin/almacenes) para solicitar o despachar traslados entre sedes y ver guías de transferencia.',
  },
  {
    keys: ['respaldo', 'backup', 'json', 'api key', 'politica', 'configuracion'],
    route: '/admin/configuracion',
    roles: ['admin'],
    guide: 'Entra a Administración > Configuración de Empresa (/admin/configuracion) para editar días/reglas de devolución, gestionar API Keys o descargar respaldos .json.',
  },
  {
    keys: ['usuario', 'rol', 'vendedor', 'invitacion'],
    route: '/admin/usuarios',
    roles: ['admin'],
    guide: 'Entra a Administración > Usuarios y Roles (/admin/usuarios) para invitar vendedores o almaceneros y asignarles sede.',
  },
  {
    keys: ['auditoria', 'log', 'anomalia'],
    route: '/admin/auditoria',
    roles: ['admin'],
    guide: 'Entra a Administración > Auditoría del Sistema (/admin/auditoria) para revisar el historial inmutable de acciones y alertas.',
  },
  {
    keys: ['dashboard', 'panel', 'inicio', 'resumen'],
    route: '/admin',
    roles: ['admin', 'almacenero'],
    guide: 'Entra a Operación > Panel Principal (/admin) para ver el resumen general de tu empresa.',
  },
]

export function isClearlyOffTopic(text: string): boolean {
  const lower = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  const offTopicTerms = [
    'futbolista',
    'futbol',
    'messi',
    'ronaldo',
    'mundial',
    'champions',
    'receta de',
    'horoscopo',
    'astrologia',
    'cuentame un chiste',
    'dime un chiste',
    'chiste',
    'capital de francia',
    'presidente de',
    'pelicula',
    'cancion de',
    'videojuego',
  ]
  const stockiaTerms = ['stockia', 'pos', 'venta', 'stock', 'producto', 'almacen', 'sede', 'kardex', 'compra', 'devolucion', 'factura', 'boleta', 'empresa', 'reembolso', 'respaldo']
  const hitsOff = offTopicTerms.some((t) => lower.includes(t))
  const hitsDomain = stockiaTerms.some((t) => lower.includes(t))
  return hitsOff && !hitsDomain
}

export interface EmpresaContextSnapshot {
  empresaNombre: string
  politicaDias: number
  exigirSellado: boolean
  permitirParcial: boolean
  culqiSandbox?: boolean
  sedes: Array<{ id: string; nombre: string; es_principal: boolean }>
}

export async function getEmpresaContext(profile: AuthenticatedProfile): Promise<EmpresaContextSnapshot> {
  const culqiPub = process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY || ''
  const culqiSec = process.env.CULQI_SECRET_KEY || ''
  const culqiSandbox =
    !culqiPub || !culqiSec || culqiPub.startsWith('pk_test_') || culqiSec.startsWith('sk_test_')

  return withFastCache<EmpresaContextSnapshot>(
    'assistant-empresa-ctx',
    60,
    async () => {
      const supabase = await createClient()
      const [{ data: negocio }, { data: almacenes }] = await Promise.all([
        supabase
          .from('negocio')
          .select('nombre, politica_reembolso_dias, exigir_empaque_sellado, permitir_devolucion_parcial')
          .eq('id', profile.negocio_id)
          .maybeSingle(),
        supabase
          .from('almacen')
          .select('id, nombre, es_principal')
          .eq('negocio_id', profile.negocio_id)
          .eq('activo', true)
          .order('es_principal', { ascending: false }),
      ])
      return {
        empresaNombre: negocio?.nombre || 'Empresa Stockia',
        politicaDias: negocio?.politica_reembolso_dias ?? 7,
        exigirSellado: negocio?.exigir_empaque_sellado ?? true,
        permitirParcial: negocio?.permitir_devolucion_parcial ?? true,
        culqiSandbox,
        sedes: almacenes || [],
      }
    },
    profile.negocio_id
  )
}

export async function executeAssistantTool(
  name: string,
  args: Record<string, unknown>,
  profile: AuthenticatedProfile
): Promise<Record<string, unknown>> {
  const supabase = await createClient()

  if (name === 'consultar_guia_modulo') {
    const tema = String(args.tema || '').toLowerCase()
    const matches = MODULE_GUIDES.filter(
      (g) => g.keys.some((k) => tema.includes(k)) || tema.includes(g.route)
    )
    const list = (matches.length > 0 ? matches : MODULE_GUIDES).map((m) =>
      m.roles.includes(profile.rol)
        ? {
            ruta: m.route,
            permitido_para_tu_rol: true,
            instruccion: m.guide,
          }
        : {
            permitido_para_tu_rol: false,
            mensaje: `Acceso restringido: tu rol (${profile.rol}) no tiene permiso para ese módulo.`,
          }
    )
    return { modulos: list }
  }

  if (name === 'consultar_empresa_y_politica') {
    const ctx = await getEmpresaContext(profile)
    return {
      empresa: ctx.empresaNombre,
      tu_rol: profile.rol,
      sedes_activas: ctx.sedes.map((s) => `${s.nombre}${s.es_principal ? ' (Principal)' : ''}`),
      politica_reembolso: {
        dias_plazo: ctx.politicaDias,
        exige_empaque_sellado: ctx.exigirSellado,
        permite_devolucion_parcial: ctx.permitirParcial,
      },
    }
  }

  if (name === 'consultar_alertas_auditoria') {
    if (profile.rol !== 'admin') {
      return { error: 'Solo el rol Administrador tiene acceso al panel de Auditoría y anomalías.' }
    }
    const rep = await getAnomaliasOperativas()
    return {
      productos_stock_fantasma: rep.resumen.productos_fantasma,
      mermas_ultimos_30_dias: rep.resumen.mermas_30d_count,
      ventas_anuladas_30_dias_cantidad: rep.resumen.ventas_anuladas_30d_count,
      ventas_anuladas_30_dias_soles: Math.round(rep.resumen.ventas_anuladas_30d_soles * 100) / 100,
      alertas_activas: rep.alertas.map((a) => ({
        severidad: a.severidad,
        titulo: a.titulo,
        detalle: a.detalle,
      })),
      ruta: '/admin/auditoria',
    }
  }

  if (name === 'consultar_resumen_ventas') {
    if (profile.rol === 'almacenero') {
      return { error: 'Tu rol Almacenero no tiene acceso a montos de ventas. Disponible solo para Vendedor o Administrador.' }
    }
    const rawPer = String(args.periodo)
    const periodo = (['hoy', 'ayer', '7dias', 'mes'].includes(rawPer) ? rawPer : 'hoy') as
      | 'hoy'
      | 'ayer'
      | '7dias'
      | 'mes'

    return withFastCache<Record<string, unknown>>(
      `assistant-ventas-${periodo}`,
      30,
      async () => {
        const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
        let desdeIso = `${hoyLima}T00:00:00-05:00`
        let hastaIso: string | null = null

        if (periodo === 'ayer') {
          const dAyer = new Date(Date.now() - 86400_000)
          const fAyer = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(dAyer)
          desdeIso = `${fAyer}T00:00:00-05:00`
          hastaIso = `${fAyer}T23:59:59-05:00`
        } else if (periodo === '7dias') {
          const d = new Date(Date.now() - 6 * 86400_000)
          const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(d)
          desdeIso = `${f}T00:00:00-05:00`
        } else if (periodo === 'mes') {
          desdeIso = `${hoyLima.slice(0, 7)}-01T00:00:00-05:00`
        }

        let query = supabase
          .from('venta')
          .select('id, serie, correlativo, total, estado, fecha_emision, devolucion(monto_total)')
          .eq('negocio_id', profile.negocio_id)
          .gte('fecha_emision', desdeIso)
          .order('fecha_emision', { ascending: false })
          .limit(300)

        if (hastaIso) {
          query = query.lte('fecha_emision', hastaIso)
        }

        const { data: ventas } = await query

        const rows = ventas || []
        const validas = rows.filter((v) => v.estado === 'PAGADA' || v.estado === 'DEVOLUCION_PARCIAL')
        const anuladas = rows.filter((v) => v.estado === 'ANULADA')
        const getDev = (v: unknown) => {
          const raw = (v as { devolucion?: Array<{ monto_total?: number }> | null }).devolucion
          return Array.isArray(raw)
            ? raw.reduce((s, d) => s + (Number(d.monto_total) || 0), 0)
            : 0
        }
        const totalDevueltoParcial =
          Math.round(validas.reduce((acc, v) => acc + getDev(v), 0) * 100) / 100
        const totalMonto =
          Math.round(
            validas.reduce((acc, v) => acc + Math.max(0, (Number(v.total) || 0) - getDev(v)), 0) *
              100
          ) / 100
        const totalAnulado = Math.round(anuladas.reduce((acc, v) => acc + (Number(v.total) || 0), 0) * 100) / 100

        return {
          periodo,
          desde_lima: desdeIso.slice(0, 10),
          comprobantes_validos: validas.length,
          total_vendido_soles: totalMonto,
          total_devuelto_parcial_soles: totalDevueltoParcial,
          comprobantes_anulados: anuladas.length,
          total_anulado_soles: totalAnulado,
          ultimos_comprobantes: validas.slice(0, 5).map((v) => ({
            numero: `${v.serie}-${String(v.correlativo).padStart(8, '0')}`,
            total: Number(v.total) || 0,
            estado: v.estado,
          })),
          ultimas_anuladas: anuladas.slice(0, 5).map((v) => ({
            numero: `${v.serie}-${String(v.correlativo).padStart(8, '0')}`,
            total: Number(v.total) || 0,
          })),
          ruta_detalle: '/admin/ventas',
        }
      },
      profile.negocio_id
    )
  }

  if (name === 'consultar_stock_producto') {
    const raw = String(args.busqueda || '').trim()
    const clean = raw.replace(/[\\%_,.()]/g, '')
    const buscarCriticos = !clean || /bajo|critico|agotado|falta|minimo/i.test(clean)

    let query = supabase
      .from('productos')
      .select('id, sku, nombre, stock, stock_minimo, precio_soles')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('stock', { ascending: true })
      .limit(buscarCriticos ? 50 : 8)

    if (!buscarCriticos) {
      query = query.or(`nombre.ilike.%${clean}%,sku.ilike.%${clean}%,codigo_barras.ilike.%${clean}%`)
    }

    const { data: prods } = await query
    const filtered = buscarCriticos
      ? (prods || []).filter((p) => Number(p.stock) <= Number(p.stock_minimo)).slice(0, 10)
      : prods || []

    if (filtered.length === 0) {
      return {
        coincidencias: [],
        mensaje: buscarCriticos
          ? 'No hay productos debajo del stock mínimo en este momento.'
          : `No se encontraron productos activos que coincidan con "${clean}".`,
        ruta: '/admin/productos',
      }
    }

    const { data: invRows } = await supabase
      .from('inventario')
      .select('producto_id, stock_actual, almacen:almacen_id!inner(nombre, negocio_id)')
      .eq('almacen.negocio_id', profile.negocio_id)
      .in('producto_id', filtered.map((p) => p.id))

    const porSede: Record<string, Record<string, number>> = {}
    for (const r of invRows || []) {
      const alm = Array.isArray(r.almacen) ? r.almacen[0] : r.almacen
      const sedName = (alm as { nombre?: string } | null)?.nombre || 'Sede'
      if (!porSede[r.producto_id]) porSede[r.producto_id] = {}
      porSede[r.producto_id][sedName] = Number(r.stock_actual) || 0
    }

    return {
      coincidencias: filtered.map((p) => ({
        sku: p.sku,
        nombre: p.nombre,
        stock_total: Number(p.stock) || 0,
        stock_minimo: Number(p.stock_minimo) || 0,
        precio_soles: Number(p.precio_soles) || 0,
        stock_por_sede: porSede[p.id] || {},
      })),
      ruta: '/admin/productos',
    }
  }

  if (name === 'consultar_compras_y_traslados') {
    if (profile.rol === 'vendedor') {
      return { error: 'Tu rol Vendedor no administra compras ni traslados inter-sedes. Disponible para Almacenero y Administrador.' }
    }
    const tipo = String(args.tipo || 'ambos')
    const out: Record<string, unknown> = {}

    if (tipo === 'compras' || tipo === 'ambos') {
      const { data: compras } = await supabase
        .from('compra')
        .select('numero_comprobante, fecha_emision, estado, total')
        .eq('negocio_id', profile.negocio_id)
        .order('fecha_emision', { ascending: false })
        .limit(5)
      out.ultimas_compras = compras || []
      out.ruta_compras = '/admin/compras'
    }

    if (tipo === 'traslados' || tipo === 'ambos') {
      const { data: traslados } = await supabase
        .from('solicitud_traslado')
        .select('cantidad, estado, prioridad, fecha_solicitud')
        .eq('negocio_id', profile.negocio_id)
        .order('fecha_solicitud', { ascending: false })
        .limit(5)
      out.ultimos_traslados = traslados || []
      out.ruta_traslados = '/admin/almacenes'
    }

    return out
  }

  return { error: 'Herramienta no reconocida.' }
}

export async function buildDeterministicFallbackAnswer(
  userText: string,
  profile: AuthenticatedProfile,
  ctx: EmpresaContextSnapshot
): Promise<string> {
  const lower = userText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  if (/alerta|anomalia|auditoria|merma|anulada/.test(lower)) {
    const res = await executeAssistantTool('consultar_alertas_auditoria', {}, profile)
    if (res.error) return String(res.error)
    return `Auditoría últimos 30 días en ${ctx.empresaNombre}: ${res.mermas_ultimos_30_dias} mermas, ${res.ventas_anuladas_30_dias_cantidad} ventas anuladas por S/ ${Number(res.ventas_anuladas_30_dias_soles || 0).toFixed(2)} y ${res.productos_stock_fantasma} productos con stock fantasma (/admin/auditoria).`
  }

  if (/vend|caja|ingreso|cuanto.*hoy|factur/.test(lower)) {
    const periodo = /ayer/.test(lower)
      ? 'ayer'
      : /mes/.test(lower)
        ? 'mes'
        : /semana|7/.test(lower)
          ? '7dias'
          : 'hoy'
    const res = await executeAssistantTool('consultar_resumen_ventas', { periodo }, profile)
    if (res.error) return String(res.error)
    return `En ${ctx.empresaNombre} (${periodo}): ${res.comprobantes_validos} ventas válidas por S/ ${Number(res.total_vendido_soles || 0).toFixed(2)} y ${res.comprobantes_anulados} anuladas por S/ ${Number(res.total_anulado_soles || 0).toFixed(2)} (/admin/ventas).`
  }

  if (/stock|producto|inventario|queda|cuanto hay/.test(lower)) {
    const cleanWord = lower.replace(/.*(de|del|sobre|producto)\s+/i, '').trim()
    const res = await executeAssistantTool(
      'consultar_stock_producto',
      { busqueda: cleanWord.length >= 2 && cleanWord.length < 30 ? cleanWord : '' },
      profile
    )
    const items = (res.coincidencias as Array<{ nombre: string; stock_total: number }>) || []
    if (items.length === 0) return String(res.mensaje || 'Revisa el catálogo en /admin/productos.')
    const resumen = items.slice(0, 4).map((i) => `• ${i.nombre}: ${i.stock_total} u.`).join('\n')
    return `Stock actual en ${ctx.empresaNombre}:\n${resumen}\nConsulta todo en /admin/productos.`
  }

  const matchedGuide = MODULE_GUIDES.find(
    (g) => g.keys.some((k) => lower.includes(k)) || lower.includes(g.route)
  )
  if (matchedGuide) {
    return matchedGuide.roles.includes(profile.rol)
      ? matchedGuide.guide
      : `Tu rol (${profile.rol}) no tiene acceso a ese módulo.`
  }

  const hasAiKeys = Boolean(
    process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      process.env.GROQ_API_KEY?.trim()
  )
  const hint = hasAiKeys
    ? 'Estoy en modo de consulta directa temporalmente.'
    : 'Aún falta configurar GEMINI_API_KEY o GROQ_API_KEY en el servidor para respuestas conversacionales libres.'

  return `Hola, soy el asistente de ${ctx.empresaNombre} en Stockia WMS.\n${hint}\n\nMientras tanto puedes preguntarme:\n• "¿Dónde está el POS / Kardex / Devoluciones?"\n• "¿Cuánto se vendió hoy o este mes?"\n• "¿Qué productos tienen stock bajo?"`
}
