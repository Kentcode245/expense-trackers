'use client'

import { useState, useRef, useEffect } from 'react'

const RIBBIT_AVATAR = '/frog_logo_512.png'

const FAQ_ITEMS = [
  {
    id: 'notifications',
    label: 'No notifications',
    question: 'Why am I not getting notifications?',
    answer: `Hey! 🐸 To make sure you get every Frog Expense Tracker alert—your 1:30 PM and 8:00 PM check-in nudges plus enter/exit reminders for your pinned spots—take 1–2 minutes to turn on these permissions:
- Notifications: Go to Settings → Apps → Frog Expense Tracker (or FroggyBank) → Notifications and turn Allow notifications ON (keep banners and lock-screen alerts enabled).
- Exact alarms & battery: Under Special access, turn Alarms & reminders ON (if shown), and set Battery optimization (All apps) to Don't allow so daily nudges aren't delayed.
- Location for pinned spots: Set Permissions → Location to Allow all the time so background enter/exit alerts can still fire.
- Huawei / Honor phones: Set App launch to Manage manually with Auto-launch, Secondary launch, and Run in background all ON, then swipe down on the app card in Recent Apps to lock it with the padlock icon.
Once you flip these once, they usually stick across updates—and if anything still looks off, open the app once so it can refresh your schedule. Also toggle "Push Notifications" inside FroggyBank Settings if you haven't already!`,
  },
  {
    id: 'theme',
    label: 'Light / Dark mode',
    question: "My light/dark mode isn't working properly",
    answer:
      'Try toggling the theme off and back on inside FroggyBank Settings ("Theme Preference"). 🐸 Also remember to sign out before closing the app so your settings sync properly!',
  },
  {
    id: 'login',
    label: "Can't log in",
    question: "I can't log in to my account",
    answer:
      "If you can't log in, try checking your email inbox (and spam/junk folder) to verify your account first. 🐸",
  },
  {
    id: 'maps',
    label: 'Google Maps search',
    question: 'How do I use the "Search on Google Maps" button?',
    answer:
      'Easy! Just tap the "Search on Google Maps" button, copy the address from Maps, hop back to FroggyBank, and paste/add it in. 🐸',
  },
]

export default function RibbitWidget({
  user,
  displayName = 'User',
  isDark = false,
  currency = 'MYR',
  isGpsEnabled = false,
  isPushEnabled = false,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [input, setInput] = useState('')
  const [loadingChat, setLoadingChat] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [lastMessage, setLastMessage] = useState('')
  const [lastReply, setLastReply] = useState('')
  const [canEscalate, setCanEscalate] = useState(false)
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'ribbit',
      text: "Ribbit! 🐸 Hey there—tap a Quick FAQ above for instant fixes, or just chat with me / report a bug!",
    },
  ])

  const [pos, setPos] = useState({ x: 20, y: 20 })
  const [posReady, setPosReady] = useState(false)
  const draggingRef = useRef(false)
  const movedRef = useRef(false)
  const startRef = useRef({ pointerX: 0, pointerY: 0, origX: 0, origY: 0 })
  const messagesEndRef = useRef(null)

  const clampPos = (x, y) => {
    const size = 58
    const maxX = Math.max(8, window.innerWidth - size - 8)
    const maxY = Math.max(8, window.innerHeight - size - 8)
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    }
  }

  useEffect(() => {
    const setBottomRight = () => {
      const size = 58
      const rightMargin = 20
      const bottomMargin = window.innerWidth < 640 ? 112 : 28
      setPos(
        clampPos(
          window.innerWidth - size - rightMargin,
          window.innerHeight - size - bottomMargin
        )
      )
      setPosReady(true)
    }

    setBottomRight()
    window.addEventListener('resize', setBottomRight)
    return () => window.removeEventListener('resize', setBottomRight)
  }, [])

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, isOpen, loadingChat])

  const handlePointerDown = (e) => {
    draggingRef.current = true
    movedRef.current = false
    startRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return
    const dx = e.clientX - startRef.current.pointerX
    const dy = e.clientY - startRef.current.pointerY
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movedRef.current = true
    setPos(clampPos(startRef.current.origX + dx, startRef.current.origY + dy))
  }

  const handlePointerUp = () => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (!movedRef.current) {
      setIsOpen(true)
    }
  }

  const buildContext = () => ({
    isAndroid:
      typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent),
    isGpsEnabled,
    isPushEnabled,
    theme: isDark ? 'dark' : 'light',
    currency,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  })

  const handleSelectFaq = (faq) => {
    const now = Date.now()
    setMessages((prev) => [
      ...prev,
      { id: `faq-q-${now}`, role: 'user', text: faq.question },
      { id: `faq-a-${now + 1}`, role: 'ribbit', text: faq.answer },
    ])
    setLastMessage(faq.question)
    setLastReply(faq.answer)
    setCanEscalate(true)
  }

  const handleAskRibbit = async (e) => {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed || loadingChat) return

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed }
    const historyToSend = messages.slice(-6)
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
          history: historyToSend,
          mode: 'chat',
          userEmail: user?.email || '',
          userName: displayName,
          context: buildContext(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        const errText = data.error || 'Ribbit could not reply right now.'
        setMessages((prev) => [
          ...prev,
          { id: `e-${Date.now()}`, role: 'ribbit', text: errText },
        ])
        setCanEscalate(true)
      } else {
        setLastReply(data.reply || '')
        setCanEscalate(Boolean(data.shouldOfferEscalation))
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
    if (!lastMessage || sendingEmail) return
    setSendingEmail(true)
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: lastMessage,
          priorReply: lastReply,
          mode: 'escalate',
          userEmail: user?.email || '',
          userName: displayName,
          context: buildContext(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `em-err-${Date.now()}`,
            role: 'ribbit',
            text: data.error || 'Could not send email right now. Please try again.',
          },
        ])
      } else {
        setCanEscalate(false)
        setMessages((prev) => [
          ...prev,
          { id: `em-ok-${Date.now()}`, role: 'ribbit', text: data.reply },
        ])
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `em-net-${Date.now()}`,
          role: 'ribbit',
          text: 'Network error while sending to Gmail. Please try again.',
        },
      ])
    } finally {
      setSendingEmail(false)
    }
  }

  return (
    <>
      {/* Draggable Floating Ribbit Button */}
      {!isOpen && posReady && (
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="Open Ribbit AI Helper"
          style={{ left: `${pos.x}px`, top: `${pos.y}px`, touchAction: 'none' }}
          className="fixed z-50 w-14 h-14 rounded-full shadow-xl border-2 border-[#a8e64d] bg-white overflow-hidden cursor-grab active:cursor-grabbing hover:scale-105 transition-transform"
        >
          <img
            src={RIBBIT_AVATAR}
            alt="Ribbit"
            draggable={false}
            className="w-full h-full object-cover pointer-events-none"
          />
        </button>
      )}

            {/* Chat Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/45 backdrop-blur-[2px]"
          style={{
            paddingTop: 'max(12px, env(safe-area-inset-top))',
            paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
          }}
        >
          <div
            className={`w-full max-w-md h-[80dvh] max-h-155 sm:h-150 rounded-3xl shadow-2xl flex flex-col overflow-hidden border ${
              isDark
                ? 'bg-[#151c19] border-gray-800 text-gray-100'
                : 'bg-[#f8faf5] border-emerald-100 text-gray-900'
            }`}
          >

            {/* Header */}
            <div
              className={`flex items-center justify-between px-4 py-3 border-b ${
                isDark ? 'border-gray-800 bg-[#1a221e]' : 'border-emerald-100 bg-white'
              }`}
            >
              <div className="flex items-center gap-3">
                <img
                  src={RIBBIT_AVATAR}
                  alt="Ribbit"
                  className="w-10 h-10 rounded-full object-cover border border-[#a8e64d]"
                />
                <div>
                  <h3 className="font-bold text-sm leading-tight">
                    Ribbit · FroggyBank AI
                  </h3>
                  <p className="text-[11px] text-gray-400">
                    Quick FAQ, chat &amp; Gmail feedback
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Ribbit"
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold cursor-pointer ${
                  isDark
                    ? 'hover:bg-gray-800 text-gray-300'
                    : 'hover:bg-gray-100 text-gray-600'
                }`}
              >
                ✕
              </button>
            </div>

            {/* Quick FAQ Chips */}
            <div
              className={`px-4 py-2.5 border-b ${
                isDark
                  ? 'border-gray-800 bg-[#1a221e]'
                  : 'border-gray-100 bg-[#fbfcf9]'
              }`}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                Quick FAQ
              </p>
              <div className="flex flex-wrap gap-1.5">
                {FAQ_ITEMS.map((faq) => (
                  <button
                    key={faq.id}
                    type="button"
                    onClick={() => handleSelectFaq(faq)}
                    disabled={loadingChat || sendingEmail}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? 'bg-[#151c19] border-gray-700 text-emerald-300 hover:bg-[#225039]/60'
                        : 'bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-50'
                    }`}
                  >
                    {faq.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#c4f24b] text-[#172814] font-medium rounded-br-md'
                        : isDark
                        ? 'bg-[#202a25] text-gray-100 rounded-bl-md'
                        : 'bg-white text-gray-800 border border-emerald-100 rounded-bl-md shadow-xs'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {loadingChat && (
                <div className="flex justify-start">
                  <div
                    className={`rounded-2xl rounded-bl-md px-3.5 py-2 text-xs italic ${
                      isDark
                        ? 'bg-[#202a25] text-gray-400'
                        : 'bg-white text-gray-400 border border-emerald-100'
                    }`}
                  >
                    Ribbit is thinking…
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Escalation button (only shown when relevant) */}
            {canEscalate && (
              <div className="px-4 pb-2">
                <button
                  type="button"
                  onClick={handleEscalateToGmail}
                  disabled={sendingEmail}
                  className={`w-full py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                    isDark
                      ? 'border-emerald-800 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  {sendingEmail
                    ? 'Sending to developer Gmail...'
                    : 'Still need help? Send report to developer Gmail'}
                </button>
              </div>
            )}

            {/* Input Composer */}
            <form
              onSubmit={handleAskRibbit}
              className={`p-3 border-t flex items-center gap-2 ${
                isDark ? 'border-gray-800 bg-[#1a221e]' : 'border-emerald-100 bg-white'
              }`}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Ribbit or describe a bug..."
                className={`flex-1 px-3.5 py-2.5 rounded-full text-sm outline-none border ${
                  isDark
                    ? 'bg-[#151c19] border-gray-700 text-gray-100 placeholder-gray-500 focus:border-[#a8e64d]'
                    : 'bg-[#f8faf5] border-emerald-200 text-gray-900 placeholder-gray-400 focus:border-[#84cc16]'
                }`}
              />
              <button
                type="submit"
                disabled={loadingChat || !input.trim()}
                className="px-4 py-2.5 rounded-full text-sm font-bold bg-[#c4f24b] text-[#172814] hover:brightness-95 disabled:opacity-50 cursor-pointer"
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
