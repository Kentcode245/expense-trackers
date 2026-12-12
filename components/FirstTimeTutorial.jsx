'use client'

import { useEffect, useState } from 'react'

const STEP_CONFIG = {
  1: {
    title: 'Step 1 · Add Expense',
    body: 'Tap "+ Add Expense" to log your first expense and see your balance update.',
    refKey: 'addExpenseBtnRef',
    actionLabel: null,
  },
  2: {
    title: 'Step 2 · Delete Transaction',
    body: 'Tap the delete (✕) button on a transaction to remove it from your list.',
    refKey: 'deleteTxBtnRef',
    actionLabel: null,
  },
  3: {
    title: 'Step 3 · Edit Transaction',
    body: 'Tap a transaction to edit its description, amount, or category.',
    refKey: 'editTxBtnRef',
    actionLabel: null,
  },
  4: {
    title: 'Step 4 · Savings Goals',
    body: 'Tap "Goals" to open your Savings Goals page.',
    refKey: 'goalsLinkRef',
    actionLabel: null,
  },
  5: {
    title: 'Step 5 · Create a Goal',
    body: 'Tap "+ Add Goal" to create a savings target.',
    refKey: 'addGoalBtnRef',
    actionLabel: null,
  },
  6: {
    title: 'Step 6 · Allocate Savings',
    body: 'Tap "Allocate / Add Funds" on your goal to add savings.',
    refKey: 'allocateBtnRef',
    actionLabel: null,
  },
  7: {
    title: 'Step 7 · Delete Goal',
    body: 'Tap ✕ on the goal card to delete it.',
    refKey: 'deleteGoalBtnRef',
    actionLabel: null,
  },
  8: {
    title: 'Step 8 · Back to Balance',
    body: 'Tap "← Back to Balance" to return to the dashboard, then head to Nearby.',
    refKey: 'backToBalanceRef',
    actionLabel: null,
  },
  9: {
    title: 'Step 9 · Search Mall or Store',
    body: 'Search for "IOI Mall Puchong" to find places to pin.',
    refKey: 'searchInputRef',
    actionLabel: 'Search',
  },
  10: {
    title: 'Step 10 · Pin & Preview Route',
    body: 'Tap Pin on the result, preview the route on the map, and confirm pin.',
    refKey: 'searchInputRef',
    actionLabel: null,
  },
  11: {
    title: 'Step 11 · Pin via Address',
    body: "Can't find location? Search it on Google Maps and Paste full address inside to confirm location",
    refKey: 'pinAddressBtnRef',
    actionLabel: 'Continue',
  },
  12: {
    title: 'Step 12 · Save Current GPS',
    body: 'You could also save current location as a pinned location to be reminded',
    refKey: 'saveGpsBtnRef',
    actionLabel: null,
  },
  13: {
    title: 'Step 13 · Pause Pinned Spot',
    body: 'Tap "Active · Tap to pause" on your pinned spot to pause reminders.',
    refKey: 'pauseSpotBtnRef',
    actionLabel: null,
  },
  14: {
    title: 'Step 14 · Unpin Spot',
    body: 'Tap "Unpin" on your pinned spot to remove it.',
    refKey: 'unpinSpotBtnRef',
    actionLabel: null,
  },
  15: {
    title: 'Step 15 · Monthly Spending',
    body: 'You can view your monthly spending for the current month',
    refKey: 'monthlySpendingBtnRef',
    actionLabel: null,
  },
  16: {
    title: 'Step 16 · View History',
    body: 'You can view your previous monthly spending by clicking this',
    refKey: 'viewHistoryBtnRef',
    actionLabel: 'Continue',
  },
}

export default function FirstTimeTutorial({
  active = false,
  step = 1,
  isDark = false,
  step10SubPhase = 'pin',
  blockBackgroundTaps = false,
  tutorialEndedVisible = false,
  onDismissEnded,
  refs = {},
  onInstructionClick,
  onActionClick,
  secondaryActionLabel,
  onSecondaryActionClick,
  onComplete,
}) {
  const [spotlightRect, setSpotlightRect] = useState(null)

  const config = STEP_CONFIG[step] || STEP_CONFIG[1]
  const targetEl = refs?.[config.refKey]?.current || null

  useEffect(() => {
    if (!active || !targetEl || typeof window === 'undefined') {
      setSpotlightRect(null)
      return
    }

    const updateRect = () => {
      const el = refs?.[config.refKey]?.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const pad = 6
      setSpotlightRect({
        top: Math.max(8, rect.top - pad),
        left: Math.max(8, rect.left - pad),
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      })
    }

    updateRect()
    window.addEventListener('resize', updateRect)
    window.addEventListener('scroll', updateRect, true)
    const interval = setInterval(updateRect, 250)

    return () => {
      window.removeEventListener('resize', updateRect)
      window.removeEventListener('scroll', updateRect, true)
      clearInterval(interval)
    }
  }, [active, step, config.refKey, refs, step10SubPhase, targetEl])

  if (tutorialEndedVisible && !active) {
    return (
      <div
        role="status"
        className={`relative z-50 rounded-3xl p-4 border shadow-lg flex items-center justify-between gap-3 ${
          isDark
            ? 'bg-[#1e2723] border-[#ccf244]/50 text-white'
            : 'bg-[#f7fae8] border-[#b7df2d] text-[#1a2e05]'
        }`}
      >
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-wider opacity-70">
            Walkthrough Complete
          </p>
          <p className="text-sm font-bold mt-0.5">tutorial ends</p>
        </div>

        <button
          type="button"
          onClick={onDismissEnded}
          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          Dismiss
        </button>
      </div>
    )
  }

  if (!active) return null

  const step10Body =
    step === 10
      ? step10SubPhase === 'preview'
        ? 'Tap "Preview route" to draw the route on the map.'
        : step10SubPhase === 'confirm'
        ? 'Tap "Confirm pin" to save the location.'
        : config.body
      : config.body

  return (
    <>
      {blockBackgroundTaps && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px]"
        />
      )}

      {blockBackgroundTaps && spotlightRect && (
        <div
          aria-hidden="true"
          style={{
            top: `${spotlightRect.top}px`,
            left: `${spotlightRect.left}px`,
            width: `${spotlightRect.width}px`,
            height: `${spotlightRect.height}px`,
          }}
          className="fixed z-45 rounded-2xl ring-4 ring-[#ccf244] pointer-events-none transition-all duration-150"
        />
      )}

      <div
        onClick={onInstructionClick}
        className={`relative z-50 rounded-3xl p-4 border shadow-xl space-y-3 transition-all ${
          onInstructionClick ? 'cursor-pointer' : ''
        } ${
          isDark
            ? 'bg-[#1e2723] border-[#ccf244]/60 text-white'
            : 'bg-[#fcfdfa] border-[#84cc16] text-[#1c2a23]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-lg bg-[#ccf244] text-[#1a2e05]">
              {config.title}
            </span>
            <p className="text-xs font-bold mt-2 leading-relaxed">{step10Body}</p>
          </div>

          {onComplete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onComplete()
              }}
              className="text-[11px] font-semibold text-gray-400 hover:underline cursor-pointer shrink-0"
            >
              Skip
            </button>
          )}
        </div>

        {(config.actionLabel || secondaryActionLabel) && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-wrap items-center justify-end gap-2 pt-1"
          >
            {secondaryActionLabel && onSecondaryActionClick && (
              <button
                type="button"
                onClick={onSecondaryActionClick}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer whitespace-nowrap ${
                  isDark
                    ? 'bg-[#151c19] border-gray-700 text-emerald-300'
                    : 'bg-gray-100 border-gray-200 text-gray-800'
                }`}
              >
                {secondaryActionLabel}
              </button>
            )}

            {config.actionLabel && onActionClick && (
              <button
                type="button"
                onClick={onActionClick}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] transition-colors cursor-pointer whitespace-nowrap"
              >
                {config.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
