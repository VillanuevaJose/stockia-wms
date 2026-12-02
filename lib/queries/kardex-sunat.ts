import { createClient } from '../supabase/server'
import { withFastCache } from '../cache/fast-cache'
import { getActiveUserProfile } from '../auth'

export interface KardexSunatFila {
  id: string
  fecha: string
  tipo_comprobante: string
  tipo_comprobante_desc: string
  serie_comprobante: string
  numero_comprobante: string
  tipo_operacion: string
  tipo_operacion_desc: string
  entrada_cantidad: number
  entrada_costo_unitario: number
  entrada_costo_total: number
  salida_cantidad: number
  salida_costo_unitario: number
  salida_costo_total: number
  saldo_cantidad: number
  saldo_costo_unitario: number
  saldo_costo_total: number
}

export interface KardexSunatData {
  empresa: {
    ruc: string
    razon_social: string
  }
  producto: {
    id: string
    sku: string
    nombre: string
    costo_referencial: number
    unidad_medida: string
    tipo_existencia: string
  }
  almacen_nombre: string
  periodo: string
  filas: KardexSunatFila[]
  totales: {
    total_entradas_cant: number
    total_entradas_valor: number
    total_salidas_cant: number
    total_salidas_valor: number
    saldo_final_cant: number
    saldo_final_valor: number
    costo_promedio_actual: number
  }
}

export async function getKardexSunat131(options?: {
  productoId?: string
  almacenId?: string
  periodo?: string
}): Promise<KardexSunatData | null> {
  const profile = await getActiveUserProfile()
  const supabase = await createClient()

  let productoId = options?.productoId
  if (!productoId) {
    let firstQuery = supabase
      .from('productos')
      .select('id')
      .eq('activo', true)
      .order('nombre')
      .limit(1)

    if (profile?.negocio_id) {
      firstQuery = firstQuery.eq('negocio_id', profile.negocio_id)
    }

    const { data: primerProd } = await firstQuery.maybeSingle()
    productoId = primerProd?.id
  }

  if (!productoId) return null

  const periodoActual = options?.periodo || String(new Date().getFullYear())
  const cacheKey = `kardex-sunat-${productoId}-${options?.almacenId || 'all'}-${periodoActual}`

  return withFastCache(
    cacheKey,
    15,
    async () => {
      const [{ data: producto }, { data: negocio }] = await Promise.all([
        supabase
          .from('productos')
          .select('id, negocio_id, sku, nombre, costo, precio_soles, unidad_medida:unidad_medida_id(codigo, nombre)')
          .eq('id', productoId)
          .maybeSingle(),
        profile?.negocio_id
          ? supabase.from('negocio').select('nombre, ruc').eq('id', profile.negocio_id).maybeSingle()
          : supabase.from('negocio').select('nombre, ruc').limit(1).maybeSingle(),
      ])

      if (!producto) return null

      const uniRel = Array.isArray(producto.unidad_medida)
        ? producto.unidad_medida[0]
        : producto.unidad_medida

      const empresaData = {
        ruc: negocio?.ruc || '00000000000',
        razon_social: negocio?.nombre ? negocio.nombre.toUpperCase() : 'EMPRESA REGISTRADA',
      }

      let almacenNombre = 'Consolidado Todas las Sedes'
      if (options?.almacenId && options.almacenId !== 'TODOS') {
        const { data: alm } = await supabase
          .from('almacen')
          .select('nombre')
          .eq('id', options.almacenId)
          .maybeSingle()
        if (alm?.nombre) almacenNombre = alm.nombre
      }

      const { data: detalles } = await supabase
        .from('detalle_movimiento')
        .select(`
          id,
          cantidad,
          costo_unitario,
          created_at,
          movimiento:movimiento_id (
            id,
            tipo,
            motivo,
            referencia_tipo,
            referencia_id,
            fecha,
            almacen_origen_id,
            almacen_destino_id
          )
        `)
        .eq('producto_id', productoId)

      interface RawDetalle {
        id: string
        cantidad: number
        costo_unitario: number
        created_at: string
        movimiento: {
          id: string
          tipo: string
          motivo: string
          referencia_tipo: string | null
          referencia_id: string | null
          fecha: string
          almacen_origen_id: string | null
          almacen_destino_id: string | null
        } | null
      }

      const rawItems = ((detalles || []) as unknown as RawDetalle[]).filter((d) => Boolean(d.movimiento))

      // Orden cronológico real por fecha del movimiento
      rawItems.sort((a, b) => {
        const fa = new Date(a.movimiento?.fecha || a.created_at).getTime()
        const fb = new Date(b.movimiento?.fecha || b.created_at).getTime()
        if (fa !== fb) return fa - fb
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      })

      // Mapear comprobantes reales de compras referenciadas
      const compraIds = Array.from(
        new Set(
          rawItems
            .filter((d) => d.movimiento?.referencia_tipo === 'COMPRA' && d.movimiento.referencia_id)
            .map((d) => d.movimiento!.referencia_id!)
        )
      )

      const comprasMap = new Map<string, string>()
      if (compraIds.length > 0) {
        const { data: comprasRows } = await supabase
          .from('compra')
          .select('id, numero_comprobante')
          .in('id', compraIds)
        for (const c of comprasRows || []) {
          comprasMap.set(c.id, c.numero_comprobante)
        }
      }

      let saldoCant = 0
      let saldoValor = 0
      let cpp = Number(producto.costo) > 0 ? Number(producto.costo) : 0

      let totalEntCant = 0
      let totalEntValor = 0
      let totalSalCant = 0
      let totalSalValor = 0

      const filas: KardexSunatFila[] = []
      const filterPeriodo = options?.periodo?.trim() || ''

      for (const d of rawItems) {
        const mov = d.movimiento!

        if (options?.almacenId && options.almacenId !== 'TODOS') {
          const matchesAlmacen =
            mov.almacen_origen_id === options.almacenId ||
            mov.almacen_destino_id === options.almacenId
          if (!matchesAlmacen) continue
        }

        const cant = Math.abs(Number(d.cantidad) || 0)
        if (cant === 0) continue

        let isTransferEntrada = false
        if (mov.tipo === 'TRANSFERENCIA') {
          if (options?.almacenId && options.almacenId !== 'TODOS') {
            if (mov.almacen_destino_id === options.almacenId) {
              isTransferEntrada = true
            } else if (mov.almacen_origen_id !== options.almacenId) {
              continue
            }
          } else {
            // En vista consolidada de toda la empresa, un traslado interno no altera existencias globales
            continue
          }
        }

        // AJUSTE positivo únicamente cuando hay almacén destino (sobrante); cuando solo hay origen es merma/pérdida (SALIDA)
        const isAjusteEntrada =
          mov.tipo === 'AJUSTE' &&
          (Boolean(mov.almacen_destino_id) ||
            (!mov.almacen_origen_id && mov.motivo.toLowerCase().includes('sobrante')))

        const isEntrada = mov.tipo === 'ENTRADA' || isTransferEntrada || isAjusteEntrada

        let tipoComp = '00'
        let tipoCompDesc = 'Doc. Interno'
        let serieComp = 'OP'
        let numComp = mov.id.slice(0, 8).toUpperCase()
        let tipoOp = '99'
        let tipoOpDesc = 'Otros'

        if (mov.referencia_tipo === 'INVENTARIO_INICIAL') {
          tipoComp = '00'
          tipoCompDesc = 'Inventario Inicial'
          serieComp = '-'
          numComp = '-'
          tipoOp = '16'
          tipoOpDesc = 'Saldo Inicial'
        } else if (mov.referencia_tipo === 'VENTA') {
          tipoOp = '01'
          tipoOpDesc = 'Venta Nacional'
          const match = mov.motivo.match(/([BF]\d{3})-(\d+)/)
          if (match) {
            serieComp = match[1]
            numComp = match[2]
            tipoComp = serieComp.startsWith('F') ? '01' : '03'
            tipoCompDesc = serieComp.startsWith('F') ? 'Factura' : 'Boleta de Venta'
          } else {
            tipoComp = '03'
            tipoCompDesc = 'Boleta de Venta'
          }
        } else if (mov.referencia_tipo === 'DEVOLUCION') {
          tipoOp = '05'
          tipoOpDesc = 'Devolución Recibida'
          tipoComp = '07'
          tipoCompDesc = 'Nota de Crédito'
          const match = mov.motivo.match(/([BF]C\d{2})-(\d+)/)
          if (match) {
            serieComp = match[1]
            numComp = match[2]
          } else {
            serieComp = 'BC01'
          }
        } else if (mov.referencia_tipo === 'COMPRA') {
          tipoComp = '01'
          tipoCompDesc = 'Factura'
          tipoOp = '02'
          tipoOpDesc = 'Compra Nacional'
          const realComp = mov.referencia_id ? comprasMap.get(mov.referencia_id) : undefined
          if (realComp && realComp.includes('-')) {
            const [s, n] = realComp.split('-')
            serieComp = s || 'F001'
            numComp = n || mov.id.slice(0, 8).toUpperCase()
          } else if (realComp) {
            serieComp = 'F001'
            numComp = realComp
          } else {
            serieComp = 'F001'
          }
        } else if (
          mov.referencia_tipo === 'CONTEO_FISICO' ||
          mov.referencia_tipo === 'CONTEO_CIEGO' ||
          mov.tipo === 'AJUSTE'
        ) {
          tipoComp = '00'
          tipoCompDesc = 'Acta de Conteo'
          serieComp = 'AUD'
          tipoOp = '11'
          tipoOpDesc = isAjusteEntrada ? 'Ajuste Sobrante' : 'Ajuste / Merma'
        } else if (mov.tipo === 'TRANSFERENCIA' || mov.referencia_tipo === 'SOLICITUD_TRASLADO') {
          tipoComp = '09'
          tipoCompDesc = 'Guía de Remisión'
          serieComp = 'T001'
          tipoOp = '04'
          tipoOpDesc = 'Traslado Entre Sedes'
        }

        let entCant = 0
        let entCu = 0
        let entTotal = 0
        let salCant = 0
        let salCu = 0
        let salTotal = 0

        if (isEntrada) {
          entCant = cant
          entCu = Number(d.costo_unitario) > 0 ? Number(d.costo_unitario) : cpp > 0 ? cpp : Number(producto.costo) || 0
          entTotal = Math.round(entCant * entCu * 100) / 100

          saldoCant += entCant
          saldoValor += entTotal
          cpp = saldoCant > 0 ? saldoValor / saldoCant : cpp
        } else {
          salCant = cant
          salCu = cpp > 0 ? cpp : Number(producto.costo) || 0
          salTotal = Math.round(salCant * salCu * 100) / 100

          saldoCant = Math.max(0, saldoCant - salCant)
          saldoValor = Math.max(0, saldoValor - salTotal)
          if (saldoCant <= 0) {
            saldoCant = 0
            saldoValor = 0
          }
        }

        const fechaMov = mov.fecha || d.created_at
        const fechaLimaKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(fechaMov))
        const dentroDePeriodo = !filterPeriodo || fechaLimaKey.startsWith(filterPeriodo)

        if (!dentroDePeriodo) continue

        if (isEntrada) {
          totalEntCant += entCant
          totalEntValor += entTotal
        } else {
          totalSalCant += salCant
          totalSalValor += salTotal
        }

        filas.push({
          id: d.id,
          fecha: fechaMov,
          tipo_comprobante: tipoComp,
          tipo_comprobante_desc: tipoCompDesc,
          serie_comprobante: serieComp,
          numero_comprobante: numComp,
          tipo_operacion: tipoOp,
          tipo_operacion_desc: tipoOpDesc,
          entrada_cantidad: entCant,
          entrada_costo_unitario: entCu,
          entrada_costo_total: entTotal,
          salida_cantidad: salCant,
          salida_costo_unitario: salCu,
          salida_costo_total: salTotal,
          saldo_cantidad: saldoCant,
          saldo_costo_unitario: cpp,
          saldo_costo_total: saldoValor,
        })
      }

      return {
        empresa: empresaData,
        producto: {
          id: producto.id,
          sku: producto.sku || 'S/N',
          nombre: producto.nombre,
          costo_referencial: Number(producto.costo) || 0,
          unidad_medida: uniRel ? `${uniRel.codigo} (${uniRel.nombre})` : 'NIU (Unidad)',
          tipo_existencia: '01 (Mercaderías)',
        },
        almacen_nombre: almacenNombre,
        periodo: periodoActual,
        filas,
        totales: {
          total_entradas_cant: totalEntCant,
          total_entradas_valor: Math.round(totalEntValor * 100) / 100,
          total_salidas_cant: totalSalCant,
          total_salidas_valor: Math.round(totalSalValor * 100) / 100,
          saldo_final_cant: saldoCant,
          saldo_final_valor: Math.round(saldoValor * 100) / 100,
          costo_promedio_actual: Math.round(cpp * 100) / 100,
        },
      }
    },
    profile?.negocio_id
  )
}
