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

const CACHE_PREFIX = 'froggybank_ribbit_schedules_'
const DRAFT_STORAGE_KEY = 'froggybank_ribbit_schedule_draft'

function toLocalDateKey(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function buildOutlineRows(horizonDays = 7, totalBudget = 350) {
  const buckets = [
    { category: 'Food & drink', weight: 0.45 },
    { category: 'Transport', weight: 0.25 },
    { category: 'Groceries', weight: 0.2 },
    { category: 'Savings Goals', weight: 0.1 },
  ]
  const start = new Date()
  const count = horizonDays === 30 ? 4 : 7

  return Array.from({ length: count }, (_, idx) => {
    const bucket = buckets[idx % buckets.length]
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate())
    d.setDate(d.getDate() + (horizonDays === 30 ? idx * 7 : idx))
    const dateKey = toLocalDateKey(d)
    const period =
      horizonDays === 30 ? `Week ${idx + 1} (${dateKey})` : `Day ${idx + 1} (${dateKey})`
    const planned = Number(((totalBudget / count) * (bucket.weight * buckets.length)).toFixed(4))

    return {
      id: `row-${idx}-${dateKey}`,
      dateKey,
      period,
      category: bucket.category,
      planned,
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
  const [horizonDays, setHorizonDays] = useState(7)
  const [budgetInput, setBudgetInput] = useState('350')
  const [saving, setSaving] = useState(false)
  const [confirmDeleteSchedule, setConfirmDeleteSchedule] = useState(false)
  const [statusNote, setStatusNote] = useState('')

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
            setPendingDraft(parsedDraft)
            setHorizonDays(parsedDraft.horizon_days === 30 ? 30 : 7)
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

  const computedRows = useMemo(() => {
    if (!activeSchedule?.rows) return []
    return activeSchedule.rows.map((row) => {
      const matchedExpense = transactions
        .filter((tx) => {
          if (tx.category !== row.category) return false
          const txDate = new Date(tx.created_at)
          if (Number.isNaN(txDate.getTime())) return false
          const key = toLocalDateKey(txDate)
          if (activeSchedule.horizon_days === 30) {
            const [y, m, d] = String(row.dateKey || '').split('-').map(Number)
            const start = new Date(y, (m || 1) - 1, d || 1)
            const end = new Date(start)
            end.setDate(start.getDate() + 7)
            return txDate >= start && txDate < end
          }
          return key === row.dateKey
        })
        .reduce((sum, tx) => sum + Number(tx.amount || 0) * rate, 0)

      const actual =
        typeof row.manualActual === 'number' ? row.manualActual : Number(matchedExpense.toFixed(2))
      const planned = Number(row.planned || 0) * rate
      const remaining = planned - actual
      return {
        ...row,
        plannedDisplay: planned,
        actualDisplay: actual,
        remainingDisplay: remaining,
        status: getStatus(planned, actual),
      }
    })
  }, [activeSchedule, transactions, rate])

  const persistSchedule = async (scheduleObj) => {
    if (!user?.id) return
    setSaving(true)
    setStatusNote('')

    const normalizedHorizon = scheduleObj.horizon_days === 30 ? 30 : 7
    const record = {
      id: scheduleObj.id,
      user_id: user.id,
      title: scheduleObj.title,
      horizon_days: normalizedHorizon,
      currency: scheduleObj.currency || currency,
      rows: scheduleObj.rows,
      updated_at: new Date().toISOString(),
    }

    const cacheKey = `${CACHE_PREFIX}${user.id}`
    const nextList = [record, ...schedules.filter((s) => s.id !== record.id)]
    setSchedules(nextList)
    setActiveScheduleId(record.id)
    try {
      localStorage.setItem(cacheKey, JSON.stringify(nextList))
    } catch {}

    const { error } = await supabase
      .from('ribbit_schedules')
      .upsert(record, { onConflict: 'id' })

    setSaving(false)
    setStatusNote(
      error
        ? `Saved locally (Supabase sync error: ${error.message})`
        : 'Synced to Supabase & local cache.'
    )
  }

  const handleDeleteActiveSchedule = async () => {
    if (!user?.id || !activeSchedule || saving) return
    setSaving(true)
    const targetId = activeSchedule.id
    const nextList = schedules.filter((s) => s.id !== targetId)
    setSchedules(nextList)
    setActiveScheduleId(nextList[0]?.id || null)
    setConfirmDeleteSchedule(false)

    try {
      localStorage.setItem(`${CACHE_PREFIX}${user.id}`, JSON.stringify(nextList))
    } catch {}

    const { error } = await supabase
      .from('ribbit_schedules')
      .delete()
      .eq('id', targetId)
      .eq('user_id', user.id)

    setSaving(false)
    setStatusNote(
      error ? `Removed locally (sync error: ${error.message})` : 'Schedule deleted.'
    )
  }

  const handleConfirmDraft = async () => {
    if (!pendingDraft) return
    const normalizedHorizon = pendingDraft.horizon_days === 30 ? 30 : 7
    await persistSchedule({
      id: pendingDraft.id || crypto.randomUUID(),
      title: pendingDraft.title || `Ribbit ${normalizedHorizon}-Day Budget`,
      horizon_days: normalizedHorizon,
      currency,
      rows: pendingDraft.rows,
    })
    sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    setPendingDraft(null)
  }

  const handleGenerateOutline = async (e) => {
    e.preventDefault()
    const total = Math.max(10, parseFloat(budgetInput) || 350) / rate
    const rows = buildOutlineRows(horizonDays, total)
    await persistSchedule({
      id: crypto.randomUUID(),
      title: `Ribbit ${horizonDays}-Day Outline`,
      horizon_days: horizonDays,
      currency,
      rows,
    })
  }

  const handleUpdatePlanned = async (rowId, nextDisplayValue) => {
    if (!activeSchedule) return
    const parsed = Math.max(0, parseFloat(nextDisplayValue) || 0) / rate
    const updatedRows = activeSchedule.rows.map((r) =>
      r.id === rowId ? { ...r, planned: Number(parsed.toFixed(4)) } : r
    )
    await persistSchedule({ ...activeSchedule, rows: updatedRows })
  }

  return (
    <div
      className={`min-h-screen pb-20 px-3.5 pt-6 ${
        isDark ? 'bg-[#121815] text-gray-100' : 'bg-[#f8f9f5] text-gray-900'
      }`}
    >
      <main className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/history"
            className="px-3 py-1.5 rounded-xl text-xs font-semibold border bg-white/80 text-gray-800"
          >
            ← History
          </Link>
          {statusNote && <span className="text-[11px] text-emerald-600">{statusNote}</span>}
        </div>

        <header>
          <h1 className="text-xl font-bold">Ribbit Financial Schedule</h1>
          <p className="text-xs text-gray-400">
            7-day and 30-day budget outlines synced across Web &amp; Android WebView.
          </p>
        </header>

        {pendingDraft && (
          <section className="rounded-2xl p-4 border-2 border-[#a8e64d] bg-[#f1f7ec] text-[#172814] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider">
                  Confirm Ribbit Outline
                </p>
                <h2 className="text-sm font-bold">{pendingDraft.title}</h2>
              </div>
              <span className="text-xs font-semibold">
                {pendingDraft.horizon_days}-day · {pendingDraft.rows.length} rows
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDraft}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-[#c4f24b] cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Schedule'}
              </button>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem(DRAFT_STORAGE_KEY)
                  setPendingDraft(null)
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border cursor-pointer"
              >
                Discard
              </button>
            </div>
          </section>
        )}

        <form
          onSubmit={handleGenerateOutline}
          className={`rounded-2xl p-3.5 border flex flex-wrap items-end gap-2 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400">Horizon</label>
            <select
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value) === 30 ? 30 : 7)}
              className="block rounded-xl px-3 py-2 text-xs font-semibold border bg-transparent"
            >
              <option value={7}>7-day outline</option>
              <option value={30}>30-day outline</option>
            </select>
          </div>
          <div className="space-y-1 flex-1 min-w-32">
            <label className="text-[10px] font-bold uppercase text-gray-400">
              Total Budget ({symbol})
            </label>
            <input
              type="number"
              min="10"
              step="10"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              className="w-full rounded-xl px-3 py-2 text-xs border bg-transparent"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-[#c4f24b] text-[#172814] cursor-pointer"
          >
            Create Schedule
          </button>
        </form>

        {schedules.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {schedules.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveScheduleId(s.id)
                    setConfirmDeleteSchedule(false)
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    activeSchedule?.id === s.id
                      ? 'bg-[#c4f24b] text-[#172814] border-[#a8e64d]'
                      : 'bg-transparent border-gray-300'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>

            {activeSchedule && (
              !confirmDeleteSchedule ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSchedule(true)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-rose-500 border border-rose-500/30 cursor-pointer"
                >
                  Delete schedule
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDeleteActiveSchedule}
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-600 text-white cursor-pointer"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSchedule(false)}
                    className="px-2 py-1 rounded-full text-[11px] text-gray-400 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )
            )}
          </div>
        )}

        <section
          className={`rounded-2xl border overflow-x-auto ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-gray-200/60 text-[10px] uppercase text-gray-400">
                <th className="py-2.5 px-3">Period / Date</th>
                <th className="py-2.5 px-3">Bucket / Category</th>
                <th className="py-2.5 px-3">Planned</th>
                <th className="py-2.5 px-3">Actual / Logged</th>
                <th className="py-2.5 px-3">Remaining</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200/40">
              {computedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-gray-400">
                    No schedule saved yet. Generate one above or confirm a Ribbit outline.
                  </td>
                </tr>
              ) : (
                computedRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 px-3 whitespace-nowrap font-medium">{row.period}</td>
                    <td className="py-2 px-3 whitespace-nowrap">{row.category}</td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1">
                        <span className="text-gray-400">{symbol}</span>
                        <input
                          key={`${activeSchedule.id}-${row.id}-${currency}`}
                          type="number"
                          min="0"
                          step="1"
                          defaultValue={row.plannedDisplay.toFixed(2)}
                          onBlur={(e) => handleUpdatePlanned(row.id, e.target.value)}
                          className="w-20 rounded px-1.5 py-0.5 border bg-transparent tabular-nums"
                        />
                      </div>
                    </td>
                    <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                      {symbol}
                      {row.actualDisplay.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                      {symbol}
                      {row.remainingDisplay.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${row.status.tone}`}
                      >
                        {row.status.label}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </main>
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
