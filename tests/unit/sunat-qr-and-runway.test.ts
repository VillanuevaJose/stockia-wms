import { describe, it, expect } from 'vitest'
import { generateSunatQrMatrix } from '@/lib/sunat/qr-sunat'
import { calcularProyeccionRopRunway } from '@/lib/utils/runway'

describe('SUNAT QR Code Matrix (ISO/IEC 18004)', () => {
  it('genera una matriz QR válida y escaneable (>=21x21) con los 3 patrones de posición', () => {
    const payload = '20612345678|03|B001|00000021|34.93|229.00|2026-11-27|1|72345678|EAA26E3259|'
    const { size, darkModules } = generateSunatQrMatrix(payload)

    expect(size).toBeGreaterThanOrEqual(21)
    expect(darkModules.length).toBeGreaterThan(100)

    const hasModule = (x: number, y: number) => darkModules.some((m) => m.x === x && m.y === y)
    expect(hasModule(0, 0)).toBe(true)
    expect(hasModule(size - 1, 0)).toBe(true)
    expect(hasModule(0, size - 1)).toBe(true)
  })

  it('usa respaldo seguro si recibe cadena vacía sin lanzar excepción', () => {
    const { size, darkModules } = generateSunatQrMatrix('')
    expect(size).toBeGreaterThanOrEqual(21)
    expect(darkModules.length).toBeGreaterThan(50)
  })
})

describe('Cálculo Predictivo ROP y Runway', () => {
  it('calcula demanda ponderada (60% últimos 10d + 40% previos 20d) y cobertura en días', () => {
    const res = calcularProyeccionRopRunway({
      stock: 15,
      stockMinimo: 5,
      costoUnitario: 100,
      ventas10d: 10,
      ventas20dPrev: 20,
      leadTimeDias: 5,
    })

    // tasaReciente = 1.0 * 0.6 + tasaPrevia = 1.0 * 0.4 => 1.00 und/día
    expect(res.demandaDiaria).toBe(1)
    expect(res.runwayDias).toBe(15)
    expect(res.estado).toBe('OPTIMO')
    expect(res.cantidadSugerida).toBe(0)
  })

  it('marca CRITICO y sugiere reposición redondeada a múltiplos de 5 cuando queda <= 2 días', () => {
    const res = calcularProyeccionRopRunway({
      stock: 2,
      stockMinimo: 5,
      costoUnitario: 50,
      ventas10d: 20,
      ventas20dPrev: 20,
      leadTimeDias: 5,
    })

    expect(res.estado).toBe('CRITICO')
    expect(res.runwayDias).toBeLessThanOrEqual(2)
    expect(res.cantidadSugerida % 5).toBe(0)
    expect(res.inversionEstimada).toBe(res.cantidadSugerida * 50)
  })

  it('no marca CRITICO ni REORDEN artículos sin stock ni demanda ni mínimo', () => {
    const res = calcularProyeccionRopRunway({
      stock: 0,
      stockMinimo: 0,
      costoUnitario: 10,
      ventas10d: 0,
      ventas20dPrev: 0,
      leadTimeDias: 5,
    })

    expect(res.estado).toBe('OPTIMO')
    expect(res.runwayDias).toBe(0)
    expect(res.cantidadSugerida).toBe(0)
  })
})
