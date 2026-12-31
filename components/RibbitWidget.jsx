'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

const RIBBIT_AVATAR = '/frog_logo_512.png'
const SCHEDULE_DRAFT_KEY = 'froggybank_ribbit_schedule_draft'

const CURRENCY_SYMBOLS = {
  MYR: 'RM',
  USD: '$',
  CNY: '¥',
  JPY: '¥',
  GBP: '£',
  THB: '฿',
}

const EXCHANGE_RATES = {
  MYR: 1.0,
  USD: 0.22,
  CNY: 1.58,
  JPY: 34.5,
  GBP: 0.17,
  THB: 7.9,
}

const DISENGAGE_OR_ACK_EXACT_PATTERN =
  /^(?:no\s*thanks|no\s*thank\s*you|nope|nah|i'?m\s*good|all\s*good|never\s*mind|nvm|bye|goodbye|later|stop|nothing\s*else|that'?s\s*all|ok|okay|k|kk|cool|got\s*it|noted|alright|aight|sounds\s*good|sure|nice|great|awesome|thanks|thank\s*you|ty|thx)[.!?]*$/i

const DISENGAGE_OR_ACK_PREFIX_PATTERN =
  /^(?:ok(?:ay)?|cool|got\s*it|noted|alright|sounds\s*good|sure|nice|great|awesome|thanks|thank\s*you|ty|thx|no\s*thanks)\b/i

function isDisengageOrAckMessage(text = '') {
  const trimmed = String(text || '').trim()
  if (!trimmed) return false
  if (DISENGAGE_OR_ACK_EXACT_PATTERN.test(trimmed)) return true
  return trimmed.length <= 28 && DISENGAGE_OR_ACK_PREFIX_PATTERN.test(trimmed)
}

function withFrogEmoji(text = '') {
  const str = String(text || '').trim()
  if (!str) return '🐸'
  return str.includes('🐸') ? str : `${str} 🐸`
}

function getCurrencySymbol(code = 'MYR') {
  const upper = String(code || 'MYR').toUpperCase()
  return CURRENCY_SYMBOLS[upper] || upper
}

function convertCurrencyAmount(amount, fromCurrency, toCurrency) {
  const num = Number(amount)
  if (!Number.isFinite(num)) return 0
  const fromRate = EXCHANGE_RATES[String(fromCurrency || 'MYR').toUpperCase()] || 1
  const toRate = EXCHANGE_RATES[String(toCurrency || 'MYR').toUpperCase()] || 1
  return (num / fromRate) * toRate
}

const EXPENSE_CATEGORIES = [
  'Food & drink',
  'Groceries',
  'Transport',
  'Housing',
  'Sports',
  'Utilities',
  'Entertainment',
  'Savings Goals',
  'Other',
]

const DEFAULT_SCHEDULE_CATEGORIES = [
  'Food & drink',
  'Transport',
  'Groceries',
  'Savings Goals',
]

const CATEGORY_WEIGHTS = {
  'Food & drink': 0.45,
  Transport: 0.25,
  Groceries: 0.2,
  'Savings Goals': 0.1,
  Housing: 0.35,
  Sports: 0.1,
  Utilities: 0.15,
  Entertainment: 0.1,
  Other: 0.1,
}

const INCOME_CATEGORIES = ['Income']

const FAQ_ITEMS = [
  { id: 'commands', label: '/ribbit', question: '/ribbit', answer: null },
  {
    id: 'schedule',
    label: 'Plan a budget schedule',
    question: '__OPEN_SCHEDULE__',
    answer: null,
  },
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

const DEFAULT_WELCOME_CHIPS = [
  { label: 'Where did my money go?', prompt: 'Where did my money go this month?' },
  { label: 'Plan a budget schedule', prompt: '__OPEN_SCHEDULE__' },
  { label: 'Can I afford RM250?', prompt: 'Can I afford RM250?' },
  { label: 'Log an expense', prompt: 'Spent RM18.50 on lunch' },
  { label: 'Pin a location', prompt: '__PIN_PROMPT__' },
]

const WELCOME_TEXT =
  "Ribbit! 🐸 Hey there, I'm Ribbit—your FroggyBank AI buddy. Chat with me anytime, type /ribbit for commands, tap a Quick FAQ, or end feedback with ***(for FroggyBank)***."

const RIBBIT_COMMANDS_TEXT = `Ribbit! 🐸 Available commands:
- /ribbit — Show this command list
- /schedule — Plan a budget schedule (7 or 30 days)
- /schedule7d — Start 7-day weekly budget schedule setup
- /schedule30d — Start 30-day monthly budget schedule setup`

function toLocalDateKey(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatShortDate(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}


function dayLabel(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  if (!y || !m || !d) return String(dateKey || '')
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${d} ${months[m - 1]}`
}

const todayDateKey = () => toLocalDateKey(new Date())

function shiftDateKey(key, days) {
  const [y, m, d] = String(key).split('-').map(Number)
  return toLocalDateKey(new Date(y, m - 1, d + days))
}

// First booked span touching [startKey, startKey + horizon - 1], or null
function findSpanClash(spans, startKey, horizon) {
  const endKey = shiftDateKey(startKey, horizon - 1)
  return spans.find((s) => startKey <= s.endKey && endKey >= s.startKey) || null
}

// First date on or after fromKey where the whole horizon is free
function firstFreeStart(spans, horizon, fromKey = todayDateKey()) {
  let key = fromKey
  let clash = findSpanClash(spans, key, horizon)
  while (clash) {
    key = shiftDateKey(clash.endKey, 1)
    clash = findSpanClash(spans, key, horizon)
  }
  return key
}

function describeClash(clash, startKey, horizon) {
  const range = `${dayLabel(clash.startKey)}–${dayLabel(clash.endKey)}`
  return startKey >= clash.startKey && startKey <= clash.endKey
    ? `${dayLabel(startKey)} is already occupied by "${clash.title}" (${range}).`
    : `A ${horizon}-day plan from ${dayLabel(startKey)} would run into "${clash.title}" (${range}).`
}

function toSpan(schedule, title) {
  const rows = Array.isArray(schedule?.rows) ? schedule.rows : []
  const startKey = rows[0]?.dateKey
  if (!startKey) return null
  const last = rows[rows.length - 1]
  const isMonthly = schedule.horizon_days === 30
  const endKey = last.endKey || (isMonthly ? shiftDateKey(last.dateKey, 6) : last.dateKey)
  return { title: title || schedule.title || 'another schedule', startKey, endKey }
}

// Every date already taken by a saved schedule or the unsaved draft
async function loadBookedSpans() {
  const { data: sessionData } = await supabase.auth.getSession()
  const uid = sessionData?.session?.user?.id
  let list = []
  if (uid) {
    const { data, error } = await supabase.from('ribbit_schedules').select('*').eq('user_id', uid)
    if (!error && data) list = data
    else {
      try {
        list = JSON.parse(localStorage.getItem(`froggybank_ribbit_schedules_${uid}`) || '[]')
      } catch {}
    }
  }
  const spans = list.map((s) => toSpan(s)).filter(Boolean)
  try {
    const draft = JSON.parse(
      sessionStorage.getItem(SCHEDULE_DRAFT_KEY) ||
        localStorage.getItem(SCHEDULE_DRAFT_KEY) ||
        'null'
    )
    // A draft that has since been saved is already in the list above
    const savedAlready = list.some((s) => s.id === draft?.id)
    if (draft && !savedAlready && (!draft.userId || draft.userId === uid)) {
      const span = toSpan(draft, `${draft.title} (draft)`)
      if (span) spans.push(span)
    }
  } catch {}
  return spans
}

function buildScheduleDraftFromIntake({
  horizonDays = 7,
  categories = DEFAULT_SCHEDULE_CATEGORIES,
  incomeAmount = 1700,
  startDateKey,
}) {
  const horizon = horizonDays === 30 ? 30 : 7
  const activeCats =
    Array.isArray(categories) && categories.length > 0
      ? categories
      : DEFAULT_SCHEDULE_CATEGORIES
  const totalBudget = Math.max(10, Number(incomeAmount) || (horizon === 30 ? 1700 : 350))
  const weightSum =
    activeCats.reduce((s, c) => s + (CATEGORY_WEIGHTS[c] || 0.15), 0) || 1

  const isMonthly = horizon === 30
  const periodCount = isMonthly ? 4 : 7
  const [y, m, d] = String(startDateKey || todayDateKey()).split('-').map(Number)
  const baseStart = new Date(y, m - 1, d)

  const rows = Array.from({ length: periodCount }, (_, idx) => {
    const startDate = new Date(baseStart)
    startDate.setDate(baseStart.getDate() + (isMonthly ? idx * 7 : idx))
    // 30-day plans: weeks of 7, 7, 7 and 9 days = exactly 30
    const dayCount = isMonthly ? (idx === 3 ? 9 : 7) : 1
    const endDate = new Date(startDate)
    endDate.setDate(startDate.getDate() + dayCount - 1)

    const dateKey = toLocalDateKey(startDate)
    const endKey = toLocalDateKey(endDate)
    const periodBudget = (totalBudget * dayCount) / horizon

    const allocations = activeCats.map((category) => ({
      category,
      planned: Number(
        ((periodBudget * (CATEGORY_WEIGHTS[category] || 0.15)) / weightSum).toFixed(4)
      ),
    }))

    return {
      id: `period-${idx}-${dateKey}`,
      dateKey,
      endKey,
      periodLabel: isMonthly ? `Week ${idx + 1}` : `Day ${idx + 1}`,
      rangeLabel: isMonthly
        ? `${formatShortDate(dateKey)} – ${formatShortDate(endKey)}`
        : formatShortDate(dateKey),
      allocations,
      manualActual: null,
    }
  })

  return {
    id: `draft-${horizon}d-${Date.now()}`,
    title: `Ribbit ${horizon}-Day Budget Outline`,
    horizon_days: horizon,
    incomeBasis: totalBudget,
    selectedCategories: activeCats,
    rows,
  }
}

function renderRibbitText(text = '') {
  if (!text) return null
  const parts = String(text).split(/(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('***') && part.endsWith('***') && part.length > 6) {
      return (
        <strong key={i} className="font-bold italic">
          {part.slice(3, -3)}
        </strong>
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <span key={i}>{part}</span>
  })
}

function buildMemorySummary(msgs = []) {
  const relevant = msgs
    .filter(
      (m) =>
        !String(m.id || '').startsWith('welcome') &&
        typeof m.text === 'string' &&
        m.text.trim()
    )
    .slice(-6)
    .map((m) => {
      const tag = m.role === 'user' ? 'User' : 'Ribbit'
      const compact = m.text.replace(/\s+/g, ' ').trim().slice(0, 90)
      return `${tag}: ${compact}`
    })
  return relevant.join(' | ').slice(0, 450)
}

export default function RibbitWidget({
  user,
  displayName = 'User',
  isDark = false,
  currency = 'MYR',
  isGpsEnabled = false,
  isPushEnabled = false,
  spendingSummary = null,
  onPinLocation,
  onCreateGoal,
  onLogTransaction,
  onToast,
}) {
  const router = useRouter()
  const activeCurrency = EXCHANGE_RATES[String(currency || 'MYR').toUpperCase()]
    ? String(currency).toUpperCase()
    : 'MYR'
  const currencySymbol = getCurrencySymbol(activeCurrency)

  const archiveAccountId = user?.id || user?.email || 'guest'
  const archiveStorageKey = `froggybank_ribbit_archive_${archiveAccountId}`

  const [isOpen, setIsOpen] = useState(false)
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [showAllFaq, setShowAllFaq] = useState(false)
  const [hiddenChipsByMsg, setHiddenChipsByMsg] = useState({})
  const [input, setInput] = useState('')
  const [loadingChat, setLoadingChat] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [pinningKey, setPinningKey] = useState(null)
  const [pinCategories, setPinCategories] = useState({})
  const [copiedKey, setCopiedKey] = useState(null)
  const [goalDrafts, setGoalDrafts] = useState({})
  const [creatingGoalMsgId, setCreatingGoalMsgId] = useState(null)
  const [txDrafts, setTxDrafts] = useState({})
  const [loggingTxMsgId, setLoggingTxMsgId] = useState(null)
  const [scheduleDrafts, setScheduleDrafts] = useState({})
  const [userCoords, setUserCoords] = useState(null)
  const [dateToast, setDateToast] = useState(null)
  const dateToastTimerRef = useRef(null)

  const showDateToast = (message, title = 'Date Occupied') => {
    clearTimeout(dateToastTimerRef.current)
    setDateToast({ title, message })
    dateToastTimerRef.current = setTimeout(() => setDateToast(null), 4500)
  }
  const [lastMessage, setLastMessage] = useState('')
  const [lastReply, setLastReply] = useState('')
  const [canEscalate, setCanEscalate] = useState(false)
  const [casualCount, setCasualCount] = useState(0)
  const [archivedThreads, setArchivedThreads] = useState([])
  const [memorySummary, setMemorySummary] = useState('')
  const [showArchivePanel, setShowArchivePanel] = useState(false)
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'ribbit',
      text: WELCOME_TEXT,
      chips: DEFAULT_WELCOME_CHIPS,
    },
  ])

  const [pos, setPos] = useState({ x: 20, y: 20 })
  const [posReady, setPosReady] = useState(false)
  const [viewportBox, setViewportBox] = useState({
    top: 0,
    left: 0,
    width: 390,
    height: 780,
    keyboardOpen: false,
  })

  const draggingRef = useRef(false)
  const movedRef = useRef(false)
  const startRef = useRef({ pointerX: 0, pointerY: 0, origX: 0, origY: 0 })
  const messagesEndRef = useRef(null)
  const messageRefs = useRef({})
  const pendingScrollIdRef = useRef(null)
  const chatAbortRef = useRef(null)
  const activeAccountRef = useRef(archiveAccountId)

  useEffect(() => {
    const accountChanged = activeAccountRef.current !== archiveAccountId
    activeAccountRef.current = archiveAccountId

    if (accountChanged) {
      chatAbortRef.current?.abort()
      setLoadingChat(false)
      setShowArchivePanel(false)
      setArchivedThreads([])
      setMemorySummary('')
      setCasualCount(0)
      setCanEscalate(false)
      setHiddenChipsByMsg({})
      setScheduleDrafts({})
      setGoalDrafts({})
      setTxDrafts({})
      setPinCategories({})
      setMessages([
        {
          id: 'welcome',
          role: 'ribbit',
          text: WELCOME_TEXT,
          chips: DEFAULT_WELCOME_CHIPS,
        },
      ])
    }

    if (typeof window === 'undefined') return
    try {
      const raw = localStorage.getItem(archiveStorageKey)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        setArchivedThreads(parsed.slice(0, 3))
        if (parsed[0]?.summary) {
          setMemorySummary(String(parsed[0].summary).slice(0, 450))
        }
      }
    } catch {}
  }, [archiveAccountId, archiveStorageKey])

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort()
    }
  }, [])

  const clampPos = (x, y) => {
    const size = 56
    const maxX = Math.max(8, window.innerWidth - size - 8)
    const maxY = Math.max(8, window.innerHeight - size - 8)
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    }
  }

  useEffect(() => {
    if (!isGpsEnabled || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setUserCoords(null)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => setUserCoords({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setUserCoords(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    )
  }, [isGpsEnabled, isOpen])

  useEffect(() => {
    const updateViewportAndBubble = () => {
      const vv = window.visualViewport
      const vpTop = vv ? vv.offsetTop : 0
      const vpLeft = vv ? vv.offsetLeft : 0
      const vpWidth = vv ? vv.width : window.innerWidth
      const vpHeight = vv ? vv.height : window.innerHeight
      const keyboardOpen = window.innerHeight - vpHeight - vpTop > 120

      setViewportBox({
        top: vpTop,
        left: vpLeft,
        width: vpWidth,
        height: vpHeight,
        keyboardOpen,
      })

      const size = 56
      const rightMargin = 16
      const bottomMargin = window.innerWidth < 640 ? 104 : 28
      setPos(
        clampPos(
          window.innerWidth - size - rightMargin,
          window.innerHeight - size - bottomMargin
        )
      )
      setPosReady(true)
    }

    updateViewportAndBubble()
    window.addEventListener('resize', updateViewportAndBubble)
    window.visualViewport?.addEventListener('resize', updateViewportAndBubble)
    window.visualViewport?.addEventListener('scroll', updateViewportAndBubble)

    return () => {
      window.removeEventListener('resize', updateViewportAndBubble)
      window.visualViewport?.removeEventListener('resize', updateViewportAndBubble)
      window.visualViewport?.removeEventListener('scroll', updateViewportAndBubble)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return

    if (pendingScrollIdRef.current) {
      const targetId = pendingScrollIdRef.current
      pendingScrollIdRef.current = null
      requestAnimationFrame(() => {
        messageRefs.current[targetId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
      })
      return
    }

    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isOpen, loadingChat, viewportBox.height])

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

  const handleClose = () => {
    setIsOpen(false)
    setIsFullScreen(false)
  }

  // No horizon given: ask 7 or 30 days first
  const startScheduleIntake = (horizonDays) => {
    const horizon = horizonDays === 30 ? 30 : 7
    const askHorizon = !horizonDays
    const msgId = `sched-intake-${Date.now()}`

    setScheduleDrafts((prev) => ({
      ...prev,
      [msgId]: {
        step: askHorizon ? 'horizon' : 'categories',
        horizonDays: horizon,
        categories: [...DEFAULT_SCHEDULE_CATEGORIES],
        income: '',
        error: '',
      },
    }))

    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        role: 'ribbit',
        text: askHorizon
          ? "Ribbit! 🐸 Let's plan your budget schedule. First, how long should it be?"
          : `Ribbit! 🐸 Let's build your **${horizon}-day budget schedule**. Tick the expense categories you want in every day/week (defaults are already checked—feel free to uncheck any):`,
        scheduleIntake: {
          horizonDays: horizon,
          state: 'active',
        },
      },
    ])
  }

  const updateScheduleDraft = (msgId, patch) => {
    setScheduleDrafts((prev) => {
      const current = prev[msgId] || {
        step: 'categories',
        horizonDays: 7,
        categories: [...DEFAULT_SCHEDULE_CATEGORIES],
        income: '',
        error: '',
      }
      return { ...prev, [msgId]: { ...current, ...patch } }
    })
  }

  const toggleScheduleCategory = (msgId, cat) => {
    setScheduleDrafts((prev) => {
      const current = prev[msgId] || {
        step: 'categories',
        horizonDays: 7,
        categories: [...DEFAULT_SCHEDULE_CATEGORIES],
        income: '',
        error: '',
      }
      const exists = current.categories.includes(cat)
      const nextCats = exists
        ? current.categories.filter((c) => c !== cat)
        : [...current.categories, cat]
      return {
        ...prev,
        [msgId]: { ...current, categories: nextCats, error: '' },
      }
    })
  }

  const handleConfirmScheduleCategories = (msgId) => {
    const draft = scheduleDrafts[msgId]
    if (!draft || !draft.categories?.length) {
      updateScheduleDraft(msgId, { error: 'Tick at least one expense category.' })
      return
    }
    updateScheduleDraft(msgId, { step: 'income', error: '' })
  }

  const handleConfirmScheduleIncome = (msgId) => {
    const draft = scheduleDrafts[msgId]
    const num = parseFloat(draft?.income)
    if (!Number.isFinite(num) || num <= 0) {
      updateScheduleDraft(msgId, { error: 'Enter a valid income/budget amount greater than 0.' })
      return
    }
    updateScheduleDraft(msgId, { step: 'date', error: '' })
    prepareStartDate(msgId, draft.horizonDays, draft.startDate)
  }

  // Load booked dates and default to the first start that fits
  const prepareStartDate = async (msgId, horizon, current) => {
    updateScheduleDraft(msgId, { booked: null })
    try {
      const booked = await loadBookedSpans()
      const key = current && current >= todayDateKey() ? current : todayDateKey()
      updateScheduleDraft(msgId, {
        booked,
        startDate: findSpanClash(booked, key, horizon) ? firstFreeStart(booked, horizon, key) : key,
      })
    } catch {
      updateScheduleDraft(msgId, {
        step: 'income',
        error: "Couldn't check your booked dates. Please try again.",
      })
    }
  }

  const pickIntakeDate = (msgId, draft, key) => {
    if (!key) return
    const clash = key >= '2000' && findSpanClash(draft.booked, key, draft.horizonDays)
    if (!clash) return updateScheduleDraft(msgId, { startDate: key })
    const next = firstFreeStart(draft.booked, draft.horizonDays, key)
    updateScheduleDraft(msgId, { startDate: next })
    showDateToast(`${describeClash(clash, key, draft.horizonDays)} Moved to ${dayLabel(next)}.`)
  }

  const handleCreateScheduleFromDraft = async (msgId) => {
    const draft = scheduleDrafts[msgId]
    if (!draft) return

    // Check again: a plan may have been saved since the date was picked
    let booked
    try {
      booked = await loadBookedSpans()
    } catch {
      showDateToast("Couldn't check your booked dates. Please try again.", 'Ribbit')
      return
    }
    const clash = findSpanClash(booked, draft.startDate, draft.horizonDays)
    if (clash) {
      showDateToast(describeClash(clash, draft.startDate, draft.horizonDays))
      updateScheduleDraft(msgId, {
        step: 'date',
        booked,
        startDate: firstFreeStart(booked, draft.horizonDays, draft.startDate),
      })
      return
    }

    const { data: sessionData } = await supabase.auth.getSession()
    const amount = Math.max(1, parseFloat(draft.income) || 1700)
    const payload = {
      ...buildScheduleDraftFromIntake({
        horizonDays: draft.horizonDays,
        categories: draft.categories,
        incomeAmount: amount,
        startDateKey: draft.startDate,
      }),
      userId: sessionData?.session?.user?.id,
      currency: activeCurrency,
      incomeBasis: amount,
      createdAt: Date.now(),
    }

    if (typeof window !== 'undefined') {
      try {
        const serialized = JSON.stringify(payload)
        sessionStorage.setItem(SCHEDULE_DRAFT_KEY, serialized)
        localStorage.setItem(SCHEDULE_DRAFT_KEY, serialized)
      } catch {}
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.scheduleIntake
          ? { ...m, scheduleIntake: { ...m.scheduleIntake, state: 'created' } }
          : m
      )
    )
    setIsOpen(false)
    setIsFullScreen(false)

    const url = `/ribbit/schedule?currency=${encodeURIComponent(activeCurrency)}&draft=${encodeURIComponent(payload.id)}`
    router.push(url)
  }

  const handleResetChat = () => {
    chatAbortRef.current?.abort()
    chatAbortRef.current = null
    setLoadingChat(false)
    setSendingEmail(false)
    setCanEscalate(false)
    setCasualCount(0)
    setShowArchivePanel(false)
    setHiddenChipsByMsg({})
    setScheduleDrafts({})
    setGoalDrafts({})
    setTxDrafts({})
    setPinCategories({})

    const hasHistory = messages.some((m) => !String(m.id || '').startsWith('welcome'))
    let nextSummary = memorySummary

    if (hasHistory) {
      const summary = buildMemorySummary(messages)
      nextSummary = summary || memorySummary
      const snapshot = {
        id: `arch-${Date.now()}`,
        refreshedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        summary: nextSummary,
        messages: messages
          .filter((m) => !String(m.id || '').startsWith('welcome'))
          .slice(-20)
          .map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            txAction: m.txAction,
            goalAction: m.goalAction,
            pinAction: m.pinAction,
          })),
      }
      setArchivedThreads((prev) => {
        const updated = [snapshot, ...prev].slice(0, 3)
        try {
          localStorage.setItem(archiveStorageKey, JSON.stringify(updated))
        } catch {}
        return updated
      })
      setMemorySummary(nextSummary)
    }

    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'ribbit',
        text: hasHistory
          ? 'Ribbit! 🐸 Fresh view—I kept your previous chat memory. Tap "Previous chat" anytime to read or restore it.'
          : WELCOME_TEXT,
        chips: hasHistory
          ? [
              { label: 'Previous chat', prompt: '__OPEN_ARCHIVE__' },
              ...DEFAULT_WELCOME_CHIPS,
            ]
          : DEFAULT_WELCOME_CHIPS,
      },
    ])
    onToast?.('Refreshed view; previous chat & memory kept.', 'Refreshed')
  }

  const handleRestoreLatestArchive = () => {
    const latest = archivedThreads[0]
    if (!latest?.messages?.length) return
    setMessages(latest.messages)
    setShowArchivePanel(false)
    onToast?.('Restored previous chat thread.', 'Restored')
  }

  const openPinPromptChip = () => {
    setMessages((prev) => [
      ...prev,
      {
        id: `pin-ask-${Date.now()}`,
        role: 'ribbit',
        text: 'Ribbit! 🐸 Which place name or address should I look up to pin? (e.g. "Pin McDonald\'s Bandar Puteri")',
        chips: [
          { label: "Pin McDonald's Bandar Puteri", prompt: "Pin McDonald's Bandar Puteri" },
          { label: 'Pin IOI Puchong Jaya LRT', prompt: 'Pin IOI Puchong Jaya LRT' },
          { label: 'Log an expense', prompt: `Spent ${currencySymbol}18.50 on lunch` },
        ],
      },
    ])
  }

  const openDraftTransactionChip = (promptText = '') => {
    const isIncome = /^(?:got|received|earned|log\s+income|income)\b/i.test(promptText.trim())
    const amountMatch = promptText.match(/(?:myr|rm|usd|\$|¥|£|฿)?\s*(\d+(?:\.\d{1,2})?)/i)
    const noteMatch = promptText.match(/\b(?:on|for)\s+(.+)$/i)
    const id = `r-draft-${Date.now()}`

    setMessages((prev) => [
      ...prev,
      {
        id,
        role: 'ribbit',
        text: 'Ribbit! 🐸 Fill in the amount, description, and category, then tap Log.',
        txAction: {
          kind: 'LOG_TRANSACTION',
          status: 'ready_to_confirm',
          type: isIncome ? 'income' : 'expense',
          amount: amountMatch ? Number(amountMatch[1]) : '',
          category: isIncome ? 'Income' : 'Food & drink',
          note: noteMatch ? noteMatch[1].trim() : '',
          currency: activeCurrency,
          state: 'pending',
        },
      },
    ])
  }

  const handleChipAction = (chip) => {
    if (!chip?.prompt) return
    if (chip.prompt === '__OPEN_ARCHIVE__') {
      setShowArchivePanel((prev) => !prev)
      return
    }
    if (chip.prompt === '__OPEN_SCHEDULE__') {
      startScheduleIntake()
      return
    }
    if (chip.prompt === '__OPEN_SCHEDULE_7D__') {
      startScheduleIntake(7)
      return
    }
    if (chip.prompt === '__OPEN_SCHEDULE_30D__') {
      startScheduleIntake(30)
      return
    }
    if (chip.prompt === '__PIN_PROMPT__') {
      openPinPromptChip()
      return
    }
    if (/^(?:spent|paid|bought|got|received|earned|log\s+(?:expense|income))\b/i.test(chip.prompt.trim())) {
      openDraftTransactionChip(chip.prompt)
      return
    }
    sendPrompt(chip.prompt, messages.slice(-6))
  }

  const buildContext = () => ({
    isAndroid: typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent),
    isGpsEnabled,
    isPushEnabled,
    theme: isDark ? 'dark' : 'light',
    currency: activeCurrency,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    ...(userCoords ? { lat: userCoords.lat, lng: userCoords.lng } : {}),
  })

  const getDistanceLabel = (cand) => {
    if (typeof cand.distanceMeters === 'number' && Number.isFinite(cand.distanceMeters)) {
      return cand.distanceMeters < 1000
        ? `${Math.round(cand.distanceMeters)} m away`
        : `${(cand.distanceMeters / 1000).toFixed(1)} km away`
    }
    if (!userCoords || !Number.isFinite(cand.lat) || !Number.isFinite(cand.lng)) return null
    const R = 6371e3
    const dLat = ((cand.lat - userCoords.lat) * Math.PI) / 180
    const dLon = ((cand.lng - userCoords.lng) * Math.PI) / 180
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((userCoords.lat * Math.PI) / 180) *
        Math.cos((cand.lat * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2
    const meters = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    return meters < 1000 ? `${Math.round(meters)} m away` : `${(meters / 1000).toFixed(1)} km away`
  }

  const sendPrompt = async (trimmed, historySlice) => {
    if (trimmed === '__OPEN_ARCHIVE__') {
      setShowArchivePanel((prev) => !prev)
      return
    }
    if (trimmed === '__OPEN_SCHEDULE__') {
      startScheduleIntake()
      return
    }
    if (trimmed === '__OPEN_SCHEDULE_7D__') {
      startScheduleIntake(7)
      return
    }
    if (trimmed === '__OPEN_SCHEDULE_30D__') {
      startScheduleIntake(30)
      return
    }
    if (trimmed === '__PIN_PROMPT__') {
      openPinPromptChip()
      return
    }

    if (/^\/ribbit$/i.test(trimmed)) {
      const now = Date.now()
      setMessages((prev) => [
        ...prev,
        { id: `u-${now}`, role: 'user', text: trimmed },
        {
          id: `r-cmd-${now + 1}`,
          role: 'ribbit',
          text: RIBBIT_COMMANDS_TEXT,
          chips: [
            { label: 'Plan a budget schedule', prompt: '__OPEN_SCHEDULE__' },
          ],
        },
      ])
      return
    }

    const scheduleMatch = trimmed.match(/^\/schedule([^\s]*)$/i)
    if (scheduleMatch) {
      const suffix = (scheduleMatch[1] || '').trim().toLowerCase()
      if (!suffix) {
        startScheduleIntake()
        return
      }
      if (suffix === '7d') {
        startScheduleIntake(7)
        return
      }
      if (suffix === '30d') {
        startScheduleIntake(30)
        return
      }
      const now = Date.now()
      setMessages((prev) => [
        ...prev,
        { id: `u-${now}`, role: 'user', text: trimmed },
        {
          id: `r-sched-err-${now + 1}`,
          role: 'ribbit',
          text: `Ribbit! 🐸 "${trimmed}" isn't valid—use **/schedule7d** for weekly or **/schedule30d** for monthly, or tap an option below.`,
          chips: [
            { label: 'Plan a budget schedule', prompt: '__OPEN_SCHEDULE__' },
          ],
        },
      ])
      return
    }

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed }
    setMessages((prev) => [...prev, userMsg])
    setLastMessage(trimmed)
    setLoadingChat(true)

    chatAbortRef.current?.abort()
    const controller = new AbortController()
    chatAbortRef.current = controller
    const timeoutId = setTimeout(() => controller.abort(), 14000)

    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: historySlice,
          memorySummary,
          mode: 'chat',
          userEmail: user?.email || '',
          userName: displayName,
          context: buildContext(),
          spendingSummary,
          casualCount,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        const errText = withFrogEmoji(data.error || 'Ribbit could not reply right now.')
        setMessages((prev) => [
          ...prev,
          { id: `e-${Date.now()}`, role: 'ribbit', text: errText },
        ])
        setCanEscalate(true)
      } else {
        const replyText = withFrogEmoji(data.reply || '')
        setLastReply(replyText)
        setCanEscalate(Boolean(data.shouldOfferEscalation))
        if (typeof data.nextCasualCount === 'number') {
          setCasualCount(data.nextCasualCount)
        }

        const pinAction =
          data.proposedAction?.kind === 'PIN_LOCATION' &&
          data.proposedAction?.status === 'ready_to_confirm' &&
          Array.isArray(data.proposedAction?.candidates) &&
          data.proposedAction.candidates.length > 0
            ? { ...data.proposedAction, state: 'pending', pinnedName: null }
            : null

        const goalAction =
          data.proposedAction?.kind === 'CREATE_GOAL' &&
          data.proposedAction?.status === 'ready_to_confirm'
            ? { ...data.proposedAction, state: 'pending' }
            : null

        const txAction =
          data.proposedAction?.kind === 'LOG_TRANSACTION' &&
          data.proposedAction?.status === 'ready_to_confirm'
            ? {
                ...data.proposedAction,
                category:
                  data.proposedAction.type === 'income'
                    ? 'Income'
                    : data.proposedAction.category || 'Food & drink',
                currency: data.proposedAction.currency || activeCurrency,
                state: 'pending',
              }
            : null

        const isDisengaged = isDisengageOrAckMessage(trimmed)
        const chips =
          isDisengaged || !Array.isArray(data.suggestedChips)
            ? []
            : data.suggestedChips.slice(0, 6)

        setMessages((prev) => [
          ...prev,
          {
            id: `r-${Date.now()}`,
            role: 'ribbit',
            text: replyText,
            pinAction,
            goalAction,
            txAction,
            chips,
          },
        ])
      }
    } catch (err) {
      const timedOut = err?.name === 'AbortError'
      setMessages((prev) => [
        ...prev,
        {
          id: `n-${Date.now()}`,
          role: 'ribbit',
          text: timedOut
            ? 'Ribbit took too long to respond 🐸—try again or tap Refresh above.'
            : 'Network hiccup 🐸! You can still send your message to the developer below.',
        },
      ])
      setCanEscalate(true)
    } finally {
      clearTimeout(timeoutId)
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null
      }
      setLoadingChat(false)
    }
  }

  const handleSelectFaq = async (faq) => {
    if (faq.answer === null) {
      await sendPrompt(faq.question, messages.slice(-6))
      return
    }
    const now = Date.now()
    const questionId = `faq-q-${now}`
    const answerText = withFrogEmoji(faq.answer)
    pendingScrollIdRef.current = questionId
    setMessages((prev) => [
      ...prev,
      { id: questionId, role: 'user', text: faq.question },
      { id: `faq-a-${now + 1}`, role: 'ribbit', text: answerText },
    ])
    setLastMessage(faq.question)
    setLastReply(answerText)
    setCanEscalate(true)
    setCasualCount(0)
  }

  const handleAskRibbit = async (e) => {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed || loadingChat) return
    const historyToSend = messages.slice(-6)
    setInput('')
    await sendPrompt(trimmed, historyToSend)
  }

  const getGoalDraft = (msg) =>
    goalDrafts[msg.id] || {
      title: msg.goalAction?.title || 'New Goal',
      icon: msg.goalAction?.icon || '🎯',
      target: msg.goalAction?.targetAmount ? String(msg.goalAction.targetAmount) : '',
      hasTimeLimit: Boolean(msg.goalAction?.hasTimeLimit),
      durationMode: msg.goalAction?.durationMode || '30d',
      customDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    }

  const updateGoalDraft = (msgId, msg, patch) => {
    setGoalDrafts((prev) => ({
      ...prev,
      [msgId]: { ...getGoalDraft(msg), ...patch },
    }))
  }

  const handleConfirmCreateGoal = async (msg) => {
    if (!msg?.goalAction || creatingGoalMsgId) return
    const draft = getGoalDraft(msg)
    const targetNum = parseFloat(draft.target)
    if (!Number.isFinite(targetNum) || targetNum <= 0) {
      onToast?.('Enter a target amount greater than 0.', 'Missing Amount')
      return
    }

    let deadline = null
    if (draft.hasTimeLimit) {
      if (draft.durationMode === 'custom' && draft.customDate) {
        deadline = new Date(`${draft.customDate}T23:59:59`).toISOString()
      } else {
        const days = draft.durationMode === '7d' ? 7 : draft.durationMode === '90d' ? 90 : 30
        deadline = new Date(Date.now() + days * 86400000).toISOString()
      }
    }

    setCreatingGoalMsgId(msg.id)
    try {
      if (typeof onCreateGoal === 'function') {
        await onCreateGoal({
          title: draft.title.trim() || msg.goalAction.title,
          icon: draft.icon || '🎯',
          target: targetNum,
          deadline,
        })
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id && m.goalAction
            ? {
                ...m,
                goalAction: {
                  ...m.goalAction,
                  state: 'created',
                  title: draft.title.trim() || m.goalAction.title,
                  targetAmount: targetNum,
                },
              }
            : m
        )
      )
      onToast?.(
        `Created "${draft.title}" (${currencySymbol}${targetNum.toFixed(2)}).`,
        'Goal Created'
      )
    } catch (err) {
      onToast?.(err?.message || 'Could not create goal.', 'Error')
    } finally {
      setCreatingGoalMsgId(null)
    }
  }

  const handleDismissGoalAction = (msgId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.goalAction
          ? { ...m, goalAction: { ...m.goalAction, state: 'dismissed' } }
          : m
      )
    )
  }

  const getTxDraft = (msg) => {
    const type = msg.txAction?.type || 'expense'
    const defaultCategory = type === 'income' ? 'Income' : 'Other'
    const existing = txDrafts[msg.id]
    if (!existing) {
      return {
        type,
        amount: msg.txAction?.amount ? String(msg.txAction.amount) : '',
        category: msg.txAction?.category || defaultCategory,
        note: msg.txAction?.note || '',
        currency: msg.txAction?.currency || activeCurrency,
      }
    }
    return {
      ...existing,
      category:
        existing.type === 'income'
          ? 'Income'
          : existing.category === 'Income'
          ? 'Food & drink'
          : existing.category,
    }
  }

  const updateTxDraft = (msgId, msg, patch) => {
    setTxDrafts((prev) => {
      const current = getTxDraft(msg)
      const next = { ...current, ...patch }
      if (patch.type === 'income') {
        next.category = 'Income'
      } else if (patch.type === 'expense' && next.category === 'Income') {
        next.category = 'Food & drink'
      }
      return { ...prev, [msgId]: next }
    })
  }

  const handleConfirmLogTx = async (msg) => {
    if (!msg?.txAction || loggingTxMsgId) return
    const draft = getTxDraft(msg)
    const amountNum = parseFloat(draft.amount)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      onToast?.('Enter an amount greater than 0.', 'Missing Amount')
      return
    }
    const category = draft.type === 'income' ? 'Income' : draft.category
    const draftCurr = String(draft.currency || activeCurrency).toUpperCase()
    const normalizedAmount =
      draftCurr === activeCurrency
        ? amountNum
        : Number(convertCurrencyAmount(amountNum, draftCurr, activeCurrency).toFixed(2))

    setLoggingTxMsgId(msg.id)
    try {
      if (typeof onLogTransaction === 'function') {
        await onLogTransaction({
          type: draft.type,
          amount: normalizedAmount,
          category,
          note: draft.note.trim() || category,
          currency: activeCurrency,
        })
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id && m.txAction
            ? {
                ...m,
                txAction: {
                  ...m.txAction,
                  state: 'logged',
                  type: draft.type,
                  amount: normalizedAmount,
                  category,
                  currency: activeCurrency,
                },
              }
            : m
        )
      )
      onToast?.(
        `Logged ${draft.type}: ${getCurrencySymbol(activeCurrency)}${normalizedAmount.toFixed(2)}.`,
        'Logged'
      )
    } catch (err) {
      onToast?.(err?.message || 'Could not log transaction.', 'Error')
    } finally {
      setLoggingTxMsgId(null)
    }
  }

  const handleDismissTxAction = (msgId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.txAction
          ? { ...m, txAction: { ...m.txAction, state: 'dismissed' } }
          : m
      )
    )
  }

  const handleCopyAddress = async (address, key) => {
    if (!address) return
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(address)
      } else {
        const ta = document.createElement('textarea')
        ta.value = address
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedKey(key)
      onToast?.('Address copied.', 'Copied')
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {
      onToast?.('Long-press address to copy.', 'Copy')
    }
  }

  const handleConfirmPinCandidate = async (msgId, candidate, idx) => {
    if (!candidate || pinningKey) return
    const key = `${msgId}-${idx}`
    const chosenCategory = pinCategories[key] || candidate.category || 'Food & drink'
    setPinningKey(key)

    try {
      if (typeof onPinLocation === 'function') {
        await onPinLocation({ ...candidate, category: chosenCategory })
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.pinAction
            ? {
                ...m,
                pinAction: {
                  ...m.pinAction,
                  state: 'pinned',
                  pinnedName: candidate.name,
                },
              }
            : m
        )
      )
      onToast?.(`Pinned "${candidate.name}" (${chosenCategory}).`, 'Pinned')
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `pin-err-${Date.now()}`,
          role: 'ribbit',
          text: withFrogEmoji(err?.message || 'Could not pin spot.'),
        },
      ])
    } finally {
      setPinningKey(null)
    }
  }

  const handleDismissPinAction = (msgId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.pinAction
          ? { ...m, pinAction: { ...m.pinAction, state: 'dismissed' } }
          : m
      )
    )
  }

  const handleNotWantedPinAction = (msgId, queryText = '') => {
    setMessages((prev) => [
      ...prev.map((m) =>
        m.id === msgId && m.pinAction
          ? { ...m, pinAction: { ...m.pinAction, state: 'dismissed' } }
          : m
      ),
      {
        id: `pin-maps-${Date.now()}`,
        role: 'ribbit',
        text: `Ribbit! 🐸 No worries${queryText ? `—if none of those matches fit "${queryText}"` : ''}, head to the **Nearby** page and tap **Search on Google Maps**:\n1. Open the **Nearby** page in FroggyBank.\n2. Tap **Search on Google Maps** and look up the exact spot.\n3. Copy the address from Google Maps, hop back to FroggyBank, and paste/add it in.`,
      },
    ])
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
          memorySummary,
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
            text: withFrogEmoji(data.error || 'Send failed.'),
          },
        ])
      } else {
        setCanEscalate(false)
        setMessages((prev) => [
          ...prev,
          {
            id: `em-ok-${Date.now()}`,
            role: 'ribbit',
            text: withFrogEmoji(data.reply),
          },
        ])
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `em-net-${Date.now()}`,
          role: 'ribbit',
          text: 'Network error sending email. 🐸',
        },
      ])
    } finally {
      setSendingEmail(false)
    }
  }

  const modalHeight = Math.max(280, Math.min(540, Math.round(viewportBox.height - 32)))
  const visibleFaq = showAllFaq ? FAQ_ITEMS : FAQ_ITEMS.slice(0, 3)

  return (
    <>
      {dateToast && (
        <div
          role="status"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 16px)' }}
          className="fixed right-4 left-4 sm:left-auto z-[70] sm:max-w-sm"
        >
          <div
            className={`px-3.5 py-2.5 rounded-2xl border shadow-xl flex items-center justify-between gap-3 backdrop-blur-md ${
              isDark
                ? 'bg-[#1e2723]/95 border-emerald-500/30 text-white'
                : 'bg-white/95 border-emerald-200 text-gray-900'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={RIBBIT_AVATAR}
                alt="FroggyBank logo"
                className="w-7 h-7 rounded-xl object-cover shrink-0 bg-[#ccf244]"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight break-words">{dateToast.title}</p>
                <p className={`text-[11px] break-words ${isDark ? 'text-gray-300' : 'text-black'}`}>
                  {dateToast.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDateToast(null)}
              className="text-gray-400 text-xs cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        </div>
      )}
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

      {isOpen && (
        <div
          style={{
            top: `${viewportBox.top}px`,
            left: `${viewportBox.left}px`,
            width: `${viewportBox.width}px`,
            height: `${viewportBox.height}px`,
          }}
          className={`box-border fixed z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] ${
            isFullScreen ? 'p-0' : 'px-2.5 py-2'
          }`}
        >
          <div
            style={{ height: isFullScreen ? '100%' : `${modalHeight}px` }}
            className={`box-border w-full flex flex-col overflow-hidden shadow-2xl transition-all duration-150 ${
              isFullScreen
                ? 'max-w-none rounded-none border-0'
                : 'max-w-96 rounded-3xl border'
            } ${
              isDark
                ? 'bg-[#151c19] border-gray-800 text-gray-100'
                : 'bg-[#f8faf5] border-emerald-100 text-gray-900'
            }`}
          >
            {/* Header */}
            <div
              style={{
                paddingTop: isFullScreen
                  ? 'calc(env(safe-area-inset-top, 0px) + 8px)'
                  : undefined,
              }}
              className={`box-border shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b ${
                isDark ? 'border-gray-800 bg-[#1a221e]' : 'border-emerald-100 bg-white'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={RIBBIT_AVATAR}
                  alt="Ribbit"
                  className="w-8 h-8 rounded-full object-cover border border-[#a8e64d] shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="font-bold text-xs leading-tight truncate">
                    Ribbit · FroggyBank AI
                  </h3>
                  <p className="text-[10px] text-gray-400 truncate">
                    Quick FAQ, chat &amp; Gmail feedback · {activeCurrency}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={handleResetChat}
                  aria-label="Refresh Ribbit chat"
                  className={isDark ? 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-800' : 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-100'}
                >
                  ↻
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullScreen((prev) => !prev)}
                  aria-label={isFullScreen ? 'Exit full screen' : 'Full screen'}
                  className={isDark ? 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-800' : 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-100'}
                >
                  {isFullScreen ? '⤡' : '⤢'}
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close Ribbit"
                  className={isDark ? 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-800' : 'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:bg-gray-100'}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Quick FAQ Bar */}
            <div
              className={`shrink-0 px-2.5 py-1.5 border-b ${
                isDark ? 'border-gray-800 bg-[#1a221e]' : 'border-gray-100 bg-[#fbfcf9]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-gray-400">
                  Quick FAQ
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllFaq((prev) => !prev)}
                  className={isDark ? 'text-[10px] font-semibold cursor-pointer text-emerald-300' : 'text-[10px] font-semibold text-emerald-700 cursor-pointer'}
                >
                  {showAllFaq ? 'Hide' : 'More'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {visibleFaq.map((faq) => (
                  <button
                    key={faq.id}
                    type="button"
                    onClick={() => handleSelectFaq(faq)}
                    disabled={loadingChat || sendingEmail}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium border cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? 'bg-[#151c19] border-gray-700 text-emerald-300'
                        : 'bg-white border-emerald-200 text-emerald-900'
                    }`}
                  >
                    {faq.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-2.5">
              {showArchivePanel && archivedThreads[0] && (
                <div
                  className={`rounded-2xl p-2 border space-y-1.5 ${
                    isDark ? 'bg-[#1b2420] border-emerald-900/70' : 'bg-white border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-emerald-600">
                      Previous chat · {archivedThreads[0].refreshedAt}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleRestoreLatestArchive}
                        className="text-[10px] font-bold text-[#172814] bg-[#c4f24b] px-2 py-0.5 rounded-full cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowArchivePanel(false)}
                        className="text-[10px] text-gray-400 cursor-pointer"
                      >
                        Hide
                      </button>
                    </div>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 text-[11px]">
                    {archivedThreads[0].messages.map((m) => (
                      <div key={m.id}>
                        <span className="font-bold text-gray-400">
                          {m.role === 'user' ? 'You: ' : 'Ribbit: '}
                        </span>
                        <span>{m.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => {
                const chipsHidden = Boolean(hiddenChipsByMsg[msg.id])
                const hasChips =
                  msg.role === 'ribbit' && Array.isArray(msg.chips) && msg.chips.length > 0
                const schedDraft = msg.scheduleIntake ? scheduleDrafts[msg.id] : null

                return (
                  <div
                    key={msg.id}
                    ref={(el) => {
                      if (el) messageRefs.current[msg.id] = el
                      else delete messageRefs.current[msg.id]
                    }}
                    className={`flex flex-col scroll-mt-2 ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl overflow-hidden text-[12px] whitespace-pre-wrap leading-[1.38] ${
                        msg.role === 'user'
                          ? 'bg-[#c4f24b] text-[#172814] font-medium rounded-br-md px-3 py-2'
                          : isDark
                          ? 'bg-[#202a25] text-gray-100 rounded-bl-md'
                          : 'bg-white text-gray-800 border border-emerald-100 rounded-bl-md shadow-xs'
                      }`}
                    >
                      {msg.role === 'ribbit' ? (
                        <>
                          <div className="px-3 pt-2.5 pb-2">
                            {renderRibbitText(msg.text)}
                          </div>

                          {hasChips && !chipsHidden && (
                            <div className="px-1.5 pb-1.5">
                              <div
                                className={`rounded-xl rounded-bl-md px-2.5 py-2 border flex flex-col ${
                                  isDark
                                    ? 'bg-[#18211d] border-emerald-900/60'
                                    : 'bg-[#f1f7ec] border-emerald-200/70'
                                }`}
                              >
                                <div className="inline-flex flex-col items-stretch self-start max-w-full gap-1">
                                  {msg.chips.slice(0, 6).map((chip) => (
                                    <button
                                      key={`${msg.id}-${chip.label}`}
                                      type="button"
                                      disabled={loadingChat || sendingEmail}
                                      onClick={() => handleChipAction(chip)}
                                      className={`w-full text-left px-3 py-1.5 rounded-full text-[11px] font-semibold border whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                        isDark
                                          ? 'bg-[#151c19] border-emerald-800/80 text-emerald-300 hover:bg-[#225039]/50'
                                          : 'bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-50'
                                      }`}
                                    >
                                      {chip.label}
                                    </button>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setHiddenChipsByMsg((prev) => ({ ...prev, [msg.id]: true }))
                                  }
                                  className="self-end text-[10px] font-semibold text-gray-400 hover:text-gray-600 pt-1.5 cursor-pointer"
                                >
                                  Hide
                                </button>
                              </div>
                            </div>
                          )}

                          {hasChips && chipsHidden && (
                            <div className="px-3 pb-2 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setHiddenChipsByMsg((prev) => ({ ...prev, [msg.id]: false }))
                                }
                                className={isDark ? 'text-[10px] font-semibold cursor-pointer text-emerald-300' : 'text-[10px] font-semibold text-emerald-700 cursor-pointer'}
                              >
                                Show options
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        msg.text
                      )}
                    </div>

                    {/* 5-Step Schedule Intake Card */}
                    {msg.role === 'ribbit' && msg.scheduleIntake && schedDraft && (
                      <div
                        className={`mt-1 w-full max-w-[95%] rounded-2xl p-2.5 border space-y-2 ${
                          isDark
                            ? 'bg-[#1b2420] border-emerald-900/70'
                            : 'bg-white border-emerald-200'
                        }`}
                      >
                        {msg.scheduleIntake.state === 'created' ? (
                          <p className="text-[11px] font-semibold text-emerald-500">
                            Opened {schedDraft.horizonDays}-day schedule builder ✅
                          </p>
                        ) : schedDraft.step === 'horizon' ? (
                          <>
                            <span className="text-[10px] font-bold uppercase text-emerald-500">
                              Step 1 · 7 or 30 days?
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                              {[7, 30].map((days) => (
                                <button
                                  key={days}
                                  type="button"
                                  onClick={() =>
                                    updateScheduleDraft(msg.id, {
                                      step: 'categories',
                                      horizonDays: days,
                                    })
                                  }
                                  className={`min-h-12 rounded-xl px-2 py-1.5 border cursor-pointer text-xs font-bold ${
                                    isDark
                                      ? 'bg-[#151c19] border-emerald-800 text-gray-100'
                                      : 'bg-white border-emerald-300 text-black'
                                  }`}
                                >
                                  {days} days
                                  <span className="block text-[10px] font-medium">
                                    {days === 7 ? 'Daily limits' : 'Weekly limits'}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </>
                        ) : schedDraft.step === 'categories' ? (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase text-emerald-500">
                                Step 2 · Expense Categories
                              </span>
                              <span className={`text-[10px] ${isDark ? 'text-gray-400' : 'text-black'}`}>
                                {schedDraft.categories.length} selected
                              </span>
                              <button
                                type="button"
                                onClick={() => updateScheduleDraft(msg.id, { step: 'horizon' })}
                                className={`text-[10px] cursor-pointer ${isDark ? 'text-gray-400' : 'text-black'}`}
                              >
                                ← {schedDraft.horizonDays} days
                              </button>
                            </div>

                            <div className="flex flex-col gap-1">
                              {EXPENSE_CATEGORIES.map((cat) => {
                                const checked = schedDraft.categories.includes(cat)
                                return (
                                  <label
                                    key={cat}
                                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer ${
                                      checked
                                        ? isDark
                                          ? 'bg-[#223029] border-emerald-700 text-emerald-200'
                                          : 'bg-[#f1f7ec] border-emerald-300 text-[#172814]'
                                        : isDark
                                        ? 'bg-[#151c19] border-gray-800 text-gray-400'
                                        : 'bg-[#fbfcf9] border-gray-200 text-gray-600'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleScheduleCategory(msg.id, cat)}
                                      className="w-3.5 h-3.5 accent-[#a8e64d]"
                                    />
                                    <span className="flex-1">{cat}</span>
                                  </label>
                                )
                              })}
                            </div>

                            {schedDraft.error && (
                              <p className="text-[10.5px] text-rose-400">{schedDraft.error}</p>
                            )}

                            <button
                              type="button"
                              onClick={() => handleConfirmScheduleCategories(msg.id)}
                              className="w-full py-1.5 rounded-xl text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                            >
                              Next: Enter Income / Budget
                            </button>
                          </>
                        ) : schedDraft.step === 'income' ? (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase text-emerald-500">
                                Step 3 · Income / Budget ({activeCurrency})
                              </span>
                              <button
                                type="button"
                                onClick={() => updateScheduleDraft(msg.id, { step: 'categories' })}
                                className={`text-[10px] ${isDark ? 'text-gray-400' : 'text-black'} cursor-pointer`}
                              >
                                ← Categories
                              </button>
                            </div>

                            <div className="relative">
                              <span className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs ${isDark ? 'text-gray-400' : 'text-black'}`}>
                                {currencySymbol}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="1"
                                step="10"
                                placeholder="1700"
                                value={schedDraft.income}
                                onChange={(e) =>
                                  updateScheduleDraft(msg.id, {
                                    income: e.target.value,
                                    error: '',
                                  })
                                }
                                className={`w-full rounded-xl pl-9 pr-2.5 py-1.5 text-xs border bg-transparent tabular-nums placeholder:${isDark ? 'text-gray-400' : 'text-black'}`}
                              />
                            </div>

                            {schedDraft.error && (
                              <p className="text-[10.5px] text-rose-400">{schedDraft.error}</p>
                            )}

                            <button
                              type="button"
                              onClick={() => handleConfirmScheduleIncome(msg.id)}
                              className="w-full py-1.5 rounded-xl text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                            >
                              Next: Choose Start Date
                            </button>
                          </>
                        ) : schedDraft.step === 'date' ? (
                          <>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[10px] font-bold uppercase text-emerald-500">
                                Step 4 · Starting Date
                              </span>
                              <button
                                type="button"
                                onClick={() => updateScheduleDraft(msg.id, { step: 'income' })}
                                className={`text-[10px] ${isDark ? 'text-gray-400' : 'text-black'} cursor-pointer`}
                              >
                                ← Budget
                              </button>
                            </div>

                            {!schedDraft.booked ? (
                              <p className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-black'}`}>Checking free dates…</p>
                            ) : (
                              <>
                                <div className="flex flex-wrap gap-2">
                                  {[
                                    ['Today', todayDateKey()],
                                    ['Tomorrow', shiftDateKey(todayDateKey(), 1)],
                                  ].map(([label, key]) => {
                                    const clash = findSpanClash(
                                      schedDraft.booked,
                                      key,
                                      schedDraft.horizonDays
                                    )
                                    return (
                                      <button
                                        key={label}
                                        type="button"
                                        aria-disabled={Boolean(clash)}
                                        onClick={() =>
                                          clash
                                            ? showDateToast(
                                                describeClash(clash, key, schedDraft.horizonDays)
                                              )
                                            : updateScheduleDraft(msg.id, { startDate: key })
                                        }
                                        className={`min-h-9 px-4 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                          clash
                                            ? 'bg-gray-200 border-gray-300 text-gray-500 line-through opacity-60'
                                            : schedDraft.startDate === key
                                            ? 'bg-[#c4f24b] border-[#9fd62f] text-[#172814]'
                                            : isDark
                                            ? 'bg-[#151c19] border-gray-700 text-gray-100'
                                            : 'bg-white border-gray-300 text-black'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    )
                                  })}
                                </div>
                                <input
                                  type="date"
                                  aria-label="Starting date"
                                  min={todayDateKey()}
                                  value={schedDraft.startDate}
                                  onChange={(e) =>
                                    pickIntakeDate(msg.id, schedDraft, e.target.value)
                                  }
                                  className={`w-full min-w-0 min-h-10 rounded-xl px-2.5 text-xs border bg-transparent tabular-nums ${
                                    isDark ? 'border-gray-700 scheme-dark' : 'border-gray-300 text-black'
                                  }`}
                                />
                                <p className="text-[11px]">
                                  Ends{' '}
                                  {dayLabel(
                                    shiftDateKey(schedDraft.startDate, schedDraft.horizonDays - 1)
                                  )}
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateScheduleDraft(msg.id, { step: 'confirm', error: '' })
                                  }
                                  className="w-full min-h-10 rounded-xl text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                                >
                                  Confirm Details
                                </button>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase text-emerald-500">
                                Step 5 · Confirm Outline
                              </span>
                              <button
                                type="button"
                                onClick={() => updateScheduleDraft(msg.id, { step: 'date' })}
                                className={`text-[10px] ${isDark ? 'text-gray-400' : 'text-black'} cursor-pointer`}
                              >
                                ← Edit date
                              </button>
                            </div>

                            <div className="text-[11px] space-y-0.5">
                              <p>
                                <span className={`${isDark ? 'text-gray-400' : 'text-black'}`}>Horizon:</span>{' '}
                                <strong>{schedDraft.horizonDays} days</strong>
                              </p>
                              <p>
                                <span className={`${isDark ? 'text-gray-400' : 'text-black'}`}>Dates:</span>{' '}
                                <strong>
                                  {dayLabel(schedDraft.startDate)}–
                                  {dayLabel(
                                    shiftDateKey(schedDraft.startDate, schedDraft.horizonDays - 1)
                                  )}
                                </strong>
                              </p>
                              <p>
                                <span className={`${isDark ? 'text-gray-400' : 'text-black'}`}>Income / Budget:</span>{' '}
                                <strong>
                                  {currencySymbol}
                                  {Number(schedDraft.income || 0).toFixed(2)} {activeCurrency}
                                </strong>
                              </p>
                              <p>
                                <span className={`${isDark ? 'text-gray-400' : 'text-black'}`}>Categories:</span>{' '}
                                <strong>{schedDraft.categories.join(', ')}</strong>
                              </p>
                            </div>

                            <p className="text-[11px]">This replaces any unsaved draft.</p>

                            <button
                              type="button"
                              onClick={() => handleCreateScheduleFromDraft(msg.id)}
                              className="w-full py-2 rounded-xl text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                            >
                              Create Schedule
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {msg.role === 'ribbit' && msg.txAction && (
                      <div
                        className={`mt-1 w-full max-w-[95%] rounded-2xl p-2 border space-y-1.5 ${
                          isDark ? 'bg-[#1b2420] border-emerald-900/70' : 'bg-white border-emerald-200'
                        }`}
                      >
                        {msg.txAction.state === 'logged' ? (
                          <p className="text-[11px] font-semibold text-emerald-600">
                            Logged {getCurrencySymbol(msg.txAction.currency)}
                            {Number(msg.txAction.amount).toFixed(2)} ✅
                          </p>
                        ) : msg.txAction.state === 'dismissed' ? (
                          <p className="text-[11px] text-gray-400">Dismissed.</p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <select
                                value={getTxDraft(msg).type}
                                onChange={(e) =>
                                  updateTxDraft(msg.id, msg, { type: e.target.value })
                                }
                                className="rounded-lg px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 border bg-transparent"
                              >
                                <option value="expense">expense</option>
                                <option value="income">income</option>
                              </select>
                              <span className="text-[10px] font-semibold text-gray-400">
                                {getTxDraft(msg).currency}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDismissTxAction(msg.id)}
                                className="text-[10px] text-gray-400 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-1">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                placeholder={`Amount (${getCurrencySymbol(getTxDraft(msg).currency)})`}
                                value={getTxDraft(msg).amount}
                                onChange={(e) => updateTxDraft(msg.id, msg, { amount: e.target.value })}
                                className="w-full rounded-lg px-2 py-1 text-[11px] border bg-transparent"
                              />
                              <select
                                value={getTxDraft(msg).category}
                                onChange={(e) => updateTxDraft(msg.id, msg, { category: e.target.value })}
                                className="w-full rounded-lg px-1.5 py-1 text-[11px] border bg-transparent"
                              >
                                {(getTxDraft(msg).type === 'income'
                                  ? INCOME_CATEGORIES
                                  : EXPENSE_CATEGORIES
                                ).map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              type="text"
                              placeholder="Note"
                              value={getTxDraft(msg).note}
                              onChange={(e) => updateTxDraft(msg.id, msg, { note: e.target.value })}
                              className="w-full rounded-lg px-2 py-1 text-[11px] border bg-transparent"
                            />
                            <button
                              type="button"
                              disabled={loggingTxMsgId === msg.id}
                              onClick={() => handleConfirmLogTx(msg)}
                              className="w-full py-1 rounded-lg text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                            >
                              {loggingTxMsgId === msg.id ? 'Logging...' : 'Log'}
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {msg.role === 'ribbit' && msg.goalAction && (
                      <div
                        className={`mt-1 w-full max-w-[95%] rounded-2xl p-2 border space-y-1.5 ${
                          isDark ? 'bg-[#1b2420] border-emerald-900/70' : 'bg-white border-emerald-200'
                        }`}
                      >
                        {msg.goalAction.state === 'created' ? (
                          <p className="text-[11px] font-semibold text-emerald-600">
                            Created {msg.goalAction.title} 🎯
                          </p>
                        ) : msg.goalAction.state === 'dismissed' ? (
                          <p className="text-[11px] text-gray-400">Dismissed.</p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-emerald-700 truncate">
                                {msg.goalAction.title}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDismissGoalAction(msg.id)}
                                className="text-[10px] text-gray-400 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            <input
                              type="number"
                              min="1"
                              step="0.01"
                              placeholder={`Target (${currencySymbol})`}
                              value={getGoalDraft(msg).target}
                              onChange={(e) => updateGoalDraft(msg.id, msg, { target: e.target.value })}
                              className="w-full rounded-lg px-2 py-1 text-[11px] border bg-transparent"
                            />
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span>Time limit</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateGoalDraft(msg.id, msg, {
                                    hasTimeLimit: !getGoalDraft(msg).hasTimeLimit,
                                  })
                                }
                                className="px-2 py-0.5 rounded-full font-semibold bg-emerald-100 text-emerald-900 cursor-pointer"
                              >
                                {getGoalDraft(msg).hasTimeLimit ? 'Enabled' : 'No limit'}
                              </button>
                            </div>
                            {getGoalDraft(msg).hasTimeLimit && (
                              <div className="grid grid-cols-4 gap-1">
                                {['7d', '30d', '90d', 'custom'].map((mode) => (
                                  <button
                                    key={mode}
                                    type="button"
                                    onClick={() => updateGoalDraft(msg.id, msg, { durationMode: mode })}
                                    className={`py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                      getGoalDraft(msg).durationMode === mode
                                        ? 'bg-[#c4f24b] text-[#172814]'
                                        : 'bg-gray-100 text-gray-700'
                                    }`}
                                  >
                                    {mode === 'custom' ? 'Custom' : mode}
                                  </button>
                                ))}
                              </div>
                            )}
                            {getGoalDraft(msg).hasTimeLimit &&
                              getGoalDraft(msg).durationMode === 'custom' && (
                                <input
                                  type="date"
                                  value={getGoalDraft(msg).customDate}
                                  onChange={(e) =>
                                    updateGoalDraft(msg.id, msg, { customDate: e.target.value })
                                  }
                                  className="w-full rounded-lg px-2 py-1 text-[11px] border bg-transparent"
                                />
                              )}
                            <button
                              type="button"
                              disabled={creatingGoalMsgId === msg.id}
                              onClick={() => handleConfirmCreateGoal(msg)}
                              className="w-full py-1 rounded-lg text-[11px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                            >
                              {creatingGoalMsgId === msg.id ? 'Creating...' : 'Create Goal'}
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {msg.role === 'ribbit' && msg.pinAction && (
                      <div
                        className={`mt-1 w-full max-w-[95%] rounded-2xl p-2 border space-y-1.5 ${
                          isDark ? 'bg-[#1b2420] border-emerald-900/70' : 'bg-white border-emerald-200'
                        }`}
                      >
                        {msg.pinAction.state === 'pinned' ? (
                          <p className="text-[11px] font-semibold text-emerald-600">
                            Pinned {msg.pinAction.pinnedName} 📍
                          </p>
                        ) : msg.pinAction.state === 'dismissed' ? (
                          <p className="text-[11px] text-gray-400">Dismissed.</p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-emerald-700">Pin spot</span>
                              <button
                                type="button"
                                onClick={() => handleDismissPinAction(msg.id)}
                                className="text-[10px] text-gray-400 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            {msg.pinAction.candidates.map((cand, idx) => {
                              const rowKey = `${msg.id}-${idx}`
                              const distLabel = getDistanceLabel(cand)
                              const chosenCategory =
                                pinCategories[rowKey] || cand.category || 'Food & drink'
                              return (
                                <div
                                  key={rowKey}
                                  className="rounded-xl p-1.5 border space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="min-w-0">
                                      <p className="text-[11px] font-bold truncate">
                                        {cand.name} {distLabel ? `· ${distLabel}` : ''}
                                      </p>
                                      <p className="text-[9.5px] text-gray-400 truncate">
                                        {cand.address}
                                      </p>
                                    </div>
                                    <div className="flex gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleCopyAddress(cand.address, rowKey)}
                                        className="px-1.5 py-1 rounded text-[10px] border cursor-pointer"
                                      >
                                        {copiedKey === rowKey ? '✓' : 'Copy'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(pinningKey)}
                                        onClick={() => handleConfirmPinCandidate(msg.id, cand, idx)}
                                        className="px-2 py-1 rounded text-[10px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                                      >
                                        Pin
                                      </button>
                                    </div>
                                  </div>
                                  <select
                                    value={chosenCategory}
                                    onChange={(e) =>
                                      setPinCategories((prev) => ({
                                        ...prev,
                                        [rowKey]: e.target.value,
                                      }))
                                    }
                                    aria-label={`Category for ${cand.name}`}
                                    className="w-full rounded-lg px-1.5 py-1 text-[10px] border bg-transparent"
                                  >
                                    {EXPENSE_CATEGORIES.map((cat) => (
                                      <option key={cat} value={cat}>
                                        {cat}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )
                            })}
                            <button
                              type="button"
                              onClick={() =>
                                handleNotWantedPinAction(msg.id, msg.pinAction.query)
                              }
                              className={`w-full py-1.5 rounded-xl text-[10.5px] font-semibold border cursor-pointer ${
                                isDark
                                  ? 'bg-[#151c19] border-gray-700 text-emerald-300 hover:bg-[#225039]/40'
                                  : 'bg-[#f8faf5] border-emerald-200 text-emerald-900 hover:bg-emerald-50'
                              }`}
                            >
                              Not the locations I wanted
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}

              {loadingChat && (
                <div className="text-[11px] italic text-gray-400 px-2">Ribbit is thinking…</div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {canEscalate && (
              <div className="shrink-0 px-2.5 pb-1">
                <button
                  type="button"
                  onClick={handleEscalateToGmail}
                  disabled={sendingEmail}
                  className="w-full py-1.5 rounded-xl text-[11px] font-semibold border border-emerald-300 bg-emerald-50 text-emerald-900 cursor-pointer"
                >
                  {sendingEmail ? 'Sending...' : 'Still need help? Send report to developer Gmail'}
                </button>
              </div>
            )}

            <form
              onSubmit={handleAskRibbit}
              style={{
                paddingBottom:
                  isFullScreen && !viewportBox.keyboardOpen
                    ? 'calc(env(safe-area-inset-bottom, 0px) + 8px)'
                    : '8px',
              }}
              className={`box-border shrink-0 px-2 pt-2 border-t flex items-center gap-1.5 ${
                isDark ? 'border-gray-800 bg-[#1a221e]' : 'border-emerald-100 bg-white'
              }`}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Type /ribbit or "Spent ${currencySymbol}18 on lunch"...`}
                className={`flex-1 min-w-0 px-3 py-1.5 rounded-full text-xs outline-none border ${
                  isDark
                    ? 'bg-[#151c19] border-gray-700 text-gray-100'
                    : 'bg-[#f8faf5] border-emerald-200 text-gray-900'
                }`}
              />
              <button
                type="submit"
                disabled={loadingChat || !input.trim()}
                className="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold bg-[#c4f24b] text-[#172814] disabled:opacity-50 cursor-pointer"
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