'use client'
import { useEffect, useState } from 'react'

const DEFAULTS = { on: true, am: '09:00', pm: '18:00' }
const BLOCKED = [['12:30', '14:30'], ['19:00', '21:00']]
const keyFor = (uid, id) => `reminder_${uid}_${id}`

function readSetting(uid, id) {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(keyFor(uid, id)) || '{}') }
  } catch {
    return DEFAULTS
  }
}

const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function syncScheduleReminders(user, schedules, transactions) {
  if (!user?.email || !window.AndroidApp?.syncScheduleReminders) return
  const list = schedules
    .filter((s) => s.rows?.length && readSetting(user.id, s.id).on)
    .map((s) => {
      const { am, pm } = readSetting(user.id, s.id)
      const periods = s.rows.map((row) => {
        const [y, m, d] = row.dateKey.split('-').map(Number)
        const end = row.endKey || dayKey(new Date(y, m - 1, d + (s.horizon_days === 30 ? 6 : 0)))
        const allocations = row.allocations || []
        const planned = allocations.reduce((sum, a) => sum + Number(a.planned || 0), 0)
        const categories = new Set(allocations.map((a) => a.category))
        const spent =
          typeof row.manualActual === 'number'
            ? row.manualActual
            : transactions.reduce((sum, tx) => {
                const key = dayKey(new Date(tx.created_at))
                const match = categories.has(tx.category) && key >= row.dateKey && key <= end
                return match ? sum + Number(tx.amount || 0) : sum
              }, 0)
        return { start: row.dateKey, end, left: Number((planned - spent).toFixed(2)) }
      })
      return { id: String(s.id), title: s.title || 'Schedule reminder', am, pm, periods }
    })
  window.AndroidApp.syncScheduleReminders(user.email.trim().toLowerCase(), JSON.stringify(list))
}

export default function ScheduleReminderCard({ user, schedule, schedules, transactions, isDark, showToast }) {
  const [, setVersion] = useState(0)
  const [app, setApp] = useState({ android: false, enabled: false })

  useEffect(() => {
    const bridge = window.AndroidApp
    setApp({
      android: Boolean(bridge?.syncScheduleReminders),
      enabled: Boolean(bridge?.isAccountNotificationsEnabled?.(user?.email?.trim().toLowerCase())),
    })
  }, [user])

  useEffect(() => {
    syncScheduleReminders(user, schedules, transactions)
  }, [user, schedules, transactions])

  if (!user || !schedule || schedule.isDraft) return null
  const setting = readSetting(user.id, schedule.id)

  const save = (patch) => {
    localStorage.setItem(keyFor(user.id, schedule.id), JSON.stringify({ ...setting, ...patch }))
    setVersion((v) => v + 1)
    syncScheduleReminders(user, schedules, transactions)
  }

  const setTime = (field, value) => {
    if (!value) return
    if (BLOCKED.some(([from, to]) => value >= from && value <= to)) {
      showToast('Too close to your daily nudge, pick another time.', 'Reminder')
      return
    }
    save({ [field]: value })
  }

  return (
    <section
      className={`rounded-2xl border p-4 space-y-3 text-sm ${
        isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-200'
      }`}
    >
      <label className="flex items-center justify-between gap-3 font-bold">
        <span>🔔 Daily reminders</span>
        <input
          type="checkbox"
          className="w-5 h-5 accent-[#a8e64d]"
          disabled={!app.enabled}
          checked={app.enabled && setting.on}
          onChange={(e) => save({ on: e.target.checked })}
        />
      </label>
      {!app.android ? (
        <p className="text-xs">Reminders are available in the Android app.</p>
      ) : !app.enabled ? (
        <p className="text-xs">Turn on notifications in Dashboard settings to use reminders.</p>
      ) : (
        setting.on && (
          <>
            {[['am', 'Morning'], ['pm', 'Evening']].map(([field, label]) => (
              <label key={field} className="flex items-center justify-between gap-3">
                <span>{label}</span>
                <input
                  type="time"
                  className={`rounded-xl border px-2 py-1 bg-transparent ${isDark ? 'scheme-dark' : ''}`}
                  value={setting[field]}
                  onChange={(e) => setTime(field, e.target.value)}
                />
              </label>
            ))}
            <p className="text-xs">Unavailable: 12:30–2:30 PM and 7:00–9:00 PM</p>
          </>
        )
      )}
    </section>
  )
}