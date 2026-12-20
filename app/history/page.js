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

const INITIAL_VISIBLE_TX = 10
const MAX_EXPANDED_TX = 25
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
  const [timePreset, setTimePreset] = useState('all') // 'all' | 'this_month' | 'last_month' | 'daily'
  const [showAllTx, setShowAllTx] = useState(false)

  const todayKey = useMemo(() => toLocalDateKey(new Date()), [])
  const [pickedDayKey, setPickedDayKey] = useState(() => toLocalDateKey(new Date()))
  const [selectedDayKey, setSelectedDayKey] = useState(() => toLocalDateKey(new Date()))

  const [selectedTransaction, setSelectedTransaction] = useState(null)
  const [toast, setToast] = useState(null)

  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('app_theme') || 'light'
    }
    return 'light'
  })

  const [isGpsEnabled, setIsGpsEnabled] = useState(true)
  const [isPushEnabled, setIsPushEnabled] = useState(false)

  const showToast = (message, title = 'Success') => {
    setToast({ title, message })
    setTimeout(() => setToast(null), 3000)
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
      if (!session) {
        router.push('/auth')
      } else {
        setUser(session.user)
      }
    })

    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [router])

  const isDark = theme === 'dark'
  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'User'

  useEffect(() => {
    setShowAllTx(false)
  }, [filterCategory, timePreset, selectedDayKey])

  // 4 single-day buttons immediately before today + 5th calendar picker button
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
    if (nextPreset === 'daily') {
      setSelectedDayKey(pickedDayKey || todayKey)
    }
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
      } catch {
        // Fallback to focus/click on WebViews that block showPicker()
      }
    }
    input.focus()
    input.click()
  }

  const filteredTransactions = useMemo(() => {
    const now = new Date()
    const currentYear = now.getFullYear()
    const currentMonth = now.getMonth()

    const prevMonthDate = new Date(currentYear, currentMonth - 1, 1)
    const prevMonthYear = prevMonthDate.getFullYear()
    const prevMonthIdx = prevMonthDate.getMonth()

    return transactions.filter((t) => {
      if (filterCategory !== 'all' && t.category !== filterCategory) {
        return false
      }

      const txDate = new Date(t.created_at)
      if (Number.isNaN(txDate.getTime())) return false

      if (timePreset === 'this_month') {
        return txDate.getFullYear() === currentYear && txDate.getMonth() === currentMonth
      }
      if (timePreset === 'last_month') {
        return txDate.getFullYear() === prevMonthYear && txDate.getMonth() === prevMonthIdx
      }
      if (timePreset === 'daily') {
        return toLocalDateKey(txDate) === selectedDayKey
      }
      return true
    })
  }, [transactions, filterCategory, timePreset, selectedDayKey])

  const visibleTransactions = useMemo(() => {
    const limit = showAllTx ? MAX_EXPANDED_TX : INITIAL_VISIBLE_TX
    return filteredTransactions.slice(0, limit)
  }, [filteredTransactions, showAllTx])

  const handleDelete = async (id) => {
    if (!user?.id) return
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
    showToast('Transaction removed successfully.', 'Removed')
  }

  const activeDayLabel = useMemo(() => {
    if (timePreset === 'daily') {
      const d = parseLocalDateKey(selectedDayKey)
      return d
        .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
        .toUpperCase()
    }
    if (timePreset === 'this_month') {
      return new Date()
        .toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        .toUpperCase()
    }
    if (timePreset === 'last_month') {
      const d = new Date()
      d.setMonth(d.getMonth() - 1)
      return d
        .toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        .toUpperCase()
    }
    return 'ALL TIME'
  }, [timePreset, selectedDayKey])

  const stripMonthLabel = useMemo(() => {
    const d = parseLocalDateKey(selectedDayKey)
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()
  }, [selectedDayKey])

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
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        {/* Top Back Navigation */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border text-xs font-semibold shadow-sm transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#28342f]'
                : 'bg-white border-gray-100 text-gray-700 hover:bg-gray-50'
            }`}
          >
            <span>←</span>
            <span>Dashboard</span>
          </Link>

          <span className="text-xs font-medium text-gray-400 tabular-nums">
            {filteredTransactions.length} found
          </span>
        </div>

        {/* Title Header */}
        <header>
          <h1 className="text-3xl font-bold tracking-tight">Transaction history</h1>
          <p className={`text-xs mt-1.5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            A clear view of where your money goes.
          </p>
        </header>

        {/* Filter Card */}
        <section
          className={`rounded-3xl p-4 border shadow-sm space-y-3 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 px-1">
            Filter by
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              aria-label="Filter by category"
              className={`w-full min-w-0 px-3.5 py-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none cursor-pointer ${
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
              className={`w-full min-w-0 px-3.5 py-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none cursor-pointer ${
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

        {/* Daily 4-Day + Calendar Picker Strip */}
        {timePreset === 'daily' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-bold tracking-tight">Choose a day</h2>
              <span className="text-[11px] font-semibold tracking-wider text-gray-400">
                {stripMonthLabel}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {previousFourDays.map((day) => {
                const isSelected = selectedDayKey === day.key
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => setSelectedDayKey(day.key)}
                    className={`rounded-2xl py-3 px-1 border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      isSelected
                        ? 'bg-[#ccf244] border-[#b2db2a] text-[#1a2e05] shadow-sm'
                        : isDark
                        ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#24302b]'
                        : 'bg-white border-gray-100 text-gray-800 hover:bg-[#f8f9f5]'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold tracking-wide ${
                        isSelected ? 'text-[#465a12]' : 'text-gray-400'
                      }`}
                    >
                      {day.weekday}
                    </span>
                    <span className="text-base font-bold tabular-nums leading-tight">
                      {day.dayNum}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${
                        isSelected ? 'text-[#465a12]' : 'text-gray-400'
                      }`}
                    >
                      {day.monthShort}
                    </span>
                  </button>
                )
              })}

              {/* 5th Button: Calendar Date Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={openCalendarPicker}
                  className={`w-full h-full rounded-2xl py-3 px-1 border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                    selectedDayKey === pickedDayKey
                      ? 'bg-[#ccf244] border-[#b2db2a] text-[#1a2e05] shadow-sm'
                      : isDark
                      ? 'bg-[#1e2723] border-gray-800 text-gray-200 hover:bg-[#24302b]'
                      : 'bg-white border-gray-100 text-gray-800 hover:bg-[#f8f9f5]'
                  }`}
                  title="Pick a specific date from calendar"
                >
                  <span className="text-[10px] font-extrabold tracking-wide text-[#465a12]">
                    PICK
                  </span>
                  <span className="text-base font-bold tabular-nums leading-tight">
                    {pickedDateObj.getDate()}
                  </span>
                  <span className="text-[9px] font-semibold text-[#465a12] whitespace-nowrap">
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

        {/* Recent Activity List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-bold tracking-tight">Recent activity</h2>
            <span className="text-[11px] font-semibold tracking-wider text-gray-400">
              {activeDayLabel}
            </span>
          </div>

          <div
            className={`rounded-3xl px-4 py-2 border shadow-sm ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            {loadingTx ? (
              <p className="text-xs text-gray-400 text-center py-8">Loading transactions...</p>
            ) : filteredTransactions.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-8">
                No matching transactions found.
              </p>
            ) : (
              <>
                <div
                  className={`divide-y ${isDark ? 'divide-gray-800' : 'divide-gray-100'} ${
                    showAllTx ? 'max-h-[30rem] overflow-y-auto pr-1' : ''
                  }`}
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
                        className={`py-4 px-2 -mx-2 rounded-2xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isDark ? 'hover:bg-[#24302b]' : 'hover:bg-[#f8f9f5]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <div
                            className={`w-11 h-11 rounded-2xl flex items-center justify-center text-lg shrink-0 ${
                              isDark ? 'bg-[#151c19]' : 'bg-[#f4f5f0]'
                            }`}
                          >
                            {getCategoryIcon(t.category, t.type)}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-semibold truncate ${
                                isDark ? 'text-gray-100' : 'text-gray-900'
                              }`}
                            >
                              {t.description}
                            </p>
                            <p className="text-xs text-gray-400 mt-0.5 truncate">
                              {t.category || 'General'} ·{' '}
                              {new Date(t.created_at).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-sm font-bold tabular-nums whitespace-nowrap ${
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
                              handleDelete(t.id)
                            }}
                            aria-label={`Delete ${t.description}`}
                            title="Delete transaction"
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors cursor-pointer ${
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

                {filteredTransactions.length > INITIAL_VISIBLE_TX && (
                  <div className="pt-2 pb-3 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowAllTx((prev) => !prev)}
                      className={`px-4 py-2 rounded-2xl text-xs font-semibold border transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-[#151c19] border-gray-800 text-gray-200 hover:bg-[#1c2420]'
                          : 'bg-[#f8f9f5] border-gray-200 text-gray-700 hover:bg-[#f0f3ea]'
                      }`}
                    >
                      {showAllTx ? 'Show less' : 'Show more'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {/* Transaction Details Modal */}
      {selectedTransaction && (
        <div
          onClick={() => setSelectedTransaction(null)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-5 ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
                  }`}
                >
                  {getCategoryIcon(selectedTransaction.category, selectedTransaction.type)}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Transaction Details
                  </p>
                  <p
                    className={`text-xl font-bold tabular-nums mt-0.5 ${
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
                onClick={() => setSelectedTransaction(null)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-[#28342f] text-gray-300' : 'bg-gray-100 text-gray-600'
                }`}
              >
                ✕
              </button>
            </div>

            <div
              className={`rounded-2xl p-4 space-y-2 border ${
                isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
              }`}
            >
              <p className="text-sm font-semibold">{selectedTransaction.description}</p>
              <p className="text-xs text-gray-400">
                {selectedTransaction.category || 'General'} ·{' '}
                {new Date(selectedTransaction.created_at).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleDelete(selectedTransaction.id)}
                className="px-4 py-2.5 rounded-2xl text-xs font-semibold bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setSelectedTransaction(null)}
                className="flex-1 py-2.5 rounded-2xl text-xs font-semibold bg-[#234232] text-white hover:bg-[#1a3327] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-5 right-5 left-5 sm:left-auto z-50">
          <div
            className={`px-4 py-3 rounded-2xl border shadow-xl flex items-center gap-3 ${
              isDark
                ? 'bg-[#1e2723]/95 border-emerald-500/30 text-white'
                : 'bg-white/95 border-emerald-200 text-gray-900'
            }`}
          >
            <img
              src={FROG_TOAST_LOGO}
              alt="FroggyBank logo"
              className="w-8 h-8 rounded-xl object-cover shrink-0 bg-[#ccf244]"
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
        onToast={(msg, title) => showToast(msg, title)}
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