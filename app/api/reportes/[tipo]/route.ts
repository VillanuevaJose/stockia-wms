import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '../../../../lib/supabase/server'
import { getActiveUserProfile } from '../../../../lib/auth'
import {
  generarExcelInventario,
  generarExcelVentas,
  generarExcelKardex,
  ProductoReporte,
  VentaReporte,
  MovimientoReporte,
} from '../../../../lib/excel/reportes'

interface RouteParams {
  params: Promise<{
    tipo: string
  }>
}

function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '')
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

function toLimaRangeStart(dateStr: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T00:00:00.000-05:00` : dateStr
}

function toLimaRangeEnd(dateStr: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T23:59:59.999-05:00` : dateStr
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { tipo } = await params
  const profile = await getActiveUserProfile()

  if (!profile) {
    return new NextResponse('No autorizado', { status: 401 })
  }

  if (tipo === 'inventario' || tipo === 'kardex') {
    if (profile.rol !== 'admin' && profile.rol !== 'almacenero') {
      return new NextResponse('Acceso denegado para este reporte', { status: 403 })
    }
  } else if (tipo === 'ventas') {
    if (profile.rol !== 'admin') {
      return new NextResponse('Acceso denegado: reporte de ventas reservado a Administrador', { status: 403 })
    }
  } else {
    return new NextResponse('Tipo de reporte no soportado', { status: 400 })
  }

  const supabase = await createClient()
  const negocio_id = profile.negocio_id

  const { data: neg } = await supabase
    .from('negocio')
    .select('nombre')
    .eq('id', negocio_id)
    .maybeSingle()

  const bizName = neg?.nombre || 'Stockia WMS'

  const searchParams = request.nextUrl.searchParams
  const format = searchParams.get('format') || 'xlsx'
  const desde = searchParams.get('desde')
  const hasta = searchParams.get('hasta')

  const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())

  // 1. INVENTARIO
  if (tipo === 'inventario') {
    const { data: prods } = await supabase
      .from('productos')
      .select(`
        sku,
        nombre,
        costo,
        precio_soles,
        stock,
        stock_minimo,
        categoria:categoria_id (nombre),
        unidad:unidad_medida_id (codigo),
        inventario (stock_actual)
      `)
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('nombre')

    const prodsList = ((prods || []) as Array<
      Record<string, unknown> & { inventario?: Array<{ stock_actual?: number }> | null }
    >).map((p) => {
      const invRows = Array.isArray(p.inventario) ? p.inventario : []
      const realStock =
        invRows.length > 0
          ? invRows.reduce((acc, r) => acc + (Number(r.stock_actual) || 0), 0)
          : Number(p.stock) || 0
      return {
        ...(p as unknown as ProductoReporte),
        stock: realStock,
      }
    })

    if (format === 'xlsx') {
      const bytes = generarExcelInventario(prodsList, bizName)
      return new Response(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="reporte-inventario-${dateStr}.xlsx"`,
        },
      })
    }

    const BOM = '\uFEFF'
    const rows = [
      ['SKU', 'Producto', 'Categoría', 'Unidad', 'Stock Actual', 'Stock Mínimo', 'Costo Unitario (S/)', 'Precio Venta (S/)', 'Valorización Costo (S/)'],
    ]
    prodsList.forEach((p) => {
      const stock = Number(p.stock) || 0
      const costo = Number(p.costo) || 0
      const precio = Number(p.precio_soles) || 0
      rows.push([
        escapeCsvCell(p.sku),
        escapeCsvCell(p.nombre),
        escapeCsvCell(p.categoria?.nombre || 'General'),
        escapeCsvCell(p.unidad?.codigo || 'UND'),
        stock.toString(),
        (Number(p.stock_minimo) || 0).toString(),
        costo.toFixed(2),
        precio.toFixed(2),
        (stock * costo).toFixed(2),
      ])
    })

    return new NextResponse(BOM + rows.map((r) => r.join(',')).join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reporte-inventario-${dateStr}.csv"`,
      },
    })
  }

  // 2. KARDEX / MOVIMIENTOS
  if (tipo === 'kardex') {
    let query = supabase
      .from('movimiento_inventario')
      .select(`
        fecha,
        tipo,
        motivo,
        referencia_tipo,
        almacen_origen:almacen_origen_id (nombre),
        almacen_destino:almacen_destino_id (nombre),
        usuario:usuario_id (nombre_completo)
      `)
      .eq('negocio_id', negocio_id)
      .order('fecha', { ascending: false })

    if (desde) query = query.gte('fecha', toLimaRangeStart(desde))
    if (hasta) query = query.lte('fecha', toLimaRangeEnd(hasta))

    const { data: movs } = await query
    const movsList = (movs || []) as unknown as MovimientoReporte[]

    if (format === 'xlsx') {
      const bytes = generarExcelKardex(movsList, bizName)
      return new Response(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="reporte-kardex-${dateStr}.xlsx"`,
        },
      })
    }

    const BOM = '\uFEFF'
    const rows = [
      ['Fecha y Hora', 'Tipo', 'Operación / Motivo', 'Referencia', 'Almacén Origen', 'Almacén Destino', 'Operador'],
    ]
    movsList.forEach((m) => {
      rows.push([
        escapeCsvCell(new Date(m.fecha).toLocaleString('es-PE', { timeZone: 'America/Lima' })),
        escapeCsvCell(m.tipo),
        escapeCsvCell(m.motivo),
        escapeCsvCell(m.referencia_tipo || ''),
        escapeCsvCell(m.almacen_origen?.nombre || 'N/A'),
        escapeCsvCell(m.almacen_destino?.nombre || 'N/A'),
        escapeCsvCell(m.usuario?.nombre_completo || 'Sistema'),
      ])
    })

    return new NextResponse(BOM + rows.map((r) => r.join(',')).join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reporte-kardex-${dateStr}.csv"`,
      },
    })
  }

  // 3. VENTAS
  let query = supabase
    .from('venta')
    .select(`
      serie,
      correlativo,
      fecha_emision,
      estado,
      subtotal,
      impuesto,
      total,
      cliente:cliente_id (nombre_o_razon_social),
      usuario:usuario_id (nombre_completo)
    `)
    .eq('negocio_id', negocio_id)
    .order('fecha_emision', { ascending: false })

  if (desde) query = query.gte('fecha_emision', toLimaRangeStart(desde))
  if (hasta) query = query.lte('fecha_emision', toLimaRangeEnd(hasta))

  const { data: ventas } = await query
  const ventasList = (ventas || []) as unknown as VentaReporte[]

  if (format === 'xlsx') {
    const bytes = generarExcelVentas(ventasList, bizName)
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="reporte-ventas-${dateStr}.xlsx"`,
      },
    })
  }

  const BOM = '\uFEFF'
  const rows = [
    ['Comprobante', 'Fecha Emisión', 'Cliente', 'Vendedor', 'Estado', 'Subtotal (S/)', 'IGV (S/)', 'Total (S/)'],
  ]
  ventasList.forEach((v) => {
    const numComp = `${v.serie}-${String(v.correlativo).padStart(8, '0')}`
    rows.push([
      escapeCsvCell(numComp),
      escapeCsvCell(new Date(v.fecha_emision).toLocaleString('es-PE', { timeZone: 'America/Lima' })),
      escapeCsvCell(v.cliente?.nombre_o_razon_social || v.cliente?.nombre || 'Público General'),
      escapeCsvCell(v.usuario?.nombre_completo || 'Vendedor'),
      escapeCsvCell(v.estado),
      Number(v.subtotal).toFixed(2),
      Number(v.impuesto).toFixed(2),
      Number(v.total).toFixed(2),
    ])
  })

  return new NextResponse(BOM + rows.map((r) => r.join(',')).join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="reporte-ventas-${dateStr}.csv"`,
    },
  })
}
