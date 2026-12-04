'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2, Send, ShieldCheck } from '../ui/icons'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  routes?: string[]
}

type AssistantRole = 'admin' | 'almacenero' | 'vendedor'

const CHAT_STORAGE_KEY_PREFIX = 'stockia:assistant-chat:v1'

const ROUTE_META: Array<{ route: string; label: string; roles: AssistantRole[] }> = [
  { route: '/admin/configuracion', label: 'Abrir Configuración', roles: ['admin'] },
  { route: '/admin/movimientos', label: 'Abrir Kardex y Movimientos', roles: ['admin', 'almacenero'] },
  { route: '/admin/inventario', label: 'Abrir Inventario Físico', roles: ['admin', 'almacenero'] },
  { route: '/admin/productos', label: 'Abrir Productos y Stock', roles: ['admin', 'almacenero', 'vendedor'] },
  { route: '/admin/almacenes', label: 'Abrir Almacenes y Sedes', roles: ['admin', 'almacenero'] },
  { route: '/admin/proveedores', label: 'Abrir Proveedores', roles: ['admin', 'almacenero'] },
  { route: '/admin/categorias', label: 'Abrir Categorías', roles: ['admin', 'almacenero'] },
  { route: '/admin/auditoria', label: 'Abrir Auditoría', roles: ['admin'] },
  { route: '/admin/usuarios', label: 'Abrir Usuarios', roles: ['admin'] },
  { route: '/admin/compras', label: 'Abrir Compras', roles: ['admin', 'almacenero'] },
  { route: '/admin/ventas', label: 'Abrir Ventas y Despachos', roles: ['admin', 'vendedor'] },
  { route: '/vendedor', label: 'Abrir Punto de Venta', roles: ['admin', 'vendedor'] },
  { route: '/admin', label: 'Ir al Panel Principal', roles: ['admin', 'almacenero'] },
]

function extractRoutes(text: string, role: AssistantRole): string[] {
  const found: string[] = []
  for (const item of ROUTE_META) {
    if (
      item.roles.includes(role) &&
      text.includes(item.route) &&
      !found.some((f) => f.startsWith(item.route))
    ) {
      found.push(item.route)
    }
  }
  return found.slice(0, 3)
}

function getRouteLabel(route: string): string {
  return ROUTE_META.find((r) => r.route === route)?.label || `Ir a ${route}`
}

function renderCleanLines(text: string): React.ReactNode {
  const normalized = text
    .replace(/`/g, '')
    .replace(/\(\s*(\/(?:admin(?:\/[a-z]+)?|vendedor))\s*\)/g, '')
    .replace(/^\s*\/(?:admin(?:\/[a-z]+)?|vendedor)\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const parts = normalized.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#16201C]">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <React.Fragment key={idx}>{part.replace(/\*\*/g, '')}</React.Fragment>
  })
}

interface AssistantChatCoreProps {
  userRole: 'admin' | 'almacenero' | 'vendedor'
  initialEmpresaNombre?: string
  variant?: 'floating' | 'full'
  onNavigate?: () => void
  onEmpresaDetected?: (nombre: string) => void
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Hola. Te ayudo paso a paso con Stockia y los datos de tu empresa. Pregúntame en palabras simples qué necesitas.',
}

export function AssistantChatCore({
  userRole,
  initialEmpresaNombre,
  variant = 'floating',
  onNavigate,
  onEmpresaDetected,
}: AssistantChatCoreProps) {
  const storageKey = `${CHAT_STORAGE_KEY_PREFIX}:${userRole}`
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const msgSeqRef = useRef(0)
  const listEndRef = useRef<HTMLDivElement | null>(null)

  const nextMsgId = (prefix: string) => {
    msgSeqRef.current += 1
    return `${prefix}-${msgSeqRef.current}-${messages.length}`
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const raw = sessionStorage.getItem(storageKey)
        if (!raw) {
          setMessages([WELCOME_MESSAGE])
          return
        }
        const saved = JSON.parse(raw) as ChatMessage[]
        if (Array.isArray(saved) && saved.length > 0) {
          setMessages(saved)
        }
      } catch {
        // Ignorar si sessionStorage no está disponible
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [storageKey])

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  const persistMessages = (next: ChatMessage[]) => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next.slice(-16)))
    } catch {
      // Ignorar errores de cuota
    }
  }

  const resetChat = () => {
    setMessages([WELCOME_MESSAGE])
    persistMessages([WELCOME_MESSAGE])
  }

  const sendMessage = async (textRaw: string) => {
    const clean = textRaw.trim()
    if (!clean || isLoading) return

    const userMsg: ChatMessage = {
      id: nextMsgId('u'),
      role: 'user',
      content: clean,
    }
    const nextHistory = [...messages, userMsg]
    setMessages(nextHistory)
    persistMessages(nextHistory)
    setInput('')
    setIsLoading(true)

    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .slice(-8)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      })
      const data = (await res.json()) as {
        reply?: string
        error?: string
        empresaNombre?: string
      }

      if (data.empresaNombre) {
        onEmpresaDetected?.(data.empresaNombre)
      }

      const replyText =
        data.reply || data.error || 'No pude responder en este momento. Intenta otra vez.'
      const assistantMsg: ChatMessage = {
        id: nextMsgId('a'),
        role: 'assistant',
        content: replyText,
        routes: extractRoutes(replyText, userRole),
      }
      setMessages((prev) => {
        const updated = [...prev, assistantMsg]
        persistMessages(updated)
        return updated
      })
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextMsgId('e'),
          role: 'assistant',
          content: 'Sin conexión con el servidor en este momento.',
        },
      ])
    } finally {
      setIsLoading(false)
    }
  }

  const quickPrompts =
    userRole === 'almacenero'
      ? ['¿Dónde registro ingresos?', 'Stock bajo', 'Últimas compras']
      : ['¿Dónde cobro una venta?', '¿Cuánto vendimos hoy?', 'Stock bajo', '¿Dónde veo lo de SUNAT?']

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-white font-sans">
      {/* Aviso breve de transparencia */}
      <div className="px-3.5 py-2 bg-[#FAFAF7] border-b border-[#E7E5DF] flex items-center justify-between gap-2 text-[11px] text-[#6B7A72]">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck size={13} className="text-[#2A7A4C] shrink-0" />
          <span className="truncate">
            Solo sobre Stockia{initialEmpresaNombre ? ` y ${initialEmpresaNombre}` : ''} · Verifica montos en reportes.
          </span>
        </div>
        {messages.length > 1 && (
          <button
            type="button"
            onClick={resetChat}
            className="text-[11px] font-medium text-[#6B7A72] hover:text-[#16201C] shrink-0 cursor-pointer"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Área de mensajes con scroll vertical limpio */}
      <div
        className={`flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3 bg-[#FAFAF7]/40 [scrollbar-width:thin] ${
          variant === 'full' ? 'text-[13px]' : 'text-[12.5px]'
        }`}
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] rounded-[10px] px-3.5 py-2.5 whitespace-pre-line leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#16201C] text-[#FAFAF7]'
                  : 'bg-white border border-[#E7E5DF] text-[#16201C] shadow-2xs'
              }`}
            >
              {m.role === 'user' ? m.content : renderCleanLines(m.content)}
            </div>
            {m.routes && m.routes.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {m.routes.map((route) => (
                  <Link
                    key={route}
                    href={route}
                    onClick={onNavigate}
                    className="inline-flex items-center px-2.5 py-1 rounded-[5px] bg-[#FAFAF7] hover:bg-[#16201C] hover:text-white border border-[#E7E5DF] text-[11px] font-semibold text-[#16201C] transition-colors"
                  >
                    {getRouteLabel(route)}
                  </Link>
                ))}
              </div>
            )}
          </div>
        ))}
        {isLoading && (
          <div className="flex items-center gap-1.5 text-[11px] text-[#6B7A72]">
            <Loader2 size={13} className="animate-spin" />
            <span>Consultando datos de tu empresa...</span>
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      {/* Sugerencias rápidas sin barra de scroll horizontal */}
      <div className="px-3.5 py-2 border-t border-[#E7E5DF] bg-white flex flex-wrap gap-1.5">
        {quickPrompts.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isLoading}
            onClick={() => void sendMessage(q)}
            className="px-2.5 py-1 rounded-full bg-[#FAFAF7] hover:bg-[#E7E5DF] border border-[#E7E5DF] text-[11px] text-[#16201C] transition-colors cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Caja de envío */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void sendMessage(input)
        }}
        className="p-3 border-t border-[#E7E5DF] bg-white flex items-center gap-2"
      >
        <input
          type="text"
          maxLength={600}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Escribe tu duda en palabras simples..."
          aria-label="Consulta para el asistente de Stockia"
          className="flex-1 min-w-0 rounded-[6px] border border-[#E7E5DF] px-3 py-2 text-[12.5px] text-[#16201C] focus:outline-none focus:border-[#16201C]"
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          aria-label="Enviar consulta"
          className="p-2.5 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white disabled:opacity-40 transition-colors cursor-pointer shrink-0"
        >
          <Send size={14} />
        </button>
      </form>
    </div>
  )
}
