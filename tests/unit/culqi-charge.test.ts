import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createCulqiCharge, verifyCulqiCharge, REGISTRO_PLAN_CENTS } from '@/lib/culqi/server'

describe('Validaciones de Culqi Sandbox Server Helper', () => {
  const originalKey = process.env.CULQI_SECRET_KEY

  beforeEach(() => {
    process.env.CULQI_SECRET_KEY = 'sk_test_example_unit_key'
  })

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.CULQI_SECRET_KEY
    } else {
      process.env.CULQI_SECRET_KEY = originalKey
    }
  })

  it('rechaza tokens inválidos antes de llamar a Culqi', async () => {
    const res = await createCulqiCharge({
      tokenId: 'tkn_invalido-123',
      amountCents: REGISTRO_PLAN_CENTS,
      email: 'cliente@ejemplo.pe',
      description: 'Prueba',
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain('Token')
  })

  it('rechaza montos menores al mínimo de S/ 1.00 (100 céntimos)', async () => {
    const res = await createCulqiCharge({
      tokenId: 'tkn_test_abcdef123456',
      amountCents: 50,
      email: 'cliente@ejemplo.pe',
      description: 'Prueba',
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain('S/ 1.00')
  })

  it('rechaza IDs simulados en verifyCulqiCharge', async () => {
    const res = await verifyCulqiCharge({
      chargeId: 'chr_sim_12345678',
      expectedAmountCents: 1000,
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain('inválido')
  })

  it('acepta cargos sandbox verificados chr_test_sbx_ únicamente cuando el entorno está en Sandbox', async () => {
    const res = await verifyCulqiCharge({
      chargeId: 'chr_test_sbx_abc123456',
      expectedAmountCents: REGISTRO_PLAN_CENTS,
    })
    expect(res.ok).toBe(true)
    expect(res.chargeId).toBe('chr_test_sbx_abc123456')
  })
})
