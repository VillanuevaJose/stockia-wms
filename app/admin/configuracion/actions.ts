'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '../../../lib/supabase/admin'
import { requireRoleProfile } from '../../../lib/auth'

const configuracionSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres')
    .max(100, 'El nombre no puede exceder 100 caracteres'),
  ruc: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^[0-9]{11}$/.test(val),
      'El RUC debe tener exactamente 11 dígitos numéricos'
    ),
  direccion: z.string().trim().max(200).optional(),
  telefono: z
    .string()
    .trim()
    .refine(
      (val) => !val || /^[0-9]{7,15}$/.test(val.replace(/\s+/g, '')),
      'El teléfono debe contener solo números (entre 7 y 15 dígitos)'
    )
    .optional(),
  logo_url: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^https?:\/\//i.test(val),
      'La URL del logo debe comenzar con http:// o https://'
    ),
  politica_reembolso_dias: z.coerce
    .number()
    .int('Ingresa un número entero de días')
    .min(0, 'El plazo no puede ser negativo')
    .max(90, 'El plazo máximo comercial configurable es 90 días'),
  exigir_empaque_sellado: z.boolean().default(true),
  permitir_devolucion_parcial: z.boolean().default(true),
  politica_reembolso_texto: z
    .string()
    .trim()
    .max(1000, 'El texto de política no debe exceder 1000 caracteres')
    .optional(),
})

export type ConfiguracionState = {
  success?: boolean
  error?: string
  fieldErrors?: Record<string, string>
}

export async function actualizarConfiguracionAction(
  prevState: ConfiguracionState | null,
  formData: FormData
): Promise<ConfiguracionState> {
  const rawData = {
    nombre: formData.get('nombre'),
    ruc: formData.get('ruc') ? String(formData.get('ruc')).trim() : undefined,
    direccion: formData.get('direccion') ? String(formData.get('direccion')).trim() : undefined,
    telefono: formData.get('telefono') ? String(formData.get('telefono')).trim() : undefined,
    logo_url: formData.get('logo_url') ? String(formData.get('logo_url')).trim() : undefined,
    politica_reembolso_dias: formData.get('politica_reembolso_dias') ?? 7,
    exigir_empaque_sellado: formData.get('exigir_empaque_sellado') === 'on',
    permitir_devolucion_parcial: formData.get('permitir_devolucion_parcial') === 'on',
    politica_reembolso_texto: formData.get('politica_reembolso_texto')
      ? String(formData.get('politica_reembolso_texto')).trim()
      : undefined,
  }

  const validated = configuracionSchema.safeParse(rawData)
  if (!validated.success) {
    const fieldErrors: Record<string, string> = {}
    validated.error.issues.forEach((issue) => {
      if (issue.path[0]) {
        fieldErrors[issue.path[0].toString()] = issue.message
      }
    })
    return { success: false, error: 'Corrige los errores del formulario.', fieldErrors }
  }

  const auth = await requireRoleProfile(['admin'])
  if (!auth.ok) {
    return { success: false, error: 'Solo un Administrador puede modificar la configuración del negocio.' }
  }

  const adminClient = createAdminClient()
  const { error } = await adminClient
    .from('negocio')
    .update({
      nombre: validated.data.nombre,
      ruc: validated.data.ruc || null,
      direccion: validated.data.direccion || null,
      telefono: validated.data.telefono || null,
      logo_url: validated.data.logo_url || null,
      politica_reembolso_dias: validated.data.politica_reembolso_dias,
      exigir_empaque_sellado: validated.data.exigir_empaque_sellado,
      permitir_devolucion_parcial: validated.data.permitir_devolucion_parcial,
      politica_reembolso_texto: validated.data.politica_reembolso_texto || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', auth.profile.negocio_id)

  if (error) {
    return { success: false, error: error.message }
  }

  revalidatePath('/admin/configuracion')
  revalidatePath('/admin/ventas')
  revalidatePath('/admin')
  revalidatePath('/vendedor')
  return { success: true }
}
