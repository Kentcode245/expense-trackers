'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import FirstTimeTutorial from '@/components/FirstTimeTutorial'

const GOAL_EMOJI_OPTIONS = ['🎯', '🛟', '🌴', '🪙', '🌱', '🏠', '💻', '🚗', '🫙', '🔑', '✈️', '🎓']
const FROG_TOAST_LOGO = '/frog_logo_512.png'

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function getTutorialStepKey(userId) {
  return userId ? `frog_tutorial_step_${userId}` : null
}

function readInitialTutorialParams() {
  if (typeof window === 'undefined') {
    return { active: false, step: 5 }
  }
  const params = new URLSearchParams(window.location.search)
  const qTutorial = params.get('tutorial')
  const qStep = Number(params.get('step') || '0')
  const pendingStep = Number(localStorage.getItem('frog_tutorial_pending_step') || '0')

  if (qTutorial === '1' && [5, 6, 7, 8].includes(qStep)) {
    return { active: true, step: qStep }
  }
  if ([5, 6, 7, 8].includes(pendingStep)) {
    return { active: true, step: pendingStep }
  }
  return { active: false, step: 5 }
}

export default function GoalsPage() {
  const router = useRouter()
  const initialTutorial = readInitialTutorialParams()

  const [user, setUser] = useState(null)
  const [goals, setGoals] = useState([])
  const [loading, setLoading] = useState(true)

  const [isAddGoalOpen, setIsAddGoalOpen] = useState(false)
  const [isAllocateOpen, setIsAllocateOpen] = useState(false)
  const [selectedGoalId, setSelectedGoalId] = useState(null)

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
  const [allocateAmount, setAllocateAmount] = useState('')

  // Tutorial state (Steps 5–8 on /goals)
  const [tutorialActive, setTutorialActive] = useState(initialTutorial.active)
  const [tutorialStep, setTutorialStep] = useState(initialTutorial.step)
  const [tutorialGoalId, setTutorialGoalId] = useState(null)
  const [tutorialProgress, setTutorialProgress] = useState({
    goalAdded: false,
    savingsAllocated: false,
    goalDeleted: false,
  })

  const backToBalanceRef = useRef(null)
  const addGoalBtnRef = useRef(null)
  const allocateBtnRef = useRef(null)
  const deleteGoalBtnRef = useRef(null)
  const goalsListRef = useRef(null)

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

  // Sync tutorial step immediately on mount and once user?.id resolves
  useEffect(() => {
    if (typeof window === 'undefined') return

    const params = new URLSearchParams(window.location.search)
    const qTutorial = params.get('tutorial')
    const qStep = Number(params.get('step') || '0')
    const pendingStep = Number(localStorage.getItem('frog_tutorial_pending_step') || '0')

    if (!user?.id) {
      if (qTutorial === '1' && [5, 6, 7, 8].includes(qStep)) {
        setTutorialActive(true)
        setTutorialStep(qStep)
      } else if ([5, 6, 7, 8].includes(pendingStep)) {
        setTutorialActive(true)
        setTutorialStep(pendingStep)
      }
      return
    }

    const done = localStorage.getItem(`frog_tutorial_done_${user.id}`) === 'true'
    if (done) {
      setTutorialActive(false)
      localStorage.removeItem('frog_tutorial_pending_step')
      return
    }

    const savedStep = Number(localStorage.getItem(getTutorialStepKey(user.id)) || '0')
    const resolvedStep =
      qTutorial === '1' && [5, 6, 7, 8].includes(qStep)
        ? qStep
        : [5, 6, 7, 8].includes(pendingStep)
        ? pendingStep
        : [5, 6, 7, 8].includes(savedStep)
        ? savedStep
        : 0

    if (resolvedStep > 0) {
      setTutorialActive(true)
      setTutorialStep(resolvedStep)
      if (resolvedStep === 8) {
        localStorage.setItem('frog_tutorial_pending_step', '8')
      } else {
        localStorage.removeItem('frog_tutorial_pending_step')
      }
      localStorage.setItem(getTutorialStepKey(user.id), String(resolvedStep))
    }
  }, [user?.id])

  const setStepAndPersist = (nextStep) => {
    setTutorialStep(nextStep)
    if (typeof window !== 'undefined') {
      if (nextStep === 8) {
        localStorage.setItem('frog_tutorial_pending_step', '8')
      } else {
        localStorage.removeItem('frog_tutorial_pending_step')
      }
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), String(nextStep))
      }
    }
  }

  const handleCompleteTutorial = () => {
    setTutorialActive(false)
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      if (user?.id) {
        localStorage.setItem(`frog_tutorial_done_${user.id}`, 'true')
        localStorage.removeItem(getTutorialStepKey(user.id))
      }
    }
    showToast('Walkthrough stage completed!', 'FroggyBank Guide Finished')
  }

  const handleSkipTutorial = () => {
    setTutorialActive(false)
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      if (user?.id) {
        localStorage.setItem(`frog_tutorial_done_${user.id}`, 'true')
        localStorage.removeItem(getTutorialStepKey(user.id))
      }
    }
  }

  const handleRestartTutorial = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      if (user?.id) {
        localStorage.removeItem(`frog_tutorial_done_${user.id}`)
        localStorage.removeItem(getTutorialStepKey(user.id))
      }
    }
    router.push('/')
  }

  const handleInstructionCardClick = () => {
    if (!tutorialActive) return
    if (tutorialStep === 5) {
      setIsAddGoalOpen(true)
      addGoalBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 6) {
      const target = goals.find((g) => g.id === tutorialGoalId) || goals[0]
      if (target) {
        setSelectedGoalId(target.id)
        setIsAllocateOpen(true)
      }
      allocateBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 7) {
      deleteGoalBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 8) {
      backToBalanceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const handleBackToBalanceClick = (e) => {
    if (tutorialActive && tutorialStep === 8 && typeof window !== 'undefined') {
      e.preventDefault()
      localStorage.setItem('frog_tutorial_pending_step', '8')
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), '8')
      }
      router.push('/?tutorial=1&step=8')
    }
  }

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

      // During Step 6, prevent auto-opening the celebration modal so the user allocates within cap
      const allowCelebration = !(tutorialActive && tutorialStep === 6)
      const finishedGoal = fetchedGoals.find((g) => Number(g.current) >= Number(g.target))
      if (finishedGoal && !completedGoal && allowCelebration) {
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

    const createdTitle = newTitle.trim()
    const createdTargetNum = parseFloat(newTarget)

    const { data: insertedRows, error } = await supabase
      .from('goals')
      .insert([
        {
          user_id: user.id,
          title: createdTitle,
          icon: newIcon || '🎯',
          current: 0,
          target: createdTargetNum,
        },
      ])
      .select()

    if (error) {
      alert('Error adding goal: ' + error.message)
      return
    }

    const createdGoal = insertedRows?.[0] || null
    showToast(
      `Set up "${createdTitle}" (Target: ${currencySymbol}${createdTargetNum.toFixed(2)}).`,
      'Goal Created'
    )

    setNewTitle('')
    setNewTarget('')
    setNewIcon('🎯')
    setIsAddGoalOpen(false)
    await fetchGoals(user.id)

    if (tutorialActive && tutorialStep === 5) {
      if (createdGoal?.id) {
        setTutorialGoalId(createdGoal.id)
        setSelectedGoalId(createdGoal.id)
      }
      setTutorialProgress((prev) => ({ ...prev, goalAdded: true }))
      setStepAndPersist(6)
    }
  }

  const activeAllocateGoal = goals.find((g) => g.id === selectedGoalId) || null
  const remainingForSelectedGoal = activeAllocateGoal
    ? Math.max(Number(activeAllocateGoal.target) - Number(activeAllocateGoal.current || 0), 0)
    : 0
  // Step 6 caps total saved at (target - 1), e.g., 199/200
  const maxStep6Amount = activeAllocateGoal
    ? Math.max(
        Number(activeAllocateGoal.target) - 1 - Number(activeAllocateGoal.current || 0),
        0
      )
    : 0
  const effectiveMaxAllocate =
    tutorialActive && tutorialStep === 6 ? maxStep6Amount : remainingForSelectedGoal

  const handleAllocateAmountChange = (rawVal) => {
    if (rawVal === '') {
      setAllocateAmount('')
      return
    }
    const num = parseFloat(rawVal)
    if (Number.isNaN(num) || num < 0) return

    if (tutorialActive && tutorialStep === 6 && activeAllocateGoal) {
      if (num > maxStep6Amount) {
        const cappedDisplayTotal = Math.max(Number(activeAllocateGoal.target) - 1, 0)
        setAllocateAmount(String(maxStep6Amount))
        showToast(
          `Capped at ${currencySymbol}${maxStep6Amount.toFixed(2)} (${currencySymbol}${cappedDisplayTotal.toFixed(2)} / ${currencySymbol}${Number(activeAllocateGoal.target).toFixed(2)}) so it stays below the goal.`,
          'Allocation Capped'
        )
        return
      }
    }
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
    const step6CapTotal = Math.max(targetAmount - 1, 0)
    const step6RemainingCapacity = Math.max(step6CapTotal - prevCurrent, 0)

    const cappedAdded =
      tutorialActive && tutorialStep === 6
        ? Math.min(rawAdded, step6RemainingCapacity)
        : rawAdded

    if (tutorialActive && tutorialStep === 6 && cappedAdded <= 0) {
      showToast(
        `Already at Step 6 cap of ${currencySymbol}${step6CapTotal.toFixed(2)} / ${currencySymbol}${targetAmount.toFixed(2)}.`,
        'Step 6 Cap Reached'
      )
      return
    }

    const finalCurrent =
      tutorialActive && tutorialStep === 6
        ? Math.min(prevCurrent + cappedAdded, step6CapTotal)
        : Math.min(prevCurrent + cappedAdded, targetAmount)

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
      const toastBody = `Added ${currencySymbol}${cappedAdded.toFixed(2)} to "${targetGoal.title}" (${newPercentage}%).`

      if (!(tutorialActive && tutorialStep === 6)) {
        if (newPercentage >= 100 && prevPercentage < 100) {
          toastTitle = 'Goal Achieved'
        } else if (newPercentage >= 50 && prevPercentage < 50) {
          toastTitle = 'Halfway Milestone'
        }
      }

      showToast(toastBody, toastTitle)

      setAllocateAmount('')
      setSelectedGoalId(null)
      setIsAllocateOpen(false)
      await fetchGoals(user.id)

      if (tutorialActive && tutorialStep === 6) {
        setTutorialProgress((prev) => ({ ...prev, savingsAllocated: true }))
        setStepAndPersist(7)
      } else if (finalCurrent >= targetAmount) {
        setCompletedGoal({ ...targetGoal, current: finalCurrent })
      }
    }
  }

  // Step 1 of double-confirm: opens confirmation prompt with goal details
  const requestDeleteGoal = (goal) => {
    if (!goal) return
    if (tutorialActive && tutorialStep === 6) {
      showToast('Please complete Step 6 (Allocate Savings) before deleting.', 'Step 6 Required')
      return
    }
    setGoalPendingDelete(goal)
  }

  // Step 2 of double-confirm: executes deletion after explicit confirmation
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
      if (tutorialGoalId === targetId) {
        setTutorialGoalId(null)
      }
      setGoalPendingDelete(null)
      showToast(`Deleted "${resolvedTitle}" from your savings goals.`, 'Goal Deleted')
      await fetchGoals(user.id)

      if (tutorialActive && tutorialStep === 7) {
        setTutorialProgress((prev) => ({ ...prev, goalDeleted: true }))
        setStepAndPersist(8)
        showToast('Goal deleted! Tap "Back to Balance" to continue to Nearby.', 'Step 8 Unlocked')
      }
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
        'Target Expanded'
      )
      fetchGoals(user.id)
    }
  }

  const totalSaved = goals.reduce((acc, g) => acc + Number(g.current || 0), 0)
  const totalTarget = goals.reduce((acc, g) => acc + Number(g.target || 0), 0)
  const overallPercentage =
    totalTarget > 0 ? Math.min(Math.round((totalSaved / totalTarget) * 100), 100) : 0
  const isStep8LockActive = tutorialActive && tutorialStep === 8

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        <div className="flex items-center justify-between">
          <Link
            ref={backToBalanceRef}
            href="/"
            onClick={handleBackToBalanceClick}
            className={`text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer rounded-xl px-2.5 py-1.5 ${
              isStep8LockActive
                ? 'relative z-50 bg-[#ccf244] text-[#1a2e05] font-extrabold ring-2 ring-emerald-700 shadow-lg scale-105'
                : isDark
                ? 'text-gray-400 hover:text-white'
                : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            ← Back to Balance
          </Link>
        </div>

        <FirstTimeTutorial
          userId={user?.id}
          active={tutorialActive}
          step={tutorialStep}
          isDark={isDark}
          progress={tutorialProgress}
          blockBackgroundTaps={isStep8LockActive}
          refs={{
            backToBalanceRef,
            addGoalBtnRef,
            allocateBtnRef,
            deleteGoalBtnRef,
            goalsListRef,
          }}
          onInstructionClick={handleInstructionCardClick}
          onStart={handleRestartTutorial}
          onComplete={handleSkipTutorial}
          onReset={handleRestartTutorial}
        />

        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight whitespace-nowrap">
              Savings Goals
            </h1>
            <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              {goals.length} active {goals.length === 1 ? 'goal' : 'goals'} · A little closer, every
              day.
            </p>
          </div>

          <button
            ref={addGoalBtnRef}
            type="button"
            onClick={() => setIsAddGoalOpen(true)}
            className={`bg-[#ccf244] text-[#1a2e05] px-4 py-2.5 rounded-2xl text-xs font-bold shadow-md shadow-lime-900/10 transition-all duration-200 hover:scale-105 hover:shadow-lg cursor-pointer shrink-0 whitespace-nowrap ${
              tutorialActive && tutorialStep === 5 ? 'ring-2 ring-emerald-700' : ''
            } ${
              tutorialActive && tutorialStep !== 5 ? 'opacity-45 pointer-events-none' : ''
            }`}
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
                  overallPercentage
                )}`}
                style={{ width: `${overallPercentage}%` }}
              />
            </div>
          </div>
        )}

        <div ref={goalsListRef} className="space-y-4">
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
            goals.map((goal, idx) => {
              const rawPct = (Number(goal.current) / Number(goal.target)) * 100
              const percentage = Math.min(Math.round(rawPct), 100)
              const remaining = Math.max(Number(goal.target) - Number(goal.current), 0)
              const barColorClass = getProgressBarColor(percentage)
              const isCompleted = percentage >= 100
              const isTutorialTargetGoal = tutorialGoalId ? goal.id === tutorialGoalId : idx === 0

              return (
                <div
                  key={goal.id}
                  className={`rounded-3xl p-6 border shadow-sm space-y-4 transition-all duration-200 hover:shadow-md relative ${
                    tutorialActive && isTutorialTargetGoal ? 'ring-2 ring-[#ccf244]' : ''
                  } ${
                    isDark
                      ? 'bg-[#1e2723] border-gray-800 text-white'
                      : 'bg-[#f7f4eb] border-[#ebe5d5] text-gray-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-2xl leading-none shrink-0">{goal.icon}</span>
                      <h2
                        className={`text-xl font-bold tracking-tight truncate ${
                          isDark ? 'text-gray-100' : 'text-gray-800'
                        }`}
                      >
                        {goal.title}
                      </h2>
                    </div>

                    <button
                      ref={isTutorialTargetGoal ? deleteGoalBtnRef : null}
                      type="button"
                      onClick={() => requestDeleteGoal(goal)}
                      className={`text-xs transition-colors cursor-pointer p-1 shrink-0 ${
                        tutorialActive && tutorialStep === 7 && isTutorialTargetGoal
                          ? 'text-rose-500 font-bold scale-125'
                          : tutorialActive && tutorialStep !== 7
                          ? 'opacity-30 pointer-events-none text-gray-400'
                          : 'text-gray-400 hover:text-rose-500'
                      }`}
                      title="Delete goal"
                      aria-label={`Delete ${goal.title}`}
                    >
                      ✕
                    </button>
                  </div>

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
                      ref={isTutorialTargetGoal ? allocateBtnRef : null}
                      type="button"
                      onClick={() => {
                        setSelectedGoalId(goal.id)
                        setAllocateAmount('')
                        setIsAllocateOpen(true)
                      }}
                      className={`w-full py-3.5 rounded-2xl text-xs font-semibold shadow-md transition-all duration-200 hover:scale-[1.02] cursor-pointer ${
                        tutorialActive && tutorialStep !== 6
                          ? 'opacity-45 pointer-events-none'
                          : ''
                      } ${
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
            className={`w-full max-w-[340px] rounded-[28px] px-6 py-7 shadow-2xl border space-y-5 text-center transition-colors ${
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
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddGoal} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-2">
                  Select Goal Icon
                </label>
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

              <div className="pt-2">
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
                      Max: {currencySymbol} {effectiveMaxAllocate.toFixed(2)}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min="1"
                  max={
                    tutorialActive && tutorialStep === 6 && activeAllocateGoal
                      ? maxStep6Amount
                      : undefined
                  }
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

