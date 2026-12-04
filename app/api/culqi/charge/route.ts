import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRoleProfile } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  createCulqiCharge,
  REGISTRO_PLAN_CENTS,
  validatePosCheckoutInput,
} from '@/lib/culqi/server'

const tokenRegex = /^tkn_(test|live)_[A-Za-z0-9_]+$/

const posChargeSchema = z.object({
  kind: z.literal('pos'),
  tokenId: z.string().regex(tokenRegex, 'Token de Culqi inválido.'),
  email: z.string().email().optional(),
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

const qrSessionChargeSchema = z.object({
  kind: z.literal('qr-session'),
  sessionId: z.string().uuid('Sesión de cobro inválida.'),
  tokenId: z.string().regex(tokenRegex, 'Token de Culqi inválido.'),
  email: z.string().email().optional(),
})

const registroChargeSchema = z.object({
  kind: z.literal('registro'),
  tokenId: z.string().regex(tokenRegex, 'Token de Culqi inválido.'),
  email: z.string().email('Correo inválido para comprobante de Culqi.'),
  nombreNegocio: z.string().trim().min(2).max(100).optional(),
})

const chargeRequestSchema = z.discriminatedUnion('kind', [
  posChargeSchema,
  qrSessionChargeSchema,
  registroChargeSchema,
])

const publicBucket = new Map<string, { count: number; resetAt: number }>()

function checkPublicRateLimit(key: string, maxRequests = 15, windowMs = 60_000): boolean {
  const now = Date.now()
  const entry = publicBucket.get(key)
  if (!entry || now > entry.resetAt) {
    publicBucket.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (entry.count >= maxRequests) return false
  entry.count += 1
  return true
}

export async function POST(req: NextRequest) {
  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 })
  }

  const parsed = chargeRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Datos de pago inválidos.' },
      { status: 400 }
    )
  }

  if (parsed.data.kind === 'registro') {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    if (!checkPublicRateLimit(`reg:${ip}`, 10)) {
      return NextResponse.json(
        { error: 'Demasiados intentos de pago. Espera un minuto antes de reintentar.' },
        { status: 429 }
      )
    }

    const result = await createCulqiCharge({
      tokenId: parsed.data.tokenId,
      amountCents: REGISTRO_PLAN_CENTS,
      email: parsed.data.email,
      description: `Activación Stockia WMS - ${parsed.data.nombreNegocio || 'Nueva Empresa'}`,
      metadata: { origen: 'registro' },
    })

    if (!result.ok || !result.chargeId) {
      return NextResponse.json({ error: result.error || 'No se pudo procesar el cargo.' }, { status: 402 })
    }

    return NextResponse.json({
      chargeId: result.chargeId,
      amountCents: result.amount,
    })
  }

  if (parsed.data.kind === 'qr-session') {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    if (!checkPublicRateLimit(`qr:${ip}`, 15)) {
      return NextResponse.json(
        { error: 'Demasiados intentos de pago. Espera unos segundos.' },
        { status: 429 }
      )
    }

    const adminClient = createAdminClient()
    const { data: session } = await adminClient
      .from('culqi_checkout_session')
      .select('id, negocio_id, almacen_id, serie, total_soles, empresa_nombre, estado, expires_at')
      .eq('id', parsed.data.sessionId)
      .maybeSingle()

    if (!session) {
      return NextResponse.json({ error: 'Enlace de cobro no encontrado.' }, { status: 404 })
    }

    if (session.estado === 'PAGADA') {
      return NextResponse.json({ error: 'Este cobro ya fue pagado anteriormente.' }, { status: 409 })
    }

    if (session.estado !== 'PENDIENTE' || new Date(session.expires_at).getTime() <= Date.now()) {
      await adminClient
        .from('culqi_checkout_session')
        .update({ estado: 'EXPIRADA' })
        .eq('id', session.id)
        .eq('estado', 'PENDIENTE')
      return NextResponse.json({ error: 'Este enlace de pago ya expiró o fue cancelado.' }, { status: 410 })
    }

    const amountCents = Math.round(Number(session.total_soles) * 100)
    const chargeRes = await createCulqiCharge({
      tokenId: parsed.data.tokenId,
      amountCents,
      email: parsed.data.email || 'cliente.pos@stockia.pe',
      description: `${session.empresa_nombre} · ${session.serie}`,
      metadata: {
        origen: 'pos_qr',
        negocio_id: session.negocio_id,
        almacen_id: session.almacen_id,
        session_id: session.id,
      },
    })

    if (!chargeRes.ok || !chargeRes.chargeId) {
      return NextResponse.json(
        { error: chargeRes.error || 'Culqi no autorizó el pago.' },
        { status: 402 }
      )
    }

    const { data: updated, error: updErr } = await adminClient
      .from('culqi_checkout_session')
      .update({
        estado: 'PAGADA',
        culqi_charge_id: chargeRes.chargeId,
        paid_at: new Date().toISOString(),
      })
      .eq('id', session.id)
      .eq('estado', 'PENDIENTE')
      .select('id, culqi_charge_id')
      .maybeSingle()

    if (updErr || !updated) {
      return NextResponse.json({ error: 'El cobro ya había sido cerrado en otra solicitud.' }, { status: 409 })
    }

    return NextResponse.json({
      chargeId: chargeRes.chargeId,
      amountCents: chargeRes.amount,
    })
  }

  // Flujo POS directo autenticado
  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return NextResponse.json({ error: 'Sesión no autorizada para cobrar en POS.' }, { status: 401 })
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

  const amountCents = Math.round(validation.totalSoles * 100)
  const chargeRes = await createCulqiCharge({
    tokenId: parsed.data.tokenId,
    amountCents,
    email: parsed.data.email || auth.profile.email,
    description: `Venta POS Stockia (${parsed.data.serie})`,
    metadata: {
      origen: 'pos',
      negocio_id: auth.profile.negocio_id,
      almacen_id: validation.almacenId,
    },
  })

  if (!chargeRes.ok || !chargeRes.chargeId) {
    return NextResponse.json(
      { error: chargeRes.error || 'Culqi no autorizó el cobro.' },
      { status: 402 }
    )
  }

  return NextResponse.json({
    chargeId: chargeRes.chargeId,
    amountCents: chargeRes.amount,
  })
}
