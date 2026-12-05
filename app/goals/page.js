'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

const GOAL_EMOJI_OPTIONS = ['🎯', '🛟', '🌴', '🪙', '🌱', '🏠', '💻', '🚗', '🫙', '🔑', '✈️', '🎓']

function getAndroidNotifKey(userId) {
  return userId ? `android_native_notifications_${userId}` : null
}

function hasNativeNotificationPermission() {
  if (
    typeof window !== 'undefined' &&
    window.AndroidApp &&
    typeof window.AndroidApp.hasNotificationPermission === 'function'
  ) {
    try {
      return Boolean(window.AndroidApp.hasNotificationPermission())
    } catch (err) {
      console.error('Native Android permission check failed:', err)
    }
  }
  return true
}

function triggerGoalNativeNotification(title, message, userId = null) {
  if (typeof window === 'undefined') return false

  const key = getAndroidNotifKey(userId)
  const nativePref = key ? localStorage.getItem(key) : localStorage.getItem('android_native_notifications')
  if (nativePref !== 'true') return false
  if (!hasNativeNotificationPermission()) return false

  if (
    window.AndroidApp &&
    typeof window.AndroidApp.showNotification === 'function'
  ) {
    try {
      window.AndroidApp.showNotification(String(title), String(message))
      return true
    } catch (err) {
      console.error('Native Android goal notification failed:', err)
    }
  }
  return false
}

export default function GoalsPage() {
  const [user, setUser] = useState(null)
  const [goals, setGoals] = useState([])
  const [loading, setLoading] = useState(true)

  const [isAddGoalOpen, setIsAddGoalOpen] = useState(false)
  const [isAllocateOpen, setIsAllocateOpen] = useState(false)
  const [selectedGoalId, setSelectedGoalId] = useState(null)

  // Celebration Modal States
  const [completedGoal, setCompletedGoal] = useState(null)
  const [isExpandInputOpen, setIsExpandInputOpen] = useState(false)
  const [expandedTarget, setExpandedTarget] = useState('')
  const [isLoggingExpense, setIsLoggingExpense] = useState(false)

  const [newTitle, setNewTitle] = useState('')
  const [newTarget, setNewTarget] = useState('')
  const [newIcon, setNewIcon] = useState('🎯')
  const [allocateAmount, setAllocateAmount] = useState('')

  // In-App Toast Notification State
  const [toast, setToast] = useState(null)

  const showToast = (message, title = 'Success') => {
    setToast({ title, message })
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
    const scopedTheme = user?.id
      ? localStorage.getItem(`app_theme_${user.id}`) || localStorage.getItem('app_theme') || 'light'
      : localStorage.getItem('app_theme') || 'light'
    setTheme(scopedTheme)
  }, [user?.id])

  useEffect(() => {
    const handleStorageChange = () => {
      const scopedTheme = user?.id
        ? localStorage.getItem(`app_theme_${user.id}`) || localStorage.getItem('app_theme') || 'light'
        : localStorage.getItem('app_theme') || 'light'
      setTheme(scopedTheme)
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [user?.id])

  const isDark = theme === 'dark'
  const currencySymbol = 'RM'

  useEffect(() => {
    async function checkUser() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        setUser(null)
        window.location.href = '/auth'
      } else {
        setUser(session.user)
        fetchGoals(session.user.id)
      }
    }

    checkUser()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setUser(null)
        window.location.href = '/auth'
      } else {
        setUser(session.user)
        fetchGoals(session.user.id)
      }
    })

    return () => {
      authListener.subscription.unsubscribe()
    }
  }, [])

  async function fetchGoals(userId) {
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

      const finishedGoal = fetchedGoals.find((g) => Number(g.current) >= Number(g.target))
      if (finishedGoal && !completedGoal) {
        setCompletedGoal(finishedGoal)
      }
    }
    setLoading(false)
  }

  const getProgressBarColor = (percentage) => {
    if (percentage < 35) return 'bg-rose-500'
    if (percentage < 70) return 'bg-amber-400'
    return 'bg-[#ccf244]'
  }

  const handleAddGoal = async (e) => {
    e.preventDefault()
    if (!newTitle || !newTarget || !user) return

    const createdTitle = newTitle
    const createdTargetNum = parseFloat(newTarget)

    const { error } = await supabase.from('goals').insert([
      {
        user_id: user.id,
        title: createdTitle,
        icon: newIcon || '🎯',
        current: 0,
        target: createdTargetNum,
      },
    ])

    if (error) {
      alert('Error adding goal: ' + error.message)
      return
    }

    const goalCreatedTitle = 'Savings Goal Created'
    const goalCreatedBody = `Set up "${createdTitle}" (Target: ${currencySymbol}${createdTargetNum.toFixed(2)})`
    triggerGoalNativeNotification(goalCreatedTitle, goalCreatedBody, user.id)

    showToast(
      `Set up "${createdTitle}" (Target: ${currencySymbol}${createdTargetNum.toFixed(2)}).`,
      'Goal Created 🎯'
    )

    // Automatically send instant push confirmation for goal creation
    try {
      await fetch('/api/send-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.id,
          title: 'Savings Goal Created 🎯🐸',
          body: `Successfully set up your goal: "${createdTitle}" (Target: RM${createdTargetNum.toFixed(2)})`
        })
      })
    } catch (pushErr) {
      console.error('Failed to send goal creation push:', pushErr)
    }

    setNewTitle('')
    setNewTarget('')
    setNewIcon('🎯')
    setIsAddGoalOpen(false)
    fetchGoals(user.id)
  }

  const handleAllocateFunds = async (e) => {
    e.preventDefault()
    if (!allocateAmount || selectedGoalId === null || !user) return

    const targetGoal = goals.find((g) => g.id === selectedGoalId)
    if (!targetGoal) return

    const added = parseFloat(allocateAmount)
    const prevCurrent = Number(targetGoal.current)
    const updatedCurrent = prevCurrent + added
    const targetAmount = Number(targetGoal.target)

    const finalCurrent = Math.min(updatedCurrent, targetAmount)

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

      let pushTitle = `Savings Added to "${targetGoal.title}" 🪙🐸`
      let pushBody = `Allocated RM${added.toFixed(2)} · ${newPercentage}% of goal reached`

      let nativeTitle = `Savings Added to ${targetGoal.title}`
      let nativeBody = `Allocated ${currencySymbol}${added.toFixed(2)} · ${newPercentage}% of goal reached`

      let toastTitle = 'Savings Allocated 🪙'
      const toastBody = `Added ${currencySymbol}${added.toFixed(2)} to "${targetGoal.title}" (${newPercentage}%).`

      if (newPercentage >= 100 && prevPercentage < 100) {
        pushTitle = 'Goal Achieved! 🎉🎯'
        pushBody = `Incredible job! You reached 100% of your goal: "${targetGoal.title}"!`
        nativeTitle = 'Goal Achieved!'
        nativeBody = `You reached 100% of "${targetGoal.title}"!`
        toastTitle = 'Goal Achieved 🎉'
      } else if (newPercentage >= 50 && prevPercentage < 50) {
        pushTitle = 'Halfway Milestone Reached! 🌟'
        pushBody = `You just crossed 50% on your goal: "${targetGoal.title}"! Half way to go!`
        nativeTitle = 'Halfway Milestone Reached!'
        nativeBody = `You crossed 50% on "${targetGoal.title}"!`
        toastTitle = 'Halfway Milestone 🌟'
      }

      triggerGoalNativeNotification(nativeTitle, nativeBody, user.id)
      showToast(toastBody, toastTitle)

      // Trigger allocation & milestone push notification
      try {
        await fetch('/api/send-push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            userId: user.id,
            title: pushTitle,
            body: pushBody
          })
        })
      } catch (pushErr) {
        console.error('Failed to send allocation push:', pushErr)
      }

      setAllocateAmount('')
      setSelectedGoalId(null)
      setIsAllocateOpen(false)
      await fetchGoals(user.id)

      if (finalCurrent >= targetAmount) {
        setCompletedGoal({ ...targetGoal, current: finalCurrent })
      }
    }
  }

  const handleDeleteGoal = async (id, goalTitle = null) => {
    if (!user) return
    const existingGoal = goals.find((g) => g.id === id)
    const resolvedTitle = goalTitle || existingGoal?.title || 'Goal'

    const { error } = await supabase.from('goals').delete().eq('id', id).eq('user_id', user.id)
    if (error) {
      alert('Error deleting goal: ' + error.message)
    } else {
      setCompletedGoal(null)
      showToast(`Deleted "${resolvedTitle}" from your savings goals.`, 'Goal Deleted 🗑️')
      fetchGoals(user.id)
    }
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
      showToast(`Logged "${convertedTitle}" as a Savings Goals expense.`, 'Expense Logged 🛍️')
      fetchGoals(user.id)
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
        'Target Expanded 🚀'
      )
      fetchGoals(user.id)
    }
  }

  const totalSaved = goals.reduce((acc, g) => acc + Number(g.current || 0), 0)
  const totalTarget = goals.reduce((acc, g) => acc + Number(g.target || 0), 0)
  const overallPercentage = totalTarget > 0 ? Math.min(Math.round((totalSaved / totalTarget) * 100), 100) : 0

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">

        <div className="flex items-center justify-between">
          <Link
            href="/"
            className={`text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
              isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            ← Back to Balance
          </Link>
        </div>

        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap">
              Savings Goals
            </h1>
            <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              {goals.length} active {goals.length === 1 ? 'goal' : 'goals'} · A little closer, every day.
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
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-[#f7f4eb] border-[#ebe5d5] text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center gap-2">
              <div className="min-w-0">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  Overall Progress
                </p>
                <h3 className={`text-sm font-bold mt-0.5 tabular-nums ${isDark ? 'text-gray-100' : 'text-gray-800'}`}>
                  {currencySymbol} {totalSaved.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  <span className={`text-xs font-normal ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                    {' '}/ {currencySymbol} {totalTarget.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </h3>
              </div>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-xl tabular-nums shrink-0 ${
                isDark ? 'bg-[#28342f] text-[#ccf244]' : 'bg-[#eae3d2] text-[#1a2e05]'
              }`}>
                {overallPercentage}%
              </span>
            </div>

            <div className={`h-3 rounded-full overflow-hidden p-0.5 ${isDark ? 'bg-[#151c19]' : 'bg-[#eae3d2]'}`}>
              <div
                className={`h-full rounded-full transition-all duration-500 ${getProgressBarColor(overallPercentage)}`}
                style={{ width: `${overallPercentage}%` }}
              />
            </div>
          </div>
        )}

        <div className="space-y-4">
          {loading ? (
            <p className={`text-xs text-center py-8 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Loading goals...</p>
          ) : goals.length === 0 ? (
            <div
              className={`rounded-3xl p-8 border text-center space-y-2 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              <p className="text-2xl">🌱</p>
              <p className={`text-sm font-semibold ${isDark ? 'text-gray-200' : 'text-gray-700'}`}>No savings goals yet</p>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-400'}`}>Tap &quot;+ Add Goal&quot; above to set your first target.</p>
            </div>
          ) : (
            goals.map((goal) => {
              const rawPct = (Number(goal.current) / Number(goal.target)) * 100
              const percentage = Math.min(Math.round(rawPct), 100)
              const remaining = Math.max(Number(goal.target) - Number(goal.current), 0)
              const barColorClass = getProgressBarColor(percentage)
              const isCompleted = percentage >= 100

              return (
                <div
                  key={goal.id}
                  className={`rounded-3xl p-6 border shadow-sm space-y-4 transition-all duration-200 hover:shadow-md relative ${
                    isDark
                      ? 'bg-[#1e2723] border-gray-800 text-white'
                      : 'bg-[#f7f4eb] border-[#ebe5d5] text-gray-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-2xl leading-none shrink-0">{goal.icon}</span>
                      <h2 className={`text-xl font-bold tracking-tight truncate ${isDark ? 'text-gray-100' : 'text-gray-800'}`}>
                        {goal.title}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteGoal(goal.id, goal.title)}
                      className="text-xs text-gray-400 hover:text-rose-500 transition-colors cursor-pointer p-1 shrink-0"
                      title="Delete goal"
                      aria-label={`Delete ${goal.title}`}
                    >
                      ✕
                    </button>
                  </div>

                  <div className={`text-xs font-semibold tabular-nums ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                    {currencySymbol} {Number(goal.current).toLocaleString('en-US')} / {currencySymbol} {Number(goal.target).toLocaleString('en-US')}
                  </div>

                  <div className={`h-3 rounded-full overflow-hidden p-0.5 ${isDark ? 'bg-[#151c19]' : 'bg-[#eae3d2]'}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barColorClass}`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div className={`text-xs font-medium flex justify-between items-center tabular-nums ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                    <span>{percentage}% saved · {isCompleted ? 'Target Achieved! 🎉' : `${currencySymbol} ${remaining.toLocaleString('en-US')} to go`}</span>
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
                        setIsAllocateOpen(true)
                      }}
                      className={`w-full py-3.5 rounded-2xl text-xs font-semibold shadow-md transition-all duration-200 hover:scale-[1.02] cursor-pointer ${
                        isDark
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
              <div className="w-8 h-8 rounded-xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center font-bold text-sm shrink-0">
                ✨
              </div>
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

      {completedGoal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-5 text-center ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="space-y-2">
              <div className="text-5xl animate-bounce">🥳</div>
              <h3 className="text-xl font-bold tracking-tight">Congratulations!</h3>
              <p className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                You reached your target for <span className="font-bold text-[#ccf244]">{completedGoal.icon} {completedGoal.title}</span>!
              </p>
              <div className={`p-3 rounded-2xl text-xs font-bold tabular-nums ${isDark ? 'bg-[#151c19] text-emerald-400' : 'bg-[#f8f9f5] text-emerald-700'}`}>
                Saved: {currencySymbol} {Number(completedGoal.target).toLocaleString('en-US')}
              </div>
            </div>

            {!isExpandInputOpen ? (
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={handleConvertToExpense}
                  disabled={isLoggingExpense}
                  className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer shadow-md disabled:opacity-50"
                >
                  {isLoggingExpense ? 'Logging Expense...' : '🛍️ Spent it? Log as Expense'}
                </button>

                <button
                  type="button"
                  onClick={() => setIsExpandInputOpen(true)}
                  className={`w-full py-3.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    isDark ? 'bg-[#28342f] text-gray-200 hover:bg-[#32423c]' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                  }`}
                >
                  🚀 Expand Target & Keep Saving
                </button>

                <button
                  type="button"
                  onClick={() => handleDeleteGoal(completedGoal.id, completedGoal.title)}
                  className={`w-full py-2.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    isDark ? 'text-rose-300 hover:bg-rose-900/30' : 'text-rose-700 hover:bg-rose-50'
                  }`}
                >
                  🗑️ Remove Goal Without Expense
                </button>

                <button
                  type="button"
                  onClick={() => setCompletedGoal(null)}
                  className={`w-full py-2 text-xs font-medium cursor-pointer ${isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'}`}
                >
                  Keep active for now
                </button>
              </div>
            ) : (
              <form onSubmit={handleExpandTarget} className="space-y-3 pt-2 text-left">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">
                    New Higher Target ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min={Number(completedGoal.target) + 1}
                    step="0.01"
                    placeholder={`e.g. ${Number(completedGoal.target) + 1000}`}
                    value={expandedTarget}
                    onChange={(e) => setExpandedTarget(e.target.value)}
                    className={`w-full border border-transparent rounded-2xl p-3 text-xs font-bold focus:outline-none ${
                      isDark ? 'bg-[#1e2723] text-white' : 'bg-[#f8f9f5] text-gray-900'
                    }`}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsExpandInputOpen(false)}
                    className={`py-3 rounded-2xl text-xs font-semibold cursor-pointer ${
                      isDark ? 'bg-[#151c19] text-gray-300' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="bg-[#ccf244] text-[#1a2e05] py-3 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer"
                  >
                    Confirm Target
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {isAddGoalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">New Savings Goal</h3>
              <button
                type="button"
                onClick={() => setIsAddGoalOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddGoal} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-2">Select Goal Icon</label>
                <div className="grid grid-cols-6 gap-2">
                  {GOAL_EMOJI_OPTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setNewIcon(emoji)}
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center text-lg transition-all cursor-pointer ${
                        newIcon === emoji
                          ? 'bg-[#ccf244] text-black scale-110 shadow-md font-bold border-2 border-[#bce431]'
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
                <label className="block text-xs font-medium text-gray-400 mb-1">Target Amount ({currencySymbol})</label>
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

              <div className="pt-2">
                <button
                  type="submit"
                  className={`w-full py-3.5 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    isDark ? 'bg-[#225039] text-emerald-100 hover:bg-[#1a3f2d]' : 'bg-[#234232] text-white hover:bg-[#1a3327]'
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
                  isDark ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAllocateFunds} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Amount to Add ({currencySymbol})</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="500"
                  value={allocateAmount}
                  onChange={(e) => setAllocateAmount(e.target.value)}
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

