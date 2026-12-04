'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  AssistantOrbIcon,
  ExternalLink,
  Maximize2,
  Minimize2,
  X,
} from '../ui/icons'
import { AssistantChatCore } from './AssistantChatCore'

interface BubblePos {
  x: number
  y: number
}

const POS_STORAGE_KEY = 'stockia:assistant-pos:v1'
const BUBBLE_SIZE = 54
const MARGIN = 12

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
  const pathname = usePathname()
  const [pos, setPos] = useState<BubblePos | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [empresaNombre, setEmpresaNombre] = useState('')

  const dragRef = useRef<{
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem(POS_STORAGE_KEY)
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
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen])

  if (pathname === '/admin/asistente') {
    return null
  }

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
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(saved))
      } catch {
        // Ignorar errores de cuota
      }
    } else {
      setIsOpen((prev) => !prev)
    }
  }

  return (
    <div className="print:hidden font-sans">
      {/* Burbuja flotante arrastrable con emblema orbital IA */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        aria-label={isOpen ? 'Cerrar asistente IA de Stockia' : 'Abrir o mover asistente IA de Stockia'}
        aria-expanded={isOpen}
        title="Asistente IA Stockia (arrástrame para mover)"
        style={
          pos
            ? { left: `${pos.x}px`, top: `${pos.y}px`, touchAction: 'none' }
            : { right: '20px', bottom: '20px', touchAction: 'none' }
        }
        className={`fixed z-40 w-[54px] h-[54px] rounded-full bg-[#16201C] text-[#FAFAF7] border-2 border-[#E8A33D] shadow-lg flex items-center justify-center transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A33D] select-none ${
          isDragging ? 'scale-105 cursor-grabbing opacity-90' : 'hover:scale-105 cursor-grab'
        }`}
      >
        {isOpen ? <X size={20} /> : <AssistantOrbIcon size={24} className="text-[#E8A33D]" />}
      </button>

      {/* Ventana flotante redimensionable + acceso a pantalla completa */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Asistente IA Stockia"
          className={`fixed z-40 bottom-20 right-3 left-3 sm:left-auto sm:right-5 bg-white border border-[#E7E5DF] rounded-[12px] shadow-2xl flex flex-col overflow-hidden transition-all duration-150 ${
            isExpanded
              ? 'sm:w-[540px] sm:h-[630px] h-[78vh] max-h-[82vh]'
              : 'sm:w-[395px] sm:h-[510px] h-[72vh] max-h-[78vh]'
          }`}
        >
          {/* Cabecera */}
          <div className="px-4 py-3 bg-[#16201C] text-[#FAFAF7] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full bg-white/10 border border-[#E8A33D]/60 flex items-center justify-center shrink-0">
                <AssistantOrbIcon size={16} className="text-[#E8A33D]" />
              </span>
              <div className="min-w-0">
                <span className="text-[13px] font-bold block truncate">
                  Asistente Stockia IA
                </span>
                <p className="text-[11px] text-[#FAFAF7]/75 truncate">
                  {empresaNombre || 'Tu empresa'} · {userRole}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                aria-label={isExpanded ? 'Reducir ventana flotante' : 'Agrandar ventana flotante'}
                title={isExpanded ? 'Tamaño normal' : 'Agrandar ventana flotante'}
                className="p-1.5 rounded hover:bg-white/10 text-[#FAFAF7]/85 hover:text-white cursor-pointer"
              >
                {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <Link
                href="/admin/asistente"
                onClick={() => setIsOpen(false)}
                aria-label="Abrir Asistente IA en pantalla completa"
                title="Abrir apartado completo"
                className="p-1.5 rounded hover:bg-white/10 text-[#FAFAF7]/85 hover:text-white cursor-pointer"
              >
                <ExternalLink size={14} />
              </Link>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Cerrar asistente"
                className="p-1.5 rounded hover:bg-white/10 text-[#FAFAF7]/85 hover:text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <AssistantChatCore
            userRole={userRole}
            initialEmpresaNombre={empresaNombre || undefined}
            variant="floating"
            onNavigate={() => setIsOpen(false)}
            onEmpresaDetected={(nombre) => setEmpresaNombre(nombre)}
          />
        </div>
      )}
    </div>
  )
}
