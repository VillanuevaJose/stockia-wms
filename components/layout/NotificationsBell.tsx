'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Loader2,
  RotateCcw,
} from '../ui/icons'
import type { NotificationItem } from '../../lib/queries/notificaciones'

interface Props {
  userRole: 'admin' | 'almacenero' | 'vendedor'
  userEmail: string
}

const ROLE_SCOPE_LABEL: Record<Props['userRole'], string> = {
  admin: 'Alertas de gerencia y operación',
  almacenero: 'Alertas de almacén y traslados',
  vendedor: 'Avisos de mostrador y catálogo',
}

export function NotificationsBell({ userRole, userEmail }: Props) {
  const router = useRouter()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const storageKey = `stockia:notifs-read:v1:${userRole}:${userEmail}`

  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set()
    try {
      const raw = localStorage.getItem(storageKey)
      const parsed = raw ? (JSON.parse(raw) as string[]) : []
      return new Set(Array.isArray(parsed) ? parsed : [])
    } catch {
      return new Set()
    }
  })

  const persistRead = useCallback(
    (next: Set<string>) => {
      setReadIds(next)
      try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(next).slice(-80)))
      } catch {
        // Ignorar si almacenamiento no está disponible
      }
    },
    [storageKey]
  )

  const fetchNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true)
    try {
      const res = await fetch('/api/notificaciones', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { items?: NotificationItem[] }
      if (Array.isArray(data.items)) {
        setItems(data.items)
      }
    } catch {
      // Ignorar cortes puntuales de red
    } finally {
      if (showSpinner) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const loadSilent = async () => {
      try {
        const res = await fetch('/api/notificaciones', { cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as { items?: NotificationItem[] }
        if (active && Array.isArray(data.items)) {
          setItems(data.items)
        }
      } catch {
        // Ignorar cortes puntuales de red
      }
    }

    const frame = requestAnimationFrame(() => {
      void loadSilent()
    })
    const timer = setInterval(() => {
      void loadSilent()
    }, 45_000)
    const onFocus = () => {
      void loadSilent()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      cancelAnimationFrame(frame)
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  const unreadCount = useMemo(
    () => items.filter((item) => !readIds.has(item.id)).length,
    [items, readIds]
  )

  const handleMarkAllRead = () => {
    const next = new Set(readIds)
    for (const it of items) next.add(it.id)
    persistRead(next)
  }

  const handleItemClick = (item: NotificationItem) => {
    const next = new Set(readIds)
    next.add(item.id)
    persistRead(next)
    setOpen(false)
    router.push(item.href)
  }

  return (
    <div ref={containerRef} className="relative font-sans">
      <button
        type="button"
        onClick={() => {
          const nextOpen = !open
          setOpen(nextOpen)
          if (nextOpen) void fetchNotifications()
        }}
        aria-label={`Notificaciones (${unreadCount} sin leer)`}
        aria-expanded={open}
        title="Notificaciones"
        className="relative p-1.5 rounded-[6px] text-[#6B7A72] hover:text-[#16201C] hover:bg-[#F4F3EF] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#16201C] cursor-pointer"
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#B42318] text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Panel de notificaciones"
          className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-full sm:mt-2 w-[calc(100vw-24px)] sm:w-[360px] bg-white border border-[#E7E5DF] rounded-[10px] shadow-xl overflow-hidden z-50"
        >
          <div className="px-4 py-3 bg-[#FAFAF7] border-b border-[#E7E5DF] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-[#16201C] leading-tight">
                Notificaciones
              </div>
              <div className="text-[11px] text-[#6B7A72] truncate">
                {ROLE_SCOPE_LABEL[userRole]}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-semibold text-[#2A7A4C] hover:underline cursor-pointer"
                >
                  Marcar leídas
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchNotifications(true)}
                disabled={loading}
                aria-label="Actualizar notificaciones"
                title="Actualizar"
                className="p-1 rounded text-[#6B7A72] hover:text-[#16201C] hover:bg-[#E7E5DF]/50 transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              </button>
            </div>
          </div>

          <div className="max-h-[340px] overflow-y-auto divide-y divide-[#E7E5DF]">
            {items.length === 0 ? (
              <div className="px-4 py-7 text-center space-y-1.5">
                <CheckCircle2 size={22} className="text-[#2A7A4C] mx-auto" />
                <p className="text-[13px] font-medium text-[#16201C]">Todo al día</p>
                <p className="text-[11.5px] text-[#6B7A72]">
                  No tienes alertas operativas pendientes para tu rol.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const isRead = readIds.has(item.id)
                const sevStyle =
                  item.severidad === 'alta'
                    ? 'text-[#B42318] bg-[#FFF5F5]'
                    : item.severidad === 'media'
                      ? 'text-[#B45309] bg-[#FFFBEB]'
                      : 'text-[#2A7A4C] bg-[#E6EFE9]'

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={`w-full text-left px-4 py-3 hover:bg-[#FAFAF7] transition-colors flex items-start gap-2.5 cursor-pointer ${
                      isRead ? 'opacity-70' : 'bg-white'
                    }`}
                  >
                    <span className={`mt-0.5 p-1 rounded-[6px] shrink-0 ${sevStyle}`}>
                      <AlertTriangle size={13} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[#16201C] truncate">
                          {item.titulo}
                        </span>
                        {!isRead && (
                          <span className="w-2 h-2 rounded-full bg-[#B42318] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11.5px] text-[#6B7A72] leading-snug mt-0.5 line-clamp-2">
                        {item.detalle}
                      </p>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
