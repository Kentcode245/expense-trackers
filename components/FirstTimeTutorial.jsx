'use client'

import { useEffect, useRef, useState } from 'react'

const STORAGE_PREFIX = 'frog_tutorial_done_'
const STEP_KEY_PREFIX = 'frog_tutorial_step_'
const PENDING_STEP_KEY = 'frog_tutorial_pending_step'
const PHASE_KEY = 'frog_tutorial_phase'
const MAX_TUTORIAL_STEPS = 7

function readPendingStepFromUrlOrStorage() {
  if (typeof window === 'undefined') return 0
  const params = new URLSearchParams(window.location.search)
  const qTutorial = params.get('tutorial')
  const qStep = Number(params.get('step') || '0')
  const pendingStep = Number(localStorage.getItem(PENDING_STEP_KEY) || '0')

  if (qTutorial === '1' && qStep >= 1 && qStep <= MAX_TUTORIAL_STEPS) return qStep
  if (pendingStep >= 1 && pendingStep <= MAX_TUTORIAL_STEPS) return pendingStep
  return 0
}

export default function FirstTimeTutorial({
  userId,
  active,
  step,
  isDark = false,
  step2SubPhase = 'pin',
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

    const stepKey = `${effectiveStep}-${step2SubPhase}`
    if (lastScrolledStepKeyRef.current === stepKey) return
    lastScrolledStepKeyRef.current = stepKey

    const timer = setTimeout(() => {
      if (effectiveStep === 2 && step2SubPhase === 'preview') {
        const target =
          refs?.previewRouteBtnRef?.current || refs?.mapSectionRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 4) {
        const target =
          refs?.addressInputRef?.current || refs?.pinAddressBtnRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 5) {
        const target =
          refs?.useCurrentAddressBtnRef?.current || refs?.pinAddressBtnRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 6) {
        const target =
          refs?.pauseSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (effectiveStep === 7) {
        const target =
          refs?.unpinSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current || cardRef.current
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (cardRef.current) {
        cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)

    return () => clearTimeout(timer)
  }, [effectiveActive, effectiveStep, step2SubPhase, refs])

  const handleCardClick = () => {
    if (!effectiveActive) return

    if (typeof onInstructionClick === 'function') {
      onInstructionClick()
      return
    }

    const targetMap = {
      1: refs?.searchInputRef?.current,
      2:
        step2SubPhase === 'preview'
          ? refs?.previewRouteBtnRef?.current || refs?.mapSectionRef?.current
          : refs?.searchInputRef?.current,
      3: refs?.searchInputRef?.current,
      4: refs?.addressInputRef?.current || refs?.pinAddressBtnRef?.current,
      5: refs?.useCurrentAddressBtnRef?.current || refs?.pinAddressBtnRef?.current,
      6: refs?.pauseSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current,
      7: refs?.unpinSpotBtnRef?.current || refs?.pinnedSpotsSectionRef?.current,
    }

    const targetEl = targetMap[effectiveStep]
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if ((effectiveStep === 1 || effectiveStep === 4) && typeof targetEl.focus === 'function') {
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
          {completed ? 'Tutorial completed ✓' : 'Want a quick guide on pinning a location?'}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {!completed ? (
            <>
              <button
                type="button"
                onClick={handleReplay}
                className="px-2.5 py-1 rounded-xl font-bold bg-[#ccf244] text-[#1a2e05] cursor-pointer"
              >
                How to use?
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

  const stepConfig = {
    1: {
      badge: 'FroggyBank · Step 1 of 7 · Search Location',
      title: 'Search for "IOI Mall Puchong"',
      body: 'Only search IOI Mall Puchong for this tutorial. Tap the Search button inside this card to search it and proceed.',
      status: 'Target search: IOI Mall Puchong',
      actionLabel: 'Search IOI Mall Puchong',
    },
    2: {
      badge: 'FroggyBank · Step 2 of 7 · Pin & Preview Route',
      title:
        step2SubPhase === 'pin'
          ? '1. Click "Pin" on IOI Mall Puchong'
          : step2SubPhase === 'preview'
          ? '2. Click "Preview route"'
          : '3. Click "Confirm pin"',
      body:
        step2SubPhase === 'pin'
          ? 'Tap the green "Pin" button next to IOI Mall Puchong in the search results.'
          : step2SubPhase === 'preview'
          ? 'Tap "Preview route" to view the live map & route, then tap "Continue" here to proceed to "Click Confirm pin".'
          : 'Route loaded! Now tap "Confirm pin" to save IOI Mall Puchong to your pinned spots.',
      status: `Pin: ${step2SubPhase !== 'pin' ? 'Done ✓' : 'Pending'} · Route: ${
        step2SubPhase === 'confirm' ? 'Done ✓' : 'Pending'
      } · Confirm: ${step2SubPhase === 'confirm' ? 'Click Confirm pin' : 'Pending'}`,
      actionLabel: step2SubPhase === 'preview' ? 'Continue' : null,
    },
    3: {
      badge: 'FroggyBank · Step 3 of 7 · Google Maps & Address Pin',
      title: 'Search on Google Maps & Pin by Address',
      body: "Can't search location on the search bar? Search it on Google Maps and Paste the full address in here",
      status: 'Highlighted: Search on Google Maps & + Pin / Address',
      actionLabel: 'Continue',
    },
    4: {
      badge: 'FroggyBank · Step 4 of 7 · Paste Full Address',
      title: 'Open "+ Pin / Address" & Paste Address',
      body: 'Paste your full address right here',
      status: 'Highlighted: Address input field only',
      actionLabel: 'Continue',
    },
    5: {
      badge: 'FroggyBank · Step 5 of 7 · Use Current GPS Address',
      title: 'Save Current Location',
      body: 'You can also just save your current address right now as a pinned location',
      status: 'Highlighted: Use current address button',
      actionLabel: 'Continue',
    },
    6: {
      badge: 'FroggyBank · Step 13 of 19 · Pause Pinned Spot',
      title: 'Pause Your Pinned Location',
      body: 'Tap this instruction card to focus your pinned location below, then tap "Active · Tap to pause" to pause it.',
      status: 'Placed above pinned location · Tap card to scroll',
      actionLabel: null,
    },
    7: {
      badge: 'FroggyBank · Step 14 of 19 · Unpin Location',
      title: 'Unpin Location',
      body: 'Tap this instruction card to focus your pinned location below, then tap "Unpin" to remove it.',
      status: 'Placed above pinned location · Tap "Unpin" below',
      actionLabel: 'End tutorial',
    },
  }[effectiveStep]

  if (!stepConfig) return null

  const isPreviewRouteStep = effectiveStep === 2 && step2SubPhase === 'preview'
  const showTapBlocker = Boolean(
    blockBackgroundTaps && effectiveStep >= 1 && effectiveStep <= MAX_TUTORIAL_STEPS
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
            isPreviewRouteStep ? 'pointer-events-none' : 'cursor-pointer'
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
                if (effectiveStep === MAX_TUTORIAL_STEPS && typeof onActionClick !== 'function') {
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
