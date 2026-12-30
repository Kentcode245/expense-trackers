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

function parseDateKey(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, (m || 1) - 1, d || 1)
}

function formatShortDateEn(dateKey) {
  const dt = parseDateKey(dateKey)
  if (!dt) return String(dateKey || '')
  const day = dt.getDate()
  const mon = MONTHS_EN[dt.getMonth()] || ''
  const wd = WEEKDAYS_EN[dt.getDay()] || ''
  return `${day}${mon} ${wd}`
}

function formatPeriodRangeEn(row, isMonthly) {
  const startKey = row?.dateKey
  if (!startKey) return ''
  if (!isMonthly) return formatShortDateEn(startKey)
  const startDt = parseDateKey(startKey)
  if (!startDt) return String(row?.rangeLabel || startKey)
  const endDt = row?.endKey
    ? parseDateKey(row.endKey)
    : new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() + 6)
  const endKey = endDt ? toLocalDateKey(endDt) : startKey
  return `${formatShortDateEn(startKey)}–${formatShortDateEn(endKey)}`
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

function buildOutlineRows(horizonDays = 7, totalBudget = 1700, categories = DEFAULT_CATEGORIES) {
  const activeCats = categories.length > 0 ? categories : DEFAULT_CATEGORIES
  const weightSum = activeCats.reduce((s, c) => s + (CATEGORY_WEIGHTS[c] || 0.15), 0) || 1
  const isMonthly = horizonDays === 30
  const periodCount = isMonthly ? 4 : 7
  const start = new Date()
  const baseStart = new Date(start.getFullYear(), start.getMonth(), start.getDate())

  return Array.from({ length: periodCount }, (_, idx) => {
    const startDate = new Date(baseStart)
    startDate.setDate(baseStart.getDate() + (isMonthly ? idx * 7 : idx))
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
        ? `${formatShortDateEn(dateKey)}–${formatShortDateEn(endKey)}`
        : formatShortDateEn(dateKey),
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
      tone: 'text-slate-600 bg-slate-100 border border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
      cardTone: 'border-gray-200/80 dark:border-gray-800',
    }
  }
  if (actual > planned) {
    return {
      key: 'over',
      label: '! Over',
      tone: 'text-rose-700 bg-rose-500/15 border border-rose-500/35 dark:text-rose-300',
      cardTone: 'border-rose-400/80 bg-rose-50/40 dark:bg-rose-950/20 dark:border-rose-500/60',
    }
  }
  return {
    key: 'on_track',
    label: '✓ On track',
    tone: 'text-emerald-800 bg-emerald-500/20 border border-emerald-500/40 dark:text-emerald-200',
    cardTone: 'border-emerald-400/70 bg-emerald-50/35 dark:bg-emerald-950/20 dark:border-emerald-500/50',
  }
}

function formatMoney(symbol, value, decimals = 2) {
  const num = Number(value || 0)
  return `${symbol}${num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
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
      if (parsedDraft?.rows?.length) {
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
        setActiveScheduleId(parsedDraft.id)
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

  const periodTally = useMemo(() => {
    let onTrack = 0
    let pending = 0
    let over = 0
    for (const p of computedPeriods) {
      if (p.status.key === 'on_track') onTrack += 1
      else if (p.status.key === 'over') over += 1
      else pending += 1
    }
    return { onTrack, pending, over }
  }, [computedPeriods])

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

  const persistSchedule = async (scheduleObj, toastPrefix = 'Saved') => {
    if (!user?.id) return
    setSaving(true)

    const safeId = ensureUuid(scheduleObj.id)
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
    await persistSchedule(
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
    clearDraftStorage()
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
  }

  const handleGenerateFromIntake = async (e) => {
    e.preventDefault()
    const totalBase = Math.max(10, parseFloat(incomeInput) || 1700) / rate
    const rows = buildOutlineRows(horizonDays, totalBase, selectedCategories)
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
      handleDiscardDraft()
      setConfirmDelete(false)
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
  }

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    )
  }

  const perPeriodPlanned =
    computedPeriods.length > 0 ? totals.planned / computedPeriods.length : 0

  return (
    <div
      className={`min-h-screen pb-28 px-3.5 sm:px-4 pt-12 transition-colors ${
        isDark ? 'bg-[#101613] text-gray-100' : 'bg-[#f4f6ef] text-[#172814]'
      }`}
    >
      {toast && (
        <div className="fixed top-5 right-5 left-5 sm:left-auto z-50">
          <div
            className={`px-4 py-3 rounded-2xl border shadow-xl flex items-center justify-between gap-3 backdrop-blur-md transition-all ${
              isDark
                ? 'bg-[#1e2723]/95 border-emerald-500/30 text-white'
                : 'bg-white/95 border-emerald-200 text-gray-900'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={toast.iconSrc || FROG_TOAST_LOGO}
                alt="FroggyBank logo"
                className="w-8 h-8 rounded-xl object-cover shrink-0 bg-[#ccf244]"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">{toast.title}</p>
                <p className="text-[10px] text-gray-400 mt-0.5 truncate">{toast.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-gray-400 hover:text-gray-200 text-xs ml-2 cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={`/?currency=${currency}`}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-[#1a241f] border-gray-800 text-gray-200'
                  : 'bg-white border-gray-200 text-gray-800'
              }`}
            >
              ← Back
            </Link>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate">
                Ribbit Schedule
              </h1>
              <p className="text-xs text-gray-500 truncate">
                {activeSchedule ? activeSchedule.title : 'Create your first budget plan'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowBuilder((v) => !v)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer whitespace-nowrap"
            >
              {showBuilder ? 'Close builder' : '+ New plan'}
            </button>

            {activeSchedule && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-rose-300 text-rose-600 dark:border-rose-900 dark:text-rose-300 cursor-pointer whitespace-nowrap"
              >
                Delete
              </button>
            )}
          </div>
        </header>

        {pendingDraft && (
          <div
            className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 flex-wrap ${
              isDark
                ? 'bg-[#1a2920] border-emerald-700/70'
                : 'bg-[#eaf6e6] border-[#b7ddb0]'
            }`}
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                Draft schedule ready — save to keep it
              </p>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                {pendingDraft.title} · {pendingDraft.horizon_days === 30 ? 'Monthly (4 weeks)' : 'Weekly (7 days)'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-gray-300 dark:border-gray-700 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDraft}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#234232] text-white hover:bg-[#193024] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save schedule'}
              </button>
            </div>
          </div>
        )}

        {combinedScheduleItems.length > 0 && (
          <section
            className={`rounded-3xl p-4 border space-y-2.5 ${
              isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Saved schedules ({combinedScheduleItems.length})
              </h2>
              {combinedScheduleItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllSchedules((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                >
                  {showAllSchedules ? 'Show selected' : 'Show all'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {visibleScheduleItems.map((item) => {
                const isSelected = item.id === activeSchedule?.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveScheduleId(item.id)
                      setIsEditingDistribution(false)
                    }}
                    className={`px-3 py-2 rounded-2xl text-xs font-semibold border transition cursor-pointer flex items-center gap-2 ${
                      isSelected
                        ? 'bg-[#c4f24b] text-[#172814] border-[#a8d832]'
                        : isDark
                        ? 'bg-[#121815] border-gray-800 text-gray-300'
                        : 'bg-[#f8f9f5] border-gray-200 text-gray-700'
                    }`}
                  >
                    <span>{item.title}</span>
                    {item.isDraft && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-200">
                        Draft
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {showBuilder && (
          <form
            onSubmit={handleGenerateFromIntake}
            className={`rounded-3xl p-4 border space-y-4 ${
              isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Build new schedule</h2>
              <span className="text-xs text-gray-500">{currency}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Total budget ({symbol})</label>
                <input
                  type="number"
                  min="10"
                  step="1"
                  value={incomeInput}
                  onChange={(e) => setIncomeInput(e.target.value)}
                  className={`w-full rounded-2xl px-3.5 py-2.5 text-sm font-semibold border ${
                    isDark ? 'bg-[#121815] border-gray-800' : 'bg-[#f8f9f5] border-gray-200'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs text-gray-500 mb-1">Horizon</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHorizonDays(7)}
                    className={`py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${
                      horizonDays === 7
                        ? 'bg-[#c4f24b] text-[#172814] border-[#a8d832]'
                        : isDark
                        ? 'bg-[#121815] border-gray-800 text-gray-300'
                        : 'bg-[#f8f9f5] border-gray-200 text-gray-700'
                    }`}
                  >
                    7 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => setHorizonDays(30)}
                    className={`py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${
                      horizonDays === 30
                        ? 'bg-[#c4f24b] text-[#172814] border-[#a8d832]'
                        : isDark
                        ? 'bg-[#121815] border-gray-800 text-gray-300'
                        : 'bg-[#f8f9f5] border-gray-200 text-gray-700'
                    }`}
                  >
                    30 Days (4 wks)
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1.5">Categories</label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat)
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-[#234232] text-white border-[#234232]'
                          : isDark
                          ? 'bg-[#121815] border-gray-800 text-gray-300'
                          : 'bg-[#f8f9f5] border-gray-200 text-gray-600'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                })}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl text-xs font-bold bg-[#234232] text-white hover:bg-[#193024] cursor-pointer"
            >
              Generate draft schedule
            </button>
          </form>
        )}

        {activeSchedule && (
          <section className="grid grid-cols-3 gap-2.5">
            <div
              className={`rounded-2xl p-3.5 border ${
                isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              <p className="text-[11px] text-gray-500">Planned</p>
              <p className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                {formatMoney(symbol, totals.planned, 0)}
              </p>
            </div>
            <div
              className={`rounded-2xl p-3.5 border ${
                isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              <p className="text-[11px] text-gray-500">Spent</p>
              <p className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                {formatMoney(symbol, totals.actual, 0)}
              </p>
            </div>
            <div
              className={`rounded-2xl p-3.5 border ${
                isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              <p className="text-[11px] text-gray-500">
                {totals.remaining < 0 ? 'Over' : 'Left'}
              </p>
              <p
                className={`text-sm sm:text-base font-bold tabular-nums mt-0.5 ${
                  totals.remaining < 0 ? 'text-rose-600 dark:text-rose-400' : ''
                }`}
              >
                {formatMoney(symbol, Math.abs(totals.remaining), 0)}
              </p>
            </div>
          </section>
        )}

        {activeSchedule && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('schedule')}
              className={`px-3.5 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${
                viewMode === 'schedule'
                  ? 'bg-[#c4f24b] text-[#172814] border-[#a8d832]'
                  : isDark
                  ? 'bg-[#18211c] border-gray-800 text-gray-300'
                  : 'bg-white border-gray-200 text-gray-700'
              }`}
            >
              Period cards
            </button>
            <button
              type="button"
              onClick={handleSelectMatrixView}
              className={`px-3.5 py-2 rounded-2xl text-xs font-bold border cursor-pointer ${
                viewMode === 'matrix'
                  ? 'bg-[#c4f24b] text-[#172814] border-[#a8d832]'
                  : isDark
                  ? 'bg-[#18211c] border-gray-800 text-gray-300'
                  : 'bg-white border-gray-200 text-gray-700'
              }`}
            >
              Category matrix
            </button>
          </div>
        )}

        {viewMode === 'schedule' && computedPeriods.length > 0 && (
          <section
            className={`rounded-3xl p-4 border space-y-2.5 ${
              isDark ? 'bg-[#1f1c29] border-violet-950/60' : 'bg-[#f4f1fa] border-[#e2daf2]'
            }`}
          >
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {activeSchedule?.horizon_days === 30 ? 'Weekly plan' : 'Daily plan'}
                </h2>
                <p className="text-xs text-gray-500">
                  {formatMoney(symbol, perPeriodPlanned, 0)} planned each{' '}
                  {activeSchedule?.horizon_days === 30 ? 'week' : 'day'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {periodTally.onTrack} on track
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-600 dark:text-slate-300 tabular-nums">
                  {periodTally.pending} pending
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 tabular-nums">
                  {periodTally.over} over
                </span>
              </div>
            </div>

            {computedPeriods.map((period) => {
              const periodTotal = period.plannedDisplay || 1
              const isOver = period.status.key === 'over'
              return (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => openPeriodSheet(period)}
                  className={`w-full text-left rounded-2xl p-3.5 border transition cursor-pointer space-y-2.5 ${
                    isDark ? 'bg-[#15181d]' : 'bg-white'
                  } ${period.status.cardTone}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold leading-tight">{period.periodLabel}</p>
                      <p className="text-xs text-gray-500 mt-0.5 whitespace-nowrap">
                        {period.rangeLabel}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                          isOver ? 'text-rose-600 dark:text-rose-400' : ''
                        }`}
                      >
                        {isOver
                          ? `${formatMoney(symbol, Math.abs(period.remainingDisplay), 0)} over`
                          : `${formatMoney(symbol, period.remainingDisplay, 0)} left`}
                      </p>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${period.status.tone}`}
                      >
                        {period.status.label}
                      </span>
                    </div>
                  </div>

                  <div className="h-2 w-full rounded-full overflow-hidden flex bg-black/5 dark:bg-white/10">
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

                  <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
                    <span className="truncate">
                      {period.allocations.length}{' '}
                      {period.allocations.length === 1 ? 'category' : 'categories'}
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
                      View details →
                    </span>
                  </div>
                </button>
              )
            })}
          </section>
        )}

        {viewMode === 'matrix' && computedPeriods.length > 0 && (
          <section
            ref={matrixSectionRef}
            className={`rounded-3xl p-4 border space-y-3 overflow-x-auto ${
              isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <h2 className="text-sm font-bold">Category matrix</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-800 text-left text-gray-500">
                  <th className="py-2 pr-3">Category</th>
                  {computedPeriods.map((p) => (
                    <th key={p.id} className="py-2 px-2 whitespace-nowrap">
                      {p.periodLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeCategories.map((cat) => (
                  <tr key={cat} className="border-b border-gray-100 dark:border-gray-800/60">
                    <td className="py-2 pr-3 font-semibold whitespace-nowrap">{cat}</td>
                    {computedPeriods.map((p) => {
                      const alloc = p.allocations.find((a) => a.category === cat)
                      return (
                        <td key={`${cat}-${p.id}`} className="py-2 px-2 tabular-nums whitespace-nowrap">
                          {alloc ? formatMoney(symbol, alloc.plannedDisplay, 0) : '—'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {categoryBreakdown.length > 0 && (
          <section
            ref={planDistributionRef}
            className={`rounded-3xl p-4 border space-y-3 ${
              isDark ? 'bg-[#18211c] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Plan distribution</h2>
              {!isEditingDistribution ? (
                <button
                  type="button"
                  onClick={startDistributionEditor}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                >
                  Edit %
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleNormalizePct}
                    className="text-xs font-semibold text-gray-500 cursor-pointer"
                  >
                    Normalize
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDistribution}
                    className="px-3 py-1 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
                  >
                    Save %
                  </button>
                </div>
              )}
            </div>

            {!isEditingDistribution ? (
              <div className="space-y-2">
                {categoryBreakdown.map((item) => (
                  <div key={item.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.category}
                      </span>
                      <span className="tabular-nums text-gray-500">
                        {item.pct}% · {formatMoney(symbol, item.amount, 0)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>Total share</span>
                  <span
                    className={`font-bold tabular-nums ${
                      Math.round(draftPctSum) === 100
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {Math.round(draftPctSum)}%
                  </span>
                </div>
                {categoryBreakdown.map((item) => {
                  const locked = lockedCategories.includes(item.category)
                  const val = pctDrafts[item.category] ?? item.pct
                  return (
                    <div key={item.category} className="flex items-center gap-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => toggleLockCategory(item.category)}
                        className={`px-2 py-1 rounded-lg border cursor-pointer ${
                          locked
                            ? 'bg-[#234232] text-white border-[#234232]'
                            : 'border-gray-300 dark:border-gray-700 text-gray-500'
                        }`}
                      >
                        {locked ? '🔒' : '🔓'}
                      </button>
                      <span className="w-28 truncate font-semibold">{item.category}</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={val}
                        onChange={(e) => handleAdjustPct(item.category, e.target.value)}
                        className="flex-1"
                      />
                      <span className="w-10 text-right tabular-nums font-bold">{val}%</span>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {editingPeriod && (
        <div
          onClick={closePeriodSheet}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 border shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto ${
              isDark ? 'bg-[#18211c] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">{editingPeriod.periodLabel}</h3>
                <p className="text-xs text-gray-500">{editingPeriod.rangeLabel}</p>
              </div>
              <button
                type="button"
                onClick={closePeriodSheet}
                className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              {draftAllocations.map((alloc) => (
                <div key={alloc.category} className="flex items-center gap-2">
                  <span className="flex-1 text-xs font-semibold truncate">{alloc.category}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={alloc.plannedDisplay}
                    onChange={(e) =>
                      setDraftAllocations((prev) =>
                        prev.map((item) =>
                          item.category === alloc.category
                            ? { ...item, plannedDisplay: e.target.value }
                            : item
                        )
                      )
                    }
                    className={`w-28 rounded-xl px-2.5 py-1.5 text-xs font-bold tabular-nums border ${
                      isDark ? 'bg-[#121815] border-gray-800' : 'bg-[#f8f9f5] border-gray-200'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveCategoryFromSheet(alloc.category)}
                    className="px-2 py-1.5 rounded-xl text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-gray-200 dark:border-gray-800">
              <select
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className={`flex-1 rounded-xl px-2.5 py-2 text-xs border ${
                  isDark ? 'bg-[#121815] border-gray-800' : 'bg-[#f8f9f5] border-gray-200'
                }`}
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="1"
                value={newCategoryAmount}
                onChange={(e) => setNewCategoryAmount(e.target.value)}
                className={`w-20 rounded-xl px-2.5 py-2 text-xs border ${
                  isDark ? 'bg-[#121815] border-gray-800' : 'bg-[#f8f9f5] border-gray-200'
                }`}
              />
              <button
                type="button"
                onClick={handleAddCategoryToSheet}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
              >
                Add
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToAllPeriods}
                onChange={(e) => setApplyToAllPeriods(e.target.checked)}
              />
              Apply category removal to all periods
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closePeriodSheet}
                className="flex-1 py-2.5 rounded-2xl text-xs font-semibold border border-gray-300 dark:border-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePeriodSheet}
                className="flex-1 py-2.5 rounded-2xl text-xs font-bold bg-[#234232] text-white hover:bg-[#193024] cursor-pointer"
              >
                Save changes
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && activeSchedule && (
        <div
          onClick={() => setConfirmDelete(false)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-5 border shadow-2xl space-y-4 ${
              isDark ? 'bg-[#18211c] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <h3 className="text-base font-bold">Delete schedule?</h3>
            <p className="text-xs text-gray-500">
              Remove &ldquo;{activeSchedule.title}&rdquo;. This cannot be undone.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="flex-1 py-2.5 rounded-2xl text-xs font-semibold border border-gray-300 dark:border-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteActiveSchedule}
                className="flex-1 py-2.5 rounded-2xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Deleting...' : 'Delete'}
              </button>
            </div>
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
