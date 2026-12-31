'use client'

import { useEffect, useMemo, useRef, useState, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'

const FROG_TOAST_LOGO = '/frog_logo_512.png'

const EXCHANGE_RATES = {
  MYR: 1.0,
  USD: 0.22,
  CNY: 1.58,
  JPY: 34.5,
  GBP: 0.17,
  THB: 7.9,
}

const CURRENCY_SYMBOLS = {
  MYR: 'RM',
  USD: '$',
  CNY: '¥',
  JPY: '¥',
  GBP: '£',
  THB: '฿',
}

const ALL_CATEGORIES = [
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

const DEFAULT_CATEGORIES = ['Food & drink', 'Transport', 'Groceries', 'Savings Goals']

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

const CATEGORY_COLORS = {
  'Food & drink': '#84cc16',
  Transport: '#10b981',
  Groceries: '#0ea5e9',
  'Savings Goals': '#f59e0b',
  Housing: '#8b5cf6',
  Sports: '#ec4899',
  Utilities: '#14b8a6',
  Entertainment: '#f97316',
  Other: '#64748b',
}

const FALLBACK_COLORS = [
  '#84cc16',
  '#10b981',
  '#0ea5e9',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#64748b',
]

const CACHE_PREFIX = 'froggybank_ribbit_schedules_'
const DRAFT_STORAGE_KEY = 'froggybank_ribbit_schedule_draft'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function ensureUuid(value) {
  const str = String(value || '').trim()
  if (UUID_RE.test(str)) return str
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function getCategoryColor(category, index = 0) {
  return CATEGORY_COLORS[category] || FALLBACK_COLORS[index % FALLBACK_COLORS.length]
}

function toLocalDateKey(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDaysToDateKey(dateKey, days) {
  const dt = parseDateKey(dateKey) || new Date()
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + days)
  return toLocalDateKey(next)
}

function parseDateKey(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, (m || 1) - 1, d || 1)
}

function formatDayMonthSpaced(dateKey, includeWeekday = false) {
  const dt = parseDateKey(dateKey)
  if (!dt) return String(dateKey || '')
  const day = dt.getDate()
  const mon = MONTHS_EN[dt.getMonth()] || ''
  const wd = WEEKDAYS_EN[dt.getDay()] || ''
  return includeWeekday ? `${day} ${mon} ${wd}` : `${day} ${mon}`
}

function formatPeriodRangeEn(row, isMonthly) {
  const startKey = row?.dateKey
  if (!startKey) return ''
  if (!isMonthly) return formatDayMonthSpaced(startKey, true)
  const startDt = parseDateKey(startKey)
  if (!startDt) return String(row?.rangeLabel || startKey)
  const endDt = row?.endKey
    ? parseDateKey(row.endKey)
    : new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() + 6)
  const endKey = endDt ? toLocalDateKey(endDt) : startKey
  return `${formatDayMonthSpaced(startKey, false)}–${formatDayMonthSpaced(endKey, false)}`
}

function getScheduleDateSpan(schedule) {
  const horizon = schedule?.horizon_days === 30 ? 30 : 7
  const rows = Array.isArray(schedule?.rows) ? schedule.rows : []
  const firstKey = rows[0]?.dateKey || schedule?.start_date || toLocalDateKey(new Date())
  const lastRow = rows[rows.length - 1]
  const endKey =
    lastRow?.endKey ||
    (lastRow?.dateKey
      ? addDaysToDateKey(lastRow.dateKey, horizon === 30 ? 6 : 0)
      : addDaysToDateKey(firstKey, horizon - 1))
  return { startKey: firstKey, endKey }
}

function schedulesOverlap(a, b) {
  const spanA = getScheduleDateSpan(a)
  const spanB = getScheduleDateSpan(b)
  const startA = parseDateKey(spanA.startKey)?.getTime()
  const endA = parseDateKey(spanA.endKey)?.getTime()
  const startB = parseDateKey(spanB.startKey)?.getTime()
  const endB = parseDateKey(spanB.endKey)?.getTime()
  if (!startA || !endA || !startB || !endB) return false
  return startA <= endB && startB <= endA
}

function normalizeAllocations(row, fallbackCategories = DEFAULT_CATEGORIES) {
  if (Array.isArray(row?.allocations)) {
    return row.allocations.map((a) => ({
      category: a.category,
      planned: Number(a.planned || 0),
    }))
  }
  const cats = fallbackCategories.length > 0 ? fallbackCategories : DEFAULT_CATEGORIES
  const totalRowPlanned = Number(row?.planned || 0)
  const weightSum = cats.reduce((s, c) => s + (CATEGORY_WEIGHTS[c] || 0.15), 0) || 1
  return cats.map((category) => ({
    category,
    planned: Number(
      ((totalRowPlanned * (CATEGORY_WEIGHTS[category] || 0.15)) / weightSum).toFixed(4)
    ),
  }))
}

function normalizeScheduleRecord(row) {
  const selectedCategories =
    Array.isArray(row?.selected_categories) && row.selected_categories.length > 0
      ? row.selected_categories
      : Array.isArray(row?.selectedCategories) && row.selectedCategories.length > 0
      ? row.selectedCategories
      : DEFAULT_CATEGORIES

  const rawIncome = row?.income_basis ?? row?.incomeBasis ?? null
  const incomeBasis =
    rawIncome !== null && rawIncome !== undefined && Number.isFinite(Number(rawIncome))
      ? Number(rawIncome)
      : null

  return {
    ...row,
    id: ensureUuid(row?.id),
    horizon_days: row?.horizon_days === 30 ? 30 : 7,
    incomeBasis,
    selectedCategories,
    rows: Array.isArray(row?.rows)
      ? row.rows.map((r, idx) => ({
          ...r,
          id: r.id || `period-${idx}-${r.dateKey}`,
          allocations: normalizeAllocations(r, selectedCategories),
        }))
      : [],
  }
}

function buildOutlineRows(
  horizonDays = 7,
  totalBudget = 1700,
  categories = DEFAULT_CATEGORIES,
  startDateKey = toLocalDateKey(new Date())
) {
  const activeCats = categories.length > 0 ? categories : DEFAULT_CATEGORIES
  const weightSum = activeCats.reduce((s, c) => s + (CATEGORY_WEIGHTS[c] || 0.15), 0) || 1
  const isMonthly = horizonDays === 30
  const periodCount = isMonthly ? 4 : 7
  const baseStart = parseDateKey(startDateKey) || new Date()

  return Array.from({ length: periodCount }, (_, idx) => {
    const startDate = new Date(baseStart.getFullYear(), baseStart.getMonth(), baseStart.getDate())
    startDate.setDate(startDate.getDate() + (isMonthly ? idx * 7 : idx))
    const endDate = new Date(startDate)
    endDate.setDate(startDate.getDate() + (isMonthly ? 6 : 0))

    const dateKey = toLocalDateKey(startDate)
    const endKey = toLocalDateKey(endDate)
    const periodBudget = totalBudget / periodCount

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
        ? `${formatDayMonthSpaced(dateKey, false)}–${formatDayMonthSpaced(endKey, false)}`
        : formatDayMonthSpaced(dateKey, true),
      allocations,
      manualActual: null,
    }
  })
}

function getStatus(planned, actual) {
  if (actual <= 0) {
    return {
      key: 'pending',
      label: 'Pending',
      tone: 'bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900',
    }
  }
  if (actual > planned) {
    return {
      key: 'over',
      label: '▲ Over budget',
      tone: 'bg-rose-600 text-white dark:bg-rose-500 dark:text-white',
    }
  }
  return {
    key: 'on_track',
    label: '✓ On track',
    tone: 'bg-emerald-700 text-white dark:bg-emerald-400 dark:text-slate-950',
  }
}

function formatMoney(symbol, value, decimals = 2) {
  const num = Number(value || 0)
  return `${symbol}${num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

function formatAdaptiveMoney(symbol, value, maxChars = 8) {
  const num = Number(value || 0)
  const hasCents = Math.abs(num % 1) >= 0.005
  if (!hasCents) return formatMoney(symbol, num, 0)
  const withDecimals = formatMoney(symbol, num, 2)
  return withDecimals.length > maxChars ? formatMoney(symbol, num, 0) : withDecimals
}

function ScheduleContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const matrixSectionRef = useRef(null)
  const planDistributionRef = useRef(null)
  const toastTimerRef = useRef(null)

  const currencyParam = (searchParams.get('currency') || 'MYR').toUpperCase()
  const draftParam = searchParams.get('draft')
  const currency = EXCHANGE_RATES[currencyParam] ? currencyParam : 'MYR'
  const rate = EXCHANGE_RATES[currency] || 1
  const symbol = CURRENCY_SYMBOLS[currency] || 'RM'

  const [user, setUser] = useState(null)
  const [isDark, setIsDark] = useState(false)
  const [schedules, setSchedules] = useState([])
  const [activeScheduleId, setActiveScheduleId] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [pendingDraft, setPendingDraft] = useState(null)
  const [viewMode, setViewMode] = useState('schedule')
  const [showAllSchedules, setShowAllSchedules] = useState(false)

  const [showBuilder, setShowBuilder] = useState(false)
  const [incomeInput, setIncomeInput] = useState('1700')
  const [horizonDays, setHorizonDays] = useState(30)
  const [startDateInput, setStartDateInput] = useState(() => toLocalDateKey(new Date()))
  const [selectedCategories, setSelectedCategories] = useState(DEFAULT_CATEGORIES)

  const [isEditingDistribution, setIsEditingDistribution] = useState(false)
  const [pctDrafts, setPctDrafts] = useState({})
  const [lockedCategories, setLockedCategories] = useState([])

  const [editingPeriod, setEditingPeriod] = useState(null)
  const [draftAllocations, setDraftAllocations] = useState([])
  const [removedFromPeriod, setRemovedFromPeriod] = useState(null)
  const [newCategoryName, setNewCategoryName] = useState('Entertainment')
  const [newCategoryAmount, setNewCategoryAmount] = useState('25')
  const [applyToAllPeriods, setApplyToAllPeriods] = useState(false)

  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [toast, setToast] = useState(null)

  const showToast = (message, title = 'Ribbit', iconSrc = FROG_TOAST_LOGO) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ title, message, iconSrc })
    toastTimerRef.current = setTimeout(() => {
      setToast(null)
    }, 3000)
  }

  const scrollToTopSmooth = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const scrollToDistribution = () => {
    requestAnimationFrame(() => {
      planDistributionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    })
  }

  const handleSelectMatrixView = () => {
    setViewMode('matrix')
    requestAnimationFrame(() => {
      matrixSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    })
  }

  const clearDraftStorage = () => {
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY)
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {}
    setPendingDraft(null)
  }

  const syncBuilderFromDraft = (draft) => {
    if (!draft) return
    const h = draft.horizon_days === 30 ? 30 : 7
    setHorizonDays(h)

    const span = getScheduleDateSpan(draft)
    if (span.startKey) setStartDateInput(span.startKey)

    const draftCats =
      Array.isArray(draft.selectedCategories) && draft.selectedCategories.length > 0
        ? draft.selectedCategories
        : Array.from(
            new Set(
              (draft.rows || []).flatMap((r) =>
                Array.isArray(r.allocations) ? r.allocations.map((a) => a.category) : []
              )
            )
          )
    if (draftCats.length > 0) setSelectedCategories(draftCats)

    if (typeof draft.incomeBasis === 'number' && draft.incomeBasis > 0) {
      setIncomeInput(String(Math.round(draft.incomeBasis * rate)))
    } else if (Array.isArray(draft.rows) && draft.rows.length > 0) {
      const totalPlanned = draft.rows.reduce((sum, r) => {
        const allocs = normalizeAllocations(r, DEFAULT_CATEGORIES)
        return sum + allocs.reduce((s, a) => s + Number(a.planned || 0), 0)
      }, 0)
      if (totalPlanned > 0) setIncomeInput(String(Math.round(totalPlanned * rate)))
    }
  }

  useEffect(() => {
    let active = true

    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session) {
        router.push('/auth')
        return
      }
      if (!active) return

      const uid = session.user.id
      setUser(session.user)

      const savedTheme =
        localStorage.getItem(`app_theme_${uid}`) || localStorage.getItem('app_theme') || 'light'
      setIsDark(savedTheme === 'dark')

      const cacheKey = `${CACHE_PREFIX}${uid}`
      let cachedSchedules = []
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]')
        if (Array.isArray(cached) && cached.length > 0) {
          cachedSchedules = cached.map(normalizeScheduleRecord)
          setSchedules(cachedSchedules)
          setActiveScheduleId(cachedSchedules[0].id)
        }
      } catch {}

      let parsedDraft = null
      try {
        const rawDraft =
          sessionStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem(DRAFT_STORAGE_KEY)
        if (rawDraft) parsedDraft = JSON.parse(rawDraft)
      } catch {}

      let hasDraft = false
      const draftMatchesParam =
        !draftParam || String(parsedDraft?.id || '').trim() === String(draftParam).trim()

      if (parsedDraft?.rows?.length && draftMatchesParam) {
        hasDraft = true
        const h = parsedDraft.horizon_days === 30 ? 30 : 7
        const draftCats =
          Array.isArray(parsedDraft.selectedCategories) &&
          parsedDraft.selectedCategories.length > 0
            ? parsedDraft.selectedCategories
            : DEFAULT_CATEGORIES

        const draftCurrency = (parsedDraft.currency || currency).toUpperCase()
        const draftRate = EXCHANGE_RATES[draftCurrency] || 1
        const rawIncome = Number(parsedDraft.incomeBasis || 0)
        const incomeInMyr = rawIncome > 0 ? rawIncome / draftRate : 0

        const normalizedDraft = {
          ...parsedDraft,
          id: ensureUuid(parsedDraft.id),
          horizon_days: h,
          incomeBasis: incomeInMyr,
          selectedCategories: draftCats,
          rows: parsedDraft.rows.map((r, idx) => ({
            ...r,
            allocations: normalizeAllocations(r, draftCats),
            periodLabel: r.periodLabel || (h === 30 ? `Week ${idx + 1}` : `Day ${idx + 1}`),
            rangeLabel: formatPeriodRangeEn(r, h === 30),
          })),
        }

        setPendingDraft(normalizedDraft)
        syncBuilderFromDraft(normalizedDraft)
        setActiveScheduleId(normalizedDraft.id)
      } else if (parsedDraft && draftParam && !draftMatchesParam) {
        clearDraftStorage()
      }

      const [{ data: schedRows }, { data: txRows }] = await Promise.all([
        supabase
          .from('ribbit_schedules')
          .select('*')
          .eq('user_id', uid)
          .order('updated_at', { ascending: false }),
        supabase
          .from('transactions')
          .select('id, amount, type, category, created_at')
          .eq('user_id', uid)
          .eq('type', 'expense'),
      ])

      if (!active) return
      if (Array.isArray(schedRows) && schedRows.length > 0) {
        const normalizedRows = schedRows.map(normalizeScheduleRecord)
        setSchedules(normalizedRows)
        if (!hasDraft && !draftParam) {
          setActiveScheduleId((prev) => prev || normalizedRows[0].id)
        }
        try {
          localStorage.setItem(cacheKey, JSON.stringify(normalizedRows))
        } catch {}
      } else if (cachedSchedules.length === 0 && hasDraft) {
        setActiveScheduleId(ensureUuid(parsedDraft.id))
      }
      if (Array.isArray(txRows)) setTransactions(txRows)
    }

    init()
    return () => {
      active = false
    }
  }, [router, rate, currency, draftParam])

  const combinedScheduleItems = useMemo(() => {
    const items = []
    if (pendingDraft) {
      items.push({ ...pendingDraft, isDraft: true })
    }
    for (const s of schedules) {
      if (pendingDraft && s.id === pendingDraft.id) continue
      items.push({ ...s, isDraft: false })
    }
    return items
  }, [pendingDraft, schedules])

  const visibleScheduleItems = useMemo(() => {
    if (showAllSchedules || combinedScheduleItems.length <= 1) return combinedScheduleItems
    const selected = combinedScheduleItems.find((s) => s.id === activeScheduleId)
    return [selected || combinedScheduleItems[0]]
  }, [combinedScheduleItems, showAllSchedules, activeScheduleId])

  const activeSchedule = useMemo(() => {
    if (pendingDraft && activeScheduleId === pendingDraft.id) return pendingDraft
    if (pendingDraft && !activeScheduleId) return pendingDraft
    return schedules.find((s) => s.id === activeScheduleId) || pendingDraft || schedules[0] || null
  }, [schedules, activeScheduleId, pendingDraft])

  const isViewingDraft = Boolean(pendingDraft && activeSchedule?.id === pendingDraft.id)
  const activeSpan = useMemo(
    () => (activeSchedule ? getScheduleDateSpan(activeSchedule) : null),
    [activeSchedule]
  )

  const computedPeriods = useMemo(() => {
    if (!activeSchedule?.rows) return []
    const isMonthly = activeSchedule.horizon_days === 30
    const fallbackCats = activeSchedule.selectedCategories || DEFAULT_CATEGORIES

    return activeSchedule.rows.map((row, idx) => {
      const baseAllocations = normalizeAllocations(row, fallbackCats)

      const allocations = baseAllocations.map((alloc) => {
        const matchedExpense = transactions
          .filter((tx) => {
            if (tx.category !== alloc.category) return false
            const txDate = new Date(tx.created_at)
            if (Number.isNaN(txDate.getTime())) return false
            const key = toLocalDateKey(txDate)
            if (isMonthly) {
              const start = parseDateKey(row.dateKey)
              if (!start) return false
              const end = new Date(start)
              end.setDate(start.getDate() + 7)
              return txDate >= start && txDate < end
            }
            return key === row.dateKey
          })
          .reduce((sum, tx) => sum + Number(tx.amount || 0) * rate, 0)

        const planned = Number(alloc.planned || 0) * rate
        const actual = Number(matchedExpense.toFixed(2))
        return {
          ...alloc,
          plannedDisplay: planned,
          actualDisplay: actual,
          remainingDisplay: planned - actual,
          status: getStatus(planned, actual),
        }
      })

      const plannedTotal = allocations.reduce((s, a) => s + a.plannedDisplay, 0)
      const actualTotal =
        typeof row.manualActual === 'number'
          ? row.manualActual
          : allocations.reduce((s, a) => s + a.actualDisplay, 0)

      return {
        ...row,
        id: row.id || `period-${idx}-${row.dateKey}`,
        periodLabel: row.periodLabel || (isMonthly ? `Week ${idx + 1}` : `Day ${idx + 1}`),
        rangeLabel: formatPeriodRangeEn(row, isMonthly),
        allocations,
        plannedDisplay: plannedTotal,
        actualDisplay: actualTotal,
        remainingDisplay: plannedTotal - actualTotal,
        status: getStatus(plannedTotal, actualTotal),
      }
    })
  }, [activeSchedule, transactions, rate])

  const statusCounts = useMemo(() => {
    let onTrack = 0
    let pending = 0
    let over = 0
    for (const p of computedPeriods) {
      if (p.status.key === 'over') over += 1
      else if (p.status.key === 'on_track') onTrack += 1
      else pending += 1
    }
    return { onTrack, pending, over }
  }, [computedPeriods])

  const todayKey = useMemo(() => toLocalDateKey(new Date()), [])

  const todayPeriod = useMemo(() => {
    if (computedPeriods.length === 0) return null
    const isMonthly = activeSchedule?.horizon_days === 30
    const now = new Date()

    const exact = computedPeriods.find((p) => {
      if (!isMonthly) return p.dateKey === todayKey
      const start = parseDateKey(p.dateKey)
      if (!start) return false
      const end = new Date(start)
      end.setDate(start.getDate() + 7)
      return now >= start && now < end
    })
    return exact || null
  }, [computedPeriods, activeSchedule?.horizon_days, todayKey])

  const categoryBreakdown = useMemo(() => {
    const map = new Map()
    for (const p of computedPeriods) {
      for (const a of p.allocations) {
        map.set(a.category, (map.get(a.category) || 0) + Number(a.plannedDisplay || 0))
      }
    }
    const total = Array.from(map.values()).reduce((s, v) => s + v, 0) || 1
    return Array.from(map.entries()).map(([category, amount], idx) => ({
      category,
      amount,
      pct: Math.round((amount / total) * 100),
      color: getCategoryColor(category, idx),
    }))
  }, [computedPeriods])

  const activeCategories = useMemo(
    () => categoryBreakdown.map((c) => c.category),
    [categoryBreakdown]
  )

  const totals = useMemo(() => {
    const planned = computedPeriods.reduce((s, p) => s + p.plannedDisplay, 0)
    const actual = computedPeriods.reduce((s, p) => s + p.actualDisplay, 0)
    const income =
      typeof activeSchedule?.incomeBasis === 'number' && activeSchedule.incomeBasis > 0
        ? activeSchedule.incomeBasis * rate
        : 0
    return { planned, actual, remaining: planned - actual, income }
  }, [computedPeriods, activeSchedule, rate])

  const perPeriodPlanned =
    computedPeriods.length > 0 ? totals.planned / computedPeriods.length : 0

  const todayBudgetSummary = useMemo(() => {
    if (todayPeriod) {
      const isOver = todayPeriod.remainingDisplay < 0
      return {
        active: true,
        label: isOver
          ? `${formatMoney(symbol, Math.abs(todayPeriod.remainingDisplay), 0)} over`
          : `${formatMoney(symbol, todayPeriod.remainingDisplay, 0)} left`,
        sub: `${todayPeriod.periodLabel} · ${formatMoney(symbol, todayPeriod.actualDisplay, 0)} / ${formatMoney(symbol, todayPeriod.plannedDisplay, 0)}`,
        isOver,
        period: todayPeriod,
      }
    }
    return {
      active: false,
      label: computedPeriods.length > 0 ? 'No active today' : 'No plan',
      sub: computedPeriods.length > 0 ? 'Outside current dates' : 'Tap + Schedule',
      isOver: false,
      period: null,
    }
  }, [todayPeriod, computedPeriods.length, symbol])

  const findOverlappingSchedule = (candidate, ignoreId = null) => {
    return (
      schedules.find((existing) => {
        if (ignoreId && existing.id === ignoreId) return false
        return schedulesOverlap(candidate, existing)
      }) || null
    )
  }

  const persistSchedule = async (scheduleObj, toastPrefix = 'Saved') => {
    if (!user?.id) return false

    const safeId = ensureUuid(scheduleObj.id)
    const conflict = findOverlappingSchedule(scheduleObj, safeId)
    if (conflict) {
      const cSpan = getScheduleDateSpan(conflict)
      showToast(
        `Overlaps "${conflict.title}" (${formatDayMonthSpaced(cSpan.startKey)}–${formatDayMonthSpaced(cSpan.endKey)}).`,
        'Date Conflict'
      )
      return false
    }

    setSaving(true)

    const normalizedHorizon = scheduleObj.horizon_days === 30 ? 30 : 7
    const normalizedRows = (scheduleObj.rows || []).map((r, idx) => ({
      ...r,
      id: r.id || `period-${idx}-${r.dateKey}`,
      allocations: normalizeAllocations(
        r,
        scheduleObj.selectedCategories || DEFAULT_CATEGORIES
      ),
    }))
    const normalizedCats =
      Array.isArray(scheduleObj.selectedCategories) && scheduleObj.selectedCategories.length > 0
        ? scheduleObj.selectedCategories
        : Array.from(
            new Set(normalizedRows.flatMap((r) => r.allocations.map((a) => a.category)))
          )

    const stateRecord = normalizeScheduleRecord({
      id: safeId,
      user_id: user.id,
      title: scheduleObj.title,
      horizon_days: normalizedHorizon,
      currency: scheduleObj.currency || currency,
      income_basis: scheduleObj.incomeBasis ?? null,
      selected_categories: normalizedCats,
      rows: normalizedRows,
      updated_at: new Date().toISOString(),
    })

    const dbRecord = {
      id: stateRecord.id,
      user_id: stateRecord.user_id,
      title: stateRecord.title,
      horizon_days: stateRecord.horizon_days,
      currency: stateRecord.currency,
      income_basis: stateRecord.incomeBasis,
      selected_categories: stateRecord.selectedCategories,
      rows: stateRecord.rows,
      updated_at: stateRecord.updated_at,
    }

    const cacheKey = `${CACHE_PREFIX}${user.id}`
    const nextList = [stateRecord, ...schedules.filter((s) => s.id !== stateRecord.id)]
    setSchedules(nextList)
    setActiveScheduleId(stateRecord.id)
    try {
      localStorage.setItem(cacheKey, JSON.stringify(nextList))
    } catch {}

    const { error } = await supabase
      .from('ribbit_schedules')
      .upsert(dbRecord, { onConflict: 'id' })
    setSaving(false)

    if (error) {
      showToast("Couldn't sync right now — saved locally.", 'Offline Mode')
    } else {
      showToast(`${toastPrefix} "${stateRecord.title}".`, 'Schedule Saved')
    }
    return true
  }

  const startDistributionEditor = () => {
    const nextDrafts = {}
    for (const item of categoryBreakdown) {
      nextDrafts[item.category] = item.pct
    }
    setPctDrafts(nextDrafts)
    setLockedCategories([])
    setIsEditingDistribution(true)
  }

  const maxLockableCount = Math.max(0, Object.keys(pctDrafts).length - 2)

  const toggleLockCategory = (cat) => {
    setLockedCategories((prev) => {
      if (prev.includes(cat)) return prev.filter((c) => c !== cat)
      if (prev.length >= maxLockableCount) return prev
      return [...prev, cat]
    })
  }

  const handleAdjustPct = (cat, rawVal) => {
    const clamped = Math.min(100, Math.max(0, Number(rawVal) || 0))
    const keys = Object.keys(pctDrafts)
    const unlockedKeys = keys.filter((k) => k !== cat && !lockedCategories.includes(k))

    setPctDrafts((prev) => {
      const next = { ...prev, [cat]: clamped }
      if (unlockedKeys.length === 0) return next

      const lockedSum = keys
        .filter((k) => k === cat || lockedCategories.includes(k))
        .reduce((s, k) => s + Math.max(0, Number(next[k]) || 0), 0)

      const remaining = Math.max(0, 100 - lockedSum)
      const prevUnlockedSum = unlockedKeys.reduce(
        (s, k) => s + Math.max(0, Number(prev[k]) || 0),
        0
      )

      let running = 0
      unlockedKeys.forEach((k, idx) => {
        if (idx === unlockedKeys.length - 1) {
          next[k] = Math.max(0, remaining - running)
        } else {
          const share =
            prevUnlockedSum > 0
              ? Math.round((Math.max(0, Number(prev[k]) || 0) / prevUnlockedSum) * remaining)
              : Math.round(remaining / unlockedKeys.length)
          next[k] = share
          running += share
        }
      })
      return next
    })
  }

  const draftPctSum = useMemo(
    () =>
      Object.values(pctDrafts).reduce(
        (sum, v) => sum + (Number.isFinite(Number(v)) ? Number(v) : 0),
        0
      ),
    [pctDrafts]
  )

  const handleNormalizePct = () => {
    const keys = Object.keys(pctDrafts)
    if (keys.length === 0) return
    const sum = keys.reduce((s, k) => s + Math.max(0, Number(pctDrafts[k]) || 0), 0)
    if (sum <= 0) {
      const equal = Math.floor(100 / keys.length)
      const next = {}
      keys.forEach((k, idx) => {
        next[k] = idx === 0 ? 100 - equal * (keys.length - 1) : equal
      })
      setPctDrafts(next)
      return
    }
    let running = 0
    const next = {}
    keys.forEach((k, idx) => {
      if (idx === keys.length - 1) {
        next[k] = Math.max(0, 100 - running)
      } else {
        const val = Math.round((Math.max(0, Number(pctDrafts[k]) || 0) / sum) * 100)
        next[k] = val
        running += val
      }
    })
    setPctDrafts(next)
  }

  const handleSaveDistribution = async () => {
    if (!activeSchedule || totals.planned <= 0) return

    const updatedRows = activeSchedule.rows.map((r, idx) => {
      const existingAllocs = normalizeAllocations(
        r,
        activeSchedule.selectedCategories || DEFAULT_CATEGORIES
      )
      const existingTotalBase = existingAllocs.reduce((s, a) => s + Number(a.planned || 0), 0)

      if (existingAllocs.length === 0 || existingTotalBase <= 0) {
        return {
          ...r,
          id: r.id || `period-${idx}-${r.dateKey}`,
          allocations: [],
          planned: 0,
        }
      }

      const presentSum = existingAllocs.reduce(
        (s, a) => s + Math.max(0, Number(pctDrafts[a.category] ?? 0)),
        0
      )

      const allocations = existingAllocs.map((a) => {
        const pct = Math.max(0, Number(pctDrafts[a.category] ?? 0))
        const share = presentSum > 0 ? pct / presentSum : 1 / existingAllocs.length
        return {
          category: a.category,
          planned: Number((existingTotalBase * share).toFixed(4)),
        }
      })

      return {
        ...r,
        id: r.id || `period-${idx}-${r.dateKey}`,
        allocations,
        planned: Number(allocations.reduce((s, a) => s + a.planned, 0).toFixed(4)),
      }
    })

    const remainingCats = Array.from(
      new Set(
        updatedRows.flatMap((r) =>
          Array.isArray(r.allocations) ? r.allocations.map((a) => a.category) : []
        )
      )
    )

    if (isViewingDraft) {
      const updatedDraft = {
        ...pendingDraft,
        selectedCategories:
          remainingCats.length > 0 ? remainingCats : activeSchedule.selectedCategories,
        rows: updatedRows,
      }
      setPendingDraft(updatedDraft)
      try {
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(updatedDraft))
      } catch {}
      showToast('Updated draft distribution.', 'Draft Updated')
    } else {
      await persistSchedule(
        {
          ...activeSchedule,
          selectedCategories:
            remainingCats.length > 0 ? remainingCats : activeSchedule.selectedCategories,
          rows: updatedRows,
        },
        'Updated distribution for'
      )
    }
    setIsEditingDistribution(false)
    scrollToDistribution()
  }

  const handleConfirmDraft = async () => {
    if (!pendingDraft || saving) return
    const title = pendingDraft.title || `Ribbit ${pendingDraft.horizon_days}-Day Schedule`
    const saved = await persistSchedule(
      {
        id: ensureUuid(pendingDraft.id),
        title,
        horizon_days: pendingDraft.horizon_days === 30 ? 30 : 7,
        currency,
        incomeBasis: pendingDraft.incomeBasis,
        selectedCategories: pendingDraft.selectedCategories,
        rows: pendingDraft.rows,
      },
      'Saved'
    )
    if (saved) clearDraftStorage()
  }

  const handleDiscardDraft = () => {
    clearDraftStorage()
    if (schedules.length > 0) {
      setActiveScheduleId(schedules[0].id)
      showToast('Showing your saved schedule.', 'Draft Discarded')
    } else {
      setActiveScheduleId(null)
      showToast('Set up your plan below.', 'Draft Discarded')
      setShowBuilder(true)
    }
    scrollToTopSmooth()
  }

  const handleGenerateFromIntake = async (e) => {
    e.preventDefault()
    const totalBase = Math.max(10, parseFloat(incomeInput) || 1700) / rate
    const rows = buildOutlineRows(horizonDays, totalBase, selectedCategories, startDateInput)
    const draftObj = normalizeScheduleRecord({
      id: ensureUuid(),
      title: `Ribbit ${horizonDays}-Day Schedule`,
      horizon_days: horizonDays,
      currency,
      incomeBasis: totalBase,
      selectedCategories,
      rows,
      updated_at: new Date().toISOString(),
    })

    const conflict = findOverlappingSchedule(draftObj)
    if (conflict) {
      const cSpan = getScheduleDateSpan(conflict)
      showToast(
        `Overlaps "${conflict.title}" (${formatDayMonthSpaced(cSpan.startKey)}–${formatDayMonthSpaced(cSpan.endKey)}). Pick another start date.`,
        'Date Conflict'
      )
      return
    }

    setPendingDraft(draftObj)
    setActiveScheduleId(draftObj.id)
    setShowAllSchedules(false)
    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftObj))
    } catch {}
    setShowBuilder(false)
    showToast('Draft ready — tap Save to keep it.', 'Draft Created')
  }

  const openPeriodSheet = (period) => {
    setEditingPeriod(period)
    setDraftAllocations(
      period.allocations.map((a) => ({
        category: a.category,
        plannedDisplay: a.plannedDisplay.toFixed(2),
      }))
    )
    setRemovedFromPeriod(null)
    setApplyToAllPeriods(false)
  }

  const closePeriodSheet = () => {
    setEditingPeriod(null)
    setRemovedFromPeriod(null)
    setApplyToAllPeriods(false)
  }

  const handleAddCategoryToSheet = () => {
    const cleanName = newCategoryName.trim()
    if (!cleanName) return
    const amt = Math.max(0, parseFloat(newCategoryAmount) || 0).toFixed(2)
    setDraftAllocations((prev) => {
      const exists = prev.some((p) => p.category.toLowerCase() === cleanName.toLowerCase())
      if (exists) {
        return prev.map((p) =>
          p.category.toLowerCase() === cleanName.toLowerCase() ? { ...p, plannedDisplay: amt } : p
        )
      }
      return [...prev, { category: cleanName, plannedDisplay: amt }]
    })
  }

  const handleRemoveCategoryFromSheet = (category) => {
    const target = draftAllocations.find((item) => item.category === category)
    const amountBase = Number(
      (Math.max(0, parseFloat(target?.plannedDisplay) || 0) / rate).toFixed(4)
    )
    setDraftAllocations((prev) => prev.filter((item) => item.category !== category))
    if (amountBase > 0) {
      setRemovedFromPeriod((prev) => ({
        category,
        amountBase: Number(((prev?.amountBase || 0) + amountBase).toFixed(4)),
      }))
    }
  }

  const handleSavePeriodSheet = async () => {
    if (!activeSchedule || !editingPeriod) return

    const nextAllocBase = draftAllocations.map((a) => ({
      category: a.category,
      planned: Number((Math.max(0, parseFloat(a.plannedDisplay) || 0) / rate).toFixed(4)),
    }))
    const keptCategorySet = new Set(nextAllocBase.map((a) => a.category))

    let updatedRows = activeSchedule.rows.map((r, idx) => {
      const rid = r.id || `period-${idx}-${r.dateKey}`
      const isTarget = rid === editingPeriod.id
      const baseAllocs = normalizeAllocations(
        r,
        activeSchedule.selectedCategories || DEFAULT_CATEGORIES
      )

      if (isTarget) {
        return {
          ...r,
          allocations: nextAllocBase,
          planned: Number(nextAllocBase.reduce((s, a) => s + a.planned, 0).toFixed(4)),
        }
      }

      if (applyToAllPeriods) {
        const filtered = baseAllocs.filter((a) => keptCategorySet.has(a.category))
        return {
          ...r,
          allocations: filtered,
          planned: Number(filtered.reduce((s, a) => s + a.planned, 0).toFixed(4)),
        }
      }

      return r
    })

    if (removedFromPeriod && !applyToAllPeriods && removedFromPeriod.amountBase > 0) {
      const donorIndices = updatedRows
        .map((r, idx) => ({ r, idx }))
        .filter(({ r, idx }) => (r.id || `period-${idx}-${r.dateKey}`) !== editingPeriod.id)
        .map(({ idx }) => idx)

      if (donorIndices.length > 0) {
        const perDonorBase = removedFromPeriod.amountBase / donorIndices.length
        updatedRows = updatedRows.map((r, idx) => {
          if (!donorIndices.includes(idx)) return r
          const allocs = normalizeAllocations(
            r,
            activeSchedule.selectedCategories || DEFAULT_CATEGORIES
          )
          if (allocs.length === 0) return r
          const perCatBase = perDonorBase / allocs.length
          const nextAllocs = allocs.map((a) => ({
            ...a,
            planned: Number((a.planned + perCatBase).toFixed(4)),
          }))
          return {
            ...r,
            allocations: nextAllocs,
            planned: Number(nextAllocs.reduce((s, a) => s + a.planned, 0).toFixed(4)),
          }
        })
      }
    }

    const remainingCats = Array.from(
      new Set(
        updatedRows.flatMap((r) =>
          Array.isArray(r.allocations) ? r.allocations.map((a) => a.category) : []
        )
      )
    )

    if (isViewingDraft) {
      const updatedDraft = {
        ...pendingDraft,
        selectedCategories: remainingCats,
        rows: updatedRows,
      }
      setPendingDraft(updatedDraft)
      try {
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(updatedDraft))
      } catch {}
      showToast(
        removedFromPeriod && !applyToAllPeriods
          ? 'Updated draft & redistributed removed budget.'
          : 'Updated draft period.',
        'Draft Updated'
      )
    } else {
      await persistSchedule(
        {
          ...activeSchedule,
          selectedCategories: remainingCats,
          rows: updatedRows,
        },
        removedFromPeriod && !applyToAllPeriods ? 'Redistributed & updated' : 'Updated'
      )
    }

    setRemovedFromPeriod(null)
    setEditingPeriod(null)
  }

  const handleDeleteActiveSchedule = async () => {
    if (!user?.id || !activeSchedule || saving) return
    if (isViewingDraft) {
      setConfirmDelete(false)
      handleDiscardDraft()
      return
    }
    setSaving(true)
    const targetId = activeSchedule.id
    const targetTitle = activeSchedule.title
    const nextList = schedules.filter((s) => s.id !== targetId)
    setSchedules(nextList)
    setActiveScheduleId(nextList[0]?.id || null)
    setConfirmDelete(false)
    try {
      localStorage.setItem(`${CACHE_PREFIX}${user.id}`, JSON.stringify(nextList))
    } catch {}
    await supabase.from('ribbit_schedules').delete().eq('id', targetId).eq('user_id', user.id)
    setSaving(false)
    showToast(`Deleted "${targetTitle}".`, 'Removed')
    scrollToTopSmooth()
  }

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    )
  }

  return (
    <div
      className={`min-h-screen pb-28 px-3.5 sm:px-4 pt-12 transition-colors ${
        isDark ? 'bg-[#101613] text-gray-100' : 'bg-[#f4f6ef] text-[#172814]'
      }`}
    >
      {toast && (
        <div
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 16px)' }}
          className="fixed right-4 left-4 sm:left-auto z-50 sm:max-w-sm"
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
                src={toast.iconSrc || FROG_TOAST_LOGO}
                alt="FroggyBank logo"
                className="w-7 h-7 rounded-xl object-cover shrink-0 bg-[#ccf244]"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">{toast.title}</p>
                <p className="text-[11px] text-gray-400 truncate">{toast.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-gray-400 text-xs cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border text-xs font-semibold shadow-sm shrink-0 whitespace-nowrap transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#28342f]'
                : 'bg-white border-gray-100 text-gray-700 hover:bg-gray-50'
            }`}
            aria-label="Back to dashboard"
          >
            <span>←</span>
            <span>Dashboard</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              if (pendingDraft) syncBuilderFromDraft(pendingDraft)
              setShowBuilder(true)
            }}
            className="min-h-10 px-4 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer whitespace-nowrap shrink-0"
          >
            + Schedule
          </button>
        </div>

        <header className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">Your budget plan</h1>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              {activeSpan
                ? `${formatDayMonthSpaced(activeSpan.startKey, true)} → ${formatDayMonthSpaced(
                    activeSpan.endKey,
                    true
                  )} · No overlapping plans`
                : 'Track daily & weekly limits across periods.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`inline-flex rounded-xl border p-0.5 text-xs font-semibold shrink-0 ${
                isDark ? 'bg-[#1a221e] border-gray-800' : 'bg-white border-gray-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setViewMode('schedule')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap ${
                  viewMode === 'schedule' ? 'bg-[#c4f24b] text-[#172814]' : 'text-gray-500'
                }`}
              >
                Periods
              </button>
              <button
                type="button"
                onClick={handleSelectMatrixView}
                className={`px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap ${
                  viewMode === 'matrix' ? 'bg-[#c4f24b] text-[#172814]' : 'text-gray-500'
                }`}
              >
                Matrix
              </button>
            </div>
          </div>
        </header>

        {/* Saved schedules */}
        <section
          className={`rounded-3xl p-4 border space-y-3 ${
            isDark ? 'bg-[#212018] border-amber-900/40' : 'bg-[#fbf7ea] border-[#ebe2c6]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[13px] font-bold leading-tight">Saved schedules</h2>
              <p className="text-[11px] text-gray-500 leading-tight mt-0.5">
                Choose a plan to review
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {combinedScheduleItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllSchedules((prev) => !prev)}
                  className="px-2.5 py-1 rounded-full text-[10px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/10 cursor-pointer whitespace-nowrap"
                >
                  {showAllSchedules ? 'Hide' : `Show all (${combinedScheduleItems.length})`}
                </button>
              )}
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                  isDark ? 'bg-[#151510] text-amber-300' : 'bg-[#f3ebd0] text-amber-950'
                }`}
              >
                {schedules.length} {schedules.length === 1 ? 'plan' : 'plans'}
              </span>
            </div>
          </div>

          {combinedScheduleItems.length === 0 ? (
            <p className="text-xs text-gray-500">
              No plans yet — tap <strong>+ Schedule</strong> to create a draft.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5">
              {visibleScheduleItems.map((s) => {
                const isDraft = Boolean(s.isDraft)
                const isSelected = activeSchedule?.id === s.id
                const span = getScheduleDateSpan(s)
                const planTotal = (s.rows || []).reduce((sum, r) => {
                  const allocs = normalizeAllocations(r, s.selectedCategories || DEFAULT_CATEGORIES)
                  return sum + allocs.reduce((acc, a) => acc + Number(a.planned || 0) * rate, 0)
                }, 0)

                return (
                  <div
                    key={s.id}
                    className={`rounded-2xl p-3.5 border transition ${
                      isDraft
                        ? isDark
                          ? 'bg-[#25342b] border-[#a8e64d]'
                          : 'bg-[#f6fae8] border-[#a8e64d]'
                        : isSelected
                        ? isDark
                          ? 'bg-[#1d2b24] border-emerald-700'
                          : 'bg-white border-emerald-300'
                        : isDark
                        ? 'bg-[#161a17] border-gray-800'
                        : 'bg-white border-gray-200/90'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveScheduleId(s.id)
                          setConfirmDelete(false)
                          setIsEditingDistribution(false)
                        }}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p
                          className={`text-[10px] font-extrabold uppercase tracking-wider ${
                            isDraft
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isDraft ? 'DRAFT · UNSAVED' : isSelected ? 'SELECTED' : 'SAVED'}
                        </p>
                        <p className="text-sm font-bold mt-0.5 break-words">{s.title}</p>
                        <p className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
                          {s.horizon_days || 7}-day · {formatDayMonthSpaced(span.startKey)} –{' '}
                          {formatDayMonthSpaced(span.endKey)} · {formatMoney(symbol, planTotal, 0)}
                        </p>
                      </button>

                      {isDraft && (
                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleConfirmDraft}
                            className="min-h-9 px-3 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer whitespace-nowrap"
                          >
                            {saving ? 'Saving...' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleDiscardDraft}
                            className={`min-h-9 px-2.5 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                              isDark
                                ? 'bg-[#151c19] border-gray-700 text-gray-200'
                                : 'bg-white border-gray-300 text-gray-700'
                            }`}
                          >
                            Discard
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* KPI summary */}
        <section
          className={`rounded-3xl p-3.5 sm:p-4 border grid grid-cols-2 sm:grid-cols-3 gap-2.5 ${
            isDark ? 'bg-[#16231d] border-emerald-900/50' : 'bg-[#eaf4ec] border-[#cfe2d4]'
          }`}
        >
          <div className={`rounded-2xl p-3 ${isDark ? 'bg-[#1d2b24]' : 'bg-white/95'}`}>
            <p className="text-xs font-semibold text-gray-500">Income</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums mt-0.5">
              {totals.income > 0 ? formatMoney(symbol, totals.income, 0) : 'Not set'}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {totals.income > 0 ? 'Plan basis' : 'Add income'}
            </p>
          </div>

          <div className={`rounded-2xl p-3 ${isDark ? 'bg-[#1d2b24]' : 'bg-white/95'}`}>
            <p className="text-xs font-semibold text-gray-500">Planned</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums mt-0.5">
              {formatMoney(symbol, totals.planned, 0)}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {computedPeriods.length} {activeSchedule?.horizon_days === 30 ? 'weeks' : 'days'}
            </p>
          </div>

          <div
            className={`rounded-2xl p-3 col-span-2 sm:col-span-1 ${
              isDark ? 'bg-[#1d2b24]' : 'bg-white/95'
            }`}
          >
            <p className="text-xs font-semibold text-gray-500">Spent</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums mt-0.5">
              {formatAdaptiveMoney(symbol, totals.actual, 10)}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {totals.actual > 0 ? 'Logged expenses' : 'No expenses'}
            </p>
          </div>
        </section>

        {/* Where your plan goes */}
        {categoryBreakdown.length > 0 && (
          <section
            ref={planDistributionRef}
            className={`scroll-mt-20 rounded-3xl p-4 border space-y-3 ${
              isDark ? 'bg-[#161f26] border-sky-950/70' : 'bg-[#edf4f8] border-[#d3e3ec]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold">Where your plan goes</h2>
                <p className="text-xs text-gray-500">
                  Adjust category % for {formatMoney(symbol, totals.planned, 0)}.
                </p>
              </div>
              {!isEditingDistribution ? (
                <button
                  type="button"
                  onClick={startDistributionEditor}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer shrink-0 ${
                    isDark
                      ? 'bg-[#1e2723] border-gray-700 text-gray-200'
                      : 'bg-white border-gray-200 text-gray-800'
                  }`}
                >
                  Adjust %
                </button>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleNormalizePct}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingDistribution(false)
                      scrollToDistribution()
                    }}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {!isEditingDistribution ? (
              <>
                <div className="h-3 w-full rounded-full overflow-hidden flex bg-black/5 dark:bg-white/10">
                  {categoryBreakdown.map((item) => (
                    <div
                      key={item.category}
                      style={{
                        width: `${Math.max(item.pct, 2)}%`,
                        backgroundColor: item.color,
                      }}
                      className="h-full"
                      title={`${item.category}: ${item.pct}%`}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {categoryBreakdown.map((item) => (
                    <div
                      key={item.category}
                      className={`rounded-2xl p-3 border ${
                        isDark ? 'bg-[#1c262b] border-gray-800' : 'bg-white border-gray-200/80'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <p className="text-xs font-semibold text-gray-500 truncate">
                          {item.category}
                        </p>
                      </div>
                      <p className="text-base font-extrabold tabular-nums mt-1">
                        {formatMoney(symbol, item.amount, 0)}
                      </p>
                      <p className="text-[11px] text-gray-500">{item.pct}% of plan</p>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <p className="text-[11px] text-gray-500">
                  Keep at least 2 categories unlocked (max {maxLockableCount} locked).
                </p>
                <div className="space-y-2">
                  {categoryBreakdown.map((item, idx) => {
                    const pct = Number(pctDrafts[item.category] ?? item.pct)
                    const previewAmount = (totals.planned * Math.max(0, pct)) / 100
                    const isLocked = lockedCategories.includes(item.category)
                    const lockDisabled = !isLocked && lockedCategories.length >= maxLockableCount
                    const color = getCategoryColor(item.category, idx)

                    return (
                      <div
                        key={item.category}
                        className={`rounded-2xl p-3 border space-y-2 ${
                          isDark ? 'bg-[#1c262b] border-gray-800' : 'bg-white border-gray-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span className="font-bold truncate">{item.category}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-gray-500 tabular-nums">
                              ≈ {formatMoney(symbol, previewAmount, 0)}
                            </span>
                            <button
                              type="button"
                              disabled={lockDisabled}
                              onClick={() => toggleLockCategory(item.category)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border cursor-pointer disabled:opacity-40 ${
                                isLocked
                                  ? 'bg-[#c4f24b] text-[#172814] border-[#a8e64d]'
                                  : 'text-gray-500 border-gray-300 dark:border-gray-700'
                              }`}
                            >
                              {isLocked ? 'Locked' : 'Lock'}
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={Math.min(100, Math.max(0, pct))}
                            onChange={(e) => handleAdjustPct(item.category, e.target.value)}
                            className="flex-1 accent-[#84cc16]"
                          />
                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={pct}
                              onChange={(e) => handleAdjustPct(item.category, e.target.value)}
                              className="w-14 rounded-lg px-1.5 py-1 text-right text-xs font-bold border bg-transparent tabular-nums"
                            />
                            <span className="text-xs text-gray-500">%</span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`text-xs font-semibold ${
                      Math.round(draftPctSum) === 100 ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    Total: {Math.round(draftPctSum)}%
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveDistribution}
                    className="min-h-10 px-4 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Apply distribution'}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Matrix or Periods */}
        {computedPeriods.length === 0 ? (
          <div
            className={`rounded-3xl p-8 text-center text-xs text-gray-500 border space-y-3 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-200'
            }`}
          >
            <p>No schedule saved yet.</p>
            <button
              type="button"
              onClick={() => setShowBuilder(true)}
              className="min-h-10 px-4 rounded-xl font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
            >
              Set up income &amp; categories
            </button>
          </div>
        ) : viewMode === 'matrix' ? (
          <section
            ref={matrixSectionRef}
            className={`scroll-mt-20 rounded-3xl p-4 border space-y-2.5 ${
              isDark ? 'bg-[#1f1c29] border-violet-950/60' : 'bg-[#f4f1fa] border-[#e2daf2]'
            }`}
          >
            <div>
              <h2 className="text-base font-bold tracking-tight">Category matrix</h2>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                Swipe horizontally to compare{' '}
                {activeSchedule?.horizon_days === 30 ? 'weeks' : 'days'}.
              </p>
            </div>

            <div
              className={`rounded-2xl border overflow-x-auto ${
                isDark ? 'bg-[#181920] border-gray-800' : 'bg-white border-gray-200/90'
              }`}
            >
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr
                    className={`border-b text-xs font-semibold ${
                      isDark
                        ? 'border-gray-800 text-gray-400'
                        : 'border-gray-200/80 text-gray-500'
                    }`}
                  >
                    <th
                      className={`py-3 px-3.5 min-w-[128px] whitespace-nowrap sticky left-0 z-20 border-r ${
                        isDark
                          ? 'bg-[#141d19] border-gray-800/90 text-gray-300'
                          : 'bg-[#f1f5ec] border-gray-200/70 text-gray-700'
                      }`}
                    >
                      Category
                    </th>
                    {computedPeriods.map((p) => (
                      <th
                        key={p.id}
                        className="py-3 px-3 min-w-[88px] whitespace-nowrap tabular-nums"
                      >
                        {p.periodLabel}
                      </th>
                    ))}
                    <th className="py-3 px-3 min-w-[88px] whitespace-nowrap tabular-nums">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody
                  className={`divide-y text-xs ${
                    isDark ? 'divide-gray-800/80' : 'divide-gray-200/70'
                  }`}
                >
                  {activeCategories.map((cat, idx) => {
                    let rowTotal = 0
                    const color = getCategoryColor(cat, idx)
                    return (
                      <tr key={cat}>
                        <td
                          className={`py-3 px-3.5 min-w-[128px] font-bold whitespace-nowrap sticky left-0 z-10 border-r ${
                            isDark
                              ? 'bg-[#141d19] border-gray-800/90 text-gray-100'
                              : 'bg-[#f1f5ec] border-gray-200/70 text-[#1c2a23]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span>{cat}</span>
                          </span>
                        </td>
                        {computedPeriods.map((p) => {
                          const match = p.allocations.find((a) => a.category === cat)
                          const planned = match ? match.plannedDisplay : 0
                          rowTotal += planned
                          return (
                            <td key={p.id} className="py-3 px-3 tabular-nums whitespace-nowrap">
                              {formatMoney(symbol, planned, 0)}
                            </td>
                          )
                        })}
                        <td className="py-3 px-3 font-bold tabular-nums whitespace-nowrap">
                          {formatMoney(symbol, rowTotal, 0)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr
                    className={`border-t-2 text-xs font-extrabold ${
                      isDark
                        ? 'border-emerald-800/70 bg-[#1c2d24] text-[#d9f99d]'
                        : 'border-[#bdd6a1] bg-[#e4f1d4] text-[#172814]'
                    }`}
                  >
                    <td
                      className={`py-3 px-3.5 min-w-[128px] whitespace-nowrap sticky left-0 z-20 border-r ${
                        isDark
                          ? 'bg-[#1c2d24] border-emerald-800/70 text-[#d9f99d]'
                          : 'bg-[#e4f1d4] border-[#bdd6a1] text-[#172814]'
                      }`}
                    >
                      Total
                    </td>
                    {computedPeriods.map((p) => {
                      const periodSum = p.allocations.reduce(
                        (sum, a) => sum + Number(a.plannedDisplay || 0),
                        0
                      )
                      return (
                        <td key={p.id} className="py-3 px-3 tabular-nums whitespace-nowrap">
                          {formatMoney(symbol, periodSum, 0)}
                        </td>
                      )
                    })}
                    <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                      {formatMoney(symbol, totals.planned, 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        ) : (
          <section
            className={`rounded-3xl p-4 border space-y-2.5 ${
              isDark ? 'bg-[#1f1c29] border-violet-950/60' : 'bg-[#f4f1fa] border-[#e2daf2]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {activeSchedule?.horizon_days === 30 ? 'Weekly plan' : 'Daily plan'}
                </h2>
                <p className="text-xs text-gray-500">
                  {formatMoney(symbol, perPeriodPlanned, 0)} planned each{' '}
                  {activeSchedule?.horizon_days === 30 ? 'week' : 'day'}
                  {activeSpan
                    ? ` · ${formatDayMonthSpaced(activeSpan.startKey)}–${formatDayMonthSpaced(
                        activeSpan.endKey
                      )}`
                    : ''}
                </p>
              </div>
            </div>

            <div
              className={`rounded-2xl px-3.5 py-2 border text-xs flex items-center gap-2 flex-wrap ${
                isDark
                  ? 'bg-[#161920] border-gray-800 text-gray-200'
                  : 'bg-white border-gray-200/80 text-gray-700'
              }`}
            >
              <span className="font-semibold text-gray-500">Status:</span>
              <span className="px-2 py-0.5 rounded-md font-bold bg-emerald-700 text-white dark:bg-emerald-400 dark:text-slate-950">
                {statusCounts.onTrack} On Track
              </span>
              <span className="px-2 py-0.5 rounded-md font-bold bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900">
                {statusCounts.pending} Pending
              </span>
              <span className="px-2 py-0.5 rounded-md font-bold bg-rose-600 text-white">
                {statusCounts.over} Over
              </span>
            </div>

            {computedPeriods.map((period) => {
              const periodTotal = period.plannedDisplay || 1
              const isOver = period.remainingDisplay < 0
              const isOnTrack = period.actualDisplay > 0 && !isOver
              const isPending = period.actualDisplay <= 0
              const isToday = period.id === todayPeriod?.id
              const spentPct = Math.min(100, Math.round((period.actualDisplay / periodTotal) * 100))

              const cardTone = isOver
                ? isDark
                  ? 'bg-rose-950/45 border-rose-500/70 hover:border-rose-400'
                  : 'bg-rose-50 border-rose-400 hover:border-rose-500'
                : isOnTrack
                ? isDark
                  ? 'bg-[#192c22] border-emerald-500/60 hover:border-emerald-400'
                  : 'bg-[#eaf6e6] border-emerald-400 hover:border-emerald-500'
                : isDark
                ? 'bg-[#16191f] border-slate-700 hover:border-slate-500'
                : 'bg-white border-slate-300 hover:border-slate-400'

              const metaTextTone = isPending
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-[#172814] dark:text-gray-100'

              return (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => openPeriodSheet(period)}
                  className={`w-full text-left rounded-2xl p-3.5 border transition cursor-pointer space-y-2.5 ${cardTone}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold leading-tight">{period.periodLabel}</p>
                        {isToday && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold bg-[#c4f24b] text-[#172814]">
                            Today
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] sm:text-xs leading-snug text-gray-600 dark:text-gray-400 mt-0.5">
                        {period.rangeLabel}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-extrabold tabular-nums whitespace-nowrap ${
                          isOver ? 'text-rose-700 dark:text-rose-300' : ''
                        }`}
                      >
                        {isOver
                          ? `${formatAdaptiveMoney(symbol, Math.abs(period.remainingDisplay), 7)} Over!`
                          : `${formatAdaptiveMoney(symbol, period.remainingDisplay, 7)} left`}
                      </p>
                      <span
                        className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${period.status.tone}`}
                      >
                        {period.status.label}
                      </span>
                    </div>
                  </div>

                  {isOver || isOnTrack ? (
                    <div className="h-2 w-full rounded-full overflow-hidden bg-black/15 dark:bg-white/15">
                      <div
                        style={{ width: `${Math.max(spentPct, 8)}%` }}
                        className={`h-full rounded-full transition-all ${
                          isOver ? 'bg-rose-600' : 'bg-emerald-600'
                        }`}
                      />
                    </div>
                  ) : (
                    <div className="h-2 w-full rounded-full overflow-hidden flex bg-black/10 dark:bg-white/10">
                      {period.allocations.map((alloc, i) => {
                        const pct = Math.round((alloc.plannedDisplay / periodTotal) * 100)
                        return (
                          <div
                            key={alloc.category}
                            style={{
                              width: `${Math.max(pct, 3)}%`,
                              backgroundColor: getCategoryColor(alloc.category, i),
                            }}
                            className="h-full"
                          />
                        )
                      })}
                    </div>
                  )}

                  <p className={`text-[11px] font-semibold tabular-nums ${metaTextTone}`}>
                    {period.allocations.length}{' '}
                    {period.allocations.length === 1 ? 'category' : 'categories'}{' '}
                    {formatAdaptiveMoney(symbol, period.actualDisplay, 8)} spent of{' '}
                    {formatMoney(symbol, period.plannedDisplay, 0)}
                  </p>

                  <div className={`flex items-center justify-between gap-2 text-xs ${metaTextTone}`}>
                    <span className="truncate font-medium">
                      {period.allocations.length}{' '}
                      {period.allocations.length === 1 ? 'category' : 'categories'}
                    </span>
                    <span
                      className={`font-bold whitespace-nowrap shrink-0 ${
                        isOver
                          ? 'text-rose-700 dark:text-rose-300'
                          : isPending
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-emerald-800 dark:text-emerald-300'
                      }`}
                    >
                      View details →
                    </span>
                  </div>
                </button>
              )
            })}
          </section>
        )}

        {activeSchedule && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-10 px-4 rounded-xl text-xs font-semibold text-rose-600 border border-rose-500/40 cursor-pointer"
            >
              {isViewingDraft ? 'Discard draft' : 'Delete schedule'}
            </button>
          </div>
        )}
      </main>

      {/* Delete / Discard Confirmation Modal */}
      {confirmDelete && activeSchedule && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-schedule-modal-title"
        >
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border text-center space-y-4 ${
              isDark
                ? 'bg-[#1a221e] border-gray-800 text-gray-100'
                : 'bg-white border-gray-100 text-[#172814]'
            }`}
          >
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Confirm removal
            </p>
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center text-2xl mx-auto">
              ⚠️
            </div>
            <div className="space-y-1.5">
              <h2 id="delete-schedule-modal-title" className="text-lg font-extrabold tracking-tight">
                {isViewingDraft ? 'Discard this draft?' : 'Delete this schedule?'}
              </h2>
              <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                Are you sure you want to permanently remove{' '}
                <strong className={isDark ? 'text-white' : 'text-gray-900'}>
                  {activeSchedule.title}
                </strong>
                ? This action cannot be undone.
              </p>
            </div>
            <div
              className={`rounded-2xl px-4 py-3 text-xs border ${
                isDark
                  ? 'bg-[#131916] border-gray-800 text-gray-300'
                  : 'bg-[#f6f8f2] border-[#e4eadb] text-gray-700'
              }`}
            >
              <span className="text-gray-500">Plan summary: </span>
              <strong className="tabular-nums">
                {activeSchedule.horizon_days || 7}-day · {formatMoney(symbol, totals.planned, 0)}
              </strong>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(false)}
                className={`min-h-11 rounded-2xl text-xs font-bold border cursor-pointer ${
                  isDark
                    ? 'bg-[#131916] border-gray-700 text-gray-200 hover:bg-[#1c2420]'
                    : 'bg-[#f5f6f4] border-gray-200 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteActiveSchedule}
                className="min-h-11 rounded-2xl text-xs font-bold bg-[#e11d48] text-white hover:bg-[#be123c] cursor-pointer shadow-sm"
              >
                {saving
                  ? 'Removing...'
                  : isViewingDraft
                  ? 'Confirm discard'
                  : 'Confirm delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Builder Bottom Sheet */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end justify-center">
          <form
            onSubmit={handleGenerateFromIntake}
            className={`w-full max-w-lg max-h-[86vh] flex flex-col rounded-t-3xl overflow-hidden border-t ${
              isDark
                ? 'bg-[#171f1b] border-emerald-900/50 text-gray-100'
                : 'bg-[#fcfdfb] border-gray-200 text-[#172814]'
            }`}
          >
            <div className="px-5 pt-3 pb-3 border-b border-black/5 dark:border-white/10">
              <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-700 mx-auto mb-3" />
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold tracking-tight">Build Ribbit Schedule</h2>
                  <p className="text-[11px] text-gray-500">
                    Creates a draft first; overlapping dates are blocked.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBuilder(false)}
                  className={`min-h-9 px-3.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    isDark
                      ? 'bg-[#1f2924] border-gray-700 text-gray-200'
                      : 'bg-white border-gray-200 text-gray-700'
                  }`}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
              <div
                className={`rounded-2xl p-3.5 border grid grid-cols-2 gap-3 ${
                  isDark ? 'bg-[#162026] border-sky-900/40' : 'bg-[#eef4f8] border-[#d6e4ed]'
                }`}
              >
                <label className="space-y-1.5 text-xs min-w-0">
                  <span className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 whitespace-nowrap">
                    Horizon
                  </span>
                  <select
                    value={horizonDays}
                    onChange={(e) => setHorizonDays(Number(e.target.value) === 30 ? 30 : 7)}
                    className={`w-full min-h-11 rounded-xl px-3 border text-xs font-semibold ${
                      isDark
                        ? 'bg-[#10171b] border-gray-700 text-gray-100'
                        : 'bg-white border-gray-200 text-gray-900'
                    }`}
                  >
                    <option value={7}>7-day</option>
                    <option value={30}>30-day</option>
                  </select>
                </label>

                <label className="space-y-1.5 text-xs min-w-0">
                  <span className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 whitespace-nowrap">
                    Budget ({symbol})
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="10"
                    step="10"
                    placeholder="1700"
                    value={incomeInput}
                    onChange={(e) => setIncomeInput(e.target.value)}
                    className={`w-full min-h-11 rounded-xl px-3 border text-sm font-bold tabular-nums ${
                      isDark
                        ? 'bg-[#10171b] border-gray-700 text-gray-100'
                        : 'bg-white border-gray-200 text-gray-900'
                    }`}
                  />
                </label>

                <div className="col-span-2 space-y-1.5 text-xs min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                      Starting date
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setStartDateInput(toLocalDateKey(new Date()))}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white dark:bg-[#10171b] border border-gray-300 dark:border-gray-700 cursor-pointer"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStartDateInput(addDaysToDateKey(toLocalDateKey(new Date()), 1))
                        }
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                      >
                        Tomorrow
                      </button>
                    </div>
                  </div>
                  <input
                    type="date"
                    value={startDateInput}
                    onChange={(e) => setStartDateInput(e.target.value)}
                    className={`w-full min-h-11 rounded-xl px-3 border text-xs font-semibold tabular-nums ${
                      isDark
                        ? 'bg-[#10171b] border-gray-700 text-gray-100 scheme-dark'
                        : 'bg-white border-gray-200 text-gray-900'
                    }`}
                    required
                  />
                  <p className="text-[10px] text-gray-500 tabular-nums">
                    Ends {formatDayMonthSpaced(addDaysToDateKey(startDateInput, horizonDays - 1), true)}
                  </p>
                </div>
              </div>

              <div
                className={`rounded-2xl p-3.5 border space-y-2.5 ${
                  isDark ? 'bg-[#211f17] border-amber-900/40' : 'bg-[#faf6ec] border-[#ece2c8]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-gray-700 dark:text-gray-200">
                    Categories in every period
                  </p>
                  <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
                    {selectedCategories.length} selected
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {ALL_CATEGORIES.map((cat) => {
                    const active = selectedCategories.includes(cat)
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        className={`min-h-9 px-3.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                          active
                            ? 'bg-[#c4f24b] text-[#172814] border-[#9fd62f] shadow-xs'
                            : isDark
                            ? 'bg-[#171918] border-gray-700/80 text-gray-300'
                            : 'bg-white border-gray-200 text-gray-700'
                        }`}
                      >
                        {cat}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div
              className={`px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] border-t ${
                isDark ? 'bg-[#15211a] border-emerald-900/50' : 'bg-[#eff6e8] border-[#d6e6c8]'
              }`}
            >
              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-12 rounded-2xl text-sm font-extrabold bg-[#c4f24b] text-[#172814] cursor-pointer active:scale-[0.99] transition"
              >
                Create Draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Period View Details / Editor Sheet */}
      {editingPeriod && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div
            className={`w-full max-w-lg max-h-[82vh] overflow-y-auto rounded-t-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] sm:pb-6 space-y-3.5 ${
              isDark ? 'bg-[#1a221e] text-gray-100' : 'bg-white text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">{editingPeriod.periodLabel}</h2>
                <p className="text-xs text-gray-500">{editingPeriod.rangeLabel}</p>
              </div>
              <button
                type="button"
                onClick={closePeriodSheet}
                className="min-h-9 px-3 rounded-xl text-xs border cursor-pointer"
              >
                Cancel
              </button>
            </div>

            {removedFromPeriod && !applyToAllPeriods && (
              <div className="rounded-xl px-3 py-2 text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                Removed <strong>{removedFromPeriod.category}</strong> ({symbol}
                {(removedFromPeriod.amountBase * rate).toFixed(0)}) will be redistributed to other
                periods on save.
              </div>
            )}

            <div className="space-y-2">
              {draftAllocations.map((alloc, i) => (
                <div
                  key={alloc.category}
                  className="flex items-center justify-between gap-2 rounded-xl p-2.5 border border-gray-500/20"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getCategoryColor(alloc.category, i) }}
                    />
                    <span className="text-xs font-semibold truncate">{alloc.category}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-gray-500">{symbol}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="1"
                      value={alloc.plannedDisplay}
                      onChange={(e) => {
                        const val = e.target.value
                        setDraftAllocations((prev) =>
                          prev.map((item, idx) =>
                            idx === i ? { ...item, plannedDisplay: val } : item
                          )
                        )
                      }}
                      className="w-24 min-h-10 rounded-lg px-2.5 border bg-transparent text-right text-sm font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveCategoryFromSheet(alloc.category)}
                      aria-label={`Remove ${alloc.category}`}
                      className="w-8 h-10 rounded-lg text-xs font-bold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl p-3 border border-dashed border-emerald-500/40 space-y-2">
              <p className="text-[11px] font-bold uppercase text-emerald-600">Add expense category</p>
              <div className="grid grid-cols-5 gap-2">
                <select
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="col-span-3 min-h-10 rounded-xl px-2 border bg-transparent text-xs"
                >
                  {ALL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  value={newCategoryAmount}
                  onChange={(e) => setNewCategoryAmount(e.target.value)}
                  className="col-span-2 min-h-10 rounded-xl px-2 border bg-transparent text-xs tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleAddCategoryToSheet}
                className="w-full min-h-10 rounded-xl text-xs font-bold border border-emerald-500 text-emerald-600 cursor-pointer"
              >
                + Add to this period
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={applyToAllPeriods}
                onChange={(e) => setApplyToAllPeriods(e.target.checked)}
                className="w-4 h-4 accent-[#a8e64d]"
              />
              <span>Apply these category amounts to all periods</span>
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={handleSavePeriodSheet}
              className="w-full min-h-12 rounded-2xl text-sm font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function RibbitSchedulePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f4f6ef]" />}>
      <ScheduleContent />
    </Suspense>
  )
}
