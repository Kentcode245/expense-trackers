'use client'

import { Suspense, useState, useEffect } from 'react'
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

function SpendingSummaryContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryCurrency = searchParams.get('currency')?.toUpperCase()

  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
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

  const currentMonthLabel = new Date().toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric'
  })

  const expensesList = transactions.filter((t) => t.type === 'expense')
  const totalExpense = expensesList.reduce(
    (acc, t) => acc + Number(t.amount) * currentRate,
    0
  )

  const categoryTotals = expensesList.reduce((acc, t) => {
    const cat = t.category || 'Other'
    acc[cat] = (acc[cat] || 0) + Number(t.amount) * currentRate
    return acc
  }, {})

  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([catName, amt]) => ({
      name: catName,
      amount: amt,
      percentage: totalExpense > 0 ? (amt / totalExpense) * 100 : 0,
      color: categoryColors[catName] || '#14b8a6'
    }))
    .sort((a, b) => b.amount - a.amount)

  let accumulatedPct = 0
  const gradientStops = categoryBreakdown.map((item) => {
    const start = accumulatedPct
    accumulatedPct += item.percentage
    return `${item.color} ${start}% ${accumulatedPct}%`
  })

  const conicGradientStyle =
    gradientStops.length > 0
      ? `conic-gradient(${gradientStops.join(', ')})`
      : isDark
        ? 'conic-gradient(#28342f 0% 100%)'
        : 'conic-gradient(#e5e7eb 0% 100%)'

  // Build monthly summary for every month from earliest transaction to current month
  const monthlySavingsHistory = (() => {
    const now = new Date()
    const currentKey = getMonthKey(now)
    const buckets = {}

    transactions.forEach((t) => {
      const key = getMonthKey(t.created_at)
      if (!buckets[key]) {
        buckets[key] = { income: 0, expense: 0 }
      }
      const converted = Number(t.amount) * currentRate
      if (t.type === 'income') {
        buckets[key].income += converted
      } else if (t.type === 'expense') {
        buckets[key].expense += converted
      }
    })

    const allKeys = Object.keys(buckets)
    if (allKeys.length === 0) {
      return []
    }

    const sortedKeys = [...allKeys, currentKey].sort()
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
        netSavings: inc - exp
      })

      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }

    // Most recent month first
    return monthsList.reverse()
  })()

  const cumulativeNetSavings = monthlySavingsHistory.reduce(
    (sum, item) => sum + item.netSavings,
    0
  )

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

        {/* Summary Card */}
        <section
          className={`rounded-3xl p-6 border shadow-sm space-y-6 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <div className="flex justify-between items-start gap-2">
            <div className="min-w-0">
              <h2 className={`text-sm font-bold whitespace-nowrap ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
                Monthly spending
              </h2>
              <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">
                {categoryBreakdown.length} categories · {currentMonthLabel}
              </p>
            </div>

            <div
              className={`px-3 py-1.5 rounded-2xl flex items-center gap-1.5 shrink-0 ${
                isDark ? 'bg-[#151c19]' : 'bg-[#f2f5f0]'
              }`}
            >
              <span className="text-xs text-gray-400 font-medium whitespace-nowrap">Total</span>
              <span className={`text-xs font-bold tabular-nums whitespace-nowrap ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {currentSymbol}
                {totalExpense.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })}
              </span>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-gray-400 text-center py-10">Loading spending breakdown...</p>
          ) : (
            <>
              <div className="flex justify-center my-2">
                <div
                  className="w-52 h-52 rounded-full flex items-center justify-center transition-all duration-500 shadow-inner"
                  style={{ background: conicGradientStyle }}
                >
                  <div
                    className={`w-36 h-36 rounded-full flex flex-col items-center justify-center shadow-sm px-2 text-center ${
                      isDark ? 'bg-[#1e2723]' : 'bg-white'
                    }`}
                  >
                    <span className={`text-base font-bold tabular-nums ${isDark ? 'text-white' : 'text-gray-900'}`}>
                      {currentSymbol}
                      {totalExpense.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">
                      Total spent
                    </span>
                  </div>
                </div>
              </div>

              {categoryBreakdown.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">
                  No spending data to summarize yet.
                </p>
              ) : (
                <div className="space-y-4 pt-2">
                  {categoryBreakdown.map((item) => (
                    <div key={item.name} className="flex justify-between items-center gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <p className={`text-xs font-semibold truncate ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
                            {item.name}
                          </p>
                          <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                            {item.percentage.toFixed(1)}% of spending
                          </p>
                        </div>
                      </div>

                      <span className={`text-xs font-bold tabular-nums shrink-0 ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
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

        {/* All-Time Monthly Savings History */}
        <section
          className={`rounded-3xl p-6 border shadow-sm space-y-4 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
          }`}
        >
          <div className="flex justify-between items-center gap-2">
            <div className="min-w-0">
              <h2 className={`text-sm font-bold whitespace-nowrap ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
                Monthly savings history
              </h2>
              <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">
                {monthlySavingsHistory.length} {monthlySavingsHistory.length === 1 ? 'month' : 'months'} since start
              </p>
            </div>

            <div
              className={`px-3 py-1.5 rounded-2xl flex items-center gap-1.5 shrink-0 ${
                isDark ? 'bg-[#151c19]' : 'bg-[#f2f5f0]'
              }`}
            >
              <span className="text-xs text-gray-400 font-medium whitespace-nowrap">Net</span>
              <span
                className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                  cumulativeNetSavings >= 0
                    ? isDark
                      ? 'text-[#ccf244]'
                      : 'text-[#3f5d06]'
                    : 'text-rose-500'
                }`}
              >
                {cumulativeNetSavings < 0 ? '-' : ''}
                {currentSymbol}
                {Math.abs(cumulativeNetSavings).toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })}
              </span>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-gray-400 text-center py-6">Loading monthly history...</p>
          ) : monthlySavingsHistory.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-4">
              No monthly savings history yet.
            </p>
          ) : (
            <div className="space-y-3 pt-1">
              {monthlySavingsHistory.map((m) => (
                <div
                  key={m.key}
                  className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className={`text-xs font-bold whitespace-nowrap ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
                      {m.label}
                    </p>
                    <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                      In {currentSymbol}
                      {m.income.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}{' '}
                      · Out {currentSymbol}
                      {m.expense.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </p>
                  </div>

                  <span
                    className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                      m.netSavings >= 0
                        ? isDark
                          ? 'text-[#ccf244]'
                          : 'text-[#3f5d06]'
                        : 'text-rose-500'
                    }`}
                  >
                    {m.netSavings >= 0 ? '+' : '-'}
                    {currentSymbol}
                    {Math.abs(m.netSavings).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2
                    })}
                  </span>
                </div>
              ))}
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
        <div className="min-h-screen bg-[#f8f9f5] flex items-center justify-center text-xs text-gray-400">
          Loading spending summary...
        </div>
      }
    >
      <SpendingSummaryContent />
    </Suspense>
  )
}