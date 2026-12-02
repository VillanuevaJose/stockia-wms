'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { invalidateFastCache } from '../cache/fast-cache'
import { requireRoleProfile } from '../auth'

const itemCompraSchema = z.object({
  producto_id: z.string().uuid('ID de producto inválido'),
  cantidad: z.number().positive('La cantidad debe ser mayor a 0'),
  costo_unitario: z.number().min(0, 'El costo unitario no puede ser negativo'),
})

const registrarCompraSchema = z.object({
  proveedor_id: z.string().uuid().optional().nullable(),
  nuevo_proveedor_nombre: z.string().trim().optional(),
  nuevo_proveedor_ruc: z.string().trim().optional(),
  almacen_destino_id: z.string().uuid().optional(),
  numero_comprobante: z.string().trim().min(1, 'El número de comprobante es requerido'),
  notas: z.string().trim().optional(),
  detalles: z.array(itemCompraSchema).min(1, 'Agrega al menos un producto a la compra'),
})

export type CompraResult = {
  success: boolean
  error?: string
  compra_id?: string
}

function invalidarComprasYCaches(negocioId: string) {
  invalidateFastCache('compras-list', negocioId)
  invalidateFastCache('inventario-fisico', negocioId)
  invalidateFastCache('reabastecimiento-rop', negocioId)
  invalidateFastCache('kardex-sunat', negocioId)
  invalidateFastCache('dashboard-data', negocioId)
  invalidateFastCache('movimientos', negocioId)
  invalidateFastCache('anomalias-operativas', negocioId)

  revalidatePath('/admin/compras')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/admin/productos')
  revalidatePath('/admin')
}

export async function registrarCompraAction(
  data: z.infer<typeof registrarCompraSchema>
): Promise<CompraResult> {
  const validated = registrarCompraSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || 'Datos de compra inválidos.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Solo administradores o almaceneros pueden registrar compras.' }
  }

  const supabase = await createClient()
  const { profile } = auth
  const negocio_id = profile.negocio_id

  // 1. Resolver y validar proveedor perteneciente a la empresa
  let proveedor_id = validated.data.proveedor_id || null

  if (!proveedor_id && validated.data.nuevo_proveedor_nombre) {
    const rucClean = (validated.data.nuevo_proveedor_ruc || '').replace(/\D/g, '')
    if (rucClean && rucClean.length !== 11) {
      return { success: false, error: 'El RUC del proveedor debe tener 11 dígitos numéricos.' }
    }

    const { data: newProv, error: provErr } = await supabase
      .from('proveedor')
      .insert({
        negocio_id,
        razon_social: validated.data.nuevo_proveedor_nombre,
        ruc: rucClean || null,
        activo: true,
      })
      .select('id')
      .single()

    if (provErr || !newProv) {
      return { success: false, error: 'Error al registrar el nuevo proveedor: ' + (provErr?.message || '') }
    }
    proveedor_id = newProv.id
  } else if (proveedor_id) {
    const { data: provOk } = await supabase
      .from('proveedor')
      .select('id')
      .eq('id', proveedor_id)
      .eq('negocio_id', negocio_id)
      .maybeSingle()
    if (!provOk) {
      return { success: false, error: 'El proveedor seleccionado no pertenece a tu empresa.' }
    }
  }

  if (!proveedor_id) {
    const { data: provGen } = await supabase
      .from('proveedor')
      .select('id')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .limit(1)
      .maybeSingle()

    if (provGen) {
      proveedor_id = provGen.id
    } else {
      const { data: createdGen, error: genErr } = await supabase
        .from('proveedor')
        .insert({
          negocio_id,
          razon_social: 'Proveedor General',
          activo: true,
        })
        .select('id')
        .single()
      if (genErr || !createdGen) {
        return { success: false, error: 'No se pudo asignar un proveedor para la compra.' }
      }
      proveedor_id = createdGen.id
    }
  }

  // 2. Resolver y validar almacén destino de la empresa
  let almacen_destino_id = validated.data.almacen_destino_id || profile.almacen_id || ''
  if (almacen_destino_id) {
    const { data: almOk } = await supabase
      .from('almacen')
      .select('id')
      .eq('id', almacen_destino_id)
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .maybeSingle()
    if (!almOk) {
      return { success: false, error: 'El almacén seleccionado no pertenece a tu empresa o está inactivo.' }
    }
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()

    almacen_destino_id = alm?.id || ''
  }

  if (!almacen_destino_id) {
    return { success: false, error: 'No se encontró un almacén de destino activo.' }
  }

  // 3. Ejecutar función transaccional atómica registrar_compra en PostgreSQL
  const { data: compraId, error: rpcErr } = await supabase.rpc('registrar_compra', {
    p_negocio_id: negocio_id,
    p_usuario_id: profile.id,
    p_proveedor_id: proveedor_id,
    p_almacen_destino_id: almacen_destino_id,
    p_numero_comprobante: validated.data.numero_comprobante,
    p_detalles: validated.data.detalles,
    p_notas: validated.data.notas || undefined,
  })

  if (rpcErr || !compraId) {
    return {
      success: false,
      error: rpcErr?.message || 'No se pudo completar el registro transaccional de la compra.',
    }
  }

  invalidarComprasYCaches(negocio_id)
  return { success: true, compra_id: compraId }
}

const compraRapidaRopSchema = z.object({
  producto_id: z.string().uuid('ID de producto inválido'),
  cantidad: z.number().positive('La cantidad debe ser mayor a 0'),
  costo_unitario: z.number().min(0, 'El costo unitario no puede ser negativo'),
  proveedor_id: z.string().uuid().optional().nullable(),
  almacen_id: z.string().uuid().optional(),
})

export async function generarCompraRapidaRopAction(params: {
  producto_id: string
  cantidad: number
  costo_unitario: number
  proveedor_id?: string | null
  almacen_id?: string
}): Promise<CompraResult> {
  const validated = compraRapidaRopSchema.safeParse(params)
  if (!validated.success) {
    return {
      success: false,
      error: validated.error.issues[0]?.message || 'Parámetros de reabastecimiento inválidos.',
    }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Solo administradores o almaceneros pueden emitir órdenes ROP.' }
  }

  const supabase = await createClient()
  const { profile } = auth
  const negocio_id = profile.negocio_id

  // 1. Resolver proveedor real del negocio
  let provId = validated.data.proveedor_id || null
  if (provId) {
    const { data: provOk } = await supabase
      .from('proveedor')
      .select('id')
      .eq('id', provId)
      .eq('negocio_id', negocio_id)
      .maybeSingle()
    if (!provOk) provId = null
  }

  if (!provId) {
    const { data: prov } = await supabase
      .from('proveedor')
      .select('id')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .limit(1)
      .maybeSingle()

    if (prov) {
      provId = prov.id
    } else {
      const { data: np } = await supabase
        .from('proveedor')
        .insert({
          negocio_id,
          razon_social: 'Proveedor General',
          activo: true,
        })
        .select('id')
        .single()
      provId = np?.id || null
    }
  }

  // 2. Resolver almacén del negocio
  let almId = validated.data.almacen_id || profile.almacen_id || ''
  if (almId) {
    const { data: almOk } = await supabase
      .from('almacen')
      .select('id')
      .eq('id', almId)
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .maybeSingle()
    if (!almOk) {
      return { success: false, error: 'El almacén seleccionado no pertenece a tu empresa.' }
    }
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    almId = alm?.id || ''
  }

  if (!almId || !provId) {
    return { success: false, error: 'No se pudo determinar el almacén o proveedor de destino.' }
  }

  const numeroComprobante = `OC-ROP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`

  const { data: compraId, error: rpcErr } = await supabase.rpc('registrar_compra', {
    p_negocio_id: negocio_id,
    p_usuario_id: profile.id,
    p_proveedor_id: provId,
    p_almacen_destino_id: almId,
    p_numero_comprobante: numeroComprobante,
    p_detalles: [
      {
        producto_id: validated.data.producto_id,
        cantidad: validated.data.cantidad,
        costo_unitario: validated.data.costo_unitario,
      },
    ],
    p_notas: 'Orden de reabastecimiento predictivo generada en 1 clic (Runway / ROP).',
  })

  if (rpcErr || !compraId) {
    return {
      success: false,
      error: rpcErr?.message || 'Error al registrar la orden de compra ROP.',
    }
  }

  invalidarComprasYCaches(negocio_id)
  return { success: true, compra_id: compraId }
}
