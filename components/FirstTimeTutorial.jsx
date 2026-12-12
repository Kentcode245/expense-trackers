'use client'

import { useEffect, useRef, useState } from 'react'

const STORAGE_PREFIX = 'frog_tutorial_done_'
const STEP_KEY_PREFIX = 'frog_tutorial_step_'
const PENDING_STEP_KEY = 'frog_tutorial_pending_step'

function readPendingStepFromUrlOrStorage() {
  if (typeof window === 'undefined') return 0
  const params = new URLSearchParams(window.location.search)
  const qTutorial = params.get('tutorial')
  const qStep = Number(params.get('step') || '0')
  const pendingStep = Number(localStorage.getItem(PENDING_STEP_KEY) || '0')

  if (qTutorial === '1' && [5, 6, 7].includes(qStep)) return qStep
  if ([5, 6, 7].includes(pendingStep)) return pendingStep
  return 0
}

export default function FirstTimeTutorial({
  userId,
  active,
  step,
  isDark = false,
  progress,
  refs,
  onInstructionClick,
  onStart,
  onComplete,
  onReset,
}) {
  const cardRef = useRef(null)
  const lastScrolledStepKeyRef = useRef('')
  const [completed, setCompleted] = useState(false)
  const [fallbackStep, setFallbackStep] = useState(0)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!userId) {
      setFallbackStep(readPendingStepFromUrlOrStorage())
      return
    }
    setFallbackStep(0)
    setCompleted(localStorage.getItem(`${STORAGE_PREFIX}${userId}`) === 'true')
  }, [userId, active, step])

  const effectiveActive = Boolean(active || (!userId && fallbackStep > 0))
  const effectiveStep = active ? step : fallbackStep

  // Scroll to the new instruction ONLY when active or step changes (never while typing)
  useEffect(() => {
    if (!effectiveActive) {
      lastScrolledStepKeyRef.current = ''
      return
    }

    const stepKey = `${effectiveStep}`
    if (lastScrolledStepKeyRef.current === stepKey) return
    lastScrolledStepKeyRef.current = stepKey

    const timer = setTimeout(() => {
      if (effectiveStep === 4) {
        const footerEl = refs?.footerInstructionRef?.current
        if (footerEl) {
          footerEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      } else if (cardRef.current) {
        cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)

    return () => clearTimeout(timer)
  }, [effectiveActive, effectiveStep, refs])

  const handleCardClick = () => {
    if (!effectiveActive) return

    if (typeof onInstructionClick === 'function') {
      onInstructionClick()
      return
    }

    const targetMap = {
      1: refs?.loginContainerRef?.current,
      2: refs?.historySectionRef?.current,
      3: refs?.searchInputRef?.current,
      4: refs?.historySectionRef?.current,
      5: refs?.addGoalBtnRef?.current || refs?.goalsListRef?.current,
      6: refs?.allocateBtnRef?.current || refs?.goalsListRef?.current,
      7: refs?.deleteGoalBtnRef?.current || refs?.goalsListRef?.current,
    }

    const targetEl = targetMap[effectiveStep]
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (effectiveStep === 3 && typeof targetEl.focus === 'function') {
        targetEl.focus()
      }
    }
  }

  const clearPersistedTutorialKeys = () => {
    if (typeof window === 'undefined') return
    localStorage.removeItem(PENDING_STEP_KEY)
    if (userId) {
      localStorage.removeItem(`${STEP_KEY_PREFIX}${userId}`)
    }
  }

  const markCompleted = (e) => {
    e?.stopPropagation?.()
    lastScrolledStepKeyRef.current = ''
    setFallbackStep(0)
    clearPersistedTutorialKeys()
    if (typeof window !== 'undefined' && userId) {
      localStorage.setItem(`${STORAGE_PREFIX}${userId}`, 'true')
    }
    setCompleted(true)
    onComplete?.()
  }

  const handleReplay = (e) => {
    e?.stopPropagation?.()
    lastScrolledStepKeyRef.current = ''
    setFallbackStep(0)
    clearPersistedTutorialKeys()
    if (typeof window !== 'undefined' && userId) {
      localStorage.removeItem(`${STORAGE_PREFIX}${userId}`)
    }
    setCompleted(false)
    if (onStart) {
      onStart()
    } else {
      onReset?.()
    }
  }

  if (!userId && !effectiveActive) return null

  if (!effectiveActive) {
    return (
      <div
        className={`rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-xs ${
          isDark
            ? 'bg-[#1e2723] border-gray-800 text-gray-300'
            : 'bg-[#fcfdfa] border-[#eaebe5] text-[#1c2a23]'
        }`}
      >
        <span className="font-semibold">
          {completed
            ? 'FroggyBank walkthrough completed ✓'
            : 'New to FroggyBank? Quick guided walkthrough'}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {!completed ? (
            <>
              <button
                type="button"
                onClick={handleReplay}
                className="px-2.5 py-1 rounded-xl font-bold bg-[#ccf244] text-[#1a2e05] cursor-pointer"
              >
                Start guide
              </button>
              <button
                type="button"
                onClick={markCompleted}
                className="text-[11px] text-gray-400 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReplay}
              className="text-[11px] font-bold underline cursor-pointer"
            >
              Replay guide
            </button>
          )}
        </div>
      </div>
    )
  }

  // Step 4 instruction is rendered in the footer of app/page.js
  if (effectiveStep === 4) return null

  const stepConfig = {
    1: {
      badge: 'FroggyBank · Step 1 of 7 · Log Entries',
      title: !progress?.hasIncome
        ? 'Step 1a: Log 1 Income First'
        : 'Step 1b: Now Log 1 Expense',
      body: !progress?.hasIncome
        ? 'Tap this instruction card to jump to the log form and record 1 income entry first.'
        : 'Income recorded! Switched to Expense—tap this card or record 1 expense entry to continue.',
      status: `Income: ${progress?.hasIncome ? 'Done ✓' : 'Pending'} · Expense: ${
        progress?.hasExpense ? 'Done ✓' : 'Pending'
      }`,
    },
    2: {
      badge: 'FroggyBank · Step 2 of 7 · Transaction History',
      title: 'Open a Transaction to View Details',
      body: 'Tap this card to jump to Transaction History, then tap any transaction to open its details.',
      status: progress?.viewedDetail ? 'Detail opened ✓' : 'Waiting for transaction click...',
    },
    3: {
      badge: 'FroggyBank · Step 3 of 7 · Search Record',
      title: 'Search Your Expense Record',
      body: `Tap this card to focus the search bar ("${
        progress?.expenseName || 'expense'
      }"), then tap Search to view the record.`,
      status: progress?.searchedRecord ? 'Search completed ✓' : 'Waiting for Search click...',
    },
    5: {
      badge: 'FroggyBank · Step 5 of 7 · Set Goal',
      title: 'Click + Add Goal & Create a Goal',
      body: 'Tap + Add Goal to set a goal name and target amount, then create the goal card.',
      status: progress?.goalAdded ? 'Goal added ✓' : 'Waiting for + Add Goal & Create Goal Card...',
    },
    6: {
      badge: 'FroggyBank · Step 6 of 7 · Allocate Savings',
      title: 'Allocate Savings Within Goal Target',
      body: 'Tap Allocate / Add Funds and enter an amount up to the goal target (capped so it never exceeds the goal or triggers the target-reached modal).',
      status: progress?.savingsAllocated ? 'Allocation saved ✓' : 'Waiting for savings allocation...',
    },
    7: {
      badge: 'FroggyBank · Step 7 of 7 · Delete Goal',
      title: 'Delete the Tutorial Goal',
      body: 'Click ✕ on the goal card and confirm deletion to finish the FroggyBank walkthrough.',
      status: progress?.goalDeleted ? 'Goal deleted ✓' : 'Waiting for goal deletion...',
    },
  }[effectiveStep]

  if (!stepConfig) return null

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          handleCardClick()
        }
      }}
      className={`rounded-3xl p-4 border shadow-lg space-y-2.5 cursor-pointer transition-all hover:border-[#ccf244] ${
        isDark
          ? 'bg-[#1e2723] border-[#ccf244]/50 text-white'
          : 'bg-[#f7f8f4] border-[#1c2a23]/20 text-[#1c2a23]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#ccf244] text-[#1a2e05]">
          {stepConfig.badge}
        </span>
        <button
          type="button"
          onClick={markCompleted}
          className="text-[11px] font-semibold text-gray-400 hover:underline cursor-pointer"
        >
          Skip guide
        </button>
      </div>

      <h3 className="text-sm font-bold">{stepConfig.title}</h3>
      <p className={`text-xs leading-relaxed ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
        {stepConfig.body}
      </p>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-emerald-600 dark:text-[#ccf244]">
          {stepConfig.status}
        </p>
        <span className="text-[10px] font-semibold text-gray-400">Tap to jump to task →</span>
      </div>
    </div>
  )
}
