'use client'

import { useEffect, useRef, useState } from 'react'

const STORAGE_PREFIX = 'frog_tutorial_done_'
const STEP_KEY_PREFIX = 'frog_tutorial_step_'
const PENDING_STEP_KEY = 'frog_tutorial_pending_step'
const PHASE_KEY = 'frog_tutorial_phase'

function readPendingStepFromUrlOrStorage() {
  if (typeof window === 'undefined') return 0
  const params = new URLSearchParams(window.location.search)
  const qTutorial = params.get('tutorial')
  const qStep = Number(params.get('step') || '0')
  const pendingStep = Number(localStorage.getItem(PENDING_STEP_KEY) || '0')

  if (qTutorial === '1' && qStep >= 5 && qStep <= 19) return qStep
  if (pendingStep >= 5 && pendingStep <= 19) return pendingStep
  return 0
}

export default function FirstTimeTutorial({
  userId,
  active,
  step,
  isDark = false,
  progress,
  step8Phase = 'back_to_balance',
  step10SubPhase = 'pin',
  step15Phase = 'back_to_balance',
  historyExpanded = false,
  blockBackgroundTaps = false,
  refs,
  onInstructionClick,
  onActionClick,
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

  useEffect(() => {
    if (!effectiveActive) {
      lastScrolledStepKeyRef.current = ''
      return
    }

    const stepKey = `${effectiveStep}-${step8Phase}-${step10SubPhase}-${step15Phase}-${historyExpanded}`
    if (lastScrolledStepKeyRef.current === stepKey) return
    lastScrolledStepKeyRef.current = stepKey

    const timer = setTimeout(() => {
      if (effectiveStep === 4) {
        const footerEl = refs?.footerInstructionRef?.current
        if (footerEl) {
          footerEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      } else if (effectiveStep === 10 && step10SubPhase === 'preview') {
        const target =
          refs?.previewRouteBtnRef?.current || refs?.mapSectionRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 13 || effectiveStep === 14) {
        const target =
          effectiveStep === 13
            ? refs?.pauseSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current || cardRef.current
            : refs?.unpinSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 15) {
        refs?.backToBalanceBtnRef?.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 16) {
        const target =
          refs?.unpinSpotBtnRef?.current ||
          refs?.pinnedSpotsSectionRef?.current ||
          cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 17) {
        refs?.monthlySpendingBtnRef?.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 19) {
        refs?.viewHistoryBtnRef?.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (cardRef.current) {
        cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)

    return () => clearTimeout(timer)
  }, [
    effectiveActive,
    effectiveStep,
    step8Phase,
    step10SubPhase,
    step15Phase,
    historyExpanded,
    refs,
  ])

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
      8:
        step8Phase === 'back_to_balance'
          ? refs?.backToBalanceBtnRef?.current
          : refs?.nearbyBtnRef?.current,
      9: refs?.searchInputRef?.current,
      10:
        step10SubPhase === 'preview'
          ? refs?.previewRouteBtnRef?.current || refs?.mapSectionRef?.current
          : refs?.searchInputRef?.current,
      11: refs?.pinAddressBtnRef?.current,
      12: refs?.saveGpsBtnRef?.current,
      13: refs?.pauseSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current,
      14: refs?.unpinSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current,
      15: refs?.backToBalanceBtnRef?.current,
      16: refs?.unpinSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current || cardRef.current,
      17: refs?.monthlySpendingBtnRef?.current,
      18: refs?.spendingSummaryRef?.current || cardRef.current,
      19: refs?.viewHistoryBtnRef?.current || refs?.historyCardRef?.current,
    }

    const targetEl = targetMap[effectiveStep]
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if ((effectiveStep === 3 || effectiveStep === 9) && typeof targetEl.focus === 'function') {
        targetEl.focus()
      }
    }
  }

  const clearPersistedTutorialKeys = () => {
    if (typeof window === 'undefined') return
    localStorage.removeItem(PENDING_STEP_KEY)
    localStorage.removeItem(PHASE_KEY)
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
          {completed ? 'Tutorial completed ✓' : 'New to FroggyBank? Quick guided walkthrough'}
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

  if (effectiveStep === 4) return null

  const stepConfig = {
    1: {
      badge: 'FroggyBank · Step 1 of 19 · Log Entries',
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
      badge: 'FroggyBank · Step 2 of 19 · Transaction History',
      title: 'Open a Transaction to View Details',
      body: 'Tap this card to jump to Transaction History, then tap any transaction to open its details.',
      status: progress?.viewedDetail ? 'Detail opened ✓' : 'Waiting for transaction click...',
    },
    3: {
      badge: 'FroggyBank · Step 3 of 19 · Search Record',
      title: 'Search Your Expense Record',
      body: `Tap this card to focus the search bar ("${
        progress?.expenseName || 'expense'
      }"), then tap Search to view the record.`,
      status: progress?.searchedRecord ? 'Search completed ✓' : 'Waiting for Search click...',
    },
    5: {
      badge: 'FroggyBank · Step 5 of 19 · Set Goal',
      title: 'Click + Add Goal & Create a Goal',
      body: 'Tap + Add Goal to set a goal name and target amount, then create the goal card.',
      status: progress?.goalAdded ? 'Goal added ✓' : 'Waiting for + Add Goal & Create Goal Card...',
    },
    6: {
      badge: 'FroggyBank · Step 6 of 19 · Allocate Savings',
      title: 'Allocate Savings Within Goal Target',
      body: 'Tap Allocate / Add Funds and enter an amount up to the goal target (capped so it never exceeds the goal or triggers the target-reached modal).',
      status: progress?.savingsAllocated ? 'Allocation saved ✓' : 'Waiting for savings allocation...',
    },
    7: {
      badge: 'FroggyBank · Step 7 of 19 · Delete Goal',
      title: 'Delete the Tutorial Goal',
      body: 'Click ✕ on the goal card and confirm deletion to continue to Step 8.',
      status: progress?.goalDeleted ? 'Goal deleted ✓' : 'Waiting for goal deletion...',
    },
    8: {
      badge: 'FroggyBank · Step 8 of 19 · Open Nearby',
      title:
        step8Phase === 'back_to_balance'
          ? 'Return to Main Dashboard'
          : 'Tap Nearby to Open Map & Pins',
      body:
        step8Phase === 'back_to_balance'
          ? 'Click "Back to Balance" to return to the main dashboard.'
          : 'All other taps are locked—tap the highlighted "Nearby" button to explore location pinning.',
      status:
        step8Phase === 'back_to_balance'
          ? '1. Click "Back to Balance" → 2. Click "Nearby"'
          : 'Waiting for "Nearby" button tap...',
      actionLabel: step8Phase === 'back_to_balance' ? 'Back to Balance' : null,
    },
    9: {
      badge: 'FroggyBank · Step 9 of 19 · Search Location',
      title: 'Search for "IOI Mall Puchong"',
      body: 'Only search IOI Mall Puchong for this tutorial. Tap the Search button inside this card to search it and proceed.',
      status: 'Target search: IOI Mall Puchong',
      actionLabel: 'Search IOI Mall Puchong',
    },
    10: {
      badge: 'FroggyBank · Step 10 of 19 · Pin & Preview Route',
      title:
        step10SubPhase === 'pin'
          ? '1. Click "Pin" on IOI Mall Puchong'
          : step10SubPhase === 'preview'
          ? '2. Click "Preview route"'
          : '3. Click "Confirm pin"',
      body:
        step10SubPhase === 'pin'
          ? 'Tap the yellow "Pin" button next to IOI Mall Puchong in the search results.'
          : step10SubPhase === 'preview'
          ? 'Tap "Preview route" to view the live map & route, then tap "Continue" here to proceed to "Click Confirm pin".'
          : 'Route loaded! Now tap "Confirm pin" to save IOI Mall Puchong to your pinned spots.',
      status: `Pin: ${step10SubPhase !== 'pin' ? 'Done ✓' : 'Pending'} · Route: ${
        step10SubPhase === 'confirm' ? 'Done ✓' : 'Pending'
      } · Confirm: ${step10SubPhase === 'confirm' ? 'Click Confirm pin' : 'Pending'}`,
      actionLabel: step10SubPhase === 'preview' ? 'Continue' : null,
    },
    11: {
      badge: 'FroggyBank · Step 11 of 19 · Custom Address Pin',
      title: 'Pin via Google Maps Address',
      body: "Can't find location? Search it on Google Maps and Paste full address inside to confirm location",
      status: 'Highlighted: + Pin / Address button',
      actionLabel: 'Continue',
    },
    12: {
      badge: 'FroggyBank · Step 12 of 19 · Save Current GPS',
      title: 'Save Current GPS Location',
      body: 'You could also save current location as a pinned location to be reminded',
      status: 'Highlighted: Save current GPS button',
      actionLabel: 'Continue',
    },
    13: {
      badge: 'FroggyBank · Step 13 of 19 · Pause Pinned Spot',
      title: 'Pause Your Pinned Location',
      body: 'Tap this instruction card to focus your pinned location below, then tap "Active · Tap to pause" to pause it.',
      status: 'Placed above pinned location · Tap card to scroll',
    },
    14: {
      badge: 'FroggyBank · Step 14 of 19 · Unpin Location',
      title: 'Unpin Location',
      body: 'Tap this instruction card to focus your pinned location below, then tap "Unpin" to remove it.',
      status: 'Placed above pinned location · Tap "Unpin" below',
    },
    15: {
      badge: 'FroggyBank · Step 15 of 19 · Back to Balance',
      title: 'Click "← Back to Balance" at Top Left',
      body: 'Tap the highlighted "← Back to Balance" button in the top-left corner to return to the main dashboard.',
      status: 'Top-left "← Back to Balance" is highlighted',
    },
    16: {
      badge: 'FroggyBank · Step 16 of 19 · Unpin Location',
      title: 'Unpin Location to Continue',
      body: 'Tap this instruction card to focus your pinned location below, then tap "Unpin" or tap "Continue" to proceed to Step 17.',
      status: 'Step 16 → 17 · Unpin a spot or tap Continue',
      actionLabel: 'Continue',
    },
    17: {
      badge: 'FroggyBank · Step 17 of 19 · Monthly Spending',
      title: 'Click "Monthly spending" on Main Dashboard',
      body: 'Tap the highlighted "Monthly spending" button to proceed to Step 18 (View Current Monthly Spending).',
      status: 'Step 17 → 18 · Waiting for "Monthly spending"...',
      actionLabel: 'Continue',
    },
    18: {
      badge: 'FroggyBank · Step 18 of 19 · View Current Monthly Spending',
      title: 'View Current Monthly Spending',
      body: 'Review your current monthly spending breakdown below, then tap "Continue" to proceed to Step 19 (Previous Monthly Spending).',
      status: 'Step 18 → 19 · Ready for Previous Monthly Spending',
      actionLabel: 'Continue',
    },
    19: {
      badge: 'FroggyBank · Step 19 of 19 · Previous Monthly Spending',
      title: 'Previous Monthly Spending & End Tutorial',
      body: 'Tap "View history" to inspect previous months, then tap "End tutorial" to finish.',
      status: historyExpanded
        ? 'History expanded ✓ · Ready to end tutorial'
        : 'Step 19 of 19 · View previous months via "View history", then end tutorial',
      actionLabel: 'End tutorial',
    },
  }[effectiveStep]

  if (!stepConfig) return null

  const isPreviewRouteStep = effectiveStep === 10 && step10SubPhase === 'preview'
  const showTapBlocker = Boolean(
    blockBackgroundTaps && effectiveStep >= 8 && effectiveStep <= 19
  )

  return (
    <>
      {showTapBlocker && (
        <div
          onClick={(e) => {
            if (isPreviewRouteStep) return
            e.preventDefault()
            e.stopPropagation()
            handleCardClick()
          }}
          className={`fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] ${
            isPreviewRouteStep ? 'pointer-events-none' : 'cursor-not-allowed'
          }`}
          aria-hidden="true"
        />
      )}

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
        className={`relative z-50 rounded-3xl p-4 border shadow-xl space-y-2.5 cursor-pointer transition-all hover:border-[#ccf244] ring-2 ring-[#ccf244] ${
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

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <p className="text-[11px] font-bold text-emerald-600 dark:text-[#ccf244]">
            {stepConfig.status}
          </p>

          {stepConfig.actionLabel ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                if (effectiveStep === 19 && typeof onActionClick !== 'function') {
                  markCompleted(e)
                  return
                }
                onActionClick?.(effectiveStep)
              }}
              className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer shrink-0 shadow-xs"
            >
              {stepConfig.actionLabel}
            </button>
          ) : (
            <span className="text-[10px] font-semibold text-gray-400 shrink-0">
              Tap instruction card to scroll →
            </span>
          )}
        </div>
      </div>
    </>
  )
}

