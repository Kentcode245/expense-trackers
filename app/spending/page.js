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

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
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
              <h1 className="text-lg font-semibold tracking-tight truncate">
                Monthly spending
              </h1>
              <p className="text-xs text-gray-400">
                Oct 2026 · {currency}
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
            <div>
              <h2 className={`text-sm font-bold ${isDark ? 'text-gray-100' : 'text-gray-900'}`}>
                Monthly spending
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {categoryBreakdown.length} categories · Oct 2026
              </p>
            </div>

            <div
              className={`px-3 py-1.5 rounded-2xl flex items-center gap-2 shrink-0 ${
                isDark ? 'bg-[#151c19]' : 'bg-[#f2f5f0]'
              }`}
            >
              <span className="text-xs text-gray-400 font-medium">Total</span>
              <span className={`text-xs font-bold tabular-nums ${isDark ? 'text-white' : 'text-gray-900'}`}>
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