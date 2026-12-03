'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageSquare, Send, ShieldCheck, X, Loader2 } from '../ui/icons'

interface BubblePos {
  x: number
  y: number
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  routes?: string[]
}

const STORAGE_KEY = 'stockia:assistant-pos:v1'
const BUBBLE_SIZE = 52
const MARGIN = 12
const KNOWN_ROUTES = [
  '/admin/configuracion',
  '/admin/movimientos',
  '/admin/inventario',
  '/admin/productos',
  '/admin/almacenes',
  '/admin/proveedores',
  '/admin/categorias',
  '/admin/auditoria',
  '/admin/usuarios',
  '/admin/compras',
  '/admin/ventas',
  '/vendedor',
  '/admin',
]

function extractRoutes(text: string): string[] {
  const found: string[] = []
  for (const r of KNOWN_ROUTES) {
    if (text.includes(r) && !found.some((f) => f.startsWith(r))) {
      found.push(r)
    }
  }
  return found.slice(0, 3)
}

function clampPosition(x: number, y: number): BubblePos {
  if (typeof window === 'undefined') return { x, y }
  const maxX = Math.max(MARGIN, window.innerWidth - BUBBLE_SIZE - MARGIN)
  const maxY = Math.max(MARGIN, window.innerHeight - BUBBLE_SIZE - MARGIN)
  return {
    x: Math.min(Math.max(MARGIN, x), maxX),
    y: Math.min(Math.max(MARGIN, y), maxY),
  }
}

export function StockiaAssistantBubble({
  userRole,
}: {
  userRole: 'admin' | 'almacenero' | 'vendedor'
}) {
  const [pos, setPos] = useState<BubblePos | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [empresaNombre, setEmpresaNombre] = useState('tu empresa')
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hola. Soy el asistente IA de Stockia para tu empresa. Pregúntame dónde está cualquier módulo, o confirma ventas y stock en tiempo real.',
    },
  ])

  const dragRef = useRef<{
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const listEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<BubblePos>
          if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            setPos(clampPosition(parsed.x, parsed.y))
          }
        }
      } catch {
        // Ignorar si almacenamiento local no está disponible
      }
    })

    const onResize = () => {
      setPos((prev) => (prev ? clampPosition(prev.x, prev.y) : prev))
    }
    window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen])

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setIsDragging(true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    if (!dragRef.current.moved && Math.hypot(dx, dy) > 6) {
      dragRef.current.moved = true
    }
    if (dragRef.current.moved) {
      setPos(clampPosition(dragRef.current.originX + dx, dragRef.current.originY + dy))
    }
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return
    const wasMoved = dragRef.current.moved
    dragRef.current = null
    setIsDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (wasMoved) {
      const rect = e.currentTarget.getBoundingClientRect()
      const saved = clampPosition(rect.left, rect.top)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
      } catch {
        // Ignorar errores de cuota
      }
    } else {
      setIsOpen((prev) => !prev)
    }
  }

  const msgSeqRef = useRef(0)
  const nextMsgId = (prefix: string) => {
    msgSeqRef.current += 1
    return `${prefix}-${msgSeqRef.current}`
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
        setEmpresaNombre(data.empresaNombre)
      }

      const replyText =
        data.reply || data.error || 'No pude consultar en este momento. Intenta de nuevo.'
      setMessages((prev) => [
        ...prev,
        {
          id: nextMsgId('a'),
          role: 'assistant',
          content: replyText,
          routes: extractRoutes(replyText),
        },
      ])
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextMsgId('e'),
          role: 'assistant',
          content: 'Sin conexión con el servidor para consultar el asistente en este instante.',
        },
      ])
    } finally {
      setIsLoading(false)
    }
  }

  const quickPrompts =
    userRole === 'almacenero'
      ? ['¿Dónde está Kardex?', 'Productos con stock bajo', 'Últimas compras y traslados']
      : ['¿Dónde está el POS?', '¿Cuánto se vendió hoy?', 'Productos con stock bajo', 'Reglas de devolución']

  return (
    <div className="print:hidden font-sans">
      {/* Burbuja flotante arrastrable */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        aria-label={isOpen ? 'Cerrar asistente IA de Stockia' : 'Abrir o arrastrar asistente IA de Stockia'}
        aria-expanded={isOpen}
        title="Asistente IA Stockia (arrástrame para mover)"
        style={
          pos
            ? { left: `${pos.x}px`, top: `${pos.y}px`, touchAction: 'none' }
            : { right: '20px', bottom: '20px', touchAction: 'none' }
        }
        className={`fixed z-40 w-[52px] h-[52px] rounded-full bg-[#16201C] text-[#FAFAF7] border-2 border-[#E8A33D] shadow-lg flex items-center justify-center transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A33D] select-none ${
          isDragging ? 'scale-105 cursor-grabbing opacity-90' : 'hover:scale-105 cursor-grab'
        }`}
      >
        {isOpen ? <X size={20} /> : <MessageSquare size={20} />}
      </button>

      {/* Panel de chat del asistente */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Asistente IA Stockia"
          className="fixed z-40 bottom-20 right-3 left-3 sm:left-auto sm:right-5 sm:w-[375px] max-h-[72vh] bg-white border border-[#E7E5DF] rounded-[10px] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Cabecera */}
          <div className="px-4 py-3 bg-[#16201C] text-[#FAFAF7] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#E8A33D] shrink-0" />
                <span className="text-[13px] font-bold truncate">Asistente Stockia · IA</span>
              </div>
              <p className="text-[11px] text-[#FAFAF7]/75 truncate">
                Empresa: {empresaNombre} ({userRole})
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Cerrar asistente"
              className="p-1 rounded hover:bg-white/10 text-[#FAFAF7] cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Aviso de transparencia e IA acotada */}
          <div className="px-3.5 py-2 bg-[#FAFAF7] border-b border-[#E7E5DF] flex items-start gap-1.5 text-[10px] text-[#6B7A72] leading-snug">
            <ShieldCheck size={13} className="text-[#2A7A4C] shrink-0 mt-0.5" />
            <span>
              Asistente IA exclusivo de Stockia y tu empresa. Verifica montos críticos en los reportes oficiales.
            </span>
          </div>

          {/* Historial de mensajes */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAFAF7]/50 text-[12px]">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-[8px] px-3 py-2 whitespace-pre-line leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#16201C] text-[#FAFAF7]'
                      : 'bg-white border border-[#E7E5DF] text-[#16201C]'
                  }`}
                >
                  {m.content}
                </div>
                {m.routes && m.routes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {m.routes.map((route) => (
                      <Link
                        key={route}
                        href={route}
                        onClick={() => setIsOpen(false)}
                        className="inline-flex items-center px-2 py-0.5 rounded-[4px] bg-[#FAFAF7] hover:bg-[#16201C] hover:text-white border border-[#E7E5DF] text-[11px] font-semibold text-[#16201C] transition-colors"
                      >
                        Ir a {route}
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

          {/* Atajos rápidos */}
          <div className="px-3 py-2 border-t border-[#E7E5DF] bg-white flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isLoading}
                onClick={() => void sendMessage(q)}
                className="shrink-0 px-2.5 py-1 rounded-full bg-[#FAFAF7] hover:bg-[#E7E5DF] border border-[#E7E5DF] text-[11px] text-[#16201C] transition-colors cursor-pointer disabled:opacity-50"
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
            className="p-2.5 border-t border-[#E7E5DF] bg-white flex items-center gap-2"
          >
            <input
              type="text"
              maxLength={600}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Pregunta sobre Stockia o tu empresa..."
              aria-label="Consulta para el asistente de Stockia"
              className="flex-1 min-w-0 rounded-[6px] border border-[#E7E5DF] px-3 py-1.5 text-[12px] text-[#16201C] focus:outline-none focus:border-[#16201C]"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label="Enviar consulta"
              className="p-2 rounded-[6px] bg-[#16201C] hover:bg-[#2A3B34] text-white disabled:opacity-40 transition-colors cursor-pointer shrink-0"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
