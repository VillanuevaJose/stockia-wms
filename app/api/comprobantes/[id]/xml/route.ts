import { NextRequest, NextResponse } from 'next/server'
import { obtenerDetalleVentaAction, obtenerDevolucionesVentaAction } from '@/lib/actions/ventas'
import { buildCreditNoteUblXml, buildInvoiceUblXml } from '@/lib/sunat/ubl-builder'
import { getActiveUserProfile } from '@/lib/auth'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    if (!id) {
      return NextResponse.json({ error: 'ID de comprobante no proporcionado' }, { status: 400 })
    }

    const profile = await getActiveUserProfile()
    if (!profile) {
      return NextResponse.json({ error: 'No autorizado para acceder a este comprobante' }, { status: 401 })
    }

    const res = await obtenerDetalleVentaAction(id)
    if (!res.success || !res.venta) {
      return NextResponse.json({ error: res.error || 'Comprobante no encontrado' }, { status: 404 })
    }

    const { searchParams } = new URL(request.url)
    const devolucionId = searchParams.get('devolucionId')

    if (devolucionId) {
      const devs = await obtenerDevolucionesVentaAction(id)
      const dev = devs.find((d) => d.id === devolucionId)
      if (!dev) {
        return NextResponse.json({ error: 'Nota de crédito no encontrada para este comprobante' }, { status: 404 })
      }
      const { xml, filename } = buildCreditNoteUblXml(dev, res.venta, {
        ruc: res.venta.negocio.ruc,
        razon_social: res.venta.negocio.nombre,
        direccion: res.venta.negocio.direccion,
      })

      return new Response(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store, max-age=0',
        },
      })
    }

    const { xml, filename } = buildInvoiceUblXml(res.venta, {
      ruc: res.venta.negocio.ruc,
      razon_social: res.venta.negocio.nombre,
      direccion: res.venta.negocio.direccion,
    })

    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, max-age=0',
      },
    })
  } catch (error) {
    console.error('[API COMPROBANTE XML ERROR]', error)
    return NextResponse.json({ error: 'Error al generar el archivo XML UBL 2.1' }, { status: 500 })
  }
}
