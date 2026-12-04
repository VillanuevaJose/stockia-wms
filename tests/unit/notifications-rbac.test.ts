import { describe, it, expect } from 'vitest'
import { buildRoleNotifications, type RoleNotificationInputs } from '@/lib/queries/notificaciones'

const SAMPLE_DATA: Omit<RoleNotificationInputs, 'rol'> = {
  anomalias: [
    {
      id: 'anom-1',
      tipo: 'ANULACION_ALTA',
      severidad: 'ALTA',
      titulo: 'Anulaciones elevadas',
      detalle: '2 ventas anuladas por S/ 933.00',
      accion_href: '/admin/auditoria',
      accion_label: 'Ver auditoría',
    },
  ],
  traslados: [
    {
      id: 'tr-1',
      estado: 'PENDIENTE',
      prioridad: 'URGENTE',
      cantidad: 15,
      origenNombre: 'Sede Central',
      destinoNombre: 'Sede Norte',
      productoNombre: 'Cemento Sol',
    },
  ],
  stockBajoCount: 3,
  stockAgotadoCount: 1,
  lotesFefo: [
    { estado_caducidad: 'VENCIDO', stock_lote: 4 },
    { estado_caducidad: 'POR_VENCER', stock_lote: 2 },
  ],
  anulaciones24hCount: 2,
  qrPendientes: [{ id: 'qr-1', totalSoles: 120, serie: 'B001' }],
}

describe('Notificaciones operativas aisladas por rol (RBAC)', () => {
  it('administrador recibe alertas globales y sus rutas reales', () => {
    const res = buildRoleNotifications({ ...SAMPLE_DATA, rol: 'admin' })
    const tipos = res.map((n) => n.tipo)
    expect(tipos).toContain('AUDITORIA')
    expect(tipos).toContain('TRASLADO')
    expect(tipos).toContain('LOTE_FEFO')
    expect(tipos).toContain('STOCK_BAJO')
    expect(tipos).toContain('QR_CULQI')
    expect(tipos).toContain('VENTA_ANULADA')
  })

  it('almacenero nunca recibe auditoría, montos de anulaciones ni cobros POS QR', () => {
    const res = buildRoleNotifications({ ...SAMPLE_DATA, rol: 'almacenero' })
    const tipos = res.map((n) => n.tipo)
    const hrefs = res.map((n) => n.href)

    expect(tipos).toContain('TRASLADO')
    expect(tipos).toContain('LOTE_FEFO')
    expect(tipos).toContain('STOCK_BAJO')
    expect(tipos).not.toContain('AUDITORIA')
    expect(tipos).not.toContain('VENTA_ANULADA')
    expect(tipos).not.toContain('QR_CULQI')
    expect(hrefs).not.toContain('/admin/auditoria')
    expect(hrefs).not.toContain('/admin/ventas')
    expect(hrefs).not.toContain('/vendedor')
  })

  it('vendedor nunca recibe traslados, lotes FEFO, compras ni auditoría', () => {
    const res = buildRoleNotifications({ ...SAMPLE_DATA, rol: 'vendedor' })
    const tipos = res.map((n) => n.tipo)
    const stockItem = res.find((n) => n.tipo === 'STOCK_BAJO')

    expect(tipos).toContain('STOCK_BAJO')
    expect(tipos).toContain('VENTA_ANULADA')
    expect(tipos).toContain('QR_CULQI')
    expect(tipos).not.toContain('AUDITORIA')
    expect(tipos).not.toContain('TRASLADO')
    expect(tipos).not.toContain('LOTE_FEFO')
    expect(stockItem?.href).toBe('/admin/productos')
  })
})
