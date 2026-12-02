import { describe, it, expect } from 'vitest'
import {
  buildCreditNoteUblXml,
  buildInvoiceUblXml,
  buildSunatQrPayload,
} from '@/lib/sunat/ubl-builder'
import type { DetalleVentaCompleto, DevolucionDetalleCompleto } from '@/lib/actions/ventas'

describe('SUNAT UBL 2.1 Builder', () => {
  const mockVentaBoleta: DetalleVentaCompleto = {
    id: 'sale-001',
    numero_comprobante: 'B001-00000042',
    serie: 'B001',
    correlativo: 42,
    fecha: '2026-03-15T10:30:00.000Z',
    estado: 'COMPLETADA',
    subtotal: 100.0,
    impuesto: 18.0,
    total: 118.0,
    almacen_id: 'alm-001',
    cliente: {
      nombre: 'Juan Pérez',
      documento: '72345678',
    },
    vendedor: {
      nombre: 'Vendedor Principal',
    },
    almacen: {
      nombre: 'Sede Central Lima',
    },
    negocio: {
      nombre: 'Comercial Ferretera del Pacífico S.A.C.',
      ruc: '20609999999',
      direccion: 'Av. Argentina 1850, Lima',
      politica_reembolso_dias: 7,
      exigir_empaque_sellado: true,
      permitir_devolucion_parcial: true,
      politica_reembolso_texto: null,
    },
    items: [
      {
        id: 'item-1',
        producto_id: 'prod-1',
        sku: 'CAJA-50L',
        nombre: 'Caja Organizadora 50L',
        cantidad: 2,
        cantidad_devuelta: 0,
        precio_unitario: 59.0,
        subtotal: 118.0,
      },
    ],
    pagos: [
      {
        id: 'pago-1',
        metodo: 'EFECTIVO',
        monto: 118.0,
        fecha: '2026-03-15T10:30:00.000Z',
      },
    ],
  }

  const mockVentaFactura: DetalleVentaCompleto = {
    ...mockVentaBoleta,
    numero_comprobante: 'F001-00000100',
    serie: 'F001',
    correlativo: 100,
    cliente: {
      nombre: 'Corporación Andina S.A.C.',
      documento: '20555666777',
    },
  }

  it('determina correctamente el código de comprobante SUNAT (03 para Boleta, 01 para Factura)', () => {
    const resBoleta = buildInvoiceUblXml(mockVentaBoleta)
    expect(resBoleta.filename).toContain('-03-B001-00000042.xml')

    const resFactura = buildInvoiceUblXml(mockVentaFactura)
    expect(resFactura.filename).toContain('-01-F001-00000100.xml')
  })

  it('genera un hash digest SHA-256 válido para la firma digital UBL', () => {
    const res = buildInvoiceUblXml(mockVentaBoleta)
    expect(res.digestValue).toBeDefined()
    expect(res.digestValue.length).toBeGreaterThan(10)
    expect(res.signatureValue).toBeDefined()
  })

  it('incluye los nodos XML mandatorios con impuestos desagregados (18% IGV)', () => {
    const res = buildInvoiceUblXml(mockVentaBoleta)
    expect(res.xml).toContain('<cbc:UBLVersionID>2.1</cbc:UBLVersionID>')
    expect(res.xml).toContain('<cbc:Percent>18.00</cbc:Percent>')
    expect(res.xml).toContain('<cac:TaxScheme>')
    expect(res.xml).toContain('<cbc:ID>1000</cbc:ID>')
    expect(res.xml).toContain('<cbc:Name>IGV</cbc:Name>')
    expect(res.xml).toContain('118.00')
  })

  it('construye la cadena para código QR oficial de SUNAT con el formato delimitado por barras', () => {
    const res = buildInvoiceUblXml(mockVentaBoleta, { ruc: '20609999999' })
    // Formato SUNAT: RUC|TIPO|SERIE|NUMERO|IGV|TOTAL|FECHA|TIPODOC|NUMDOC|
    const parts = res.sunatQrString.split('|')
    expect(parts[0]).toBe('20609999999')
    expect(parts[1]).toBe('03') // Boleta
    expect(parts[2]).toBe('B001')
    expect(parts[3]).toBe('00000042')
    expect(parts[4]).toBe('18.00')
    expect(parts[5]).toBe('118.00')
    expect(parts[7]).toBe('1') // Tipo doc DNI
    expect(parts[8]).toBe('72345678')
  })

  it('construye Nota de Crédito UBL 2.1 (07) con Referencia, DiscrepancyResponse y escape XML', () => {
    const dev: DevolucionDetalleCompleto = {
      id: 'dev-001',
      serie_nc: 'BC01',
      correlativo_nc: 7,
      numero_nc: 'BC01-00000007',
      motivo_tipo: 'ANULACION_OPERACION',
      motivo_detalle: 'Devolución sellada <cliente & caja>',
      estado_producto: 'SELLADO_APTO',
      solicitante_documento: '72345678',
      solicitante_nombre: 'Juan Pérez',
      metodo_reembolso: 'EFECTIVO',
      referencia_reembolso: null,
      monto_total: 59.0,
      reingresa_stock: true,
      created_at: '2026-03-16T15:00:00.000Z',
      items: [
        {
          id: 'di-1',
          sku: 'CAJA-50L',
          nombre: 'Caja & Tapa <50L>',
          cantidad: 1,
          precio_unitario: 59.0,
          subtotal: 59.0,
        },
      ],
    }

    const nc = buildCreditNoteUblXml(dev, mockVentaBoleta)
    expect(nc.filename).toBe('20609999999-07-BC01-00000007.xml')
    expect(nc.xml).toContain('<CreditNote ')
    expect(nc.xml).toContain('<cbc:ReferenceID>B001-00000042</cbc:ReferenceID>')
    expect(nc.xml).toContain('<cbc:ResponseCode>07</cbc:ResponseCode>')
    expect(nc.xml).toContain('Caja &amp; Tapa &lt;50L&gt;')
    expect(nc.sunatQrString.startsWith('20609999999|07|BC01|00000007|')).toBe(true)
  })

  it('resuelve tipos SUNAT de QR (01 Factura, 03 Boleta, 07 Nota de Crédito) y documento "-"', () => {
    const qrSinDoc = buildSunatQrPayload({
      rucEmisor: '20612345678',
      serie: 'F001',
      correlativo: 15,
      impuesto: 18,
      total: 118,
      fechaIso: '2026-11-27T19:00:00.000Z',
    })
    const p = qrSinDoc.split('|')
    expect(p[1]).toBe('01')
    expect(p[7]).toBe('-')
    expect(p[8]).toBe('00000000')
  })
})
