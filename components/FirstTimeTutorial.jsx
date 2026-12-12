'use client'

import { useEffect, useRef, useState } from 'react'

const STORAGE_PREFIX = 'frog_tutorial_done_'

export default function FirstTimeTutorial({
  userId,
  active,
  step,
  isDark = false,
  progress,
  refs,
  onStart,
  onComplete,
  onReset,
}) {
  const cardRef = useRef(null)
  const [completed, setCompleted] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !userId) return
    setCompleted(localStorage.getItem(`${STORAGE_PREFIX}${userId}`) === 'true')
  }, [userId, active])

  useEffect(() => {
    if (!active) return

    const targetMap = {
      1: refs?.loginContainerRef?.current,
      2: refs?.historySectionRef?.current,
      3: refs?.searchInputRef?.current,
      4: refs?.historySectionRef?.current,
    }

    const targetEl = targetMap[step]
    if (targetEl) {
      requestAnimationFrame(() => {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
  }, [active, step, refs])

  const markCompleted = () => {
    if (typeof window !== 'undefined' && userId) {
      localStorage.setItem(`${STORAGE_PREFIX}${userId}`, 'true')
    }
    setCompleted(true)
    onComplete?.()
  }

  const handleReplay = () => {
    if (typeof window !== 'undefined' && userId) {
      localStorage.removeItem(`${STORAGE_PREFIX}${userId}`)
    }
    setCompleted(false)
    onReset?.()
  }

  if (!userId) return null

  if (!active) {
    return (
      <div
        className={`rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-xs ${
          isDark
            ? 'bg-[#1e2723] border-gray-800 text-gray-300'
            : 'bg-[#fcfdfa] border-[#eaebe5] text-[#1c2a23]'
        }`}
      >
        <span className="font-semibold">
          {completed ? 'Walkthrough completed ✓' : 'New here? Quick guided walkthrough'}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {!completed ? (
            <>
              <button
                type="button"
                onClick={() => onStart?.()}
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

  const stepConfig = {
    1: {
      badge: 'Step 1 of 4 · Log Entries',
      title: 'Log 1 Income & 1 Expense',
      body: 'Use the log container to record at least one income entry and one expense entry to continue.',
      status: `Income: ${progress.hasIncome ? 'Done ✓' : 'Pending'} · Expense: ${
        progress.hasExpense ? 'Done ✓' : 'Pending'
      }`,
    },
    2: {
      badge: 'Step 2 of 4 · Transaction History',
      title: 'Open a Transaction to View Details',
      body: 'Tap any transaction in Transaction History to open its details.',
      status: progress.viewedDetail ? 'Detail opened ✓' : 'Waiting for transaction click...',
    },
    3: {
      badge: 'Step 3 of 4 · Search Record',
      title: 'Search Your Expense Record',
      body: `Your expense "${progress.expenseName || 'expense'}" is filled in the search bar. Tap Search to view the record.`,
      status: progress.searchedRecord ? 'Search completed ✓' : 'Waiting for Search click...',
    },
    4: {
      badge: 'Step 4 of 4 · Inspect, Close & Delete All',
      title: 'Open, Close & Delete All Records',
      body: 'Click the record to inspect it, click Close, then delete all transaction records to finish this stage.',
      status: `Opened: ${progress.openedRecord ? '✓' : '○'} · Closed: ${
        progress.closedRecord ? '✓' : '○'
      } · All deleted: ${progress.deletedAll ? '✓' : '○'}`,
    },
  }[step]

  if (!stepConfig) return null

  return (
    <div
      ref={cardRef}
      className={`rounded-3xl p-4 border shadow-lg space-y-2.5 ${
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
      <p className="text-[11px] font-bold text-emerald-600 dark:text-[#ccf244]">
        {stepConfig.status}
      </p>
    </div>
  )
}
