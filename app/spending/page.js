'use client'

import { Suspense, useState, useEffect, useMemo, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import FirstTimeTutorial from '@/components/FirstTimeTutorial'

const exchangeRates = {
  MYR: 1.0,
  USD: 0.22,
  CNY: 1.58,
  JPY: 34.5,
  GBP: 0.17,
  THB: 7.9,
}

const currencySymbols = {
  MYR: 'RM',
  USD: '$',
  CNY: '¥',
  JPY: '¥',
  GBP: '£',
  THB: '฿',
}

const categoryColors = {
  'Savings Goals': '#ccf244',
  Groceries: '#10b981',
  Housing: '#6366f1',
  Sports: '#14b8a6',
  'Food & drink': '#f43f5e',
  Transport: '#0ea5e9',
  Utilities: '#f59e0b',
  Entertainment: '#ec4899',
  Other: '#a855f7',
}

const MAX_VISIBLE_MONTHS = 5

function getTutorialStepKey(userId) {
  return userId ? `frog_tutorial_step_${userId}` : null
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
    year: 'numeric',
  })
}

function buildSpendingBreakdown(expenseTransactions, rate, isDark) {
  const totalSpent = expenseTransactions.reduce((acc, t) => acc + Number(t.amount) * rate, 0)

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
      color: categoryColors[catName] || '#14b8a6',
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
    conicGradient,
  }
}

function SpendingSummaryContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryCurrency = searchParams.get('currency')?.toUpperCase()
  const queryTutorial = searchParams.get('tutorial')
  const queryStep = Number(searchParams.get('step') || '0')

  const now = useMemo(() => new Date(), [])
  const currentMonthKey = useMemo(() => getMonthKey(now), [now])
  const currentMonthLabel = useMemo(() => formatMonthKeyLabel(currentMonthKey), [currentMonthKey])

  const [userId, setUserId] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showAllMonths, setShowAllMonths] = useState(false)
  const [activeMonthKey, setActiveMonthKey] = useState(currentMonthKey)
  const [calendarMonth, setCalendarMonth] = useState('')

  // Step 18 = View Current Monthly Spending; Step 19 = Previous monthly spending & end tutorial
  const [tutorialActive, setTutorialActive] = useState(false)
  const [tutorialStep, setTutorialStep] = useState(18)

  const spendingSummaryRef = useRef(null)
  const historyCardRef = useRef(null)
  const viewHistoryBtnRef = useRef(null)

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
    if (typeof window === 'undefined') return
    const pendingStep = Number(localStorage.getItem('frog_tutorial_pending_step') || '0')
    const savedStep = userId ? Number(localStorage.getItem(getTutorialStepKey(userId)) || '0') : 0
    const done = userId ? localStorage.getItem(`frog_tutorial_done_${userId}`) === 'true' : false

    const resolvedStep =
      queryTutorial === '1' && [17, 18, 19].includes(queryStep)
        ? queryStep
        : !done && [17, 18, 19].includes(savedStep)
        ? savedStep
        : !done && [17, 18, 19].includes(pendingStep)
        ? pendingStep
        : 0

    if (resolvedStep === 17) {
      setTutorialActive(true)
      setTutorialStep(18)
      localStorage.setItem('frog_tutorial_pending_step', '18')
      if (userId) localStorage.setItem(getTutorialStepKey(userId), '18')
    } else if ([18, 19].includes(resolvedStep)) {
      setTutorialActive(true)
      setTutorialStep(resolvedStep)
      if (resolvedStep === 19) setHistoryOpen(false)
    }
  }, [queryTutorial, queryStep, userId])

  useEffect(() => {
    async function loadSpendingData() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session) {
        router.push('/auth')
        return
      }

      setUserId(session.user.id)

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

  const effectiveMonthKey = activeMonthKey || currentMonthKey
  const effectiveMonthLabel = formatMonthKeyLabel(effectiveMonthKey)
  const isViewingCurrentMonth = effectiveMonthKey === currentMonthKey

  const displayedMonthExpenses = useMemo(
    () =>
      transactions.filter(
        (t) => t.type === 'expense' && getMonthKey(t.created_at) === effectiveMonthKey
      ),
    [transactions, effectiveMonthKey]
  )

  const displayedMonthSummary = useMemo(
    () => buildSpendingBreakdown(displayedMonthExpenses, currentRate, isDark),
    [displayedMonthExpenses, currentRate, isDark]
  )

  const monthlyHistory = useMemo(() => {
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
    monthlyHistory.length > 0 ? monthlyHistory[monthlyHistory.length - 1].key : currentMonthKey

  const visibleMonths = useMemo(() => {
    if (showAllMonths) return monthlyHistory
    return monthlyHistory.slice(0, MAX_VISIBLE_MONTHS)
  }, [monthlyHistory, showAllMonths])

  const handleSelectMonth = (monthKey) => {
    setActiveMonthKey(monthKey)
    setCalendarMonth(monthKey === currentMonthKey ? '' : monthKey)
  }

  const handleResetToCurrentMonth = () => {
    setActiveMonthKey(currentMonthKey)
    setCalendarMonth('')
  }

  const handleCalendarChange = (value) => {
    setCalendarMonth(value)
    if (!value) {
      setActiveMonthKey(currentMonthKey)
      return
    }
    setActiveMonthKey(value)
    if (!monthlyHistory.slice(0, MAX_VISIBLE_MONTHS).some((m) => m.key === value)) {
      setShowAllMonths(true)
    }
  }

  const isStep18Target = tutorialActive && tutorialStep === 18
  const isStep19Target = tutorialActive && tutorialStep === 19

  const advanceStep18To19 = () => {
    setActiveMonthKey(currentMonthKey)
    setCalendarMonth('')
    setTutorialStep(19)
    if (typeof window !== 'undefined') {
      localStorage.setItem('frog_tutorial_pending_step', '19')
      localStorage.removeItem('frog_tutorial_phase')
      if (userId) {
        localStorage.setItem(getTutorialStepKey(userId), '19')
      }
    }
    requestAnimationFrame(() => {
      historyCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  const handleViewHistoryClick = () => {
    setHistoryOpen((prev) => {
      const next = !prev
      if (!next) {
        setShowAllMonths(false)
      }
      return next
    })
  }

  const handleEndTutorialAndReturn = () => {
    setTutorialActive(false)
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      localStorage.removeItem('frog_tutorial_phase')
      if (userId) {
        localStorage.removeItem(getTutorialStepKey(userId))
        localStorage.setItem(`frog_tutorial_done_${userId}`, 'true')
      }
    }
    router.push('/?tutorial_ended=1')
  }

  const handleSkipTutorial = () => {
    setTutorialActive(false)
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      localStorage.removeItem('frog_tutorial_phase')
      if (userId) {
        localStorage.removeItem(getTutorialStepKey(userId))
        localStorage.setItem(`frog_tutorial_done_${userId}`, 'true')
      }
    }
  }

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      {isStep18Target && (
        <div
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            advanceStep18To19()
          }}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] cursor-pointer"
        />
      )}

      {isStep19Target && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px]"
        />
      )}

      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        <header
          className={`flex items-center justify-between gap-2 transition-opacity ${
            isStep18Target || isStep19Target ? 'pointer-events-none opacity-45 select-none' : ''
          }`}
        >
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
                {effectiveMonthLabel} · {currency}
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

        {/* Step 18 instruction card right above the Monthly spending summary */}
        {tutorialActive && isStep18Target && (
          <div className="relative z-50">
            <FirstTimeTutorial
              userId={userId}
              active={true}
              step={18}
              isDark={isDark}
              blockBackgroundTaps={false}
              refs={{
                spendingSummaryRef,
                historyCardRef,
                viewHistoryBtnRef,
              }}
              onInstructionClick={advanceStep18To19}
              onActionClick={advanceStep18To19}
              onComplete={handleSkipTutorial}
            />
          </div>
        )}

        <section
          ref={spendingSummaryRef}
          className={`rounded-3xl p-6 border shadow-sm space-y-6 transition-all ${
            isStep18Target
              ? 'relative z-50 ring-4 ring-[#ccf244]'
              : isStep19Target
              ? 'pointer-events-none opacity-45 select-none'
              : isDark
              ? 'bg-[#1e2723] border-gray-800'
              : 'bg-white border-gray-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  className={`text-sm font-bold whitespace-nowrap ${
                    isDark ? 'text-gray-100' : 'text-gray-900'
                  }`}
                >
                  Monthly spending
                </h2>
                {!isViewingCurrentMonth && (
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap ${
                      isDark ? 'bg-[#2c3a34] text-[#ccf244]' : 'bg-[#e3f2c1] text-[#3f5d06]'
                    }`}
                  >
                    Previous month
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">
                {displayedMonthSummary.breakdown.length} categories · {effectiveMonthLabel}
              </p>
            </div>

            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={handleResetToCurrentMonth}
                className={`text-xs font-semibold underline shrink-0 cursor-pointer ${
                  isDark ? 'text-[#ccf244]' : 'text-[#3f5d06]'
                }`}
              >
                Current ({currentMonthLabel})
              </button>
            )}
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
                  style={{ background: displayedMonthSummary.conicGradient }}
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
                      {displayedMonthSummary.totalSpent.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">
                      Spent in {effectiveMonthLabel}
                    </span>
                  </div>
                </div>
              </div>

              {displayedMonthSummary.breakdown.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">
                  No spending recorded for {effectiveMonthLabel}.
                </p>
              ) : (
                <div className="space-y-4 pt-2">
                  {displayedMonthSummary.breakdown.map((item) => (
                    <div key={item.name} className="flex justify-between items-center gap-3">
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
                            {item.percentage.toFixed(1)}% of {effectiveMonthLabel} spending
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
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Step 19 instruction card right above the Monthly spending history card container */}
        {tutorialActive && isStep19Target && (
          <div className="relative z-50">
            <FirstTimeTutorial
              userId={userId}
              active={true}
              step={19}
              isDark={isDark}
              historyExpanded={historyOpen}
              blockBackgroundTaps={false}
              refs={{
                spendingSummaryRef,
                historyCardRef,
                viewHistoryBtnRef,
              }}
              onInstructionClick={() => {
                viewHistoryBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
              onActionClick={handleEndTutorialAndReturn}
              onComplete={handleSkipTutorial}
            />
          </div>
        )}

        <section
          ref={historyCardRef}
          className={`rounded-3xl p-4 sm:p-5 border shadow-sm space-y-4 overflow-hidden transition-all ${
            isStep19Target
              ? 'relative z-50 ring-4 ring-[#ccf244]'
              : isStep18Target
              ? 'pointer-events-none opacity-45 select-none'
              : isDark
              ? 'bg-[#1e2723] border-gray-800'
              : 'bg-white border-gray-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <h2
                className={`text-sm font-bold leading-snug wrap-break-words ${
                  isDark ? 'text-gray-100' : 'text-gray-900'
                }`}
              >
                Monthly spending history
              </h2>
              <p className="text-[11px] sm:text-xs text-gray-400 mt-0.5 leading-snug wrap-break-words">
                Current &amp; previous months · up to {MAX_VISIBLE_MONTHS} latest
              </p>
            </div>

            <button
              ref={viewHistoryBtnRef}
              type="button"
              onClick={handleViewHistoryClick}
              className={`px-3 py-2 rounded-2xl text-[11px] sm:text-xs font-semibold leading-none transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                isStep19Target && !historyOpen
                  ? 'bg-[#ccf244] text-[#1a2e05] ring-4 ring-white scale-105 font-extrabold'
                  : isDark
                  ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                  : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
              }`}
            >
              {historyOpen ? 'Hide history' : 'View history'}
            </button>
          </div>

          {historyOpen && (
            <div className="space-y-4 pt-1">
              <div
                className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-200/70'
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
                    Pick current or previous month to load above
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
                  {!isViewingCurrentMonth && (
                    <button
                      type="button"
                      onClick={handleResetToCurrentMonth}
                      className="text-[11px] font-semibold text-gray-400 hover:text-gray-200 cursor-pointer"
                    >
                      Current
                    </button>
                  )}
                </div>
              </div>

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
                      const isSelected = effectiveMonthKey === m.key
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => handleSelectMonth(m.key)}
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
                                  Current
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums whitespace-nowrap">
                              {isSelected
                                ? 'Showing in summary above'
                                : `Spent ${currentSymbol}${m.expense.toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })} · Click to view`}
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
                              maximumFractionDigits: 2,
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
        <div className="min-h-screen bg-[#f8f9f5] text-[#1c2a23] flex items-center justify-center text-xs">
          Loading spending summary...
        </div>
      }
    >
      <SpendingSummaryContent />
    </Suspense>
  )
}