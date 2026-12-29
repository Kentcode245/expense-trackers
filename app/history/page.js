'use client'

import { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import RibbitWidget from '@/components/RibbitWidget'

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

const CATEGORIES = [
  'Income',
  'Groceries',
  'Food & drink',
  'Transport',
  'Utilities',
  'Housing',
  'Entertainment',
  'Savings Goals',
]

const MAX_VISIBLE_TX = 25
const FROG_TOAST_LOGO = '/frog_logo_512.png'

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function getGpsPrefKey(userId) {
  return userId ? `gps_enabled_${userId}` : 'gps_enabled_default'
}

function getAndroidNotifKey(userId) {
  return userId ? `android_native_notifications_${userId}` : null
}

function isAndroidBridgeAvailable() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.AndroidApp) &&
    typeof window.AndroidApp.showNotification === 'function'
  )
}

function toLocalDateKey(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseLocalDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function HistoryContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const datePickerRef = useRef(null)

  const initialCurrencyParam = (searchParams.get('currency') || 'MYR').toUpperCase()
  const currency = EXCHANGE_RATES[initialCurrencyParam] ? initialCurrencyParam : 'MYR'
  const currentRate = EXCHANGE_RATES[currency] || 1.0
  const currentSymbol = CURRENCY_SYMBOLS[currency] || 'RM'

  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [loadingTx, setLoadingTx] = useState(true)

  const [filterCategory, setFilterCategory] = useState('all')
  const [timePreset, setTimePreset] = useState('all')

  const todayKey = useMemo(() => toLocalDateKey(new Date()), [])
  const [pickedDayKey, setPickedDayKey] = useState(() => toLocalDateKey(new Date()))
  const [selectedDayKey, setSelectedDayKey] = useState(() => toLocalDateKey(new Date()))

  const [selectedTransaction, setSelectedTransaction] = useState(null)
  const [pendingDeleteTx, setPendingDeleteTx] = useState(null)
  const [deletingTxId, setDeletingTxId] = useState(null)
  const [toast, setToast] = useState(null)

  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('app_theme') || 'light'
    return 'light'
  })

  const [isGpsEnabled, setIsGpsEnabled] = useState(true)
  const [isPushEnabled, setIsPushEnabled] = useState(false)

  const showToast = (message, title = 'Success') => {
    setToast({ title, message })
    setTimeout(() => setToast(null), 3000)
  }

  async function refreshTransactions(uid) {
    if (!uid) return
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
    if (!error) setTransactions(data || [])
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
      setUser(session.user)

      const uid = session.user.id
      const savedTheme =
        localStorage.getItem(getThemeKey(uid)) || localStorage.getItem('app_theme') || 'light'
      setTheme(savedTheme)

      const gpsRaw = localStorage.getItem(getGpsPrefKey(uid))
      setIsGpsEnabled(gpsRaw === null ? true : gpsRaw === 'true')

      const notifKey = getAndroidNotifKey(uid)
      setIsPushEnabled(notifKey ? localStorage.getItem(notifKey) === 'true' : false)

      const [{ data: profileData }, { data: txData, error: txError }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid).single(),
        supabase
          .from('transactions')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false }),
      ])

      if (!active) return
      if (profileData) setProfile(profileData)
      if (!txError) setTransactions(txData || [])
      setLoadingTx(false)
    }

    init()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.push('/auth')
      else setUser(session.user)
    })

    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [router])

  useEffect(() => {
    if (!user?.id) return
    const channel = supabase
      .channel(`history-tx-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` },
        () => {
          refreshTransactions(user.id)
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user?.id])

  const isDark = theme === 'dark'
  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'User'

  const spendingSummary = useMemo(() => {
    const now = new Date()
    const monthTx = transactions.filter((t) => {
      if (t.type !== 'expense') return false
      const d = new Date(t.created_at)
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    })
    const totalSpent = monthTx.reduce((sum, t) => sum + Number(t.amount || 0) * currentRate, 0)
    const totals = monthTx.reduce((acc, t) => {
      const cat = t.category || 'Other'
      acc[cat] = (acc[cat] || 0) + Number(t.amount || 0) * currentRate
      return acc
    }, {})
    const top3Categories = Object.entries(totals)
      .map(([name, amt]) => ({
        name,
        amount: amt,
        percentage: totalSpent > 0 ? (amt / totalSpent) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3)

    return {
      monthLabel: now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      currency,
      totalSpent,
      top3Categories,
    }
  }, [transactions, currentRate, currency])

  const previousFourDays = useMemo(() => {
    const base = new Date()
    return [4, 3, 2, 1].map((offset) => {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset)
      return {
        key: toLocalDateKey(d),
        weekday: d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        dayNum: d.getDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
      }
    })
  }, [])

  const pickedDateObj = useMemo(() => parseLocalDateKey(pickedDayKey), [pickedDayKey])
  const isPickedToday = pickedDayKey === todayKey

  const handleTimePresetChange = (nextPreset) => {
    setTimePreset(nextPreset)
    if (nextPreset === 'daily') setSelectedDayKey(pickedDayKey || todayKey)
  }

  const openCalendarPicker = () => {
    setTimePreset('daily')
    setSelectedDayKey(pickedDayKey)
    const input = datePickerRef.current
    if (!input) return
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker()
        return
      } catch {}
    }
    input.focus()
    input.click()
  }

  const filteredTransactions = useMemo(() => {
    const now = new Date()
    const currentYear = now.getFullYear()
    const currentMonth = now.getMonth()
    const prevMonthDate = new Date(currentYear, currentMonth - 1, 1)

    return transactions.filter((t) => {
      if (filterCategory !== 'all' && t.category !== filterCategory) return false
      const txDate = new Date(t.created_at)
      if (Number.isNaN(txDate.getTime())) return false
      if (timePreset === 'this_month') {
        return txDate.getFullYear() === currentYear && txDate.getMonth() === currentMonth
      }
      if (timePreset === 'last_month') {
        return (
          txDate.getFullYear() === prevMonthDate.getFullYear() &&
          txDate.getMonth() === prevMonthDate.getMonth()
        )
      }
      if (timePreset === 'daily') return toLocalDateKey(txDate) === selectedDayKey
      return true
    })
  }, [transactions, filterCategory, timePreset, selectedDayKey])

  const visibleTransactions = useMemo(
    () => filteredTransactions.slice(0, MAX_VISIBLE_TX),
    [filteredTransactions]
  )

  const requestDelete = (tx) => {
    if (!tx || deletingTxId) return
    setPendingDeleteTx(tx)
  }

  const handleDelete = async (id) => {
    if (!user?.id || deletingTxId) return
    setDeletingTxId(id)
    try {
      const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id)

      if (error) {
        alert('Error deleting transaction: ' + error.message)
        return
      }
      setTransactions((prev) => prev.filter((item) => item.id !== id))
      if (selectedTransaction?.id === id) setSelectedTransaction(null)
      if (pendingDeleteTx?.id === id) setPendingDeleteTx(null)
      showToast('Transaction removed successfully.', 'Removed')
    } finally {
      setDeletingTxId(null)
    }
  }

  const activeDayLabel = useMemo(() => {
    if (timePreset === 'daily') {
      return parseLocalDateKey(selectedDayKey)
        .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
        .toUpperCase()
    }
    if (timePreset === 'this_month') {
      return new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()
    }
    if (timePreset === 'last_month') {
      const d = new Date()
      d.setMonth(d.getMonth() - 1)
      return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()
    }
    return 'ALL TIME'
  }, [timePreset, selectedDayKey])

  const stripMonthLabel = useMemo(
    () =>
      parseLocalDateKey(selectedDayKey)
        .toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        .toUpperCase(),
    [selectedDayKey]
  )

  const getCategoryIcon = (cat, itemType) => {
    if (itemType === 'income' || cat === 'Income') return '💼'
    switch (cat) {
      case 'Groceries':
        return '🧺'
      case 'Food & drink':
        return '☕'
      case 'Transport':
        return '🚆'
      case 'Utilities':
        return '⚡'
      case 'Housing':
        return '🏠'
      case 'Entertainment':
        return '🎟️'
      case 'Savings Goals':
        return '🎯'
      default:
        return '💸'
    }
  }

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-24 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-3.5 pt-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[11px] font-semibold shadow-sm transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#28342f]'
                : 'bg-white border-gray-100 text-gray-700 hover:bg-gray-50'
            }`}
          >
            <span>←</span>
            <span>Dashboard</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href={`/ribbit/schedule?currency=${encodeURIComponent(currency)}`}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[11px] font-bold shadow-sm transition-all ${
                isDark
                  ? 'bg-[#223029] border-emerald-800/70 text-[#c4f24b] hover:bg-[#2a3c33]'
                  : 'bg-[#f1f7ec] border-emerald-200 text-[#172814] hover:bg-[#e5f2d9]'
              }`}
            >
              <span>🐸</span>
              <span>Schedules</span>
            </Link>

            <span className="text-[11px] font-medium text-gray-400 tabular-nums">
              {filteredTransactions.length} found
            </span>
          </div>
        </div>

        <header>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Transaction history</h1>
          <p className={`text-[11px] mt-0.5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            A clear view of where your money goes.
          </p>
        </header>

        <section
          className={`rounded-2xl p-3 border shadow-sm space-y-2 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400 px-0.5">
            Filter by
          </p>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              aria-label="Filter by category"
              className={`w-full min-w-0 px-2.5 py-2 rounded-xl text-[11px] font-semibold border border-transparent focus:outline-none cursor-pointer ${
                isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f6f5f0] text-gray-800'
              }`}
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={timePreset}
              onChange={(e) => handleTimePresetChange(e.target.value)}
              aria-label="Filter by time period"
              className={`w-full min-w-0 px-2.5 py-2 rounded-xl text-[11px] font-semibold border border-transparent focus:outline-none cursor-pointer ${
                isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f6f5f0] text-gray-800'
              }`}
            >
              <option value="all">All Time</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="daily">Daily</option>
            </select>
          </div>
        </section>

        {timePreset === 'daily' && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-xs font-bold tracking-tight">Choose a day</h2>
              <span className="text-[10px] font-semibold tracking-wider text-gray-400">
                {stripMonthLabel}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {previousFourDays.map((day) => {
                const isSelected = selectedDayKey === day.key
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => setSelectedDayKey(day.key)}
                    className={`rounded-xl py-2 px-1 border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-[#ccf244] border-[#b2db2a] text-[#1a2e05] shadow-sm'
                        : isDark
                        ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#24302b]'
                        : 'bg-white border-gray-100 text-gray-800 hover:bg-[#f8f9f5]'
                    }`}
                  >
                    <span className={`text-[9px] font-bold tracking-wide ${isSelected ? 'text-[#465a12]' : 'text-gray-400'}`}>
                      {day.weekday}
                    </span>
                    <span className="text-sm font-bold tabular-nums leading-tight">{day.dayNum}</span>
                    <span className={`text-[9px] font-medium ${isSelected ? 'text-[#465a12]' : 'text-gray-400'}`}>
                      {day.monthShort}
                    </span>
                  </button>
                )
              })}

              <div className="relative">
                <button
                  type="button"
                  onClick={openCalendarPicker}
                  className={`w-full h-full rounded-xl py-2 px-1 border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                    selectedDayKey === pickedDayKey
                      ? 'bg-[#ccf244] border-[#b2db2a] text-[#1a2e05] shadow-sm'
                      : isDark
                      ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#24302b]'
                      : 'bg-white border-gray-100 text-gray-800 hover:bg-[#f8f9f5]'
                  }`}
                  title="Pick a specific date from calendar"
                >
                  <span className="text-[9px] font-extrabold tracking-wide text-[#465a12]">PICK</span>
                  <span className="text-sm font-bold tabular-nums leading-tight">{pickedDateObj.getDate()}</span>
                  <span className="text-[8px] font-semibold text-[#465a12] whitespace-nowrap">
                    {pickedDateObj.toLocaleDateString('en-US', { month: 'short' })}
                    {isPickedToday ? ' · Today' : ''}
                  </span>
                </button>

                <input
                  ref={datePickerRef}
                  type="date"
                  value={pickedDayKey}
                  onChange={(e) => {
                    if (!e.target.value) return
                    setPickedDayKey(e.target.value)
                    setSelectedDayKey(e.target.value)
                  }}
                  aria-label="Choose a specific day"
                  className="sr-only"
                />
              </div>
            </div>
          </section>
        )}

        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-sm font-bold tracking-tight">Recent activity</h2>
            <span className="text-[10px] font-semibold tracking-wider text-gray-400">
              {activeDayLabel}
            </span>
          </div>

          <div
            className={`rounded-2xl px-3 py-1 border shadow-sm ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            {loadingTx ? (
              <p className="text-[11px] text-gray-400 text-center py-6">Loading transactions...</p>
            ) : filteredTransactions.length === 0 ? (
              <p className="text-[11px] text-gray-400 text-center py-6">
                No matching transactions found.
              </p>
            ) : (
              <div
                className={`divide-y ${
                  isDark ? 'divide-gray-800' : 'divide-gray-100'
                } max-h-112 overflow-y-auto pr-0.5`}
              >
                {visibleTransactions.map((t) => {
                  const convertedAmount = Number(t.amount) * currentRate
                  return (
                    <div
                      key={t.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedTransaction(t)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedTransaction(t)
                        }
                      }}
                      className={`py-2.5 px-1.5 -mx-1 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isDark ? 'hover:bg-[#24302b]' : 'hover:bg-[#f8f9f5]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0 ${
                            isDark ? 'bg-[#151c19]' : 'bg-[#f4f5f0]'
                          }`}
                        >
                          {getCategoryIcon(t.category, t.type)}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className={`text-xs font-semibold truncate ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
                            {t.description}
                          </p>
                          <p className="text-[10px] text-gray-400 mt-0.5 truncate">
                            {t.category || 'General'} ·{' '}
                            {new Date(t.created_at).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            t.type === 'income'
                              ? isDark
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                              : isDark
                              ? 'text-rose-400'
                              : 'text-rose-700'
                          }`}
                        >
                          {t.type === 'income' ? '+' : '-'}
                          {currentSymbol}
                          {Math.abs(convertedAmount).toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            requestDelete(t)
                          }}
                          aria-label={`Delete ${t.description}`}
                          title="Delete transaction"
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold transition-colors cursor-pointer ${
                            isDark
                              ? 'bg-[#28342f] text-gray-300 hover:bg-rose-950 hover:text-rose-400'
                              : 'bg-gray-100 text-gray-500 hover:bg-rose-50 hover:text-rose-600'
                          }`}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      {selectedTransaction && (
        <div
          onClick={() => {
            setSelectedTransaction(null)
            setPendingDeleteTx(null)
          }}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-5 shadow-2xl border space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
                  }`}
                >
                  {getCategoryIcon(selectedTransaction.category, selectedTransaction.type)}
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Transaction Details
                  </p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      selectedTransaction.type === 'income'
                        ? isDark
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isDark
                        ? 'text-rose-400'
                        : 'text-rose-600'
                    }`}
                  >
                    {selectedTransaction.type === 'income' ? '+' : '-'}
                    {currentSymbol}
                    {Math.abs(Number(selectedTransaction.amount) * currentRate).toFixed(2)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedTransaction(null)
                  setPendingDeleteTx(null)
                }}
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-[#28342f] text-gray-300' : 'bg-gray-100 text-gray-600'
                }`}
              >
                ✕
              </button>
            </div>

            <div
              className={`rounded-2xl p-3.5 space-y-1.5 border ${
                isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
              }`}
            >
              <p className="text-xs font-semibold">{selectedTransaction.description}</p>
              <p className="text-[11px] text-gray-400">
                {selectedTransaction.category || 'General'} ·{' '}
                {new Date(selectedTransaction.created_at).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => requestDelete(selectedTransaction)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedTransaction(null)
                  setPendingDeleteTx(null)
                }}
                className="flex-1 py-2 rounded-xl text-xs font-semibold bg-[#234232] text-white hover:bg-[#1a3327] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteTx && (
        <div
          onClick={() => {
            if (!deletingTxId) setPendingDeleteTx(null)
          }}
          className="fixed inset-0 z-60 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-xs rounded-3xl p-5 shadow-2xl border space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-700 text-white' : 'bg-white border-gray-200 text-gray-900'
            }`}
          >
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
                Confirm Removal
              </p>
              <h3 className="text-sm font-bold">Delete this transaction?</h3>
              <p className="text-xs text-gray-400">
                Are you sure you want to permanently remove{' '}
                <span className={isDark ? 'text-gray-100 font-semibold' : 'text-gray-800 font-semibold'}>
                  {pendingDeleteTx.description}
                </span>{' '}
                ({pendingDeleteTx.type === 'income' ? '+' : '-'}
                {currentSymbol}
                {Math.abs(Number(pendingDeleteTx.amount) * currentRate).toFixed(2)})?
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(deletingTxId)}
                onClick={() => setPendingDeleteTx(null)}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  isDark ? 'bg-[#28342f] text-gray-200' : 'bg-gray-100 text-gray-700'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingTxId)}
                onClick={() => handleDelete(pendingDeleteTx.id)}
                className="flex-1 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {deletingTxId === pendingDeleteTx.id ? 'Deleting...' : 'Confirm delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-5 right-5 left-5 sm:left-auto z-50">
          <div
            className={`px-3.5 py-2.5 rounded-2xl border shadow-xl flex items-center gap-2.5 ${
              isDark
                ? 'bg-[#1e2723]/95 border-emerald-500/30 text-white'
                : 'bg-white/95 border-emerald-200 text-gray-900'
            }`}
          >
            <img
              src={FROG_TOAST_LOGO}
              alt="FroggyBank logo"
              className="w-7 h-7 rounded-lg object-cover shrink-0 bg-[#ccf244]"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">{toast.title}</p>
              <p className="text-[10px] text-gray-400 truncate">{toast.message}</p>
            </div>
          </div>
        </div>
      )}

      <RibbitWidget
        user={user}
        displayName={displayName}
        isDark={isDark}
        isGpsEnabled={isGpsEnabled}
        isPushEnabled={isPushEnabled}
        theme={theme}
        currency={currency}
        isAndroid={isAndroidBridgeAvailable()}
        spendingSummary={spendingSummary}
        onToast={(msg, title) => showToast(msg, title)}
        onLogTransaction={async ({ type: txType, amount: txAmount, category: txCategory, note }) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const normalizedType = txType === 'income' ? 'income' : 'expense'
          const normalizedCategory = normalizedType === 'income' ? 'Income' : txCategory || 'Other'
          const descriptionText = (note || normalizedCategory).trim()
          const rawAmount = Number(txAmount) / (currentRate || 1)

          const { error } = await supabase.from('transactions').insert([
            {
              user_id: user.id,
              description: descriptionText,
              amount: Number(rawAmount.toFixed(4)),
              type: normalizedType,
              category: normalizedCategory,
              created_at: new Date().toISOString(),
            },
          ])
          if (error) throw new Error(error.message)
          await refreshTransactions(user.id)
        }}
        onPinLocation={async (candidate) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const { error } = await supabase.from('saved_places').insert([
            {
              user_id: user.id,
              place_name: candidate.name,
              category: 'Food & drink',
              latitude: candidate.lat,
              longitude: candidate.lng,
              radius_meters: 60,
            },
          ])
          if (error) throw new Error(error.message)
        }}
        onCreateGoal={async ({ title, icon, target, deadline }) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const rawTarget = Number(target) / (currentRate || 1)
          const payload = {
            user_id: user.id,
            title,
            icon: icon || '🎯',
            current: 0,
            target: Number(rawTarget.toFixed(4)),
            deadline,
          }
          let { error } = await supabase.from('goals').insert([payload])
          if (error && /deadline/i.test(error.message)) {
            const { deadline: _omit, ...fallbackPayload } = payload
            const retry = await supabase.from('goals').insert([fallbackPayload])
            error = retry.error
          }
          if (error) throw new Error(error.message)
        }}
      />
    </div>
  )
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f8f9f5]" />}>
      <HistoryContent />
    </Suspense>
  )
}
