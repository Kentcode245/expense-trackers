'use client'

import { Suspense, useState, useEffect, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

const exchangeRates = {
  MYR: 1.0,
  USD: 0.22,
  CNY: 1.58,
  JPY: 34.50,
  GBP: 0.17,
  THB: 7.90
}

const currencySymbols = {
  MYR: 'RM',
  USD: '$',
  CNY: '¥',
  JPY: '¥',
  GBP: '£',
  THB: '฿'
}

const categoryColors = {
  'Savings Goals': '#ccf244',
  'Groceries': '#10b981',
  'Housing': '#6366f1',
  'Sports': '#14b8a6',
  'Food & drink': '#f43f5e',
  'Transport': '#0ea5e9',
  'Utilities': '#f59e0b',
  'Other': '#a855f7'
}

const MAX_VISIBLE_MONTHS = 5

function getMonthKey(dateInput) {
  const d = new Date(dateInput || Date.now())
  if (Number.isNaN(d.getTime())) {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function formatMonthKeyLabel(monthKey) {
  const [yearStr, monthStr] = monthKey.split('-')
  const d = new Date(Number(yearStr), Number(monthStr) - 1, 1)
  return d.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric'
  })
}

function buildSpendingBreakdown(expenseTransactions, rate, isDark) {
  const totalSpent = expenseTransactions.reduce(
    (acc, t) => acc + Number(t.amount) * rate,
    0
  )

  const categoryTotals = expenseTransactions.reduce((acc, t) => {
    const cat = t.category || 'Other'
    acc[cat] = (acc[cat] || 0) + Number(t.amount) * rate
    return acc
  }, {})

  const breakdown = Object.entries(categoryTotals)
    .map(([catName, amt]) => ({
      name: catName,
      amount: amt,
      percentage: totalSpent > 0 ? (amt / totalSpent) * 100 : 0,
      color: categoryColors[catName] || '#14b8a6'
    }))
    .sort((a, b) => b.amount - a.amount)

  let accumulatedPct = 0
  const gradientStops = breakdown.map((item) => {
    const start = accumulatedPct
    accumulatedPct += item.percentage
    return `${item.color} ${start}% ${accumulatedPct}%`
  })

  const conicGradient =
    gradientStops.length > 0
      ? `conic-gradient(${gradientStops.join(', ')})`
      : isDark
        ? 'conic-gradient(#28342f 0% 100%)'
        : 'conic-gradient(#e5e7eb 0% 100%)'

  return {
    totalSpent,
    breakdown,
    conicGradient
  }
}

function SpendingSummaryContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryCurrency = searchParams.get('currency')?.toUpperCase()

  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showAllMonths, setShowAllMonths] = useState(false)
  const [selectedMonthKey, setSelectedMonthKey] = useState(null)
  const [calendarMonth, setCalendarMonth] = useState('')

  const [currency, setCurrency] = useState(() => {
    if (queryCurrency && exchangeRates[queryCurrency]) {
      return queryCurrency
    }
    return 'MYR'
  })

  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('app_theme') || 'light'
    }
    return 'light'
  })

  useEffect(() => {
    if (queryCurrency && exchangeRates[queryCurrency]) {
      setCurrency(queryCurrency)
    }
  }, [queryCurrency])

  useEffect(() => {
    const handleStorageChange = () => {
      setTheme(localStorage.getItem('app_theme') || 'light')
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [])

  useEffect(() => {
    async function loadSpendingData() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.push('/auth')
        return
      }

      const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })

      if (error) {
        console.error('Error loading spending transactions:', error)
      } else {
        setTransactions(data || [])
      }
      setLoading(false)
    }

    loadSpendingData()
  }, [router])

  const isDark = theme === 'dark'
  const currentRate = exchangeRates[currency] || 1.0
  const currentSymbol = currencySymbols[currency] || 'RM'

  const now = new Date()
  const currentMonthKey = getMonthKey(now)
  const currentMonthLabel = formatMonthKeyLabel(currentMonthKey)

  // Only current month expenses for the main summary card
  const currentMonthExpenses = useMemo(
    () =>
      transactions.filter(
        (t) => t.type === 'expense' && getMonthKey(t.created_at) === currentMonthKey
      ),
    [transactions, currentMonthKey]
  )

  const currentMonthSummary = useMemo(
    () => buildSpendingBreakdown(currentMonthExpenses, currentRate, isDark),
    [currentMonthExpenses, currentRate, isDark]
  )

  // Monthly history sorted newest first
  const monthlyHistory = useMemo(() => {
    const buckets = {}

    transactions.forEach((t) => {
      const key = getMonthKey(t.created_at)
      if (!buckets[key]) {
        buckets[key] = { income: 0, expense: 0, expenseItems: [] }
      }
      const converted = Number(t.amount) * currentRate
      if (t.type === 'income') {
        buckets[key].income += converted
      } else if (t.type === 'expense') {
        buckets[key].expense += converted
        buckets[key].expenseItems.push(t)
      }
    })

    const allKeys = Object.keys(buckets)
    if (allKeys.length === 0) {
      return []
    }

    const sortedKeys = [...allKeys, currentMonthKey].sort()
    const [startYear, startMonth] = sortedKeys[0].split('-').map(Number)
    const endYear = now.getFullYear()
    const endMonth = now.getMonth() + 1

    const monthsList = []
    let y = startYear
    let m = startMonth

    while (y < endYear || (y === endYear && m <= endMonth)) {
      const key = `${y}-${String(m).padStart(2, '0')}`
      const inc = buckets[key]?.income || 0
      const exp = buckets[key]?.expense || 0
      monthsList.push({
        key,
        label: formatMonthKeyLabel(key),
        income: inc,
        expense: exp,
        netSavings: inc - exp,
        expenseItems: buckets[key]?.expenseItems || []
      })

      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }

    return monthsList.reverse()
  }, [transactions, currentRate, currentMonthKey, now])

  const earliestMonthKey =
    monthlyHistory.length > 0
      ? monthlyHistory[monthlyHistory.length - 1].key
      : currentMonthKey

  const visibleMonths = useMemo(() => {
    if (showAllMonths) return monthlyHistory
    return monthlyHistory.slice(0, MAX_VISIBLE_MONTHS)
  }, [monthlyHistory, showAllMonths])

  const handleCalendarChange = (value) => {
    setCalendarMonth(value)
    if (!value) return
    setSelectedMonthKey(value)
    if (!monthlyHistory.slice(0, MAX_VISIBLE_MONTHS).some((m) => m.key === value)) {
      setShowAllMonths(true)
    }
  }

  const inspectedMonthData = useMemo(() => {
    if (!selectedMonthKey) return null
    const found = monthlyHistory.find((m) => m.key === selectedMonthKey)
    if (found) return found

    // Allow inspecting a valid YYYY-MM month even if it had no transactions
    if (/^\d{4}-\d{2}$/.test(selectedMonthKey)) {
      return {
        key: selectedMonthKey,
        label: formatMonthKeyLabel(selectedMonthKey),
        income: 0,
        expense: 0,
        netSavings: 0,
        expenseItems: []
      }
    }
    return null
  }, [monthlyHistory, selectedMonthKey])

  const inspectedMonthBreakdown = useMemo(() => {
    if (!inspectedMonthData) return null
    return buildSpendingBreakdown(inspectedMonthData.expenseItems, currentRate, isDark)
  }, [inspectedMonthData, currentRate, isDark])

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/"
              className={`w-10 h-10 rounded-full border flex items-center justify-center text-sm font-semibold shadow-sm shrink-0 transition-colors ${
                isDark
                  ? 'bg-[#1e2723] border-gray-700 text-gray-200 hover:bg-[#28342f]'
                  : 'bg-white border-gray-100 text-gray-700 hover:bg-gray-50'
              }`}
              aria-label="Back to dashboard"
            >
              ←
            </Link>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold tracking-tight whitespace-nowrap">
                Monthly spending
              </h1>
              <p className="text-xs text-gray-400 whitespace-nowrap">
                {currentMonthLabel} · {currency}
              </p>
            </div>
          </div>

          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            aria-label="Select display currency"
            className={`px-3 py-2 rounded-2xl text-xs font-semibold border shadow-sm focus:outline-none cursor-pointer shrink-0 ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-gray-200'
                : 'bg-white border-gray-100 text-gray-700'
            }`}
          >
            {Object.keys(exchangeRates).map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </header>

        {/* Current Month Spending Summary Card */}
        <section
          className={`rounded-3xl p-6 border shadow-sm space-y-6 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <div>
            <h2
              className={`text-sm font-bold whitespace-nowrap ${
                isDark ? 'text-gray-100' : 'text-gray-900'
              }`}
            >
              Monthly spending
            </h2>
            <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">
              {currentMonthSummary.breakdown.length} categories · {currentMonthLabel}
            </p>
          </div>

          {loading ? (
            <p className="text-xs text-gray-400 text-center py-10">
              Loading spending breakdown...
            </p>
          ) : (
            <>
              <div className="flex justify-center my-2">
                <div
                  className="w-52 h-52 rounded-full flex items-center justify-center transition-all duration-500 shadow-inner"
                  style={{ background: currentMonthSummary.conicGradient }}
                >
                  <div
                    className={`w-36 h-36 rounded-full flex flex-col items-center justify-center shadow-sm px-2 text-center ${
                      isDark ? 'bg-[#1e2723]' : 'bg-white'
                    }`}
                  >
                    <span
                      className={`text-base font-bold tabular-nums ${
                        isDark ? 'text-white' : 'text-gray-900'
                      }`}
                    >
                      {currentSymbol}
                      {currentMonthSummary.totalSpent.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">
                      Spent in {currentMonthLabel}
                    </span>
                  </div>
                </div>
              </div>

              {currentMonthSummary.breakdown.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">
                  No spending recorded for {currentMonthLabel} yet.
                </p>
              ) : (
                <div className="space-y-4 pt-2">
                  {currentMonthSummary.breakdown.map((item) => (
                    <div
                      key={item.name}
                      className="flex justify-between items-center gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold truncate ${
                              isDark ? 'text-gray-200' : 'text-gray-800'
                            }`}
                          >
                            {item.name}
                          </p>
                          <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                            {item.percentage.toFixed(1)}% of {currentMonthLabel} spending
                          </p>
                        </div>
                      </div>

                      <span
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          isDark ? 'text-gray-100' : 'text-gray-900'
                        }`}
                      >
                        {currentSymbol}
                        {item.amount.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Monthly Spending History Button, Calendar Search & Scrollable List */}
        <section
          className={`rounded-3xl p-5 border shadow-sm space-y-4 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2
                className={`text-sm font-bold whitespace-nowrap ${
                  isDark ? 'text-gray-100' : 'text-gray-900'
                }`}
              >
                Monthly spending history
              </h2>
              <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">
                Showing up to {MAX_VISIBLE_MONTHS} latest months
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setHistoryOpen((prev) => {
                  const next = !prev
                  if (!next) {
                    setSelectedMonthKey(null)
                    setShowAllMonths(false)
                  }
                  return next
                })
              }}
              className={`px-3.5 py-2 rounded-2xl text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                isDark
                  ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                  : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
              }`}
            >
              {historyOpen ? 'Hide history' : 'View history'}
            </button>
          </div>

          {historyOpen && (
            <div className="space-y-4 pt-1">
              {/* Calendar Month Picker */}
              <div
                className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isDark
                    ? 'bg-[#151c19] border-gray-800'
                    : 'bg-[#f8f9f5] border-gray-200/70'
                }`}
              >
                <div className="min-w-0">
                  <label
                    htmlFor="month-calendar-search"
                    className={`block text-xs font-bold ${
                      isDark ? 'text-gray-100' : 'text-gray-900'
                    }`}
                  >
                    Search specific month
                  </label>
                  <p className="text-[11px] text-gray-400">
                    Pick a month from the calendar to view its spending
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    id="month-calendar-search"
                    type="month"
                    min={earliestMonthKey}
                    max={currentMonthKey}
                    value={calendarMonth}
                    onChange={(e) => handleCalendarChange(e.target.value)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border focus:outline-none ${
                      isDark
                        ? 'bg-[#1e2723] border-gray-700 text-gray-100'
                        : 'bg-white border-gray-200 text-gray-800'
                    }`}
                  />
                  {calendarMonth && (
                    <button
                      type="button"
                      onClick={() => {
                        setCalendarMonth('')
                        setSelectedMonthKey(null)
                      }}
                      className="text-[11px] font-semibold text-gray-400 hover:text-gray-200 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Latest 5 Months (Scrollable when expanded) */}
              {loading ? (
                <p className="text-xs text-gray-400 text-center py-6">
                  Loading monthly history...
                </p>
              ) : monthlyHistory.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">
                  No monthly spending history yet.
                </p>
              ) : (
                <>
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {visibleMonths.map((m) => {
                      const isSelected = selectedMonthKey === m.key
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => {
                            const nextKey = isSelected ? null : m.key
                            setSelectedMonthKey(nextKey)
                            setCalendarMonth(nextKey || '')
                          }}
                          className={`w-full text-left p-3.5 rounded-2xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer border ${
                            isSelected
                              ? isDark
                                ? 'bg-[#24302b] border-[#ccf244]/50'
                                : 'bg-[#eff5e6] border-[#9ec23b]'
                              : isDark
                                ? 'bg-[#151c19] border-transparent hover:bg-[#1b2420]'
                                : 'bg-[#f8f9f5] border-transparent hover:bg-[#f0f3ea]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p
                                className={`text-xs font-bold whitespace-nowrap ${
                                  isDark ? 'text-gray-100' : 'text-gray-900'
                                }`}
                              >
                                {m.label}
                              </p>
                              {m.key === currentMonthKey && (
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                    isDark
                                      ? 'bg-[#2c3a34] text-[#ccf244]'
                                      : 'bg-[#e3f2c1] text-[#3f5d06]'
                                  }`}
                                >
                                  Latest
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums whitespace-nowrap">
                              Spent {currentSymbol}
                              {m.expense.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2
                              })}{' '}
                              · Click to {isSelected ? 'close' : 'view'}
                            </p>
                          </div>

                          <span
                            className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                              isDark ? 'text-gray-100' : 'text-gray-900'
                            }`}
                          >
                            {currentSymbol}
                            {m.expense.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {monthlyHistory.length > MAX_VISIBLE_MONTHS && (
                    <button
                      type="button"
                      onClick={() => setShowAllMonths((prev) => !prev)}
                      className={`w-full py-2.5 rounded-2xl text-xs font-semibold border transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-[#151c19] border-gray-800 text-gray-200 hover:bg-[#1c2420]'
                          : 'bg-[#f8f9f5] border-gray-200 text-gray-700 hover:bg-[#f0f3ea]'
                      }`}
                    >
                      {showAllMonths
                        ? `Show latest ${MAX_VISIBLE_MONTHS} months only`
                        : `Scroll / show all ${monthlyHistory.length} months`}
                    </button>
                  )}
                </>
              )}

              {/* Selected or Calendar-Searched Month Breakdown */}
              {inspectedMonthData && inspectedMonthBreakdown && (
                <div
                  className={`mt-3 p-4 rounded-2xl border space-y-4 ${
                    isDark
                      ? 'bg-[#151c19] border-gray-800'
                      : 'bg-[#f8f9f5] border-gray-200/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3
                        className={`text-xs font-bold ${
                          isDark ? 'text-gray-100' : 'text-gray-900'
                        }`}
                      >
                        {inspectedMonthData.label} spending breakdown
                      </h3>
                      <p className="text-[11px] text-gray-400 tabular-nums">
                        Total spent: {currentSymbol}
                        {inspectedMonthBreakdown.totalSpent.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonthKey(null)
                        setCalendarMonth('')
                      }}
                      className="text-[11px] font-semibold text-gray-400 hover:text-gray-200 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  {inspectedMonthBreakdown.breakdown.length === 0 ? (
                    <p className="text-xs text-gray-400 text-center py-3">
                      No expenses recorded for {inspectedMonthData.label}.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {inspectedMonthBreakdown.breakdown.map((item) => (
                        <div
                          key={item.name}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span
                              className={`font-medium truncate ${
                                isDark ? 'text-gray-200' : 'text-gray-800'
                              }`}
                            >
                              {item.name}
                            </span>
                            <span className="text-[11px] text-gray-400 tabular-nums shrink-0">
                              ({item.percentage.toFixed(1)}%)
                            </span>
                          </div>
                          <span
                            className={`font-bold tabular-nums shrink-0 ${
                              isDark ? 'text-gray-100' : 'text-gray-900'
                            }`}
                          >
                            {currentSymbol}
                            {item.amount.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default function SpendingSummaryPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8f9f5] text-[#1c2a23] flex items-center justify-center text-xs text-gray-400">
          Loading spending summary...
        </div>
      }
    >
      <SpendingSummaryContent />
    </Suspense>
  )
}
