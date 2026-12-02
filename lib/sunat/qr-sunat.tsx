import React from 'react'
import QRCode from 'qrcode'

export interface QrMatrixData {
  size: number
  darkModules: Array<{ x: number; y: number }>
}

/**
 * Genera una matriz QR auténtica (ISO/IEC 18004, corrección de errores M)
 * usando el paquete `qrcode` para lectura real con cámara de celular o escáner.
 */
export function generateSunatQrMatrix(value: string): QrMatrixData {
  const safeValue = value && value.length > 0 ? value : '00000000000|03|B001|00000001|0.00|0.00|2026-01-01|0|00000000'
  const qr = QRCode.create(safeValue, { errorCorrectionLevel: 'M' })
  const count = qr.modules.size
  const darkModules: Array<{ x: number; y: number }> = []

  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (qr.modules.get(y, x)) {
        darkModules.push({ x, y })
      }
    }
  }

  return { size: count, darkModules }
}

interface SunatQrCodeProps {
  value: string
  size?: number
  className?: string
}

export function SunatQrCode({ value, size = 120, className = '' }: SunatQrCodeProps) {
  const { size: moduleCount, darkModules } = generateSunatQrMatrix(value)
  const quietZone = 2
  const viewSize = moduleCount + quietZone * 2

  return (
    <div className={`inline-block p-1.5 bg-white border border-[#E7E5DF] rounded-[4px] ${className}`}>
      <svg
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        width={size}
        height={size}
        className="block"
        shapeRendering="crispEdges"
        role="img"
        aria-label="Código QR de comprobante electrónico SUNAT"
      >
        <rect width={viewSize} height={viewSize} fill="#FFFFFF" />
        <path
          d={darkModules
            .map((m) => `M${m.x + quietZone},${m.y + quietZone}h1v1h-1z`)
            .join('')}
          fill="#16201C"
        />
      </svg>
    </div>
  )
}
