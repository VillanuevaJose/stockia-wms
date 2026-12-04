import { describe, it, expect } from 'vitest'
import { isClearlyOffTopic } from '@/lib/assistant/tools'
import { buildSystemInstruction } from '@/lib/assistant/providers'
import type { AuthenticatedProfile } from '@/lib/auth'

describe('Guardrails y Multi-Tenant del Asistente IA Stockia', () => {
  it('bloquea preguntas ajenas al sistema sin consumir tokens externos', () => {
    expect(isClearlyOffTopic('¿Quién es el futbolista número uno del mundo?')).toBe(true)
    expect(isClearlyOffTopic('Dame una receta de lomo saltado')).toBe(true)
    expect(isClearlyOffTopic('Cuéntame un chiste corto')).toBe(true)
  })

  it('permite consultas operativas y de navegación sobre Stockia y la empresa', () => {
    expect(isClearlyOffTopic('¿Dónde está el POS para emitir factura?')).toBe(false)
    expect(isClearlyOffTopic('¿Cuánto se vendió hoy en mi empresa?')).toBe(false)
    expect(isClearlyOffTopic('¿Qué productos están por acabarse en stock?')).toBe(false)
  })

  it('construye instrucciones aisladas por empresa, rol y sedes sin datos personales', () => {
    const profile: AuthenticatedProfile = {
      id: 'u-1',
      negocio_id: 'n-1',
      rol: 'vendedor',
      almacen_id: 'a-1',
      nombre_completo: 'Lucía Vendedora',
      email: 'lucia@ejemplo.pe',
      activo: true,
    }
    const prompt = buildSystemInstruction(profile, {
      empresaNombre: 'Ferretería Norte S.A.C.',
      politicaDias: 7,
      exigirSellado: true,
      permitirParcial: true,
      culqiSandbox: true,
      sedes: [{ id: 'a-1', nombre: 'Sede Norte', es_principal: true }],
    })

    expect(prompt).toContain('Ferretería Norte S.A.C.')
    expect(prompt).toContain('rol: vendedor')
    expect(prompt).toContain('Sede Norte (Principal)')
    expect(prompt).toContain('Fecha actual del sistema (Perú):')
    expect(prompt).toContain('SANDBOX')
    expect(prompt).toContain('NO transmite en vivo a OSE/SOL')
    expect(prompt).not.toContain('/admin/auditoria')
    expect(prompt).not.toContain('/admin/usuarios')
    expect(prompt).not.toContain('/admin/compras')
    expect(prompt).not.toContain('/admin/configuracion')
    expect(prompt).not.toContain('lucia@ejemplo.pe')
  })
})
