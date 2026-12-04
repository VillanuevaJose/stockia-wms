import { createClient } from '@/lib/supabase/server'
import { withFastCache } from '@/lib/cache/fast-cache'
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
      'Consulta en tiempo real cuánto se vendió en la empresa del usuario en un periodo (hoy, 7dias, mes), incluyendo cantidad de comprobantes y métodos de pago.',
    parameters: {
      type: 'object',
      properties: {
        periodo: {
          type: 'string',
          description: 'Rango de tiempo en hora de Perú',
          enum: ['hoy', '7dias', 'mes'],
        },
      },
      required: ['periodo'],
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
    keys: ['pos', 'punto de venta', 'vender', 'cobrar', 'boleta', 'factura', 'ticket', 'culqi', 'offline'],
    route: '/vendedor',
    roles: ['admin', 'vendedor'],
    guide: 'Punto de Venta (POS) en el menú "COMPRAS Y VENTAS -> Punto de Venta (POS)" (ruta /vendedor, atajo Ctrl+Q). Permite emitir Boleta B001 / Factura F001, cobrar en Efectivo, Yape/Plin o Culqi, imprimir el ticket térmico 80mm con QR SUNAT y vender offline.',
  },
  {
    keys: ['devolucion', 'reembolso', 'nota de credito', 'nc', 'cambio', 'boleta tirada', 'historial venta'],
    route: '/admin/ventas',
    roles: ['admin', 'vendedor'],
    guide: 'Ventas, Tickets y Devoluciones en "COMPRAS Y VENTAS -> Ventas y Despachos" (ruta /admin/ventas). Haz clic en "Ticket" para ver el QR o en "Devolver" para emitir Nota de Crédito BC01/FC01 validando entrega física, empaque sellado, DNI y código de verificación.',
  },
  {
    keys: ['producto', 'catalogo', 'sku', 'precio', 'carga masiva', 'csv'],
    route: '/admin/productos',
    roles: ['admin', 'almacenero', 'vendedor'],
    guide: 'Productos y Stock en "CATÁLOGO -> Productos y Stock" (ruta /admin/productos). Ahí consultas existencias consolidadas, precios y (según tu rol) creas productos o importas por CSV.',
  },
  {
    keys: ['kardex', 'movimiento', 'entrada', 'salida', 'sunat 13.1'],
    route: '/admin/movimientos',
    roles: ['admin', 'almacenero'],
    guide: 'Kardex y Movimientos en "OPERACIÓN -> Kardex y Movimientos" (ruta /admin/movimientos). Registra entradas/salidas/ajustes por sede y consulta el Kardex valorizado SUNAT 13.1.',
  },
  {
    keys: ['inventario fisico', 'conteo', 'ciego', 'fefo', 'lote', 'vencimiento'],
    route: '/admin/inventario',
    roles: ['admin', 'almacenero'],
    guide: 'Inventario Físico y Lotes FEFO en "OPERACIÓN -> Inventario Físico" (ruta /admin/inventario). Permite lanzar conteos ciegos por sede y controlar lotes con vencimiento.',
  },
  {
    keys: ['compra', 'rop', 'reabastecimiento', 'proveedor', 'xml', 'orden'],
    route: '/admin/compras',
    roles: ['admin', 'almacenero'],
    guide: 'Compras y Abastecimiento en "COMPRAS Y VENTAS -> Compras y Abastecimiento" (ruta /admin/compras). Incluye predictor ROP (días de cobertura / runway), balanceo inter-sedes y carga de XML UBL.',
  },
  {
    keys: ['sede', 'almacen', 'traslado', 'guia', 'epod'],
    route: '/admin/almacenes',
    roles: ['admin', 'almacenero'],
    guide: 'Almacenes y Sedes en "ADMINISTRACIÓN -> Almacenes y Sedes" (ruta /admin/almacenes). Gestiona sedes, guías de traslado con firma e-POD y comunicación entre locales.',
  },
  {
    keys: ['respaldo', 'backup', 'json', 'api key', 'politica', 'configuracion'],
    route: '/admin/configuracion',
    roles: ['admin'],
    guide: 'Configuración de Empresa en "ADMINISTRACIÓN -> Configuración de Empresa" (ruta /admin/configuracion). Configura razón social, RUC, días de devolución, respaldos JSON (exportar y restaurar) y llaves API v1.',
  },
  {
    keys: ['usuario', 'rol', 'vendedor', 'invitacion'],
    route: '/admin/usuarios',
    roles: ['admin'],
    guide: 'Usuarios y Roles en "ADMINISTRACIÓN -> Usuarios y Roles" (ruta /admin/usuarios) para invitar vendedores o almaceneros y asignarles sede.',
  },
  {
    keys: ['auditoria', 'log', 'anomalia'],
    route: '/admin/auditoria',
    roles: ['admin'],
    guide: 'Auditoría del Sistema en "ADMINISTRACIÓN -> Auditoría del Sistema" (ruta /admin/auditoria) para revisar bitácora y anomalías.',
  },
  {
    keys: ['dashboard', 'panel', 'inicio', 'resumen'],
    route: '/admin',
    roles: ['admin', 'almacenero', 'vendedor'],
    guide: 'Panel Principal en "OPERACIÓN -> Panel Principal" (ruta /admin) con KPIs en vivo de la empresa.',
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
  sedes: Array<{ id: string; nombre: string; es_principal: boolean }>
}

export async function getEmpresaContext(profile: AuthenticatedProfile): Promise<EmpresaContextSnapshot> {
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
    const list = (matches.length > 0 ? matches : MODULE_GUIDES).map((m) => ({
      ruta: m.route,
      permitido_para_tu_rol: m.roles.includes(profile.rol),
      instruccion: m.guide,
    }))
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

  if (name === 'consultar_resumen_ventas') {
    if (profile.rol === 'almacenero') {
      return { error: 'Tu rol Almacenero no tiene acceso a montos de ventas. Disponible solo para Vendedor o Administrador.' }
    }
    const periodo = (['hoy', '7dias', 'mes'].includes(String(args.periodo)) ? String(args.periodo) : 'hoy') as
      | 'hoy'
      | '7dias'
      | 'mes'

    return withFastCache<Record<string, unknown>>(
      `assistant-ventas-${periodo}`,
      30,
      async () => {
        const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
        let desdeIso = `${hoyLima}T00:00:00-05:00`
        if (periodo === '7dias') {
          const d = new Date(Date.now() - 6 * 86400_000)
          const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(d)
          desdeIso = `${f}T00:00:00-05:00`
        } else if (periodo === 'mes') {
          desdeIso = `${hoyLima.slice(0, 7)}-01T00:00:00-05:00`
        }

        const { data: ventas } = await supabase
          .from('venta')
          .select('id, serie, correlativo, total, estado, fecha_emision')
          .eq('negocio_id', profile.negocio_id)
          .gte('fecha_emision', desdeIso)
          .order('fecha_emision', { ascending: false })
          .limit(300)

        const rows = ventas || []
        const validas = rows.filter((v) => v.estado === 'PAGADA' || v.estado === 'DEVOLUCION_PARCIAL')
        const anuladas = rows.filter((v) => v.estado === 'ANULADA')
        const totalMonto = Math.round(validas.reduce((acc, v) => acc + (Number(v.total) || 0), 0) * 100) / 100

        return {
          periodo,
          desde_lima: desdeIso.slice(0, 10),
          comprobantes_validos: validas.length,
          comprobantes_anulados: anuladas.length,
          total_vendido_soles: totalMonto,
          ultimos_comprobantes: validas.slice(0, 5).map((v) => ({
            numero: `${v.serie}-${String(v.correlativo).padStart(8, '0')}`,
            total: Number(v.total) || 0,
            estado: v.estado,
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

  if (/vend|caja|ingreso|cuanto.*hoy|factur/.test(lower)) {
    const periodo = /mes/.test(lower) ? 'mes' : /semana|7/.test(lower) ? '7dias' : 'hoy'
    const res = await executeAssistantTool('consultar_resumen_ventas', { periodo }, profile)
    if (res.error) return String(res.error)
    return `En ${ctx.empresaNombre} (${periodo}): se registraron ${res.comprobantes_validos} comprobantes válidos por S/ ${Number(res.total_vendido_soles || 0).toFixed(2)}. Puedes ver el detalle en /admin/ventas.`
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
      : `${matchedGuide.guide} (Nota: tu rol "${profile.rol}" tiene acceso restringido a este módulo).`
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
