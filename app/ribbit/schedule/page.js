'use client'

import { useEffect, useMemo, useState, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'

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
  'Transport',
  'Groceries',
  'Savings Goals',
  'Housing',
  'Utilities',
  'Sports',
  'Entertainment',
  'Other',
]

const DEFAULT_CATEGORIES = ['Food & drink', 'Transport', 'Groceries', 'Savings Goals']

const CATEGORY_WEIGHTS = {
  'Food & drink': 0.45,
  Transport: 0.25,
  Groceries: 0.2,
  'Savings Goals': 0.1,
  Housing: 0.35,
  Utilities: 0.15,
  Sports: 0.1,
  Entertainment: 0.1,
  Other: 0.1,
}

const CACHE_PREFIX = 'froggybank_ribbit_schedules_'
const DRAFT_STORAGE_KEY = 'froggybank_ribbit_schedule_draft'

function toLocalDateKey(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatShortDate(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function normalizeAllocations(row, fallbackCategories = DEFAULT_CATEGORIES) {
  if (Array.isArray(row?.allocations) && row.allocations.length > 0) {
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
    planned: Number(((totalRowPlanned * (CATEGORY_WEIGHTS[category] || 0.15)) / weightSum).toFixed(4)),
  }))
}

function buildOutlineRows(horizonDays = 7, totalBudget = 350, categories = DEFAULT_CATEGORIES) {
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
      planned: Number(((periodBudget * (CATEGORY_WEIGHTS[category] || 0.15)) / weightSum).toFixed(4)),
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
}

function getStatus(planned, actual) {
  if (actual <= 0) return { label: 'Pending', tone: 'text-gray-400 bg-gray-500/10' }
  if (actual > planned) return { label: 'Over', tone: 'text-rose-500 bg-rose-500/10' }
  return { label: 'On track', tone: 'text-emerald-500 bg-emerald-500/10' }
}

function ScheduleContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const currencyParam = (searchParams.get('currency') || 'MYR').toUpperCase()
  const currency = EXCHANGE_RATES[currencyParam] ? currencyParam : 'MYR'
  const rate = EXCHANGE_RATES[currency] || 1
  const symbol = CURRENCY_SYMBOLS[currency] || 'RM'

  const [user, setUser] = useState(null)
  const [isDark, setIsDark] = useState(false)
  const [schedules, setSchedules] = useState([])
  const [activeScheduleId, setActiveScheduleId] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [pendingDraft, setPendingDraft] = useState(null)
  const [viewMode, setViewMode] = useState('schedule') // 'schedule' | 'matrix'

  // Intake / builder bottom sheet
  const [showBuilder, setShowBuilder] = useState(false)
  const [incomeInput, setIncomeInput] = useState('1500')
  const [horizonDays, setHorizonDays] = useState(7)
  const [selectedCategories, setSelectedCategories] = useState(DEFAULT_CATEGORIES)

  // Period editor bottom sheet
  const [editingPeriod, setEditingPeriod] = useState(null)
  const [draftAllocations, setDraftAllocations] = useState([])
  const [newCategoryName, setNewCategoryName] = useState('Entertainment')
  const [newCategoryAmount, setNewCategoryAmount] = useState('25')
  const [applyToAllPeriods, setApplyToAllPeriods] = useState(false)

  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [toast, setToast] = useState(null)

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2800)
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
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]')
        if (Array.isArray(cached) && cached.length > 0) {
          setSchedules(cached)
          setActiveScheduleId(cached[0].id)
        }
      } catch {}

      try {
        const rawDraft = sessionStorage.getItem(DRAFT_STORAGE_KEY)
        if (rawDraft) {
          const parsedDraft = JSON.parse(rawDraft)
          if (parsedDraft?.rows?.length) {
            const h = parsedDraft.horizon_days === 30 ? 30 : 7
            setPendingDraft({
              ...parsedDraft,
              horizon_days: h,
              rows: parsedDraft.rows.map((r, idx) => ({
                ...r,
                allocations: normalizeAllocations(r, DEFAULT_CATEGORIES),
                periodLabel: r.periodLabel || (h === 30 ? `Week ${idx + 1}` : `Day ${idx + 1}`),
                rangeLabel: r.rangeLabel || formatShortDate(r.dateKey),
              })),
            })
            setHorizonDays(h)
          }
        }
      } catch {}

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
        setSchedules(schedRows)
        setActiveScheduleId((prev) => prev || schedRows[0].id)
        try {
          localStorage.setItem(cacheKey, JSON.stringify(schedRows))
        } catch {}
      }
      if (Array.isArray(txRows)) setTransactions(txRows)
    }

    init()
    return () => {
      active = false
    }
  }, [router])

  const activeSchedule = useMemo(
    () => schedules.find((s) => s.id === activeScheduleId) || schedules[0] || null,
    [schedules, activeScheduleId]
  )

  const computedPeriods = useMemo(() => {
    if (!activeSchedule?.rows) return []
    const isMonthly = activeSchedule.horizon_days === 30

    return activeSchedule.rows.map((row, idx) => {
      const baseAllocations = normalizeAllocations(row, DEFAULT_CATEGORIES)

      const allocations = baseAllocations.map((alloc) => {
        const matchedExpense = transactions
          .filter((tx) => {
            if (tx.category !== alloc.category) return false
            const txDate = new Date(tx.created_at)
            if (Number.isNaN(txDate.getTime())) return false
            const key = toLocalDateKey(txDate)
            if (isMonthly) {
              const [y, m, d] = String(row.dateKey || '').split('-').map(Number)
              const start = new Date(y, (m || 1) - 1, d || 1)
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
        rangeLabel: row.rangeLabel || formatShortDate(row.dateKey),
        allocations,
        plannedDisplay: plannedTotal,
        actualDisplay: actualTotal,
        remainingDisplay: plannedTotal - actualTotal,
        status: getStatus(plannedTotal, actualTotal),
      }
    })
  }, [activeSchedule, transactions, rate])

  const activeCategories = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES)
    for (const p of computedPeriods) {
      for (const a of p.allocations) set.add(a.category)
    }
    return Array.from(set)
  }, [computedPeriods])

  const totals = useMemo(() => {
    const planned = computedPeriods.reduce((s, p) => s + p.plannedDisplay, 0)
    const actual = computedPeriods.reduce((s, p) => s + p.actualDisplay, 0)
    return { planned, actual, remaining: planned - actual }
  }, [computedPeriods])

  const persistSchedule = async (scheduleObj, toastPrefix = 'Saved') => {
    if (!user?.id) return
    setSaving(true)

    const normalizedHorizon = scheduleObj.horizon_days === 30 ? 30 : 7
    const normalizedRows = (scheduleObj.rows || []).map((r, idx) => ({
      ...r,
      id: r.id || `period-${idx}-${r.dateKey}`,
      allocations: normalizeAllocations(r, DEFAULT_CATEGORIES),
    }))

    const record = {
      id: scheduleObj.id,
      user_id: user.id,
      title: scheduleObj.title,
      horizon_days: normalizedHorizon,
      currency: scheduleObj.currency || currency,
      rows: normalizedRows,
      updated_at: new Date().toISOString(),
    }

    const cacheKey = `${CACHE_PREFIX}${user.id}`
    const nextList = [record, ...schedules.filter((s) => s.id !== record.id)]
    setSchedules(nextList)
    setActiveScheduleId(record.id)
    try {
      localStorage.setItem(cacheKey, JSON.stringify(nextList))
    } catch {}

    const { error } = await supabase.from('ribbit_schedules').upsert(record, { onConflict: 'id' })
    setSaving(false)
    showToast(
      error ? `${toastPrefix} locally (${error.message})` : `${toastPrefix} "${record.title}".`
    )
  }

  const handleConfirmDraft = async () => {
    if (!pendingDraft || saving) return
    const title = pendingDraft.title || `Ribbit ${pendingDraft.horizon_days}-Day Budget`
    await persistSchedule(
      {
        id: pendingDraft.id || crypto.randomUUID(),
        title,
        horizon_days: pendingDraft.horizon_days === 30 ? 30 : 7,
        currency,
        rows: pendingDraft.rows,
      },
      'Saved'
    )
    sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    setPendingDraft(null)
  }

  const handleDiscardDraft = () => {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    setPendingDraft(null)
    showToast('Draft discarded. Showing your saved schedule.')
  }

  const handleGenerateFromIntake = async (e) => {
    e.preventDefault()
    const totalBase = Math.max(10, parseFloat(incomeInput) || 350) / rate
    const rows = buildOutlineRows(horizonDays, totalBase, selectedCategories)
    await persistSchedule(
      {
        id: crypto.randomUUID(),
        title: `Ribbit ${horizonDays}-Day Schedule`,
        horizon_days: horizonDays,
        currency,
        rows,
      },
      'Created'
    )
    setShowBuilder(false)
  }

  const openPeriodSheet = (period) => {
    setEditingPeriod(period)
    setDraftAllocations(
      period.allocations.map((a) => ({
        category: a.category,
        plannedDisplay: a.plannedDisplay.toFixed(2),
      }))
    )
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

  const handleSavePeriodSheet = async () => {
    if (!activeSchedule || !editingPeriod) return
    const nextAllocBase = draftAllocations.map((a) => ({
      category: a.category,
      planned: Number((Math.max(0, parseFloat(a.plannedDisplay) || 0) / rate).toFixed(4)),
    }))

    const updatedRows = activeSchedule.rows.map((r, idx) => {
      const rid = r.id || `period-${idx}-${r.dateKey}`
      if (rid !== editingPeriod.id && !applyToAllPeriods) return r
      return {
        ...r,
        allocations: nextAllocBase,
        planned: Number(nextAllocBase.reduce((s, a) => s + a.planned, 0).toFixed(4)),
      }
    })

    await persistSchedule({ ...activeSchedule, rows: updatedRows }, 'Updated')
    setEditingPeriod(null)
  }

  const handleDeleteActiveSchedule = async () => {
    if (!user?.id || !activeSchedule || saving) return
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
    showToast(`Deleted "${targetTitle}".`)
  }

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    )
  }

  return (
    <div
      className={`min-h-screen pb-28 px-3.5 pt-5 ${
        isDark ? 'bg-[#121815] text-gray-100' : 'bg-[#f8f9f5] text-gray-900'
      }`}
    >
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#c4f24b] text-[#172814] text-xs font-bold shadow-lg">
          {toast}
        </div>
      )}

      <main className="max-w-2xl mx-auto space-y-3.5">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/history"
            className="min-h-10 px-3.5 rounded-xl text-xs font-semibold border flex items-center bg-white/90 text-gray-800"
          >
            ← History
          </Link>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-xl border p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('schedule')}
                className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'schedule' ? 'bg-[#c4f24b] text-[#172814]' : 'text-gray-400'
                }`}
              >
                Periods
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'matrix' ? 'bg-[#c4f24b] text-[#172814]' : 'text-gray-400'
                }`}
              >
                Matrix
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowBuilder(true)}
              className="min-h-10 px-3.5 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
            >
              + Customize
            </button>
          </div>
        </div>

        {/* Pending Ribbit Draft Banner */}
        {pendingDraft && (
          <div className="rounded-2xl p-3.5 border border-[#a8e64d] bg-[#f1f7ec] text-[#172814] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-emerald-800">
                Unsaved Ribbit Draft
              </p>
              <p className="text-xs font-bold truncate">{pendingDraft.title}</p>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDraft}
                className="min-h-10 px-3.5 rounded-xl text-xs font-bold bg-[#c4f24b] cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDiscardDraft}
                className="min-h-10 px-3 rounded-xl text-xs font-semibold bg-white border cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Saved Schedules Switcher */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {schedules.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setActiveScheduleId(s.id)
                setConfirmDelete(false)
              }}
              className={`shrink-0 min-h-9 px-3.5 rounded-full text-xs font-semibold border cursor-pointer ${
                activeSchedule?.id === s.id
                  ? 'bg-[#c4f24b] text-[#172814] border-[#a8e64d]'
                  : 'bg-transparent border-gray-700/40'
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>

        {/* Plain-English Summary Strip */}
        <section className="grid grid-cols-3 gap-2">
          <div
            className={`rounded-2xl p-3 border ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <p className="text-[10px] font-bold uppercase text-gray-400">Planned</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">
              {symbol}
              {totals.planned.toFixed(2)}
            </p>
            <p className="text-[10px] text-gray-400">Target budget</p>
          </div>

          <div
            className={`rounded-2xl p-3 border ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <p className="text-[10px] font-bold uppercase text-gray-400">Actual</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">
              {symbol}
              {totals.actual.toFixed(2)}
            </p>
            <p className="text-[10px] text-gray-400">Spent so far</p>
          </div>

          <div
            className={`rounded-2xl p-3 border ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <p className="text-[10px] font-bold uppercase text-gray-400">Left</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">
              {symbol}
              {totals.remaining.toFixed(2)}
            </p>
            <p className="text-[10px] text-gray-400">Still available</p>
          </div>
        </section>

        {/* Period Cards OR Category Matrix */}
        {computedPeriods.length === 0 ? (
          <div
            className={`rounded-2xl p-6 text-center text-xs text-gray-400 border space-y-2 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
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
            className={`rounded-2xl border overflow-x-auto ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-gray-700/30 text-[10px] uppercase text-gray-400">
                  <th className="py-2.5 px-3 sticky left-0 bg-inherit z-10">Category</th>
                  {computedPeriods.map((p) => (
                    <th key={p.id} className="py-2.5 px-2.5 whitespace-nowrap">
                      {p.periodLabel}
                    </th>
                  ))}
                  <th className="py-2.5 px-3 whitespace-nowrap">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/20">
                {activeCategories.map((cat) => {
                  let rowTotal = 0
                  return (
                    <tr key={cat}>
                      <td className="py-2 px-3 font-semibold whitespace-nowrap sticky left-0 bg-inherit z-10">
                        {cat}
                      </td>
                      {computedPeriods.map((p) => {
                        const match = p.allocations.find((a) => a.category === cat)
                        const planned = match ? match.plannedDisplay : 0
                        rowTotal += planned
                        return (
                          <td key={p.id} className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                            {symbol}
                            {planned.toFixed(0)}
                          </td>
                        )
                      })}
                      <td className="py-2 px-3 font-bold tabular-nums whitespace-nowrap">
                        {symbol}
                        {rowTotal.toFixed(0)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        ) : (
          <section className="space-y-2.5">
            {computedPeriods.map((period) => {
              const pct =
                period.plannedDisplay > 0
                  ? Math.min(100, Math.round((period.actualDisplay / period.plannedDisplay) * 100))
                  : 0

              return (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => openPeriodSheet(period)}
                  className={`w-full text-left rounded-2xl p-3.5 border space-y-2 cursor-pointer active:scale-[0.99] transition ${
                    isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">{period.periodLabel}</p>
                      <p className="text-[11px] text-gray-400">{period.rangeLabel}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold tabular-nums">
                        {symbol}
                        {period.remainingDisplay.toFixed(2)} left
                      </p>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${period.status.tone}`}
                      >
                        {period.status.label}
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 rounded-full bg-gray-700/20 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full rounded-full ${
                        period.status.label === 'Over' ? 'bg-rose-500' : 'bg-[#a8e64d]'
                      }`}
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {period.allocations.map((a) => (
                      <span
                        key={a.category}
                        className={`px-2 py-0.5 rounded-lg text-[10.5px] tabular-nums ${
                          isDark ? 'bg-[#151c19] text-gray-300' : 'bg-[#f3f6ef] text-gray-700'
                        }`}
                      >
                        {a.category}: {symbol}
                        {a.plannedDisplay.toFixed(0)}
                      </span>
                    ))}
                  </div>
                </button>
              )
            })}
          </section>
        )}

        {/* Double-Confirm Delete */}
        {activeSchedule && (
          <div className="pt-2 flex justify-end">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-10 px-4 rounded-xl text-xs font-semibold text-rose-400 border border-rose-500/30 cursor-pointer"
              >
                Delete schedule
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-10 px-3.5 rounded-xl text-xs font-semibold border cursor-pointer"
                >
                  Keep
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDeleteActiveSchedule}
                  className="min-h-10 px-4 rounded-xl text-xs font-bold bg-rose-600 text-white cursor-pointer"
                >
                  Yes, delete
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Intake / Builder Bottom Sheet */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <form
            onSubmit={handleGenerateFromIntake}
            className={`w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl p-4 space-y-4 ${
              isDark ? 'bg-[#1a221e] text-gray-100' : 'bg-white text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Build Ribbit Schedule</h2>
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="min-h-9 px-3 rounded-xl text-xs border cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-xs">
                <span className="text-gray-400 font-semibold">Horizon</span>
                <select
                  value={horizonDays}
                  onChange={(e) => setHorizonDays(Number(e.target.value) === 30 ? 30 : 7)}
                  className="w-full min-h-11 rounded-xl px-3 border bg-transparent"
                >
                  <option value={7}>7-day weekly</option>
                  <option value={30}>30-day monthly</option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-gray-400 font-semibold">Income / Budget ({symbol})</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="10"
                  step="10"
                  value={incomeInput}
                  onChange={(e) => setIncomeInput(e.target.value)}
                  className="w-full min-h-11 rounded-xl px-3 border bg-transparent tabular-nums"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-gray-400">
                Categories included in EVERY day/week
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat)
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`min-h-9 px-3 rounded-full text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-[#c4f24b] text-[#172814] border-[#a8e64d]'
                          : 'border-gray-600/40 text-gray-400'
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
              disabled={saving}
              className="w-full min-h-12 rounded-2xl text-sm font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
            >
              {saving ? 'Creating...' : 'Generate Schedule'}
            </button>
          </form>
        </div>
      )}

      {/* Period Edit Bottom Sheet */}
      {editingPeriod && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div
            className={`w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl p-4 space-y-3.5 ${
              isDark ? 'bg-[#1a221e] text-gray-100' : 'bg-white text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">{editingPeriod.periodLabel}</h2>
                <p className="text-xs text-gray-400">{editingPeriod.rangeLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPeriod(null)}
                className="min-h-9 px-3 rounded-xl text-xs border cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="space-y-2">
              {draftAllocations.map((alloc, i) => (
                <label
                  key={alloc.category}
                  className="flex items-center justify-between gap-3 rounded-xl p-2.5 border border-gray-700/30"
                >
                  <span className="text-xs font-semibold">{alloc.category}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-400">{symbol}</span>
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
                  </div>
                </label>
              ))}
            </div>

            <div className="rounded-2xl p-3 border border-dashed border-emerald-500/40 space-y-2">
              <p className="text-[11px] font-bold uppercase text-emerald-500">Add expense category</p>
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
                className="w-full min-h-10 rounded-xl text-xs font-bold border border-emerald-400 text-emerald-500 cursor-pointer"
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
    <Suspense fallback={<div className="min-h-screen bg-[#f8f9f5]" />}>
      <ScheduleContent />
    </Suspense>
  )
}
