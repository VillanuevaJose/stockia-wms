import { createHash } from 'crypto'
import type { DetalleVentaCompleto, DevolucionDetalleCompleto } from '@/lib/actions/ventas'

export interface UblGenerationResult {
  xml: string
  digestValue: string
  signatureValue: string
  filename: string
  sunatQrString: string
}

function xmlEsc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function formatLimaDateTime(iso: string): { fechaYmd: string; horaHms: string } {
  const dateObj = new Date(iso)
  const validDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj
  const fechaYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(validDate)
  const horaHms = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(validDate)
  return { fechaYmd, horaHms }
}

function resolveSunatTipoDocCliente(tipo?: string | null, numero?: string | null): {
  tipoDoc: string
  numDoc: string
} {
  const numClean = (numero || '').trim()
  if (!numClean || numClean === '00000000') {
    return { tipoDoc: '-', numDoc: '00000000' }
  }
  if (tipo === 'RUC' || numClean.length === 11) {
    return { tipoDoc: '6', numDoc: numClean }
  }
  if (tipo === 'DNI' || numClean.length === 8) {
    return { tipoDoc: '1', numDoc: numClean }
  }
  if (tipo === 'CE') {
    return { tipoDoc: '4', numDoc: numClean }
  }
  if (tipo === 'PASAPORTE') {
    return { tipoDoc: '7', numDoc: numClean }
  }
  return { tipoDoc: '-', numDoc: numClean }
}

export function buildSunatQrPayload(params: {
  rucEmisor?: string | null
  serie: string
  correlativo: number
  impuesto: number
  total: number
  fechaIso: string
  clienteTipoDoc?: string | null
  clienteNumDoc?: string | null
  digestValue?: string
}): string {
  const ruc = (params.rucEmisor || '00000000000').trim()
  const tipoComp = params.serie.startsWith('F')
    ? '01'
    : params.serie.startsWith('BC') || params.serie.startsWith('FC')
      ? '07'
      : '03'
  const correlativoStr = String(params.correlativo).padStart(8, '0')
  const { fechaYmd } = formatLimaDateTime(params.fechaIso)
  const { tipoDoc, numDoc } = resolveSunatTipoDocCliente(
    params.clienteTipoDoc,
    params.clienteNumDoc
  )
  const igv = Number(params.impuesto || 0).toFixed(2)
  const total = Number(params.total || 0).toFixed(2)
  const base = `${ruc}|${tipoComp}|${params.serie}|${correlativoStr}|${igv}|${total}|${fechaYmd}|${tipoDoc}|${numDoc}`
  const digest =
    params.digestValue || createHash('sha256').update(base).digest('base64')
  return `${base}|${digest}|`
}

export function buildInvoiceUblXml(
  venta: DetalleVentaCompleto,
  empresa?: { ruc?: string | null; razon_social?: string | null; direccion?: string | null }
): UblGenerationResult {
  const rucEmisor = (empresa?.ruc || venta.negocio?.ruc || '00000000000').trim()
  const razonSocialEmisor = (
    empresa?.razon_social ||
    venta.negocio?.nombre ||
    'EMPRESA REGISTRADA'
  ).trim()
  const direccionEmisor = (
    empresa?.direccion ||
    venta.negocio?.direccion ||
    'LIMA - PERÚ'
  ).trim()
  const tipoComprobante = venta.serie.startsWith('F') ? '01' : '03'
  const correlativoStr = String(venta.correlativo).padStart(8, '0')
  const filename = `${rucEmisor}-${tipoComprobante}-${venta.serie}-${correlativoStr}.xml`

  const { fechaYmd, horaHms } = formatLimaDateTime(venta.fecha)
  const { tipoDoc: tipoDocCliente, numDoc: numDocCliente } = resolveSunatTipoDocCliente(
    venta.cliente.tipo_documento,
    venta.cliente.documento
  )
  const clienteNombre = (venta.cliente.nombre || 'CLIENTES VARIOS').trim()

  const subtotal = Number(venta.subtotal) || 0
  const impuesto = Number(venta.impuesto) || 0
  const total = Number(venta.total) || 0

  const linesXml = venta.items
    .map((item, idx) => {
      const lineNum = idx + 1
      const precioSinIgv = item.precio_unitario / 1.18
      const itemSubtotal = Math.round((item.subtotal / 1.18) * 100) / 100
      const itemIgv = Math.round((item.subtotal - itemSubtotal) * 100) / 100
      return `  <cac:InvoiceLine>
    <cbc:ID>${lineNum}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="NIU">${item.cantidad.toFixed(2)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="PEN">${itemSubtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="PEN">${item.precio_unitario.toFixed(2)}</cbc:PriceAmount>
        <cbc:PriceTypeCode listName="Tipo de Precio" listAgencyName="PE:SUNAT">01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="PEN">${itemIgv.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="PEN">${itemSubtotal.toFixed(2)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="PEN">${itemIgv.toFixed(2)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:Percent>18.00</cbc:Percent>
          <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT">10</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme>
            <cbc:ID>1000</cbc:ID>
            <cbc:Name>IGV</cbc:Name>
            <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Description>${xmlEsc(item.nombre)}</cbc:Description>
      <cac:SellersItemIdentification>
        <cbc:ID>${xmlEsc(item.sku)}</cbc:ID>
      </cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="PEN">${precioSinIgv.toFixed(6)}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`
    })
    .join('\n')

  const rawDataForHash = `${rucEmisor}|${tipoComprobante}|${venta.serie}|${correlativoStr}|${impuesto.toFixed(2)}|${total.toFixed(2)}|${fechaYmd}|${tipoDocCliente}|${numDocCliente}`
  const digestValue = createHash('sha256').update(rawDataForHash).digest('base64')
  const signatureValue = createHash('sha256').update(digestValue + razonSocialEmisor).digest('base64')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
         xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
         xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent>
        <ds:Signature Id="SignStockiaWms">
          <ds:SignedInfo>
            <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
            <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
            <ds:Reference URI="">
              <ds:Transforms>
                <ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>
              </ds:Transforms>
              <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
              <ds:DigestValue>${digestValue}</ds:DigestValue>
            </ds:Reference>
          </ds:SignedInfo>
          <ds:SignatureValue>${signatureValue}</ds:SignatureValue>
        </ds:Signature>
      </ext:ExtensionContent>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID schemeAgencyName="PE:SUNAT">2.0</cbc:CustomizationID>
  <cbc:ProfileID>0101</cbc:ProfileID>
  <cbc:ID>${xmlEsc(venta.serie)}-${correlativoStr}</cbc:ID>
  <cbc:IssueDate>${fechaYmd}</cbc:IssueDate>
  <cbc:IssueTime>${horaHms}</cbc:IssueTime>
  <cbc:InvoiceTypeCode listID="0101" listAgencyName="PE:SUNAT" listName="Tipo de Documento">${tipoComprobante}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency">PEN</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="6" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT">${xmlEsc(rucEmisor)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name>${xmlEsc(razonSocialEmisor)}</cbc:Name>
      </cac:PartyName>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(razonSocialEmisor)}</cbc:RegistrationName>
        <cac:RegistrationAddress>
          <cbc:AddressTypeCode listAgencyName="PE:SUNAT">0000</cbc:AddressTypeCode>
          <cbc:CityName>LIMA</cbc:CityName>
          <cbc:CountrySubentity>LIMA</cbc:CountrySubentity>
          <cbc:District>LIMA</cbc:District>
          <cac:AddressLine>
            <cbc:Line>${xmlEsc(direccionEmisor)}</cbc:Line>
          </cac:AddressLine>
          <cac:Country>
            <cbc:IdentificationCode listID="ISO 3166-1">PE</cbc:IdentificationCode>
          </cac:Country>
        </cac:RegistrationAddress>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="${xmlEsc(tipoDocCliente)}" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT">${xmlEsc(numDocCliente)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(clienteNombre)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="PEN">${impuesto.toFixed(2)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="PEN">${subtotal.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="PEN">${impuesto.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:Percent>18.00</cbc:Percent>
        <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT">10</cbc:TaxExemptionReasonCode>
        <cac:TaxScheme>
          <cbc:ID schemeID="UN/ECE 5153">1000</cbc:ID>
          <cbc:Name>IGV</cbc:Name>
          <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="PEN">${subtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount currencyID="PEN">${total.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="PEN">${total.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</Invoice>`

  const sunatQrString = buildSunatQrPayload({
    rucEmisor,
    serie: venta.serie,
    correlativo: venta.correlativo,
    impuesto,
    total,
    fechaIso: venta.fecha,
    clienteTipoDoc: venta.cliente.tipo_documento,
    clienteNumDoc: venta.cliente.documento,
    digestValue,
  })

  return {
    xml,
    digestValue,
    signatureValue,
    filename,
    sunatQrString,
  }
}

export function buildCreditNoteUblXml(
  devolucion: DevolucionDetalleCompleto,
  venta: DetalleVentaCompleto,
  empresa?: { ruc?: string | null; razon_social?: string | null; direccion?: string | null }
): UblGenerationResult {
  const rucEmisor = (empresa?.ruc || venta.negocio?.ruc || '00000000000').trim()
  const razonSocialEmisor = (
    empresa?.razon_social ||
    venta.negocio?.nombre ||
    'EMPRESA REGISTRADA'
  ).trim()
  const direccionEmisor = (
    empresa?.direccion ||
    venta.negocio?.direccion ||
    'LIMA - PERÚ'
  ).trim()
  const tipoComprobante = '07'
  const correlativoStr = String(devolucion.correlativo_nc).padStart(8, '0')
  const filename = `${rucEmisor}-${tipoComprobante}-${devolucion.serie_nc}-${correlativoStr}.xml`

  const { fechaYmd, horaHms } = formatLimaDateTime(devolucion.created_at)
  const { tipoDoc: tipoDocCliente, numDoc: numDocCliente } = resolveSunatTipoDocCliente(
    venta.cliente.tipo_documento,
    venta.cliente.documento
  )
  const clienteNombre = (venta.cliente.nombre || 'CLIENTES VARIOS').trim()
  const docRefTipo = venta.serie.startsWith('F') ? '01' : '03'
  const total = Number(devolucion.monto_total) || 0
  const subtotal = Math.round((total / 1.18) * 100) / 100
  const impuesto = Math.round((total - subtotal) * 100) / 100

  const responseCode = devolucion.motivo_tipo === 'DEFECTO_FABRICA' ? '05' : '07'

  const linesXml = devolucion.items
    .map((item, idx) => {
      const precioSinIgv = item.precio_unitario / 1.18
      const itemSubtotal = Math.round((item.subtotal / 1.18) * 100) / 100
      const itemIgv = Math.round((item.subtotal - itemSubtotal) * 100) / 100
      return `  <cac:CreditNoteLine>
    <cbc:ID>${idx + 1}</cbc:ID>
    <cbc:CreditedQuantity unitCode="NIU">${item.cantidad.toFixed(2)}</cbc:CreditedQuantity>
    <cbc:LineExtensionAmount currencyID="PEN">${itemSubtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="PEN">${item.precio_unitario.toFixed(2)}</cbc:PriceAmount>
        <cbc:PriceTypeCode listName="Tipo de Precio" listAgencyName="PE:SUNAT">01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="PEN">${itemIgv.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="PEN">${itemSubtotal.toFixed(2)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="PEN">${itemIgv.toFixed(2)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:Percent>18.00</cbc:Percent>
          <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT">10</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme>
            <cbc:ID>1000</cbc:ID>
            <cbc:Name>IGV</cbc:Name>
            <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Description>${xmlEsc(item.nombre)}</cbc:Description>
      <cac:SellersItemIdentification>
        <cbc:ID>${xmlEsc(item.sku)}</cbc:ID>
      </cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="PEN">${precioSinIgv.toFixed(6)}</cbc:PriceAmount>
    </cac:Price>
  </cac:CreditNoteLine>`
    })
    .join('\n')

  const rawDataForHash = `${rucEmisor}|${tipoComprobante}|${devolucion.serie_nc}|${correlativoStr}|${impuesto.toFixed(2)}|${total.toFixed(2)}|${fechaYmd}|${tipoDocCliente}|${numDocCliente}`
  const digestValue = createHash('sha256').update(rawDataForHash).digest('base64')
  const signatureValue = createHash('sha256').update(digestValue + razonSocialEmisor).digest('base64')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
            xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
            xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
            xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
            xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent>
        <ds:Signature Id="SignStockiaWmsNC">
          <ds:SignedInfo>
            <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
            <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
            <ds:Reference URI="">
              <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
              <ds:DigestValue>${digestValue}</ds:DigestValue>
            </ds:Reference>
          </ds:SignedInfo>
          <ds:SignatureValue>${signatureValue}</ds:SignatureValue>
        </ds:Signature>
      </ext:ExtensionContent>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>
  <cbc:ID>${xmlEsc(devolucion.numero_nc)}</cbc:ID>
  <cbc:IssueDate>${fechaYmd}</cbc:IssueDate>
  <cbc:IssueTime>${horaHms}</cbc:IssueTime>
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency">PEN</cbc:DocumentCurrencyCode>
  <cac:DiscrepancyResponse>
    <cbc:ReferenceID>${xmlEsc(venta.numero_comprobante)}</cbc:ReferenceID>
    <cbc:ResponseCode>${responseCode}</cbc:ResponseCode>
    <cbc:Description>${xmlEsc(devolucion.motivo_detalle)}</cbc:Description>
  </cac:DiscrepancyResponse>
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${xmlEsc(venta.numero_comprobante)}</cbc:ID>
      <cbc:DocumentTypeCode>${docRefTipo}</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="6" schemeAgencyName="PE:SUNAT">${xmlEsc(rucEmisor)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(razonSocialEmisor)}</cbc:RegistrationName>
        <cac:RegistrationAddress>
          <cac:AddressLine>
            <cbc:Line>${xmlEsc(direccionEmisor)}</cbc:Line>
          </cac:AddressLine>
        </cac:RegistrationAddress>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="${xmlEsc(tipoDocCliente)}" schemeAgencyName="PE:SUNAT">${xmlEsc(numDocCliente)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(clienteNombre)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="PEN">${impuesto.toFixed(2)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="PEN">${subtotal.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="PEN">${impuesto.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:Percent>18.00</cbc:Percent>
        <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT">10</cbc:TaxExemptionReasonCode>
        <cac:TaxScheme>
          <cbc:ID schemeID="UN/ECE 5153">1000</cbc:ID>
          <cbc:Name>IGV</cbc:Name>
          <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:PayableAmount currencyID="PEN">${total.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</CreditNote>`

  const sunatQrString = buildSunatQrPayload({
    rucEmisor,
    serie: devolucion.serie_nc,
    correlativo: devolucion.correlativo_nc,
    impuesto,
    total,
    fechaIso: devolucion.created_at,
    clienteTipoDoc: venta.cliente.tipo_documento,
    clienteNumDoc: venta.cliente.documento,
    digestValue,
  })

  return {
    xml,
    digestValue,
    signatureValue,
    filename,
    sunatQrString,
  }
}
