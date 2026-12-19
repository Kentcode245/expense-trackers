'use client'

import { useState, useEffect, useRef, useCallback } from 'react'

const RIBBIT_AVATAR = '/frog_logo_512.png'
const BALL_SIZE = 58
const EDGE_MARGIN = 16
const DRAG_THRESHOLD = 6

function getPositionStorageKey(userId) {
  return userId ? `ribbit_ball_pos_${userId}` : 'ribbit_ball_pos_guest'
}

function clampPosition(x, y) {
  if (typeof window === 'undefined') return { x, y }
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - BALL_SIZE - EDGE_MARGIN)
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - BALL_SIZE - EDGE_MARGIN)
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, y), maxY),
  }
}

function getDefaultBottomRightPosition() {
  if (typeof window === 'undefined') return { x: 20, y: 20 }
  return clampPosition(
    window.innerWidth - BALL_SIZE - EDGE_MARGIN,
    window.innerHeight - BALL_SIZE - 28
  )
}

export default function RibbitWidget({
  user,
  displayName = 'User',
  isDark = false,
  isGpsEnabled = true,
  isPushEnabled = false,
  theme = 'light',
  currency = 'MYR',
  isAndroid = false,
  onToast,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [position, setPosition] = useState(getDefaultBottomRightPosition)
  const [isDragging, setIsDragging] = useState(false)

  const [input, setInput] = useState('')
  const [lastMessage, setLastMessage] = useState('')
  const [lastReply, setLastReply] = useState('')
  const [canEscalate, setCanEscalate] = useState(false)
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'ribbit',
      text: "Ribbit! 🐸 Ask me about notifications, dark mode, login verification, or Google Maps search—or tell me a bug/suggestion to send to the developer.",
    },
  ])
  const [loadingChat, setLoadingChat] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)

  const dragStateRef = useRef({
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  })
  const positionRef = useRef(position)
  const chatEndRef = useRef(null)

  useEffect(() => {
    positionRef.current = position
  }, [position])

  // Load saved position per user (or default bottom-right)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const key = getPositionStorageKey(user?.id)
    try {
      const saved = localStorage.getItem(key)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          setPosition(clampPosition(parsed.x, parsed.y))
          return
        }
      }
    } catch {
      // Ignore malformed storage
    }
    setPosition(getDefaultBottomRightPosition())
  }, [user?.id])

  // Keep ball inside viewport on rotation/resize
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => clampPosition(prev.x, prev.y))
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, isOpen])

  const persistPosition = useCallback(
    (nextPos) => {
      if (typeof window === 'undefined') return
      try {
        localStorage.setItem(getPositionStorageKey(user?.id), JSON.stringify(nextPos))
      } catch {
        // Ignore storage errors
      }
    },
    [user?.id]
  )

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: positionRef.current.x,
      originY: positionRef.current.y,
      moved: false,
    }
    setIsDragging(true)
  }

  const handlePointerMove = (e) => {
    const drag = dragStateRef.current
    if (drag.pointerId !== e.pointerId) return

    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY

    if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      drag.moved = true
    }

    const clamped = clampPosition(drag.originX + dx, drag.originY + dy)
    positionRef.current = clamped
    setPosition(clamped)
  }

  const finishDrag = (e) => {
    const drag = dragStateRef.current
    if (drag.pointerId !== e.pointerId) return

    const wasMoved = drag.moved
    drag.pointerId = null
    drag.moved = false
    setIsDragging(false)

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    if (wasMoved) {
      persistPosition(positionRef.current)
    } else {
      setIsOpen(true)
    }
  }

  const buildContext = () => ({
    isAndroid,
    isGpsEnabled,
    isPushEnabled,
    theme,
    currency,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  })

  const handleAskRibbit = async (e) => {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed || loadingChat) return

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed }
    setMessages((prev) => [...prev, userMsg])
    setLastMessage(trimmed)
    setInput('')
    setLoadingChat(true)

    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          mode: 'chat',
          userEmail: user?.email || '',
          userName: displayName,
          context: buildContext(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        const errText = data.error || 'Ribbit could not reply right now.'
        setMessages((prev) => [...prev, { id: `e-${Date.now()}`, role: 'ribbit', text: errText }])
        setCanEscalate(true)
      } else {
        setLastReply(data.reply || '')
        setCanEscalate(Boolean(data.shouldOfferEscalation ?? true))
        setMessages((prev) => [
          ...prev,
          { id: `r-${Date.now()}`, role: 'ribbit', text: data.reply },
        ])
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `n-${Date.now()}`,
          role: 'ribbit',
          text: 'Network hiccup! You can still send your message to the developer below.',
        },
      ])
      setCanEscalate(true)
    } finally {
      setLoadingChat(false)
    }
  }

  const handleEscalateToGmail = async () => {
    const targetMessage = (input.trim() || lastMessage).trim()
    if (!targetMessage || sendingEmail) return

    setSendingEmail(true)
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: targetMessage,
          mode: 'escalate',
          priorReply: lastReply,
          userEmail: user?.email || '',
          userName: displayName,
          context: buildContext(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        onToast?.(data.error || 'Could not send report to Gmail.', 'Send Failed')
      } else {
        setInput('')
        setCanEscalate(false)
        setMessages((prev) => [
          ...prev,
          { id: `s-${Date.now()}`, role: 'ribbit', text: data.reply },
        ])
        onToast?.('Sent to developer Gmail.', `${data.type || 'Report'} Sent`)
      }
    } catch {
      onToast?.('Network error while sending to Gmail.', 'Send Failed')
    } finally {
      setSendingEmail(false)
    }
  }

  return (
    <>
      {/* Free-floating draggable circular Ribbit ball */}
      {!isOpen && (
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          style={{
            left: `${position.x}px`,
            top: `${position.y}px`,
            width: `${BALL_SIZE}px`,
            height: `${BALL_SIZE}px`,
            touchAction: 'none',
          }}
          aria-label="Open Ribbit AI helper (drag to move)"
          title="Ribbit AI · Drag anywhere or tap to chat"
          className={`fixed z-50 rounded-full overflow-hidden border-2 shadow-2xl select-none transition-transform ${
            isDragging ? 'scale-105 cursor-grabbing' : 'hover:scale-105 cursor-grab'
          } ${isDark ? 'border-[#ccf244] bg-[#1e2723]' : 'border-[#234232] bg-[#ccf244]'}`}
        >
          <img
            src={RIBBIT_AVATAR}
            alt="Ribbit"
            draggable={false}
            className="w-full h-full object-cover pointer-events-none"
          />
        </button>
      )}

      {/* Ribbit Chat & Escalation Modal */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[82vh] ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            {/* Modal Header */}
            <div
              className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
                isDark ? 'border-gray-800 bg-[#151c19]' : 'border-gray-100 bg-[#f8f9f5]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={RIBBIT_AVATAR}
                  alt="Ribbit"
                  className="w-10 h-10 rounded-full object-cover border border-[#ccf244] shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold truncate">Ribbit · FroggyBank AI</h2>
                  <p className="text-[10px] text-gray-400 truncate">
                    Troubleshooting &amp; Gmail feedback
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Ribbit"
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer shrink-0 ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-200/70 text-gray-700 hover:bg-gray-300/70'
                }`}
              >
                ✕
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                      m.role === 'user'
                        ? 'bg-[#ccf244] text-[#1a2e05] font-medium'
                        : isDark
                        ? 'bg-[#151c19] text-gray-200 border border-gray-800'
                        : 'bg-[#f5f6f2] text-gray-800'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}
              {loadingChat && (
                <div className="text-[11px] text-gray-400 px-1">Ribbit is thinking...</div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Escalate to Gmail CTA */}
            {(canEscalate || lastMessage) && (
              <div className="px-4 pb-2">
                <button
                  type="button"
                  onClick={handleEscalateToGmail}
                  disabled={sendingEmail || !(input.trim() || lastMessage)}
                  className={`w-full py-2.5 px-3 rounded-2xl text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                    isDark
                      ? 'bg-[#225039]/50 border-emerald-700/50 text-emerald-200 hover:bg-[#225039]'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  {sendingEmail
                    ? 'Hopping to Gmail...'
                    : 'Still need help? Send report to developer Gmail'}
                </button>
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={handleAskRibbit}
              className={`p-3 border-t flex items-center gap-2 ${
                isDark ? 'border-gray-800 bg-[#151c19]' : 'border-gray-100 bg-[#f8f9f5]'
              }`}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Ribbit or describe a bug..."
                className={`flex-1 min-w-0 rounded-2xl px-3.5 py-2.5 text-xs focus:outline-none ${
                  isDark
                    ? 'bg-[#1e2723] text-white placeholder-gray-500'
                    : 'bg-white text-gray-900 placeholder-gray-400 border border-gray-200/70'
                }`}
              />
              <button
                type="submit"
                disabled={loadingChat || !input.trim()}
                className="px-4 py-2.5 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] disabled:opacity-50 cursor-pointer shrink-0"
              >
                Ask
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
