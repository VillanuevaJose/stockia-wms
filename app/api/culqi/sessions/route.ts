import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRoleProfile } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCulqiQrSessionPublic, validatePosCheckoutInput } from '@/lib/culqi/server'

const createSessionSchema = z.object({
  almacen_id: z.string().uuid().optional(),
  cliente_id: z.string().uuid().optional().nullable(),
  serie: z.enum(['B001', 'F001']).optional().default('B001'),
  items: z
    .array(
      z.object({
        producto_id: z.string().uuid(),
        cantidad: z.number().positive(),
      })
    )
    .min(1),
})

export async function POST(req: NextRequest) {
  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return NextResponse.json({ error: 'Sesión no autorizada para generar cobro QR.' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 })
  }

  const parsed = createSessionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Datos inválidos para generar el QR.' },
      { status: 400 }
    )
  }

  const supabase = await createClient()
  const validation = await validatePosCheckoutInput({
    supabase,
    negocioId: auth.profile.negocio_id,
    profileAlmacenId: auth.profile.almacen_id,
    requestedAlmacenId: parsed.data.almacen_id,
    clienteId: parsed.data.cliente_id,
    serie: parsed.data.serie,
    items: parsed.data.items,
  })

  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: validation.status })
  }

  const { data: negocio } = await supabase
    .from('negocio')
    .select('nombre')
    .eq('id', auth.profile.negocio_id)
    .maybeSingle()

  const adminClient = createAdminClient()
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString()

  const { data: inserted, error: insertErr } = await adminClient
    .from('culqi_checkout_session')
    .insert({
      negocio_id: auth.profile.negocio_id,
      almacen_id: validation.almacenId,
      usuario_id: auth.profile.id,
      cliente_id: parsed.data.cliente_id || null,
      serie: parsed.data.serie,
      items: validation.resolvedItems,
      total_soles: validation.totalSoles,
      empresa_nombre: negocio?.nombre || 'Comercio Stockia',
      estado: 'PENDIENTE',
      expires_at: expiresAt,
    })
    .select('id, total_soles, expires_at')
    .single()

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'No se pudo generar la sesión de cobro QR.' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    sessionId: inserted.id,
    totalSoles: Number(inserted.total_soles),
    payPath: `/pagar/${inserted.id}`,
    expiresAt: inserted.expires_at,
  })
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Enlace de cobro inválido.' }, { status: 400 })
  }

  const session = await getCulqiQrSessionPublic(id)
  if (!session) {
    return NextResponse.json({ error: 'Sesión de cobro no encontrada.' }, { status: 404 })
  }

  return NextResponse.json(session)
}

export async function DELETE(req: NextRequest) {
  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  }

  const id = req.nextUrl.searchParams.get('id') || ''
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'ID inválido.' }, { status: 400 })
  }

  const adminClient = createAdminClient()
  await adminClient
    .from('culqi_checkout_session')
    .update({ estado: 'CANCELADA' })
    .eq('id', id)
    .eq('negocio_id', auth.profile.negocio_id)
    .eq('estado', 'PENDIENTE')

  return NextResponse.json({ ok: true })
}
