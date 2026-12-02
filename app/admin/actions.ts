'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '../../lib/supabase/server'
import { invalidateFastCache } from '../../lib/cache/fast-cache'
import { requireRoleProfile } from '../../lib/auth'
import { z } from 'zod'

const productoSchema = z
  .object({
    id: z.string().optional(),
    nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres'),
    sku: z.string().trim().min(1, 'El código SKU es obligatorio'),
    codigo_barras: z.string().trim().optional().nullable(),
    descripcion: z.string().trim().optional().nullable(),
    categoria_id: z.string().optional().nullable(),
    unidad_medida_id: z.string().optional().nullable(),
    costo: z.coerce.number().min(0, 'El costo no puede ser negativo'),
    precio_venta: z.coerce.number().min(0.01, 'El precio de venta debe ser mayor a 0'),
    stock_minimo: z.coerce.number().min(0, 'El stock mínimo no puede ser negativo'),
    almacen_id: z.string().optional().nullable(),
    stock_inicial: z.coerce.number().min(0, 'El stock inicial no puede ser negativo').default(0),
  })
  .refine((data) => data.costo <= data.precio_venta, {
    message: 'El costo no puede ser mayor al precio de venta',
    path: ['costo'],
  })

const importItemSchema = z
  .object({
    nombre: z.string().trim().min(2),
    precio_venta: z.number().positive(),
    stock_inicial: z.number().min(0),
    costo: z.number().min(0).default(0),
    codigo_barras: z.string().trim().optional(),
    sku: z.string().trim().optional(),
  })
  .refine((d) => d.costo <= d.precio_venta, {
    message: 'El costo supera el precio de venta',
  })

export type FormState = {
  success?: boolean
  error?: string
  fieldErrors?: Record<string, string>
  message?: string
}

function invalidarCatalogo(negocioId: string) {
  invalidateFastCache('inventario-fisico', negocioId)
  invalidateFastCache('dashboard-data', negocioId)
  invalidateFastCache('reabastecimiento-rop', negocioId)
  invalidateFastCache('kardex-sunat', negocioId)
  invalidateFastCache('movimientos', negocioId)
  invalidateFastCache('anomalias-operativas', negocioId)
  invalidateFastCache('categorias-list', negocioId)

  revalidatePath('/admin')
  revalidatePath('/admin/productos')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/movimientos')
  revalidatePath('/vendedor')
}

export async function agregarProducto(
  prevState: FormState | null,
  formData: FormData
): Promise<FormState> {
  const raw = {
    nombre: formData.get('nombre'),
    sku: formData.get('sku'),
    codigo_barras: formData.get('codigo_barras') || null,
    descripcion: formData.get('descripcion') || null,
    categoria_id: formData.get('categoria_id') || null,
    unidad_medida_id: formData.get('unidad_medida_id') || null,
    costo: formData.get('costo'),
    precio_venta: formData.get('precio_venta'),
    stock_minimo: formData.get('stock_minimo') || 0,
    almacen_id: formData.get('almacen_id') || null,
    stock_inicial: formData.get('stock_inicial') || 0,
  }

  const validated = productoSchema.safeParse(raw)
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) fieldErrors[issue.path[0].toString()] = issue.message
    })
    return { success: false, error: 'Revisa los campos requeridos.', fieldErrors }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Sin permisos para crear productos en el catálogo.' }
  }

  const supabase = await createClient()
  const negocioId = auth.profile.negocio_id

  let almacenId = validated.data.almacen_id || auth.profile.almacen_id
  if (almacenId) {
    const { data: almValid } = await supabase
      .from('almacen')
      .select('id')
      .eq('id', almacenId)
      .eq('negocio_id', negocioId)
      .maybeSingle()
    if (!almValid) return { success: false, error: 'El almacén destino no pertenece a tu empresa.' }
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocioId)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    almacenId = alm?.id || null
  }

  const stockInicial = validated.data.stock_inicial

  const { data: productoInactivo } = await supabase
    .from('productos')
    .select('id')
    .eq('negocio_id', negocioId)
    .eq('sku', validated.data.sku)
    .eq('activo', false)
    .limit(1)
    .maybeSingle()

  let productoId: string | undefined

  if (productoInactivo) {
    const { error: reactivarError } = await supabase
      .from('productos')
      .update({
        nombre: validated.data.nombre,
        codigo_barras: validated.data.codigo_barras,
        descripcion: validated.data.descripcion,
        categoria_id: validated.data.categoria_id || null,
        unidad_medida_id: validated.data.unidad_medida_id || null,
        costo: validated.data.costo,
        precio_venta: validated.data.precio_venta,
        precio_soles: validated.data.precio_venta,
        stock_minimo: validated.data.stock_minimo,
        activo: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', productoInactivo.id)
      .eq('negocio_id', negocioId)

    if (reactivarError) {
      return { success: false, error: 'Error al reactivar producto: ' + reactivarError.message }
    }
    productoId = productoInactivo.id
  } else {
    const { data: nuevoProducto, error: prodError } = await supabase
      .from('productos')
      .insert([
        {
          negocio_id: negocioId,
          nombre: validated.data.nombre,
          sku: validated.data.sku,
          codigo_barras: validated.data.codigo_barras,
          descripcion: validated.data.descripcion,
          categoria_id: validated.data.categoria_id || null,
          unidad_medida_id: validated.data.unidad_medida_id || null,
          costo: validated.data.costo,
          precio_venta: validated.data.precio_venta,
          precio_soles: validated.data.precio_venta,
          stock_minimo: validated.data.stock_minimo,
          stock: 0,
          activo: true,
        },
      ])
      .select('id')
      .single()

    if (prodError) {
      if (prodError.message.includes('uq_productos_negocio_sku')) {
        return { success: false, error: 'El código SKU ya está registrado en este negocio.' }
      }
      return { success: false, error: 'Error al registrar producto: ' + prodError.message }
    }
    productoId = nuevoProducto?.id
  }

  // Registrar stock inicial vía RPC atómico para cumplir con el trigger y alimentar Kardex 13.1
  if (almacenId && productoId && stockInicial > 0) {
    const { error: movErr } = await supabase.rpc('registrar_movimiento', {
      p_negocio_id: negocioId,
      p_usuario_id: auth.profile.id,
      p_tipo: 'ENTRADA',
      p_motivo: `Inventario inicial de catálogo (${validated.data.sku})`,
      p_almacen_origen_id: undefined,
      p_almacen_destino_id: almacenId,
      p_detalles: [
        {
          producto_id: productoId,
          cantidad: stockInicial,
          costo_unitario: validated.data.costo,
        },
      ],
      p_referencia_tipo: 'INVENTARIO_INICIAL',
      p_referencia_id: productoId,
    })

    if (movErr) {
      return {
        success: false,
        error: 'Producto creado, pero falló el ingreso inicial de inventario: ' + movErr.message,
      }
    }
  } else if (almacenId && productoId && !productoInactivo) {
    await supabase
      .from('inventario')
      .upsert(
        [{ almacen_id: almacenId, producto_id: productoId, stock_actual: 0 }],
        { onConflict: 'almacen_id,producto_id', ignoreDuplicates: true }
      )
  }

  invalidarCatalogo(negocioId)
  return { success: true, message: 'Producto registrado correctamente.' }
}

export async function editarProducto(
  prevState: FormState | null,
  formData: FormData
): Promise<FormState> {
  const id = formData.get('id') as string
  if (!id || !z.string().uuid().safeParse(id).success) {
    return { success: false, error: 'Identificador de producto inválido.' }
  }

  const raw = {
    id,
    nombre: formData.get('nombre'),
    sku: formData.get('sku'),
    codigo_barras: formData.get('codigo_barras') || null,
    descripcion: formData.get('descripcion') || null,
    categoria_id: formData.get('categoria_id') || null,
    unidad_medida_id: formData.get('unidad_medida_id') || null,
    costo: formData.get('costo'),
    precio_venta: formData.get('precio_venta'),
    stock_minimo: formData.get('stock_minimo') || 0,
  }

  const validated = productoSchema.safeParse(raw)
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) fieldErrors[issue.path[0].toString()] = issue.message
    })
    return { success: false, error: 'Revisa los campos.', fieldErrors }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Sin permisos para editar productos.' }
  }

  const supabase = await createClient()
  const { data: updated, error } = await supabase
    .from('productos')
    .update({
      nombre: validated.data.nombre,
      sku: validated.data.sku,
      codigo_barras: validated.data.codigo_barras,
      descripcion: validated.data.descripcion,
      categoria_id: validated.data.categoria_id || null,
      unidad_medida_id: validated.data.unidad_medida_id || null,
      costo: validated.data.costo,
      precio_venta: validated.data.precio_venta,
      precio_soles: validated.data.precio_venta,
      stock_minimo: validated.data.stock_minimo,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('negocio_id', auth.profile.negocio_id)
    .select('id')
    .maybeSingle()

  if (error) {
    if (error.message.includes('uq_productos_negocio_sku')) {
      return { success: false, error: 'Ese código SKU ya pertenece a otro producto.' }
    }
    return { success: false, error: 'No se pudo actualizar el producto: ' + error.message }
  }

  if (!updated) {
    return { success: false, error: 'Producto no encontrado dentro de tu empresa.' }
  }

  invalidarCatalogo(auth.profile.negocio_id)
  return { success: true, message: 'Producto actualizado exitosamente.' }
}

export async function desactivarProducto(
  formData: FormData
): Promise<{ success: boolean; error?: string }> {
  const id = formData.get('id') as string
  if (!id || !z.string().uuid().safeParse(id).success) {
    return { success: false, error: 'Identificador de producto inválido.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'No tienes permisos para desactivar productos.' }
  }

  const supabase = await createClient()
  const { data: prod } = await supabase
    .from('productos')
    .select('id, nombre, costo, inventario(almacen_id, stock_actual)')
    .eq('id', id)
    .eq('negocio_id', auth.profile.negocio_id)
    .maybeSingle()

  if (!prod) {
    return { success: false, error: 'Producto no encontrado en tu empresa.' }
  }

  // Dar de baja saldos remanentes vía AJUSTE en Kardex para mantener integridad sin destruir trazabilidad
  const invRows = Array.isArray(prod.inventario)
    ? (prod.inventario as Array<{ almacen_id: string; stock_actual: number }>)
    : []

  for (const inv of invRows) {
    const qty = Number(inv.stock_actual) || 0
    if (qty > 0 && inv.almacen_id) {
      const { error: movErr } = await supabase.rpc('registrar_movimiento', {
        p_negocio_id: auth.profile.negocio_id,
        p_usuario_id: auth.profile.id,
        p_tipo: 'AJUSTE',
        p_motivo: `Baja de producto del catálogo: ${prod.nombre}`,
        p_almacen_origen_id: inv.almacen_id,
        p_almacen_destino_id: undefined,
        p_detalles: [
          {
            producto_id: prod.id,
            cantidad: qty,
            costo_unitario: Number(prod.costo) || 0,
          },
        ],
        p_referencia_tipo: 'BAJA_CATALOGO',
        p_referencia_id: prod.id,
      })

      if (movErr) {
        return { success: false, error: 'No se pudo cerrar el stock en Kardex: ' + movErr.message }
      }
    }
  }

  const { error } = await supabase
    .from('productos')
    .update({ activo: false, stock: 0, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('negocio_id', auth.profile.negocio_id)

  if (error) {
    return { success: false, error: 'Error al desactivar producto: ' + error.message }
  }

  invalidarCatalogo(auth.profile.negocio_id)
  return { success: true }
}

export interface ProductoImportItem {
  nombre: string
  precio_venta: number
  stock_inicial: number
  costo?: number
  codigo_barras?: string
  sku?: string
}

export async function importarProductosMasivoAction(
  items: ProductoImportItem[],
  almacenId?: string
): Promise<{ success: boolean; agregados: number; errores?: number; error?: string }> {
  if (!items || items.length === 0) {
    return { success: false, agregados: 0, error: 'No hay filas válidas para importar.' }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, agregados: 0, error: 'Sin permisos para carga masiva de catálogo.' }
  }

  const supabase = await createClient()
  const negocioId = auth.profile.negocio_id

  let targetAlmacenId = almacenId || auth.profile.almacen_id
  if (targetAlmacenId) {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('id', targetAlmacenId)
      .eq('negocio_id', negocioId)
      .maybeSingle()
    if (!alm) return { success: false, agregados: 0, error: 'El almacén seleccionado no pertenece a tu empresa.' }
  } else {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocioId)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    targetAlmacenId = alm?.id || null
  }

  let agregados = 0
  let errores = 0
  const loteDetallesInicial: Array<{ producto_id: string; cantidad: number; costo_unitario: number }> = []
  const batchToken = crypto.randomUUID().slice(0, 6).toUpperCase()

  for (let i = 0; i < items.length; i++) {
    const valid = importItemSchema.safeParse({
      ...items[i],
      costo: items[i].costo ?? 0,
    })
    if (!valid.success) {
      errores++
      continue
    }

    const sku = valid.data.sku || `IMP-${batchToken}-${String(i + 1).padStart(3, '0')}`

    const { data: nuevo, error: errInsert } = await supabase
      .from('productos')
      .insert([
        {
          negocio_id: negocioId,
          nombre: valid.data.nombre,
          sku,
          codigo_barras: valid.data.codigo_barras || null,
          costo: valid.data.costo,
          precio_venta: valid.data.precio_venta,
          precio_soles: valid.data.precio_venta,
          stock: 0,
          stock_minimo: 3,
          activo: true,
        },
      ])
      .select('id')
      .single()

    if (errInsert || !nuevo?.id) {
      errores++
      continue
    }

    agregados++

    if (valid.data.stock_inicial > 0 && targetAlmacenId) {
      loteDetallesInicial.push({
        producto_id: nuevo.id,
        cantidad: valid.data.stock_inicial,
        costo_unitario: valid.data.costo,
      })
    } else if (targetAlmacenId) {
      await supabase
        .from('inventario')
        .upsert(
          [{ almacen_id: targetAlmacenId, producto_id: nuevo.id, stock_actual: 0 }],
          { onConflict: 'almacen_id,producto_id', ignoreDuplicates: true }
        )
    }
  }

  if (loteDetallesInicial.length > 0 && targetAlmacenId) {
    const { error: movErr } = await supabase.rpc('registrar_movimiento', {
      p_negocio_id: negocioId,
      p_usuario_id: auth.profile.id,
      p_tipo: 'ENTRADA',
      p_motivo: `Carga masiva de catálogo (${loteDetallesInicial.length} SKUs con stock inicial)`,
      p_almacen_origen_id: undefined,
      p_almacen_destino_id: targetAlmacenId,
      p_detalles: loteDetallesInicial,
      p_referencia_tipo: 'INVENTARIO_INICIAL',
      p_referencia_id: undefined,
    })

    if (movErr) {
      invalidarCatalogo(negocioId)
      return {
        success: false,
        agregados,
        errores,
        error: 'Se crearon los productos, pero falló el ingreso inicial en Kardex: ' + movErr.message,
      }
    }
  }

  invalidarCatalogo(negocioId)

  return {
    success: agregados > 0,
    agregados,
    errores,
    error:
      agregados === 0
        ? 'No se pudo guardar ninguna fila (revisa que los SKU no estén duplicados y costos <= precios).'
        : undefined,
  }
}
