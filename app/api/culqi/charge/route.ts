import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRoleProfile } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createCulqiCharge, REGISTRO_PLAN_CENTS } from '@/lib/culqi/server'

const posChargeSchema = z.object({
  kind: z.literal('pos'),
  tokenId: z.string().regex(/^tkn_(test|live)_[A-Za-z0-9]+$/, 'Token de Culqi inválido.'),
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

const registroChargeSchema = z.object({
  kind: z.literal('registro'),
  tokenId: z.string().regex(/^tkn_(test|live)_[A-Za-z0-9]+$/, 'Token de Culqi inválido.'),
  email: z.string().email('Correo inválido para comprobante de Culqi.'),
  nombreNegocio: z.string().trim().min(2).max(100).optional(),
})

const chargeRequestSchema = z.discriminatedUnion('kind', [posChargeSchema, registroChargeSchema])

// Limite básico en memoria para el endpoint público de activación en registro
const registroBucket = new Map<string, { count: number; resetAt: number }>()

function checkPublicRateLimit(key: string, maxRequests = 10, windowMs = 60_000): boolean {
  const now = Date.now()
  const entry = registroBucket.get(key)
  if (!entry || now > entry.resetAt) {
    registroBucket.set(key, { count: 1, resetAt: now + windowMs })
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
    if (!checkPublicRateLimit(ip)) {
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

  // Flujo POS: requiere sesión activa de administrador o vendedor y recalcula monto en servidor
  const auth = await requireRoleProfile(['admin', 'vendedor'])
  if (!auth.ok) {
    return NextResponse.json({ error: 'Sesión no autorizada para cobrar en POS.' }, { status: 401 })
  }

  const supabase = await createClient()
  const { profile } = auth
  const negocioId = profile.negocio_id

  let almacenId = parsed.data.almacen_id || profile.almacen_id || ''
  if (!almacenId) {
    const { data: alm } = await supabase
      .from('almacen')
      .select('id')
      .eq('negocio_id', negocioId)
      .eq('activo', true)
      .order('es_principal', { ascending: false })
      .limit(1)
      .maybeSingle()
    almacenId = alm?.id || ''
  }

  if (!almacenId) {
    return NextResponse.json({ error: 'No se encontró una sede activa para el cobro.' }, { status: 400 })
  }

  if (parsed.data.serie === 'F001') {
    if (!parsed.data.cliente_id) {
      return NextResponse.json({ error: 'Factura (F001) requiere cliente con RUC válido.' }, { status: 400 })
    }
    const { data: cli } = await supabase
      .from('cliente')
      .select('tipo_documento, numero_documento')
      .eq('id', parsed.data.cliente_id)
      .eq('negocio_id', negocioId)
      .maybeSingle()
    const docClean = (cli?.numero_documento || '').replace(/\D/g, '')
    if (!cli || cli.tipo_documento !== 'RUC' || docClean.length !== 11) {
      return NextResponse.json({ error: 'Factura (F001) requiere RUC válido de 11 dígitos.' }, { status: 400 })
    }
  }

  const qtyByProd = new Map<string, number>()
  for (const item of parsed.data.items) {
    qtyByProd.set(item.producto_id, (qtyByProd.get(item.producto_id) || 0) + item.cantidad)
  }

  const productIds = Array.from(qtyByProd.keys())
  const [{ data: productosDb }, { data: invRows }] = await Promise.all([
    supabase
      .from('productos')
      .select('id, precio_soles, nombre')
      .in('id', productIds)
      .eq('negocio_id', negocioId)
      .eq('activo', true),
    supabase
      .from('inventario')
      .select('producto_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', negocioId)
      .eq('almacen_id', almacenId)
      .in('producto_id', productIds),
  ])

  if (!productosDb || productosDb.length === 0) {
    return NextResponse.json({ error: 'No se encontraron productos válidos para cobrar.' }, { status: 400 })
  }

  const prodMap = new Map(productosDb.map((p) => [p.id, p]))
  const stockMap = new Map((invRows || []).map((r) => [r.producto_id, Number(r.stock_actual) || 0]))

  let totalSoles = 0
  for (const [prodId, cant] of qtyByProd.entries()) {
    const prod = prodMap.get(prodId)
    if (!prod) {
      return NextResponse.json({ error: 'Uno de los productos ya no está disponible.' }, { status: 400 })
    }
    const precio = Number(prod.precio_soles) || 0
    if (precio <= 0) {
      return NextResponse.json({ error: `El producto "${prod.nombre}" no tiene precio válido.` }, { status: 400 })
    }
    const stockSede = stockMap.get(prodId) ?? 0
    if (stockSede < cant) {
      return NextResponse.json(
        { error: `Stock insuficiente para "${prod.nombre}" en sede (disponible: ${stockSede}).` },
        { status: 400 }
      )
    }
    totalSoles += precio * cant
  }

  const amountCents = Math.round(totalSoles * 100)
  const chargeRes = await createCulqiCharge({
    tokenId: parsed.data.tokenId,
    amountCents,
    email: parsed.data.email || profile.email,
    description: `Venta POS Stockia (${parsed.data.serie})`,
    metadata: {
      origen: 'pos',
      negocio_id: negocioId,
      almacen_id: almacenId,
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
