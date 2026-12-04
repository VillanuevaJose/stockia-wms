import { GoogleGenAI, Interactions } from '@google/genai'
import type { AuthenticatedProfile } from '@/lib/auth'
import {
  STOCKIA_ASSISTANT_TOOLS,
  executeAssistantTool,
  type EmpresaContextSnapshot,
} from './tools'

export interface ChatTurnInput {
  role: 'user' | 'assistant'
  content: string
}

export interface AssistantRunResult {
  reply: string
  provider: 'gemini' | 'groq'
  model: string
}

export function buildSystemInstruction(
  profile: AuthenticatedProfile,
  ctx: EmpresaContextSnapshot
): string {
  const sedesText =
    ctx.sedes.length > 0
      ? ctx.sedes.map((s) => `${s.nombre}${s.es_principal ? ' (Principal)' : ''}`).join(', ')
      : 'Sede Principal'

  return [
    `Eres el asistente de ayuda de Stockia para "${ctx.empresaNombre}" (rol: ${profile.rol}, sedes: ${sedesText}).`,
    `Devoluciones: plazo de ${ctx.politicaDias} días (${ctx.exigirSellado ? 'empaque sellado si es cambio voluntario' : 'sujeto a revisión'}).`,
    'CÓMO RESPONDER (MUY IMPORTANTE):',
    '1. Escribe muy breve y fácil de entender (máximo 3 líneas cortas o 2 pasos simples), pensado para alguien sin experiencia en sistemas ni contabilidad.',
    '2. PROHIBIDO usar asteriscos (**), comillas invertidas (`) o código técnico. Usa frases limpias y cotidianas.',
    '3. Di dónde hacer clic usando el nombre del menú en español y coloca al final la ruta exacta (ej: /vendedor, /admin/ventas, /admin/movimientos, /admin/productos, /admin/inventario, /admin/compras, /admin/almacenes, /admin/configuracion) para que aparezca el botón directo.',
    '4. Usa tus herramientas antes de dar cifras de ventas, stock o compras. Nunca muestres DNIs ni correos personales.',
    '5. Si preguntan algo ajeno a Stockia o su empresa (ej. fútbol, chistes, cocina, otros temas), recházalo en una sola línea amable.',
  ].join('\n')
}

async function runWithGeminiModel(
  apiKey: string,
  model: string,
  systemInstruction: string,
  turns: ChatTurnInput[],
  profile: AuthenticatedProfile
): Promise<string | null> {
  const ai = new GoogleGenAI({ apiKey })

  const tools: Interactions.Tool[] = STOCKIA_ASSISTANT_TOOLS.map((t) => ({
    type: 'function',
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }))

  const history: Interactions.Step[] = turns.map((m) =>
    m.role === 'user'
      ? { type: 'user_input', content: [{ type: 'text', text: m.content }] }
      : { type: 'model_output', content: [{ type: 'text', text: m.content }] }
  )

  for (let round = 0; round < 3; round++) {
    const response = await ai.interactions.create({
      model,
      input: history,
      system_instruction: systemInstruction,
      tools,
      store: false,
      generation_config: { max_output_tokens: 220 },
    })

    const steps = response.steps || []
    history.push(...steps)

    const functionCalls = steps.filter(
      (s): s is Extract<Interactions.Step, { type: 'function_call' }> => s.type === 'function_call'
    )

    if (functionCalls.length === 0) {
      const text = response.output_text?.trim()
      if (text) return text
      return null
    }

    for (const fc of functionCalls) {
      const args =
        fc.arguments && typeof fc.arguments === 'object'
          ? (fc.arguments as Record<string, unknown>)
          : {}
      const toolResult = await executeAssistantTool(fc.name || '', args, profile)
      history.push({
        type: 'function_result',
        name: fc.name || '',
        call_id: fc.id || fc.name || 'call_0',
        result: JSON.stringify(toolResult),
      })
    }
  }

  return null
}

async function runWithGroqModel(
  apiKey: string,
  model: string,
  systemInstruction: string,
  turns: ChatTurnInput[],
  profile: AuthenticatedProfile
): Promise<string | null> {
  type GroqMsg =
    | { role: 'system' | 'user' | 'assistant'; content: string | null; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
    | { role: 'tool'; tool_call_id: string; name: string; content: string }

  const messages: GroqMsg[] = [
    { role: 'system', content: systemInstruction },
    ...turns.map((t) => ({ role: t.role, content: t.content })),
  ]

  const tools = STOCKIA_ASSISTANT_TOOLS.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }))

  for (let round = 0; round < 3; round++) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools,
        tool_choice: 'auto',
        max_tokens: 220,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(12000),
    })

    if (!res.ok) {
      throw new Error(`Groq HTTP ${res.status}`)
    }

    const payload = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null
          tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
        }
      }>
    }

    const msg = payload.choices?.[0]?.message
    if (!msg) return null

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      return msg.content?.trim() || null
    }

    messages.push({
      role: 'assistant',
      content: msg.content ?? null,
      tool_calls: msg.tool_calls,
    })

    for (const tc of msg.tool_calls) {
      let parsedArgs: Record<string, unknown> = {}
      try {
        parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>
      } catch {
        parsedArgs = {}
      }
      const toolResult = await executeAssistantTool(tc.function.name, parsedArgs, profile)
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: tc.function.name,
        content: JSON.stringify(toolResult),
      })
    }
  }

  return null
}

export async function generateAssistantReply(
  turns: ChatTurnInput[],
  profile: AuthenticatedProfile,
  ctx: EmpresaContextSnapshot
): Promise<AssistantRunResult | null> {
  const systemInstruction = buildSystemInstruction(profile, ctx)
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()
  const groqKey = process.env.GROQ_API_KEY?.trim()

  if (geminiKey) {
    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.8-flash']) {
      try {
        const reply = await runWithGeminiModel(geminiKey, model, systemInstruction, turns, profile)
        if (reply) return { reply, provider: 'gemini', model }
      } catch {
        // Siguiente modelo o proveedor ante 429/cuota/red
      }
    }
  }

  if (groqKey) {
    for (const model of ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']) {
      try {
        const reply = await runWithGroqModel(groqKey, model, systemInstruction, turns, profile)
        if (reply) return { reply, provider: 'groq', model }
      } catch {
        // Siguiente modelo o fallback determinístico
      }
    }
  }

  return null
}
