'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

const GOAL_EMOJI_OPTIONS = ['🎯', '🛟', '🌴', '🪙', '🌱', '🏠', '💻', '🚗', '🫙', '🔑', '✈️', '🎓']
const FROG_TOAST_LOGO = '/frog_logo_512.png'
const OVERDUE_ALERT_KEY_PREFIX = 'frog_goal_overdue_alerted_'

const DURATION_PRESETS = [
  { key: '7d', label: '7d', days: 7 },
  { key: '30d', label: '30d', days: 30 },
  { key: '90d', label: '90d', days: 90 },
]

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function addDaysToIso(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

function toDateInputValue(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getGoalState(goal) {
  const isCompleted = Number(goal.current || 0) >= Number(goal.target || 0)
  if (isCompleted) return 'completed'
  if (!goal.deadline) return 'active'
  const dueTime = new Date(goal.deadline).getTime()
  if (!Number.isNaN(dueTime) && dueTime < Date.now()) {
    return 'missed'
  }
  return 'active'
}

function formatDeadlineLabel(deadline) {
  if (!deadline) return 'No time limit'
  const d = new Date(deadline)
  if (Number.isNaN(d.getTime())) return 'No time limit'
  const diffMs = d.getTime() - Date.now()
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
  const formatted = d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })
  if (diffDays < 0) return `Overdue · ${formatted}`
  if (diffDays === 0) return `Due today (${formatted})`
  return `${diffDays}d left · ${formatted}`
}

function serializeGoalsForAndroid(goalsList) {
  return goalsList.map((g) => {
    const dueMs = g.deadline ? new Date(g.deadline).getTime() : 0
    return {
      id: String(g.id),
      title: String(g.title || 'Savings Goal'),
      icon: String(g.icon || '🎯'),
      current: Number(g.current || 0),
      target: Number(g.target || 0),
      deadlineMs: Number.isNaN(dueMs) ? 0 : dueMs,
    }
  })
}

export default function GoalsPage() {
  const [user, setUser] = useState(null)
  const [goals, setGoals] = useState([])
  const [loading, setLoading] = useState(true)

  const [isAddGoalOpen, setIsAddGoalOpen] = useState(false)
  const [isAllocateOpen, setIsAllocateOpen] = useState(false)
  const [selectedGoalId, setSelectedGoalId] = useState(null)
  const [extendingGoalId, setExtendingGoalId] = useState(null)

  // Double-confirmation state for deleting a goal
  const [goalPendingDelete, setGoalPendingDelete] = useState(null)
  const [isDeletingGoal, setIsDeletingGoal] = useState(false)

  // Celebration Modal States
  const [completedGoal, setCompletedGoal] = useState(null)
  const [isExpandInputOpen, setIsExpandInputOpen] = useState(false)
  const [expandedTarget, setExpandedTarget] = useState('')
  const [isLoggingExpense, setIsLoggingExpense] = useState(false)

  const [newTitle, setNewTitle] = useState('')
  const [newTarget, setNewTarget] = useState('')
  const [newIcon, setNewIcon] = useState('🎯')
  const [hasTimeLimit, setHasTimeLimit] = useState(false)
  const [durationMode, setDurationMode] = useState('30d') // '7d' | '30d' | '90d' | 'custom'
  const [customDeadlineDate, setCustomDeadlineDate] = useState(() =>
    toDateInputValue(addDaysToIso(30))
  )
  const [allocateAmount, setAllocateAmount] = useState('')

  // In-App Toast Notification State
  const [toast, setToast] = useState(null)

  const showToast = (message, title = 'Success', iconSrc = FROG_TOAST_LOGO) => {
    setToast({ title, message, iconSrc })
    setTimeout(() => {
      setToast(null)
    }, 3000)
  }

  // Theme State — Initialized safely via function initializer to prevent flash
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('app_theme') || 'light'
    }
    return 'light'
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const key = getThemeKey(user?.id)
    const scopedTheme = localStorage.getItem(key) || localStorage.getItem('app_theme') || 'light'
    setTheme(scopedTheme)
  }, [user?.id])

  useEffect(() => {
    const handleStorageChange = () => {
      const key = getThemeKey(user?.id)
      setTheme(localStorage.getItem(key) || localStorage.getItem('app_theme') || 'light')
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [user?.id])

  const isDark = theme === 'dark'
  const currencySymbol = 'RM'

  useEffect(() => {
    async function checkUser() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session) {
        setUser(null)
        window.location.href = '/auth'
      } else {
        setUser(session.user)
        fetchGoals(session.user.id, session.user.email || '')
      }
    }

    checkUser()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setUser(null)
        window.location.href = '/auth'
      } else {
        setUser(session.user)
        fetchGoals(session.user.id, session.user.email || '')
      }
    })

    return () => {
      authListener.subscription.unsubscribe()
    }
  }, [])

  async function notifyOverdueGoalsOutsideApp(fetchedGoals, accountEmail) {
    if (typeof window === 'undefined' || !Array.isArray(fetchedGoals)) return
    const nowMs = Date.now()

    const overdue = fetchedGoals.filter((g) => {
      if (!g?.deadline) return false
      const dueMs = new Date(g.deadline).getTime()
      if (Number.isNaN(dueMs) || dueMs > nowMs) return false
      return Number(g.current || 0) < Number(g.target || 0)
    })

    if (overdue.length === 0) return

    const androidBridge = window.AndroidApp
    if (androidBridge?.syncGoalsForAccount) {
      androidBridge.syncGoalsForAccount(
        accountEmail || '',
        JSON.stringify(serializeGoalsForAndroid(fetchedGoals))
      )
      androidBridge.checkOverdueGoalsNow?.(accountEmail || '')
      return
    }

    const {
      data: { session },
    } = await supabase.auth.getSession()
    const accessToken = session?.access_token
    if (!accessToken) return

    for (const g of overdue) {
      const dueMs = new Date(g.deadline).getTime()
      const storageKey = `${OVERDUE_ALERT_KEY_PREFIX}${g.id}_${dueMs}`
      if (localStorage.getItem(storageKey)) continue
      localStorage.setItem(storageKey, '1')

      await fetch('/api/send-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          title: 'FroggyBank · Goal Overdue',
          body: `Time limit passed for ${g.icon || '🎯'} ${g.title} — tap to extend or adjust.`,
          url: '/goals',
          tag: `goal-overdue-${g.id}-${dueMs}`,
        }),
      }).catch(() => {})
    }
  }

  async function fetchGoals(userId, accountEmail = user?.email || '') {
    setLoading(true)
    const { data, error } = await supabase
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error fetching goals:', error)
    } else {
      const fetchedGoals = data || []
      setGoals(fetchedGoals)

      if (typeof window !== 'undefined' && window.AndroidApp?.syncGoalsForAccount) {
        window.AndroidApp.syncGoalsForAccount(
          accountEmail,
          JSON.stringify(serializeGoalsForAndroid(fetchedGoals))
        )
      }
      await notifyOverdueGoalsOutsideApp(fetchedGoals, accountEmail)

      const finishedGoal = fetchedGoals.find((g) => Number(g.current) >= Number(g.target))
      if (finishedGoal && !completedGoal) {
        setCompletedGoal(finishedGoal)
      }
    }
    setLoading(false)
  }

  const getProgressBarColor = (percentage, isMissed) => {
    if (isMissed) return 'bg-rose-500'
    if (percentage < 35) return 'bg-rose-500'
    if (percentage < 70) return 'bg-amber-400'
    return 'bg-[#ccf244]'
  }

  const resolveNewDeadlineIso = () => {
    if (!hasTimeLimit) return null
    if (durationMode === 'custom') {
      if (!customDeadlineDate) return addDaysToIso(30)
      const parsed = new Date(`${customDeadlineDate}T23:59:59`)
      return Number.isNaN(parsed.getTime()) ? addDaysToIso(30) : parsed.toISOString()
    }
    const preset = DURATION_PRESETS.find((p) => p.key === durationMode)
    return addDaysToIso(preset ? preset.days : 30)
  }

  const handleAddGoal = async (e) => {
    e.preventDefault()
    if (!newTitle || !newTarget || !user) return

    const createdTitle = newTitle.trim()
    const createdTargetNum = parseFloat(newTarget)
    const deadlineIso = resolveNewDeadlineIso()

    const payload = {
      user_id: user.id,
      title: createdTitle,
      icon: newIcon || '🎯',
      current: 0,
      target: createdTargetNum,
      deadline: deadlineIso,
    }

    let { error } = await supabase.from('goals').insert([payload]).select()

    // Fallback if `deadline` column hasn't been added yet in Supabase
    if (error && /deadline/i.test(error.message)) {
      const { deadline: _omit, ...fallbackPayload } = payload
      const retry = await supabase.from('goals').insert([fallbackPayload]).select()
      error = retry.error
    }

    if (error) {
      alert('Error adding goal: ' + error.message)
      return
    }

    showToast(
      deadlineIso
        ? `Set "${createdTitle}" (${currencySymbol}${createdTargetNum.toFixed(2)}) with a deadline.`
        : `Set "${createdTitle}" (${currencySymbol}${createdTargetNum.toFixed(2)}) with no time limit.`,
      'Goal Created'
    )

    setNewTitle('')
    setNewTarget('')
    setNewIcon('🎯')
    setHasTimeLimit(false)
    setDurationMode('30d')
    setCustomDeadlineDate(toDateInputValue(addDaysToIso(30)))
    setIsAddGoalOpen(false)
    await fetchGoals(user.id, user.email || '')
  }

  const handleExtendGoal = async (goal, daysToAdd) => {
    if (!goal || !user) return
    setExtendingGoalId(goal.id)

    const baseDate = goal.deadline ? new Date(goal.deadline) : new Date()
    const startMs = Math.max(Date.now(), Number.isNaN(baseDate.getTime()) ? Date.now() : baseDate.getTime())
    const nextDeadline = new Date(startMs + daysToAdd * 24 * 60 * 60 * 1000).toISOString()

    const { error } = await supabase
      .from('goals')
      .update({ deadline: nextDeadline })
      .eq('id', goal.id)
      .eq('user_id', user.id)

    if (error) {
      alert('Error extending goal: ' + error.message)
    } else {
      showToast(`Extended "${goal.title}" by +${daysToAdd}d.`, 'Deadline Extended')
      await fetchGoals(user.id, user.email || '')
    }

    setExtendingGoalId(null)
  }

  const handleRemoveTimeLimit = async (goal) => {
    if (!goal || !user) return
    setExtendingGoalId(goal.id)

    const { error } = await supabase
      .from('goals')
      .update({ deadline: null })
      .eq('id', goal.id)
      .eq('user_id', user.id)

    if (error) {
      alert('Error removing time limit: ' + error.message)
    } else {
      showToast(`"${goal.title}" is now open-ended.`, 'No Time Limit')
      await fetchGoals(user.id, user.email || '')
    }

    setExtendingGoalId(null)
  }

  const activeAllocateGoal = goals.find((g) => g.id === selectedGoalId) || null
  const remainingForSelectedGoal = activeAllocateGoal
    ? Math.max(Number(activeAllocateGoal.target) - Number(activeAllocateGoal.current || 0), 0)
    : 0

  const handleAllocateAmountChange = (rawVal) => {
    if (rawVal === '') {
      setAllocateAmount('')
      return
    }
    const num = parseFloat(rawVal)
    if (Number.isNaN(num) || num < 0) return
    setAllocateAmount(rawVal)
  }

  const handleAllocateFunds = async (e) => {
    e.preventDefault()
    if (!allocateAmount || selectedGoalId === null || !user) return

    const targetGoal = goals.find((g) => g.id === selectedGoalId)
    if (!targetGoal) return

    const rawAdded = parseFloat(allocateAmount)
    if (Number.isNaN(rawAdded) || rawAdded <= 0) return

    const prevCurrent = Number(targetGoal.current)
    const targetAmount = Number(targetGoal.target)
    const finalCurrent = Math.min(prevCurrent + rawAdded, targetAmount)

    const { error } = await supabase
      .from('goals')
      .update({ current: finalCurrent })
      .eq('id', selectedGoalId)
      .eq('user_id', user.id)

    if (error) {
      console.error('Supabase Update Error:', error.message)
      alert('Error allocating funds: ' + error.message)
    } else {
      const prevPercentage = (prevCurrent / targetAmount) * 100
      const newPercentage = Math.min(Math.round((finalCurrent / targetAmount) * 100), 100)

      let toastTitle = 'Savings Allocated'
      const toastBody = `Added ${currencySymbol}${rawAdded.toFixed(2)} to "${targetGoal.title}" (${newPercentage}%).`

      if (newPercentage >= 100 && prevPercentage < 100) {
        toastTitle = 'Goal Achieved'
      } else if (newPercentage >= 50 && prevPercentage < 50) {
        toastTitle = 'Halfway Milestone'
      }

      showToast(toastBody, toastTitle)

      setAllocateAmount('')
      setSelectedGoalId(null)
      setIsAllocateOpen(false)
      await fetchGoals(user.id, user.email || '')

      if (finalCurrent >= targetAmount) {
        setCompletedGoal({ ...targetGoal, current: finalCurrent })
      }
    }
  }

  const requestDeleteGoal = (goal) => {
    if (!goal) return
    setGoalPendingDelete(goal)
  }

  const confirmDeleteGoal = async () => {
    if (!user || !goalPendingDelete) return

    const targetId = goalPendingDelete.id
    const resolvedTitle = goalPendingDelete.title || 'Goal'

    setIsDeletingGoal(true)
    const { error } = await supabase
      .from('goals')
      .delete()
      .eq('id', targetId)
      .eq('user_id', user.id)

    if (error) {
      alert('Error deleting goal: ' + error.message)
    } else {
      if (completedGoal?.id === targetId) {
        setCompletedGoal(null)
        setIsExpandInputOpen(false)
      }
      setGoalPendingDelete(null)
      showToast(`Deleted "${resolvedTitle}" from your savings goals.`, 'Goal Deleted')
      await fetchGoals(user.id, user.email || '')
    }
    setIsDeletingGoal(false)
  }

  const handleConvertToExpense = async () => {
    if (!completedGoal || !user) return

    setIsLoggingExpense(true)

    const { error: transactionError } = await supabase.from('transactions').insert([
      {
        user_id: user.id,
        description: `${completedGoal.icon} ${completedGoal.title}`,
        amount: parseFloat(completedGoal.target),
        type: 'expense',
        category: 'Savings Goals',
        created_at: new Date().toISOString(),
      },
    ])

    if (transactionError) {
      alert('Error logging expense: ' + transactionError.message)
      setIsLoggingExpense(false)
      return
    }

    const { error: deleteError } = await supabase
      .from('goals')
      .delete()
      .eq('id', completedGoal.id)
      .eq('user_id', user.id)

    if (deleteError) {
      alert('Expense logged, but error removing goal: ' + deleteError.message)
    } else {
      const convertedTitle = completedGoal.title
      setCompletedGoal(null)
      setIsExpandInputOpen(false)
      showToast(`Logged "${convertedTitle}" as a Savings Goals expense.`, 'Expense Logged')
      fetchGoals(user.id, user.email || '')
    }

    setIsLoggingExpense(false)
  }

  const handleExpandTarget = async (e) => {
    e.preventDefault()
    if (!expandedTarget || !completedGoal || !user) return

    const newTargetValue = parseFloat(expandedTarget)
    if (newTargetValue <= Number(completedGoal.target)) {
      alert('New target must be greater than your current target!')
      return
    }

    const { error } = await supabase
      .from('goals')
      .update({ target: newTargetValue })
      .eq('id', completedGoal.id)
      .eq('user_id', user.id)

    if (error) {
      alert('Error expanding goal: ' + error.message)
    } else {
      const expandedTitle = completedGoal.title
      setCompletedGoal(null)
      setIsExpandInputOpen(false)
      setExpandedTarget('')
      showToast(
        `Updated "${expandedTitle}" target to ${currencySymbol}${newTargetValue.toFixed(2)}.`,
        'Target Expanded'
      )
      fetchGoals(user.id, user.email || '')
    }
  }

  const totalSaved = goals.reduce((acc, g) => acc + Number(g.current || 0), 0)
  const totalTarget = goals.reduce((acc, g) => acc + Number(g.target || 0), 0)
  const missedGoalCount = goals.filter((g) => getGoalState(g) === 'missed').length
  const overallPercentage =
    totalTarget > 0 ? Math.min(Math.round((totalSaved / totalTarget) * 100), 100) : 0

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        <div className="flex items-center justify-between gap-2">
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

          {missedGoalCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm">
              <span>{missedGoalCount}</span>
              <span>{missedGoalCount === 1 ? 'missed' : 'missed'}</span>
            </span>
          )}
        </div>

        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap">
              Savings Goals
            </h1>
            <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              {goals.length} active {goals.length === 1 ? 'goal' : 'goals'}
              {missedGoalCount > 0 ? ` · ${missedGoalCount} overdue` : ' · A little closer, every day.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsAddGoalOpen(true)}
            className="bg-[#ccf244] text-[#1a2e05] px-4 py-2.5 rounded-2xl text-xs font-bold shadow-md shadow-lime-900/10 transition-all duration-200 hover:scale-105 hover:shadow-lg cursor-pointer shrink-0 whitespace-nowrap"
          >
            + Add Goal
          </button>
        </div>

        {goals.length > 0 && (
          <div
            className={`rounded-3xl p-5 border shadow-sm space-y-3 ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-[#f7f4eb] border-[#ebe5d5] text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center gap-2">
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    isDark ? 'text-gray-400' : 'text-gray-500'
                  }`}
                >
                  Overall Progress
                </p>
                <h3
                  className={`text-sm font-bold mt-0.5 tabular-nums ${
                    isDark ? 'text-gray-100' : 'text-gray-800'
                  }`}
                >
                  {currencySymbol}{' '}
                  {totalSaved.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  <span
                    className={`text-xs font-normal ${
                      isDark ? 'text-gray-400' : 'text-gray-500'
                    }`}
                  >
                    {' '}
                    / {currencySymbol}{' '}
                    {totalTarget.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </h3>
              </div>
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-xl tabular-nums shrink-0 ${
                  isDark ? 'bg-[#28342f] text-[#ccf244]' : 'bg-[#eae3d2] text-[#1a2e05]'
                }`}
              >
                {overallPercentage}%
              </span>
            </div>

            <div
              className={`h-3 rounded-full overflow-hidden p-0.5 ${
                isDark ? 'bg-[#151c19]' : 'bg-[#eae3d2]'
              }`}
            >
              <div
                className={`h-full rounded-full transition-all duration-500 ${getProgressBarColor(
                  overallPercentage,
                  false
                )}`}
                style={{ width: `${overallPercentage}%` }}
              />
            </div>
          </div>
        )}

        <div className="space-y-4">
          {loading ? (
            <p
              className={`text-xs text-center py-8 ${
                isDark ? 'text-gray-500' : 'text-gray-400'
              }`}
            >
              Loading goals...
            </p>
          ) : goals.length === 0 ? (
            <div
              className={`rounded-3xl p-8 border text-center space-y-2 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              <p className="text-2xl">🌱</p>
              <p
                className={`text-sm font-semibold ${
                  isDark ? 'text-gray-200' : 'text-gray-700'
                }`}
              >
                No savings goals yet
              </p>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-400'}`}>
                Tap &quot;+ Add Goal&quot; above to set your first target.
              </p>
            </div>
          ) : (
            goals.map((goal) => {
              const rawPct = (Number(goal.current) / Number(goal.target)) * 100
              const percentage = Math.min(Math.round(rawPct), 100)
              const remaining = Math.max(Number(goal.target) - Number(goal.current), 0)
              const goalState = getGoalState(goal)
              const isMissed = goalState === 'missed'
              const isCompleted = goalState === 'completed'
              const barColorClass = getProgressBarColor(percentage, isMissed)

              return (
                <div
                  key={goal.id}
                  className={`rounded-3xl p-5 sm:p-6 border shadow-sm space-y-3.5 transition-all duration-200 hover:shadow-md relative ${
                    isMissed
                      ? isDark
                        ? 'bg-rose-950/35 border-rose-500/70 text-white'
                        : 'bg-rose-50/90 border-rose-400 text-gray-900'
                      : isDark
                        ? 'bg-[#1e2723] border-gray-800 text-white'
                        : 'bg-[#f7f4eb] border-[#ebe5d5] text-gray-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-2xl leading-none shrink-0">{goal.icon}</span>
                      <div className="min-w-0">
                        <h2
                          className={`text-lg sm:text-xl font-bold tracking-tight truncate ${
                            isDark ? 'text-gray-100' : 'text-gray-800'
                          }`}
                        >
                          {goal.title}
                        </h2>
                        <span
                          className={`inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            isMissed
                              ? 'bg-rose-600 text-white'
                              : isCompleted
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : isDark
                                  ? 'bg-[#28342f] text-gray-300'
                                  : 'bg-[#eae3d2] text-gray-700'
                          }`}
                        >
                          {formatDeadlineLabel(goal.deadline)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => requestDeleteGoal(goal)}
                      className="text-xs transition-colors cursor-pointer p-1 shrink-0 text-gray-400 hover:text-rose-500"
                      title="Delete goal"
                      aria-label={`Delete ${goal.title}`}
                    >
                      ✕
                    </button>
                  </div>

                  {isMissed && (
                    <div
                      className={`rounded-2xl p-3 border space-y-2 ${
                        isDark
                          ? 'bg-rose-950/60 border-rose-500/40 text-rose-100'
                          : 'bg-white/90 border-rose-200 text-rose-900'
                      }`}
                    >
                      <p className="text-[11px] font-semibold">
                        Time limit passed — extend this goal?
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={extendingGoalId === goal.id}
                          onClick={() => handleExtendGoal(goal, 7)}
                          className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                        >
                          +7d
                        </button>
                        <button
                          type="button"
                          disabled={extendingGoalId === goal.id}
                          onClick={() => handleExtendGoal(goal, 30)}
                          className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-700 text-white hover:bg-rose-800 cursor-pointer disabled:opacity-50"
                        >
                          +30d
                        </button>
                        <button
                          type="button"
                          disabled={extendingGoalId === goal.id}
                          onClick={() => handleRemoveTimeLimit(goal)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                            isDark
                              ? 'bg-[#28342f] text-gray-200 hover:bg-[#32423c]'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          No limit
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    className={`text-xs font-semibold tabular-nums ${
                      isDark ? 'text-gray-300' : 'text-gray-600'
                    }`}
                  >
                    {currencySymbol} {Number(goal.current).toLocaleString('en-US')} /{' '}
                    {currencySymbol} {Number(goal.target).toLocaleString('en-US')}
                  </div>

                  <div
                    className={`h-3 rounded-full overflow-hidden p-0.5 ${
                      isDark ? 'bg-[#151c19]' : 'bg-[#eae3d2]'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barColorClass}`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div
                    className={`text-xs font-medium flex justify-between items-center tabular-nums ${
                      isDark ? 'text-gray-400' : 'text-gray-500'
                    }`}
                  >
                    <span>
                      {percentage}% saved ·{' '}
                      {isCompleted
                        ? 'Target Achieved! 🎉'
                        : `${currencySymbol} ${remaining.toLocaleString('en-US')} to go`}
                    </span>
                  </div>

                  {isCompleted ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCompletedGoal(goal)
                        setIsExpandInputOpen(false)
                      }}
                      className="w-full py-3.5 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] transition-all duration-200 hover:scale-[1.02] cursor-pointer shadow-md"
                    >
                      🎉 Goal Completed! Tap Options
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGoalId(goal.id)
                        setAllocateAmount('')
                        setIsAllocateOpen(true)
                      }}
                      className={`w-full py-3.5 rounded-2xl text-xs font-semibold shadow-md transition-all duration-200 hover:scale-[1.02] cursor-pointer ${
                        isMissed
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : isDark
                            ? 'bg-[#225039] text-emerald-100 hover:bg-[#1a3f2d] shadow-emerald-950/20'
                            : 'bg-[#234232] text-white hover:bg-[#1a3327] shadow-emerald-950/10'
                      }`}
                    >
                      Allocate / Add Funds
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </main>

      {/* Floating In-App Toast Notification */}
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
                alt="Frog Expense Track logo"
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

      {/* Double-Confirmation Modal Before Deleting a Goal */}
      {goalPendingDelete && (
        <div className="fixed inset-0 z-60 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-4 text-center ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="space-y-1.5">
              <div className="text-3xl">⚠️</div>
              <h3 className="text-lg font-bold tracking-tight">Delete this goal?</h3>
              <p className={`text-xs leading-relaxed ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                Are you sure you want to permanently remove{' '}
                <span className="font-bold">
                  {goalPendingDelete.icon} {goalPendingDelete.title}
                </span>
                ? This action cannot be undone.
              </p>
              <div
                className={`mt-2 p-2.5 rounded-2xl text-xs font-semibold tabular-nums ${
                  isDark ? 'bg-[#151c19] text-gray-300' : 'bg-[#f6f6f3] text-[#3f5747]'
                }`}
              >
                Current Progress: {currencySymbol}{' '}
                {Number(goalPendingDelete.current).toLocaleString('en-US')} / {currencySymbol}{' '}
                {Number(goalPendingDelete.target).toLocaleString('en-US')}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeletingGoal}
                onClick={() => setGoalPendingDelete(null)}
                className={`py-3 rounded-2xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? 'bg-[#28342f] text-gray-200 hover:bg-[#32423c]'
                    : 'bg-[#f2f4f0] text-[#374151] hover:bg-[#e5e9e2]'
                }`}
              >
                Keep Goal
              </button>

              <button
                type="button"
                disabled={isDeletingGoal}
                onClick={confirmDeleteGoal}
                className="py-3 rounded-2xl text-xs font-bold bg-[#a62b46] text-white hover:bg-[#8e223a] transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDeletingGoal ? 'Deleting...' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Achieved Goal Celebration Modal */}
      {completedGoal && (
        <div className="fixed inset-0 z-50 bg-[#1f2924]/70 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div
            className={`w-full max-w-85 rounded-[28px] px-6 py-7 shadow-2xl border space-y-5 text-center transition-colors ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100/80 text-[#111827]'
            }`}
          >
            <div className="space-y-2.5">
              <div className="text-[46px] leading-none">🥳</div>
              <h3
                className={`text-[21px] font-bold tracking-tight ${
                  isDark ? 'text-white' : 'text-[#111827]'
                }`}
              >
                Congratulations!
              </h3>
              <p
                className={`text-xs leading-relaxed ${
                  isDark ? 'text-gray-300' : 'text-[#6b7280]'
                }`}
              >
                You reached your target for{' '}
                <span
                  className={`font-bold ${
                    isDark ? 'text-emerald-300' : 'text-[#1f2937]'
                  }`}
                >
                  {completedGoal.icon} {completedGoal.title}!
                </span>
              </p>
              <div
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold tabular-nums ${
                  isDark
                    ? 'bg-[#151c19] text-emerald-300'
                    : 'bg-[#f6f6f3] text-[#3f5747]'
                }`}
              >
                Saved: {currencySymbol} {Number(completedGoal.target).toLocaleString('en-US')}
              </div>
            </div>

            {!isExpandInputOpen ? (
              <div className="space-y-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={handleConvertToExpense}
                  disabled={isLoggingExpense}
                  className="w-full bg-[#3c633f] text-white py-3 rounded-xl text-xs font-semibold hover:bg-[#325435] transition-all cursor-pointer shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <span>🛍️</span>
                  <span>{isLoggingExpense ? 'Logging Expense...' : 'Spent it? Log as Expense'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsExpandInputOpen(true)}
                  className={`w-full py-3 rounded-xl text-xs font-semibold transition-all cursor-pointer border flex items-center justify-center gap-1.5 ${
                    isDark
                      ? 'bg-[#24322c] border-emerald-700/50 text-emerald-200 hover:bg-[#2b3c35]'
                      : 'bg-[#f2f9f2] border-[#d3e8d4] text-[#1f2937] hover:bg-[#e7f3e7]'
                  }`}
                >
                  <span>🚀</span>
                  <span>Expand Target &amp; Keep Saving</span>
                </button>

                <button
                  type="button"
                  onClick={() => requestDeleteGoal(completedGoal)}
                  className={`w-full py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    isDark
                      ? 'text-rose-400 hover:bg-rose-950/30'
                      : 'text-[#a62b46] hover:bg-rose-50/70'
                  }`}
                >
                  <span>🗑️</span>
                  <span>Remove Goal Without Expense</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCompletedGoal(null)}
                  className={`w-full pt-1 pb-0.5 text-xs font-medium cursor-pointer transition-colors ${
                    isDark
                      ? 'text-gray-400 hover:text-white'
                      : 'text-[#6b7280] hover:text-[#111827]'
                  }`}
                >
                  Keep active for now
                </button>
              </div>
            ) : (
              <form onSubmit={handleExpandTarget} className="space-y-3 pt-1 text-left">
                <div>
                  <label
                    className={`block text-xs font-medium mb-1 ${
                      isDark ? 'text-gray-400' : 'text-[#6b7280]'
                    }`}
                  >
                    New Higher Target ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min={Number(completedGoal.target) + 1}
                    step="0.01"
                    placeholder={`e.g. ${Number(completedGoal.target) + 1000}`}
                    value={expandedTarget}
                    onChange={(e) => setExpandedTarget(e.target.value)}
                    className={`w-full rounded-xl p-3 text-xs font-bold focus:outline-none border ${
                      isDark
                        ? 'bg-[#151c19] border-gray-700 text-white'
                        : 'bg-[#f6f6f3] border-[#e5e7eb] text-[#111827]'
                    }`}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsExpandInputOpen(false)}
                    className={`py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      isDark
                        ? 'bg-[#151c19] text-gray-300'
                        : 'bg-[#f6f6f3] text-[#4b5563] hover:bg-[#ecece7]'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="bg-[#3c633f] text-white py-2.5 rounded-xl text-xs font-semibold hover:bg-[#325435] transition-all cursor-pointer"
                  >
                    Confirm Target
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Mobile-Friendly New Savings Goal Modal with Optional Time Limit */}
      {isAddGoalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-3xl p-5 sm:p-6 shadow-2xl border space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">New Savings Goal</h3>
              <button
                type="button"
                onClick={() => setIsAddGoalOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddGoal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-2">
                  Select Goal Icon
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {GOAL_EMOJI_OPTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setNewIcon(emoji)}
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center text-lg transition-all cursor-pointer ${
                        newIcon === emoji
                          ? 'bg-[#ccf244] text-black scale-105 shadow-md font-bold border-2 border-[#bce431]'
                          : isDark
                            ? 'bg-[#151c19] hover:bg-[#28342f] text-white'
                            : 'bg-[#f8f9f5] hover:bg-gray-200 text-gray-900'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Goal Name</label>
                <input
                  type="text"
                  placeholder="e.g. New Laptop"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">
                  Target Amount ({currencySymbol})
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="5000"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                  }`}
                  required
                />
              </div>

              {/* Optional Time Limit Toggle + Compact Mobile Chips */}
              <div
                className={`rounded-2xl p-3 border space-y-2.5 ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-[#ebe5d5]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">Time limit (optional)</p>
                    <p className="text-[10px] text-gray-400">
                      Leave off for open-ended saving
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hasTimeLimit}
                    onClick={() => setHasTimeLimit((prev) => !prev)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                      hasTimeLimit ? 'bg-[#234232]' : isDark ? 'bg-gray-700' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        hasTimeLimit ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {hasTimeLimit && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-4 gap-1.5">
                      {DURATION_PRESETS.map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => setDurationMode(preset.key)}
                          className={`py-2 rounded-xl text-[11px] font-bold cursor-pointer transition-colors ${
                            durationMode === preset.key
                              ? 'bg-[#ccf244] text-[#1a2e05]'
                              : isDark
                                ? 'bg-[#1e2723] text-gray-300'
                                : 'bg-white text-gray-700 border border-gray-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setDurationMode('custom')}
                        className={`py-2 rounded-xl text-[11px] font-bold cursor-pointer transition-colors ${
                          durationMode === 'custom'
                            ? 'bg-[#ccf244] text-[#1a2e05]'
                            : isDark
                              ? 'bg-[#1e2723] text-gray-300'
                              : 'bg-white text-gray-700 border border-gray-200'
                        }`}
                      >
                        Custom
                      </button>
                    </div>

                    {durationMode === 'custom' && (
                      <input
                        type="date"
                        value={customDeadlineDate}
                        min={toDateInputValue(new Date().toISOString())}
                        onChange={(e) => setCustomDeadlineDate(e.target.value)}
                        className={`w-full rounded-xl p-2.5 text-xs border focus:outline-none ${
                          isDark
                            ? 'bg-[#1e2723] border-gray-700 text-white'
                            : 'bg-white border-gray-200 text-gray-900'
                        }`}
                        required
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  className={`w-full py-3.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    isDark
                      ? 'bg-[#225039] text-emerald-100 hover:bg-[#1a3f2d]'
                      : 'bg-[#234232] text-white hover:bg-[#1a3327]'
                  }`}
                >
                  Create Goal Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isAllocateOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">Allocate Funds</h3>
              <button
                type="button"
                onClick={() => setIsAllocateOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAllocateFunds} className="space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-gray-400 mb-1">
                  <span>Amount to Add ({currencySymbol})</span>
                  {activeAllocateGoal && (
                    <span className="text-[11px] tabular-nums">
                      Max: {currencySymbol} {remainingForSelectedGoal.toFixed(2)}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="500"
                  value={allocateAmount}
                  onChange={(e) => handleAllocateAmountChange(e.target.value)}
                  className={`w-full border border-transparent rounded-2xl p-3 text-sm font-bold focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                  }`}
                  required
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer"
                >
                  Confirm Deposit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}