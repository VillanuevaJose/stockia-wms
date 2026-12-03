import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getActiveUserProfile } from '@/lib/auth'
import { generateAssistantReply } from '@/lib/assistant/providers'
import {
  buildDeterministicFallbackAnswer,
  getEmpresaContext,
  isClearlyOffTopic,
} from '@/lib/assistant/tools'

const requestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(600),
      })
    )
    .min(1)
    .max(8),
})

// Presupuesto duro en memoria para ráfagas de pruebas concurrentes (12 req/min por usuario, 60/min por empresa)
const rateBucket = new Map<string, { count: number; resetAt: number }>()

function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now()
  const current = rateBucket.get(key)
  if (!current || now > current.resetAt) {
    rateBucket.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (current.count >= maxRequests) return false
  current.count += 1
  return true
}

export async function POST(req: NextRequest) {
  const profile = await getActiveUserProfile()
  if (!profile) {
    return NextResponse.json({ error: 'Sesión no iniciada.' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 })
  }

  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Mensaje inválido o demasiado largo (máximo 600 caracteres).' },
      { status: 400 }
    )
  }

  const turns = parsed.data.messages
  const lastUserTurn = [...turns].reverse().find((m) => m.role === 'user')
  if (!lastUserTurn) {
    return NextResponse.json({ error: 'Falta la consulta del usuario.' }, { status: 400 })
  }

  const ctx = await getEmpresaContext(profile)

  if (isClearlyOffTopic(lastUserTurn.content)) {
    return NextResponse.json({
      reply: `Solo puedo ayudarte con el uso de Stockia WMS y los datos operativos de ${ctx.empresaNombre}.`,
      provider: 'guardrail',
      empresaNombre: ctx.empresaNombre,
    })
  }

  const userOk = checkRateLimit(`u:${profile.id}`, 12)
  const tenantOk = checkRateLimit(`n:${profile.negocio_id}`, 60)
  if (!userOk || !tenantOk) {
    const fallback = await buildDeterministicFallbackAnswer(lastUserTurn.content, profile, ctx)
    return NextResponse.json({
      reply: `${fallback}\n\n(Modo consulta directa activo por alta concurrencia de mensajes).`,
      provider: 'local-fallback',
      empresaNombre: ctx.empresaNombre,
    })
  }

  const aiRes = await generateAssistantReply(turns, profile, ctx)
  if (aiRes) {
    return NextResponse.json({
      reply: aiRes.reply,
      provider: aiRes.provider,
      model: aiRes.model,
      empresaNombre: ctx.empresaNombre,
    })
  }

  const deterministicReply = await buildDeterministicFallbackAnswer(
    lastUserTurn.content,
    profile,
    ctx
  )
  return NextResponse.json({
    reply: deterministicReply,
    provider: 'local-fallback',
    empresaNombre: ctx.empresaNombre,
  })
}
