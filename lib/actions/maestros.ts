'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { requireRoleProfile } from '../auth'
import { invalidateFastCache } from '../cache/fast-cache'

const categoriaSchema = z.object({
  nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(80),
  descripcion: z.string().trim().max(250).optional(),
})

export async function crearCategoriaAction(prevState: unknown, formData: FormData) {
  const nombre = formData.get('nombre')
  const descripcion = formData.get('descripcion')

  const validated = categoriaSchema.safeParse({ nombre, descripcion })
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      const path = issue.path[0]
      if (path) fieldErrors[String(path)] = issue.message
    })
    return { success: false, error: validated.error.issues[0]?.message, fieldErrors }
  }

  const auth = await requireRoleProfile(['admin', 'almacenero'])
  if (!auth.ok) {
    return { success: false, error: 'Acceso denegado.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.from('categoria').insert({
    negocio_id: auth.profile.negocio_id,
    nombre: validated.data.nombre,
    descripcion: validated.data.descripcion || null,
    activo: true,
  })

  if (error) {
    if (error.message.includes('uq_categoria_negocio_nombre')) {
      return { success: false, error: 'Ya existe una categoría con ese nombre en tu negocio.' }
    }
    return { success: false, error: error.message }
  }

  invalidateFastCache('categorias-list', auth.profile.negocio_id)
  invalidateFastCache('categorias-selector', auth.profile.negocio_id)
  invalidateFastCache('dashboard-data', auth.profile.negocio_id)

  revalidatePath('/admin/categorias')
  revalidatePath('/admin/productos')
  return { success: true }
}

const almacenSchema = z.object({
  nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(80),
  codigo: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^[A-Za-z0-9\-_]{2,10}$/.test(val), {
      message: 'El código debe tener entre 2 y 10 caracteres alfanuméricos',
    }),
  direccion: z.string().trim().max(200).optional(),
})

export async function crearAlmacenAction(prevState: unknown, formData: FormData) {
  const nombre = formData.get('nombre')
  const codigo = formData.get('codigo')
  const direccion = formData.get('direccion')

  const validated = almacenSchema.safeParse({ nombre, codigo, direccion })
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      const path = issue.path[0]
      if (path) fieldErrors[String(path)] = issue.message
    })
    return { success: false, error: validated.error.issues[0]?.message, fieldErrors }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Solo administradores pueden crear sedes y almacenes.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.from('almacen').insert({
    negocio_id: auth.profile.negocio_id,
    nombre: validated.data.nombre,
    codigo: validated.data.codigo ? validated.data.codigo.toUpperCase() : null,
    direccion: validated.data.direccion || null,
    es_principal: false,
    activo: true,
  })

  if (error) {
    if (error.message.includes('uq_almacen_negocio_nombre') || error.message.includes('duplicate')) {
      return { success: false, error: 'Ya existe una sede o almacén con ese nombre en tu empresa.' }
    }
    return { success: false, error: error.message }
  }

  invalidateFastCache('almacenes-list', auth.profile.negocio_id)
  invalidateFastCache('almacenes-selector', auth.profile.negocio_id)
  invalidateFastCache('reabastecimiento-rop', auth.profile.negocio_id)
  invalidateFastCache('dashboard-data', auth.profile.negocio_id)

  revalidatePath('/admin/almacenes')
  revalidatePath('/admin/inventario')
  revalidatePath('/admin/usuarios')
  return { success: true }
}
