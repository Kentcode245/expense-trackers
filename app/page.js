'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import RibbitWidget from '@/components/RibbitWidget'

function isAndroidBridgeAvailable() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.AndroidApp) &&
    typeof window.AndroidApp.showNotification === 'function'
  )
}

function hasAccountReminderBridge() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.AndroidApp) &&
    typeof window.AndroidApp.setAccountNotificationsEnabled === 'function'
  )
}

function triggerNativeNotification(title, message) {
  if (!isAndroidBridgeAvailable()) return false
  try {
    window.AndroidApp.showNotification(String(title), String(message))
    return true
  } catch (err) {
    console.error('Native Android notification failed:', err)
    return false
  }
}

function requestNativeNotificationPermission() {
  if (
    typeof window !== 'undefined' &&
    window.AndroidApp &&
    typeof window.AndroidApp.requestNotificationPermission === 'function'
  ) {
    try {
      window.AndroidApp.requestNotificationPermission()
      return true
    } catch (err) {
      console.error('Native Android permission request failed:', err)
    }
  }
  return false
}

function getAndroidNotifKey(userId) {
  return userId ? `android_native_notifications_${userId}` : null
}

function getGpsPrefKey(userId) {
  return userId ? `gps_enabled_${userId}` : 'gps_enabled_default'
}

function readGpsPreference(userId) {
  if (typeof window === 'undefined') return true
  const raw = localStorage.getItem(getGpsPrefKey(userId))
  if (raw === null) return true
  return raw === 'true'
}

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function getRoleKey(userId) {
  return userId ? `user_role_status_${userId}` : 'user_role_status_default'
}

const ROLE_OPTIONS = ['Student', 'Employee', 'Freelancer', 'Business Owner', 'Other']
const SCHEDULE_CACHE_PREFIX = 'froggybank_ribbit_schedules_'
const DRAFT_STORAGE_KEY = 'froggybank_ribbit_schedule_draft'

function isGoalMissed(goal) {
  if (!goal) return false
  if (Number(goal.current || 0) >= Number(goal.target || 0)) return false
  if (!goal.deadline) return false
  const dueMs = new Date(goal.deadline).getTime()
  return !Number.isNaN(dueMs) && dueMs < Date.now()
}

function getDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

const FROG_TOAST_LOGO = '/frog_logo_512.png'

export default function Home() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const router = useRouter()

  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [isEditingName, setIsEditingName] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [roleStatus, setRoleStatus] = useState('Student')
  const [savingProfile, setSavingProfile] = useState(false)

  const searchInputRef = useRef(null)
  const [selectedTransaction, setSelectedTransaction] = useState(null)

  async function fetchProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (!error && data) {
      setProfile(data)
      if (data.role && ROLE_OPTIONS.includes(data.role)) {
        setRoleStatus(data.role)
        if (typeof window !== 'undefined') {
          localStorage.setItem(getRoleKey(userId), data.role)
        }
      }
    }
  }

  useEffect(() => {
    async function checkUser() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session) {
        setUser(null)
        setProfile(null)
        router.push('/auth')
      } else {
        setUser(session.user)
        fetchProfile(session.user.id)
      }
    }

    checkUser()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setUser(null)
        setProfile(null)
        router.push('/auth')
      } else {
        setUser(session.user)
        fetchProfile(session.user.id)
      }
    })

    return () => {
      authListener.subscription.unsubscribe()
    }
  }, [router])

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return
    const savedRole = localStorage.getItem(getRoleKey(user.id))
    if (savedRole && ROLE_OPTIONS.includes(savedRole)) {
      setRoleStatus(savedRole)
    }
  }, [user?.id])

  const handleSignOut = async () => {
    setIsSettingsOpen(false)
    setIsProfileOpen(false)
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    router.push('/auth')
  }

  const [transactions, setTransactions] = useState([])
  const [savedPlaces, setSavedPlaces] = useState([])
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false)
  const searchBoxRef = useRef(null)

  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [type, setType] = useState('expense')
  const [category, setCategory] = useState('Groceries')
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0])
  const [loading, setLoading] = useState(false)

  const [goals, setGoals] = useState([])
  const [schedules, setSchedules] = useState([])
  const [draftSchedule, setDraftSchedule] = useState(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [toast, setToast] = useState(null)

  const showToast = (message, title = 'Success', iconSrc = FROG_TOAST_LOGO) => {
    setToast({ title, message, iconSrc })
    setTimeout(() => {
      setToast(null)
    }, 3000)
  }

  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isGpsEnabled, setIsGpsEnabled] = useState(() => readGpsPreference(null))
  const [isGpsPromptOpen, setIsGpsPromptOpen] = useState(false)

  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('app_theme') || 'light'
    }
    return 'light'
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const key = getThemeKey(user?.id)
    const savedTheme = localStorage.getItem(key) || localStorage.getItem('app_theme') || 'light'
    setTheme(savedTheme)
    setIsGpsEnabled(readGpsPreference(user?.id))
  }, [user?.id])

  useEffect(() => {
    const handleStorageChange = () => {
      const key = getThemeKey(user?.id)
      setTheme(localStorage.getItem(key) || localStorage.getItem('app_theme') || 'light')
      setIsGpsEnabled(readGpsPreference(user?.id))
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [user?.id])

  const handleOpenTransactionDetail = (tx) => {
    setSelectedTransaction(tx)
  }

  const handleCloseTransactionDetail = () => {
    setSelectedTransaction(null)
  }

  const handleThemeChange = (newTheme) => {
    setTheme(newTheme)
    if (typeof window !== 'undefined') {
      localStorage.setItem(getThemeKey(user?.id), newTheme)
      localStorage.setItem('app_theme', newTheme)
    }
  }

  const setUserGpsEnabled = (nextEnabled) => {
    const boolVal = Boolean(nextEnabled)
    setIsGpsEnabled(boolVal)
    if (typeof window !== 'undefined') {
      localStorage.setItem(getGpsPrefKey(user?.id), String(boolVal))
      const bridge = window.AndroidApp
      if (bridge) {
        const alertTitle = 'FroggyBank'
        const alertMessage = boolVal
          ? 'Location access has been enabled.'
          : 'Location access has been disabled.'
        try {
          if (typeof bridge.setGpsEnabledWithAlert === 'function') {
            bridge.setGpsEnabledWithAlert(boolVal, alertTitle, alertMessage)
          } else if (typeof bridge.showNotification === 'function') {
            bridge.showNotification(alertTitle, alertMessage)
          }
        } catch (err) {
          console.error('Failed to send GPS status notification:', err)
        }
      }
      if (boolVal && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          () => {},
          () => {},
          { enableHighAccuracy: true, timeout: 10000 }
        )
      }
    }
  }

  const handleToggleGps = () => {
    const nextVal = !isGpsEnabled
    setUserGpsEnabled(nextVal)
    showToast(
      nextVal ? 'GPS location tracking turned on.' : 'GPS location tracking turned off.',
      nextVal ? 'GPS Enabled' : 'GPS Disabled'
    )
  }

  const handleNearbyClick = (e) => {
    if (!isGpsEnabled) {
      e.preventDefault()
      setIsGpsPromptOpen(true)
    }
  }

  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'User'

  const openProfileModal = () => {
    setNameInput(displayName)
    setIsEditingName(false)
    setIsProfileOpen(true)
  }

  const handleSaveDisplayName = async (e) => {
    e.preventDefault()
    const trimmed = nameInput.trim()
    if (!trimmed || !user?.id) return

    setSavingProfile(true)
    const { data, error } = await supabase
      .from('profiles')
      .upsert({ id: user.id, display_name: trimmed }, { onConflict: 'id' })
      .select()
      .single()

    if (error) {
      showToast(error.message || 'Could not update name.', 'Update Failed')
    } else {
      setProfile((prev) => ({ ...(prev || {}), ...(data || {}), display_name: trimmed }))
      setIsEditingName(false)
      showToast(`Display name updated to ${trimmed}.`, 'Profile Updated')
    }
    setSavingProfile(false)
  }

  const handleSelectRoleStatus = async (nextRole) => {
    setRoleStatus(nextRole)
    if (typeof window !== 'undefined' && user?.id) {
      localStorage.setItem(getRoleKey(user.id), nextRole)
    }

    if (!user?.id) return
    const { error } = await supabase
      .from('profiles')
      .upsert({ id: user.id, display_name: displayName, role: nextRole }, { onConflict: 'id' })

    if (error) {
      showToast(`Status set to ${nextRole}.`, 'Status Updated')
    } else {
      setProfile((prev) => ({ ...(prev || {}), role: nextRole }))
      showToast(`Status saved as ${nextRole}.`, 'Status Updated')
    }
  }

  const formattedMemberSince = user?.created_at
    ? `Joined ${new Date(user.created_at).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      })}`
    : 'Member'

  useEffect(() => {
    const cleanEmail = user?.email?.trim().toLowerCase()
    if (typeof window === 'undefined' || !window.AndroidApp || !cleanEmail) return

    const resolvedName = (profile?.display_name || cleanEmail.split('@')[0] || 'there').trim()

    try {
      if (typeof window.AndroidApp.setActiveAccountEmail === 'function') {
        window.AndroidApp.setActiveAccountEmail(cleanEmail)
      }
      if (typeof window.AndroidApp.setActiveAccountName === 'function') {
        window.AndroidApp.setActiveAccountName(cleanEmail, resolvedName)
      }
    } catch (err) {
      console.error('Failed to sync active account to Android:', err)
    }
  }, [user?.email, profile?.display_name])

  const [isPushEnabled, setIsPushEnabled] = useState(false)

  useEffect(() => {
    async function checkPushStatus() {
      if (!user?.id) {
        setIsPushEnabled(false)
        return
      }

      if (isAndroidBridgeAvailable()) {
        const key = getAndroidNotifKey(user.id)
        const savedAndroidPref = key ? localStorage.getItem(key) : null
        setIsPushEnabled(savedAndroidPref === 'true')
        return
      }

      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const registration = await navigator.serviceWorker.getRegistration()
          if (registration) {
            const subscription = await registration.pushManager.getSubscription()
            const { data } = await supabase
              .from('push_subscriptions')
              .select('id')
              .eq('user_id', user.id)
              .limit(1)
            setIsPushEnabled(
              Boolean(subscription) &&
                Boolean(data && data.length > 0) &&
                Notification.permission === 'granted'
            )
          } else {
            setIsPushEnabled(false)
          }
        } catch (err) {
          console.error('Error checking push status:', err)
          setIsPushEnabled(false)
        }
      }
    }

    if (isSettingsOpen) {
      checkPushStatus()
    }
  }, [isSettingsOpen, user?.id])

  useEffect(() => {
    if (typeof window === 'undefined' || !window.AndroidApp) return
    const bridge = window.AndroidApp
    try {
      if (!user?.id) {
        if (typeof bridge.setActiveAccountEmail === 'function') bridge.setActiveAccountEmail('')
        return
      }
      const email = user.email?.trim().toLowerCase()
      if (!email || typeof bridge.setAccountNotificationsEnabled !== 'function') return

      const saved = localStorage.getItem(getAndroidNotifKey(user.id))
      if (saved === 'true') bridge.setAccountNotificationsEnabled(email, true)
      else if (saved === 'false') bridge.setAccountNotificationsEnabled(email, false)
    } catch (err) {
      console.error('Failed to sync notification state to Android:', err)
    }
  }, [user?.id, user?.email])

  useEffect(() => {
    let watchId
    let lastTriggeredPlaceId = null

    async function startGeofenceWatcher() {
      if (!user?.id || !isGpsEnabled) return

      const { data: places } = await supabase
        .from('saved_places')
        .select('*')
        .eq('user_id', user.id)

      if (!places || places.length === 0) return

      if ('geolocation' in navigator) {
        watchId = navigator.geolocation.watchPosition(
          async (position) => {
            const currentLat = position.coords.latitude
            const currentLng = position.coords.longitude

            for (const place of places) {
              const distance = getDistanceInMeters(
                currentLat,
                currentLng,
                place.latitude,
                place.longitude
              )

              if (distance <= place.radius_meters && lastTriggeredPlaceId !== place.id) {
                lastTriggeredPlaceId = place.id

                const geofenceTitle = `FroggyBank Alert: ${place.place_name}`
                const geofenceBody = `You just entered ${place.place_name}! Tap to log your ${place.category} expense.`

                const key = getAndroidNotifKey(user.id)
                const nativePref =
                  key && typeof window !== 'undefined' ? localStorage.getItem(key) : null
                if (nativePref === 'true') {
                  triggerNativeNotification(geofenceTitle, geofenceBody)
                }

                try {
                  const {
                    data: { session: pushSession },
                  } = await supabase.auth.getSession()
                  await fetch('/api/send-push', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${pushSession?.access_token || ''}`,
                    },
                    body: JSON.stringify({
                      title: `${geofenceTitle} 🐸📍`,
                      body: geofenceBody,
                    }),
                  })
                } catch (pushErr) {
                  console.error('Geofence web push error:', pushErr)
                }
                break
              }
            }
          },
          (err) => console.error('WatchPosition error:', err),
          { enableHighAccuracy: true, maximumAge: 30000, timeout: 27000 }
        )
      }
    }

    startGeofenceWatcher()

    return () => {
      if (watchId) navigator.geolocation.clearWatch(watchId)
    }
  }, [user?.id, isGpsEnabled])

  const urlBase64ToUint8Array = (base64String) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/')
    const rawData = window.atob(base64)
    const outputArray = new Uint8Array(rawData.length)
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i)
    }
    return outputArray
  }

  const handleTogglePush = async () => {
    if (!user?.id) {
      showToast('Please sign in first to update notifications.', 'Sign In Required')
      return
    }

    if (isAndroidBridgeAvailable()) {
      const key = getAndroidNotifKey(user.id)
      const cleanEmail = user?.email?.trim().toLowerCase() || null

      if (isPushEnabled) {
        if (typeof window.AndroidApp.disableNotificationsWithAlert === 'function') {
          window.AndroidApp.disableNotificationsWithAlert(
            cleanEmail,
            'FroggyBank',
            'Notifications have been disabled.'
          )
        } else {
          triggerNativeNotification('FroggyBank', 'Notifications have been disabled.')
        }
        if (key) localStorage.setItem(key, 'false')
        setIsPushEnabled(false)
        showToast('Notifications have been disabled.', 'Notifications Disabled')
      } else {
        requestNativeNotificationPermission()
        try {
          if (cleanEmail && hasAccountReminderBridge()) {
            window.AndroidApp.setAccountNotificationsEnabled(cleanEmail, true)
          } else if (typeof window.AndroidApp.setNotificationsEnabled === 'function') {
            window.AndroidApp.setNotificationsEnabled(true)
          }
        } catch (err) {
          console.error('Failed to enable account notifications in Android:', err)
        }
        if (key) localStorage.setItem(key, 'true')
        setIsPushEnabled(true)
        triggerNativeNotification('FroggyBank', 'You will now receive notifications.')
        showToast('You will now receive notifications.', 'Notifications Active')
      }
      return
    }

    if (isPushEnabled) {
      try {
        const registration = await navigator.serviceWorker.ready
        const subscription = await registration.pushManager.getSubscription()
        if (subscription) {
          await subscription.unsubscribe()
        }

        await supabase.from('push_subscriptions').delete().eq('user_id', user.id)

        setIsPushEnabled(false)
        showToast('Notifications have been disabled.', 'Push Disabled')
      } catch (err) {
        console.error('Failed to unsubscribe: ', err)
        alert('Failed to disable: ' + err.message)
      }
    } else {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        alert('Push messaging is not supported by this browser.')
        return
      }

      try {
        const registration = await navigator.serviceWorker.register('/sw.js')
        const permissionResult = await Notification.requestPermission()
        if (permissionResult !== 'granted') {
          alert('Notification permission denied.')
          return
        }

        const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
        if (!vapidPublicKey) {
          alert('VAPID public key is missing in environment variables.')
          return
        }

        const convertedVapidKey = urlBase64ToUint8Array(vapidPublicKey)
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: convertedVapidKey,
        })

        const { error } = await supabase.from('push_subscriptions').insert({
          user_id: user.id,
          subscription,
        })

        if (error) {
          console.error('Error saving subscription:', error)
          alert('Error saving subscription: ' + error.message)
        } else {
          setIsPushEnabled(true)
          showToast('You will now receive notifications.', 'Push Enabled')
        }
      } catch (err) {
        console.error('Failed to subscribe the user: ', err)
        alert('Failed to subscribe: ' + err.message)
      }
    }
  }

  const [currency, setCurrency] = useState('MYR')
  const [isCurrencyDropdownOpen, setIsCurrencyDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsCurrencyDropdownOpen(false)
      }
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
        setIsSearchDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const blessings = [
    'Quiet habits build loud financial freedom.',
    'Count your blessings, not your expenses.',
    'Small steps lead to big financial freedom.',
    'May your days be light and your balance bright.',
    'Every thoughtful choice shapes a wealthier tomorrow.',
    'Peace of mind starts with clear awareness.',
    'Every penny saved is a step toward your goals.',
    'Appreciate what you hold, protect what you earn.',
  ]

  const [mounted, setMounted] = useState(false)
  const [blessing, setBlessing] = useState('A little clarity for your everyday.')

  useEffect(() => {
    setMounted(true)
    const randomIndex = Math.floor(Math.random() * blessings.length)
    setBlessing(blessings[randomIndex])
  }, [])

  const userInitials =
    displayName
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U'

  async function fetchAllTransactions(activeUserId = user?.id) {
    if (!activeUserId) {
      setTransactions([])
      return []
    }

    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', activeUserId)
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching transactions:', error)
      return []
    }

    const rows = data || []
    setTransactions(rows)
    return rows
  }

  async function fetchSavedPlaces(activeUserId = user?.id) {
    if (!activeUserId) {
      setSavedPlaces([])
      return
    }

    const { data, error } = await supabase
      .from('saved_places')
      .select('*')
      .eq('user_id', activeUserId)

    if (error) console.error('Error fetching saved places:', error)
    else setSavedPlaces(data || [])
  }

  async function fetchGoals(activeUserId = user?.id) {
    if (!activeUserId) {
      setGoals([])
      return
    }

    const { data, error } = await supabase
      .from('goals')
      .select('*')
      .eq('user_id', activeUserId)

    if (error) console.error('Error fetching goals:', error)
    else setGoals(data || [])
  }

  function syncDraftScheduleFromStorage() {
    if (typeof window === 'undefined') return
    try {
      const rawDraft =
        sessionStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem(DRAFT_STORAGE_KEY)
      if (!rawDraft) {
        setDraftSchedule(null)
        return
      }
      const parsedDraft = JSON.parse(rawDraft)
      if (Array.isArray(parsedDraft?.rows) && parsedDraft.rows.length > 0) {
        setDraftSchedule(parsedDraft)
      } else {
        setDraftSchedule(null)
      }
    } catch {
      setDraftSchedule(null)
    }
  }

  async function fetchSchedules(activeUserId = user?.id) {
    if (!activeUserId) {
      setSchedules([])
      setDraftSchedule(null)
      return
    }

    if (typeof window !== 'undefined') {
      syncDraftScheduleFromStorage()

      const cacheKey = `${SCHEDULE_CACHE_PREFIX}${activeUserId}`
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]')
        if (Array.isArray(cached) && cached.length > 0) {
          setSchedules(cached)
        }
      } catch {}
    }

    const { data, error } = await supabase
      .from('ribbit_schedules')
      .select('*')
      .eq('user_id', activeUserId)
      .order('updated_at', { ascending: false })

    if (!error && Array.isArray(data)) {
      setSchedules(data)
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(`${SCHEDULE_CACHE_PREFIX}${activeUserId}`, JSON.stringify(data))
        } catch {}
      }
    }
  }

  useEffect(() => {
    if (!user?.id) return
    fetchAllTransactions(user.id)
    fetchSavedPlaces(user.id)
    fetchGoals(user.id)
    fetchSchedules(user.id)
  }, [user?.id])

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return
    const handleRefreshDraft = () => {
      syncDraftScheduleFromStorage()
    }
    window.addEventListener('focus', handleRefreshDraft)
    document.addEventListener('visibilitychange', handleRefreshDraft)
    return () => {
      window.removeEventListener('focus', handleRefreshDraft)
      document.removeEventListener('visibilitychange', handleRefreshDraft)
    }
  }, [user?.id])

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      setIsSearchDropdownOpen(false)
      router.push(`/history?currency=${currency}`)
    }
  }

  const handleTypeChange = (newType) => {
    setType(newType)
    if (newType === 'income') {
      setCategory('Income')
    } else {
      setCategory('Groceries')
    }
  }

  async function handleAddTransaction(e) {
    e.preventDefault()
    if (!description || !amount || !user) return

    const trimmedDesc = description.trim()
    const entryCategory = type === 'income' ? 'Income' : category

    setLoading(true)
    const { error } = await supabase.from('transactions').insert([
      {
        user_id: user.id,
        description: trimmedDesc,
        amount: parseFloat(amount),
        type,
        category: entryCategory,
        created_at: date ? new Date(date).toISOString() : new Date().toISOString(),
      },
    ])

    if (error) {
      alert('Error adding transaction: ' + error.message)
    } else {
      const formattedAmt = `${currentSymbol}${parseFloat(amount).toFixed(2)}`
      const toastTitle =
        type === 'income'
          ? 'New Income Logged'
          : entryCategory === 'Savings Goals'
          ? 'Savings Allocated'
          : 'New Expense Logged'

      showToast(`${trimmedDesc} — ${formattedAmt}`, toastTitle)
      setDescription('')
      setAmount('')
      await fetchAllTransactions(user.id)
    }
    setLoading(false)
  }

  async function handleDelete(id) {
    if (!user?.id) return
    const { error } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)

    if (error) {
      alert('Error deleting transaction: ' + error.message)
    } else {
      if (selectedTransaction?.id === id) {
        setSelectedTransaction(null)
      }
      showToast('Transaction removed successfully.', 'Removed')
      await fetchAllTransactions(user.id)
    }
  }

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

  const currentRate = exchangeRates[currency] || 1.0
  const currentSymbol = currencySymbols[currency] || 'RM'

  const trimmedQuery = searchQuery.trim().toLowerCase()

  const combinedSearchOptions = trimmedQuery
    ? [
        ...transactions
          .filter(
            (t) =>
              (t.description || '').toLowerCase().includes(trimmedQuery) ||
              (t.category || '').toLowerCase().includes(trimmedQuery)
          )
          .slice(0, 5)
          .map((t) => ({
            key: `tx-${t.id}`,
            kind: 'transaction',
            title: t.description,
            meta: `${t.category || 'General'} · ${currentSymbol}${Math.abs(
              Number(t.amount) * currentRate
            ).toFixed(2)}`,
            tx: t,
          })),
        ...savedPlaces
          .filter(
            (p) =>
              (p.place_name || '').toLowerCase().includes(trimmedQuery) ||
              (p.category || '').toLowerCase().includes(trimmedQuery)
          )
          .slice(0, 5)
          .map((p) => ({
            key: `loc-${p.id}`,
            kind: 'location',
            title: p.place_name,
            meta: `Pinned spot · ${p.category || 'Saved'} · ${p.radius_meters || 60}m`,
            place: p,
          })),
      ]
    : []

  const totalIncome =
    transactions
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + Number(t.amount), 0) * currentRate

  const totalExpense =
    transactions
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Number(t.amount), 0) * currentRate

  const balance = totalIncome - totalExpense

  const rawTotalCurrentSaved = goals.reduce((acc, g) => acc + Number(g.current || 0), 0)
  const rawTotalTarget = goals.reduce((acc, g) => acc + Number(g.target || 0), 0)
  const missedGoalCount = goals.filter(isGoalMissed).length

  const totalCurrentSavedScaled = rawTotalCurrentSaved * currentRate
  const overallPercentage =
    rawTotalTarget > 0 ? Math.min(Math.round((rawTotalCurrentSaved / rawTotalTarget) * 100), 100) : 0
  const activeGoalTitles = goals.map((g) => g.title).join(' · ') || 'No active goals'

  const scheduleSummary = useMemo(() => {
    const activePlan = draftSchedule || schedules[0] || null
    const rows = Array.isArray(activePlan?.rows) ? activePlan.rows : []
    if (!activePlan || rows.length === 0) return null

    const isMonthly = activePlan.horizon_days === 30
    const draftCurrency = (activePlan.currency || 'MYR').toUpperCase()
    const draftRate = exchangeRates[draftCurrency] || 1
    const isDraftPlan = Boolean(draftSchedule && activePlan === draftSchedule)
    const scaleFactor = isDraftPlan ? currentRate / draftRate : currentRate

    const now = new Date()
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

    let plannedTotal = 0
    let actualTotal = 0
    let onTrackCount = 0
    let overCount = 0
    let todayRemaining = null

    const segments = rows.map((row, idx) => {
      const allocs = Array.isArray(row.allocations) ? row.allocations : []
      const rowPlannedBase =
        allocs.length > 0
          ? allocs.reduce((s, a) => s + Number(a.planned || 0), 0)
          : Number(row.planned || 0)
      const rowPlanned = rowPlannedBase * scaleFactor

      const rowActual =
        typeof row.manualActual === 'number'
          ? row.manualActual * scaleFactor
          : transactions
              .filter((tx) => {
                if (tx.type !== 'expense') return false
                const txDate = new Date(tx.created_at)
                if (Number.isNaN(txDate.getTime())) return false
                const cats = allocs.map((a) => a.category)
                if (cats.length > 0 && !cats.includes(tx.category)) return false
                if (isMonthly) {
                  const [y, m, d] = String(row.dateKey || '').split('-').map(Number)
                  if (!y || !m || !d) return false
                  const start = new Date(y, m - 1, d)
                  const end = new Date(y, m - 1, d + 7)
                  return txDate >= start && txDate < end
                }
                const txKey = `${txDate.getFullYear()}-${String(txDate.getMonth() + 1).padStart(
                  2,
                  '0'
                )}-${String(txDate.getDate()).padStart(2, '0')}`
                return txKey === row.dateKey
              })
              .reduce((s, tx) => s + Number(tx.amount || 0) * currentRate, 0)

      plannedTotal += rowPlanned
      actualTotal += rowActual

      const [y, m, d] = String(row.dateKey || '').split('-').map(Number)
      const startMs = y && m && d ? new Date(y, m - 1, d).getTime() : todayStart
      const endMs = startMs + (isMonthly ? 7 : 1) * 86400000

      const isCurrent = todayKey === row.dateKey || (todayStart >= startMs && todayStart < endMs)
      const isPast = todayStart >= endMs

      const isOver = rowActual > rowPlanned && rowPlanned > 0
      if (isOver) overCount += 1
      else if (isPast || isCurrent) onTrackCount += 1

      if (isCurrent) {
        todayRemaining = rowPlanned - rowActual
      }

      let color = '#cbd5e1'
      if (isCurrent) {
        color = isOver ? '#f43f5e' : '#eab308'
      } else if (isPast) {
        color = isOver ? '#f43f5e' : '#22c55e'
      }

      return {
        id: row.id || `seg-${idx}`,
        isCurrent,
        color,
      }
    })

    return {
      isDraftPlan,
      horizonDays: isMonthly ? 30 : 7,
      plannedTotal,
      actualTotal,
      onTrackCount,
      overCount,
      todayRemaining,
      segments,
      pillLabel:
        overCount > 0
          ? `! ${overCount} ${isMonthly ? 'Weeks' : 'Days'} Over`
          : `✓ ${onTrackCount}/${rows.length} ${isMonthly ? 'Weeks' : 'Days'} On Track`,
      isOverAlert: overCount > 0,
    }
  }, [draftSchedule, schedules, transactions, currentRate])

  const getProgressColorHex = (percentage) => {
    if (percentage < 35) return '#f43f5e'
    if (percentage < 70) return '#f59e0b'
    return '#ccf244'
  }

  const getCategoryIcon = (cat, itemType) => {
    if (itemType === 'income' || cat === 'Income') return '💼'
    switch (cat) {
      case 'Groceries':
        return '🧺'
      case 'Food & drink':
        return '☕'
      case 'Transport':
        return '🚆'
      case 'Utilities':
        return '⚡'
      case 'Housing':
        return '🏠'
      case 'Entertainment':
        return '🎟️'
      case 'Savings Goals':
        return '🎯'
      default:
        return '💸'
    }
  }

  const categoryColors = {
    Housing: '#6366f1',
    Utilities: '#f59e0b',
    Groceries: '#10b981',
    'Food & drink': '#f43f5e',
    Transport: '#0ea5e9',
    Entertainment: '#ec4899',
    'Savings Goals': '#ccf244',
    Other: '#a855f7',
  }

  const expensesList = transactions.filter((t) => t.type === 'expense')
  const categoryTotals = expensesList.reduce((acc, t) => {
    const cat = t.category || 'Other'
    acc[cat] = (acc[cat] || 0) + Number(t.amount) * currentRate
    return acc
  }, {})

  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([catName, amt]) => ({
      name: catName,
      amount: amt,
      percentage: totalExpense > 0 ? (amt / totalExpense) * 100 : 0,
      color: categoryColors[catName] || '#14b8a6',
    }))
    .sort((a, b) => b.amount - a.amount)

  let accumulatedPct = 0
  const gradientStops = categoryBreakdown.map((item) => {
    const start = accumulatedPct
    accumulatedPct += item.percentage
    return `${item.color} ${start}% ${accumulatedPct}%`
  })
  const conicGradientStyle =
    gradientStops.length > 0
      ? `conic-gradient(${gradientStops.join(', ')})`
      : 'conic-gradient(#e5e7eb 0% 100%)'

  const currencyOptions = [
    { code: 'MYR', country: 'Malaysia', flag: 'MY' },
    { code: 'USD', country: 'United States', flag: 'US' },
    { code: 'CNY', country: 'China', flag: 'CN' },
    { code: 'JPY', country: 'Japan', flag: 'JP' },
    { code: 'GBP', country: 'United Kingdom', flag: 'GB' },
    { code: 'THB', country: 'Thailand', flag: 'TH' },
  ]

  const activeCurrencyMeta = currencyOptions.find((c) => c.code === currency) || currencyOptions[0]
  const isDark = theme === 'dark'

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        {/* Header Section */}
        <header className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2 truncate">
              Hi, {mounted ? displayName : 'User'} 👋
            </h1>
            <p
              suppressHydrationWarning={true}
              className={`text-xs mt-1 leading-relaxed transition-opacity duration-300 ${
                isDark ? 'text-gray-400' : 'text-gray-500'
              }`}
            >
              {mounted ? blessing : 'A little clarity for your everyday.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-sm transition-all duration-200 hover:scale-105 cursor-pointer ${
                isDark
                  ? 'bg-[#1e2723] border-gray-700 text-gray-300 hover:bg-[#28342f]'
                  : 'bg-white border-gray-100 text-gray-600 hover:bg-gray-50'
              }`}
              title="FroggyBank Settings"
              aria-label="Open settings"
            >
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c-.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={openProfileModal}
              className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-xs shadow-sm cursor-pointer transition-all hover:scale-105 ${
                isDark
                  ? 'bg-[#28342f] text-gray-200 hover:bg-[#32423c]'
                  : 'bg-[#e8ece5] text-gray-700 hover:bg-[#dde3d9]'
              }`}
              title="Profile Review"
              aria-label="Open profile review"
            >
              {mounted ? userInitials : 'U'}
            </button>
          </div>
        </header>

        {/* Search Bar */}
        <div ref={searchBoxRef} className="relative">
          <div
            className={`relative flex items-center rounded-2xl border shadow-sm transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 focus-within:border-emerald-600'
                : 'bg-white border-gray-100 focus-within:border-emerald-500'
            }`}
          >
            <span className="pl-3.5 text-sm shrink-0">🔍</span>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search transactions or locations..."
              value={searchQuery}
              onFocus={() => {
                if (searchQuery.trim()) setIsSearchDropdownOpen(true)
              }}
              onChange={(e) => {
                const nextVal = e.target.value
                setSearchQuery(nextVal)
                setIsSearchDropdownOpen(Boolean(nextVal.trim()))
              }}
              onKeyDown={handleSearchKeyDown}
              className={`w-full min-w-0 px-3 py-3.5 text-xs bg-transparent focus:outline-none ${
                isDark ? 'text-white placeholder-gray-500' : 'text-gray-900 placeholder-gray-400'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setIsSearchDropdownOpen(false)
                }}
                className="px-2.5 py-2 text-xs text-gray-400 hover:text-gray-600 cursor-pointer shrink-0"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
            <div className={`h-5 w-px shrink-0 ${isDark ? 'bg-gray-700' : 'bg-gray-200'}`} />
            <Link
              href="/nearby"
              onClick={handleNearbyClick}
              className={`px-3.5 py-3.5 rounded-r-2xl text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${
                isDark
                  ? 'text-emerald-400 hover:bg-[#28342f]'
                  : 'text-emerald-800 hover:bg-gray-50'
              }`}
              title="Explore Nearby Places"
            >
              <span>📍</span>
              <span>Nearby</span>
            </Link>
          </div>

          {isSearchDropdownOpen && trimmedQuery && (
            <div
              className={`absolute top-full left-0 right-0 mt-2 rounded-2xl border shadow-xl py-1.5 z-40 max-h-72 overflow-y-auto ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
              }`}
            >
              {combinedSearchOptions.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-gray-400">
                  No matching history or location for &ldquo;{searchQuery.trim()}&rdquo;.
                </div>
              ) : (
                combinedSearchOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setIsSearchDropdownOpen(false)
                      if (opt.kind === 'transaction') {
                        setSearchQuery(opt.title)
                        handleOpenTransactionDetail(opt.tx)
                      } else {
                        const targetUrl = `/nearby?spot=${encodeURIComponent(
                          opt.place.place_name
                        )}&category=${encodeURIComponent(opt.place.category || 'Food & drink')}`
                        if (!isGpsEnabled) {
                          setIsGpsPromptOpen(true)
                        } else {
                          router.push(targetUrl)
                        }
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-[#28342f]' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            opt.kind === 'transaction'
                              ? isDark
                                ? 'bg-sky-950 text-sky-300'
                                : 'bg-sky-50 text-sky-700'
                              : isDark
                              ? 'bg-lime-950 text-[#ccf244]'
                              : 'bg-[#ccf244]/50 text-[#1a2e05]'
                          }`}
                        >
                          {opt.kind === 'transaction' ? 'History' : 'Location'}
                        </span>
                        <p className="text-xs font-semibold truncate">{opt.title}</p>
                      </div>
                      <p className="text-[10px] text-gray-400 mt-0.5 truncate">{opt.meta}</p>
                    </div>
                    <span className="text-[11px] text-gray-400 shrink-0">
                      {opt.kind === 'transaction' ? 'View' : 'Map →'}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Top Badges */}
        <div className="grid grid-cols-2 gap-3.5">
          <div className="relative min-w-0" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsCurrencyDropdownOpen(!isCurrencyDropdownOpen)}
              className={`w-full backdrop-blur-sm px-3.5 py-3 rounded-2xl border shadow-sm flex items-center justify-between gap-2 text-left transition-all cursor-pointer ${
                isDark
                  ? 'bg-[#1e2723]/90 border-gray-800 hover:bg-[#28342f]'
                  : 'bg-white/85 border-gray-100 hover:bg-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0 ${
                    isDark ? 'bg-[#2a3630] text-gray-300' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {activeCurrencyMeta.flag}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight truncate">
                    {activeCurrencyMeta.country}
                  </p>
                  <p className="text-[10px] mt-0.5 text-gray-400">{currency}</p>
                </div>
              </div>
              <span className="text-gray-400 text-xs shrink-0">
                {isCurrencyDropdownOpen ? '˄' : '˅'}
              </span>
            </button>

            {isCurrencyDropdownOpen && (
              <div
                className={`absolute top-full left-0 mt-2 w-full min-w-40 rounded-2xl border shadow-xl py-1 z-50 overflow-hidden max-h-56 overflow-y-auto ${
                  isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
                }`}
              >
                {currencyOptions.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setCurrency(item.code)
                      setIsCurrencyDropdownOpen(false)
                    }}
                    className={`w-full px-3 py-2.5 text-left text-xs flex items-center gap-2.5 transition-colors ${
                      currency === item.code
                        ? isDark
                          ? 'font-bold bg-[#28342f] text-emerald-400'
                          : 'font-bold bg-gray-50/80 text-emerald-800'
                        : isDark
                        ? 'text-gray-300 hover:bg-[#28342f]'
                        : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] shrink-0 ${
                        isDark ? 'bg-[#2e3b35]' : 'bg-gray-100'
                      }`}
                    >
                      {item.flag}
                    </span>
                    <div className="min-w-0">
                      <p className="leading-tight truncate">{item.country}</p>
                      <p className="text-[9px] text-gray-400">{item.code}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <Link
            href={`/spending?currency=${currency}`}
            className={`w-full min-w-0 backdrop-blur-sm px-3.5 py-3 rounded-2xl border shadow-sm flex items-center gap-2.5 text-left transition-all cursor-pointer group ${
              isDark
                ? 'bg-[#1e2723]/90 border-gray-800 hover:bg-[#28342f]'
                : 'bg-white/85 border-gray-100 hover:bg-white'
            }`}
          >
            <div
              className="w-7 h-7 rounded-full p-0.5 flex items-center justify-center shrink-0"
              style={{ background: conicGradientStyle }}
            >
              <div
                className={`w-full h-full rounded-full ${
                  isDark ? 'bg-[#1e2723]' : 'bg-white'
                }`}
              />
            </div>
            <div className="min-w-0 leading-tight">
              <p
                className={`text-xs font-semibold ${
                  isDark ? 'group-hover:text-emerald-400' : 'group-hover:text-emerald-800'
                }`}
              >
                Monthly
              </p>
              <p
                className={`text-xs font-semibold ${
                  isDark ? 'group-hover:text-emerald-400' : 'group-hover:text-emerald-800'
                }`}
              >
                spending
              </p>
            </div>
          </Link>
        </div>

        {/* Balance Card */}
        <div className="bg-[#ccf244] rounded-3xl p-5 shadow-md shadow-lime-900/10 text-[#1a2e05]">
          <div className="flex justify-between items-center text-xs font-medium text-[#465a12] mb-2">
            <span>Available balance</span>
            <Link
              href={`/history?currency=${currency}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1a2e05] text-[#ccf244] font-semibold whitespace-nowrap shadow-xs hover:bg-[#234232] transition-colors"
            >
              <span>History</span>
              <span>{'>'}</span>
            </Link>
          </div>

          <div className="flex items-baseline flex-wrap gap-2 mb-5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
              {currentSymbol}
              {balance.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </h2>
            <span className="text-xs font-semibold tracking-wider text-[#465a12]">{currency}</span>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-4 border-t border-[#b2db2a]">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-[#20402c] text-white flex items-center justify-center text-sm shrink-0">
                +
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[#465a12] font-medium">Income</p>
                <p className="text-[11px] sm:text-xs font-bold tabular-nums whitespace-nowrap">
                  {currentSymbol}
                  {totalIncome.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-rose-200/80 text-rose-800 flex items-center justify-center text-sm font-bold shrink-0">
                −
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[#465a12] font-medium">Expenses</p>
                <p className="text-[11px] sm:text-xs font-bold tabular-nums whitespace-nowrap">
                  {currentSymbol}
                  {totalExpense.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Savings Goals & Budget Schedule Banners */}
        <div className="scroll-mt-6 space-y-2.5">
          <Link href="/goals" className="block">
            <div
              className={`animate-pulse-subtle px-4 py-3.5 rounded-3xl border shadow-sm flex items-center justify-between gap-3 ${
                missedGoalCount > 0
                  ? isDark
                    ? 'bg-rose-950/35 border-rose-500/70 text-white hover:bg-rose-950/50'
                    : 'bg-rose-50/90 border-rose-400 text-[#1c2a23] hover:bg-rose-50'
                  : isDark
                  ? 'bg-[#1e2723] border-gray-800 text-white hover:bg-[#24302b]'
                  : 'bg-[#f7f4eb] border-[#ebe5d5] text-[#1c2a23] hover:bg-[#f2eee2]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center text-base shrink-0 ${
                    isDark ? 'bg-[#151c19] text-gray-200' : 'bg-white text-stone-700'
                  }`}
                >
                  🎯
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-bold tracking-tight">Savings Goals</p>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md tabular-nums ${
                        isDark ? 'text-[#ffffff] bg-[#ccf244]/20' : 'text-[#5d7310] bg-[#ccf244]/40'
                      }`}
                    >
                      {overallPercentage}% Saved
                    </span>
                  </div>
                  <p
                    className={`text-[11px] mt-0.5 truncate font-medium ${
                      isDark ? 'text-gray-300' : 'text-gray-500'
                    }`}
                  >
                    {missedGoalCount > 0
                      ? `${missedGoalCount} overdue · ${activeGoalTitles}`
                      : activeGoalTitles}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span className="relative inline-flex text-[11px] font-bold px-3 py-2 rounded-xl bg-[#ccf244] text-[#1a2e05] border border-[#b2db2a] shadow-2xs items-center gap-1 whitespace-nowrap">
                  <span>Goals</span>
                  <span>→</span>
                  {missedGoalCount > 0 && (
                    <span
                      className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white shadow-sm tabular-nums"
                      aria-label={`${missedGoalCount} missed goals`}
                    >
                      {missedGoalCount}
                    </span>
                  )}
                </span>

                <div className="hidden sm:flex items-center gap-2 border-l border-stone-300/40 pl-2.5">
                  <div
                    className="w-7 h-7 aspect-square shrink-0 rounded-full p-[2.5px] flex items-center justify-center"
                    style={{
                      background: `conic-gradient(${getProgressColorHex(
                        overallPercentage
                      )} ${overallPercentage}%, #e5e7eb 0%)`,
                    }}
                  >
                    <div
                      className={`w-full h-full aspect-square rounded-full ${
                        isDark ? 'bg-[#1e2723]' : 'bg-[#f7f4eb]'
                      }`}
                    />
                  </div>
                  <div className="text-[10px] leading-tight tabular-nums">
                    <p className={`font-bold ${isDark ? 'text-white' : 'text-gray-800'}`}>
                      {currentSymbol}
                      {totalCurrentSavedScaled.toLocaleString('en-US', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 0,
                      })}
                    </p>
                    <p className={isDark ? 'text-gray-400' : 'text-gray-500'}>saved</p>
                  </div>
                </div>
              </div>
            </div>
          </Link>

          <Link
            href={`/ribbit/schedule?currency=${encodeURIComponent(currency)}`}
            className="block group"
          >
            <div
              className={`px-3.5 py-3 rounded-3xl border shadow-sm flex items-center justify-between gap-2.5 transition-all ${
                scheduleSummary?.isOverAlert
                  ? isDark
                    ? 'bg-rose-950/35 border-rose-500/60 text-white hover:bg-rose-950/50'
                    : 'bg-rose-50/85 border-rose-300 text-[#1c2a23] hover:bg-rose-50'
                  : isDark
                  ? 'bg-[#1a2621] border-emerald-900/50 text-white hover:bg-[#21312a]'
                  : 'bg-[#eef6ea] border-[#d3e4cc] text-[#1c2a23] hover:bg-[#e4f0de]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div
                  className={`w-8 h-8 rounded-2xl flex items-center justify-center text-sm shrink-0 shadow-2xs ${
                    isDark ? 'bg-[#121a16] text-[#c4f24b]' : 'bg-white text-emerald-700'
                  }`}
                >
                  🗓️
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-bold tracking-tight whitespace-nowrap">
                      Budget Schedule
                    </p>
                    <span
                      className={`inline-block text-[9px] font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap ${
                        scheduleSummary?.isOverAlert
                          ? 'bg-rose-600 text-white'
                          : isDark
                          ? 'text-[#c4f24b] bg-[#c4f24b]/20'
                          : 'text-[#172814] bg-[#c4f24b]'
                      }`}
                    >
                      {scheduleSummary ? scheduleSummary.pillLabel : 'Planner'}
                    </span>
                    {scheduleSummary?.isDraftPlan && (
                      <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500 text-white whitespace-nowrap">
                        Draft
                      </span>
                    )}
                  </div>

                  {scheduleSummary ? (
                    <>
                      <p
                        className={`text-[10px] font-semibold tabular-nums truncate ${
                          isDark ? 'text-gray-200' : 'text-gray-700'
                        }`}
                      >
                        {currentSymbol}
                        {scheduleSummary.actualTotal.toFixed(0)} / {currentSymbol}
                        {scheduleSummary.plannedTotal.toFixed(0)} spent
                        {typeof scheduleSummary.todayRemaining === 'number'
                          ? scheduleSummary.todayRemaining < 0
                            ? ` · Today: ${currentSymbol}${Math.abs(
                                scheduleSummary.todayRemaining
                              ).toFixed(0)} over`
                            : ` · Today: ${currentSymbol}${scheduleSummary.todayRemaining.toFixed(
                                0
                              )} left`
                          : ''}
                      </p>
                      <div className="flex items-center gap-1">
                        {scheduleSummary.segments.map((seg) => (
                          <span
                            key={seg.id}
                            style={{ backgroundColor: seg.color }}
                            className={`h-2 flex-1 rounded-full ${
                              seg.isCurrent ? 'ring-2 ring-amber-400/90' : ''
                            }`}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <p
                      className={`text-[10px] whitespace-nowrap font-medium ${
                        isDark ? 'text-gray-300' : 'text-gray-600'
                      }`}
                    >
                      Daily &amp; weekly limits
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0">
                {typeof scheduleSummary?.todayRemaining === 'number' && (
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap ${
                      scheduleSummary.todayRemaining < 0
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-700 text-white'
                    }`}
                  >
                    {scheduleSummary.todayRemaining < 0
                      ? `${currentSymbol}${Math.abs(scheduleSummary.todayRemaining).toFixed(0)} over`
                      : `${currentSymbol}${scheduleSummary.todayRemaining.toFixed(0)} left`}
                  </span>
                )}
                <span
                  className={`inline-flex text-[11px] font-bold px-2.5 py-1.5 rounded-xl border shadow-2xs items-center gap-1 whitespace-nowrap transition-transform group-hover:translate-x-0.5 ${
                    isDark
                      ? 'bg-[#23352c] border-emerald-800/70 text-[#c4f24b]'
                      : 'bg-white border-[#c8dcb8] text-[#1a2e05]'
                  }`}
                >
                  <span>Schedule</span>
                  <span>→</span>
                </span>
              </div>
            </div>
          </Link>
        </div>

        {/* New Transaction Form */}
        <div className="space-y-3.5 pt-2 scroll-mt-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-medium tracking-tight">New transaction</h3>
            <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-600 text-[11px] font-medium flex items-center gap-1 shrink-0">
              <span>!</span> Reminder 😋
            </span>
          </div>

          <form
            onSubmit={handleAddTransaction}
            className={`rounded-3xl p-5 border shadow-sm space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div
              className={`grid grid-cols-2 p-1.5 rounded-2xl text-xs font-medium gap-1 ${
                isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
              }`}
            >
              <button
                type="button"
                onClick={() => handleTypeChange('expense')}
                className={`py-2.5 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'expense'
                    ? isDark
                      ? 'bg-[#3d2426] text-rose-200 shadow-sm font-semibold'
                      : 'bg-[#fcedeb] text-gray-900 shadow-sm font-semibold'
                    : 'text-gray-400 hover:text-gray-300'
                }`}
              >
                <span>↗</span> Expense {type === 'expense' && '✓'}
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('income')}
                className={`py-2.5 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'income'
                    ? isDark
                      ? 'bg-[#1a382b] text-emerald-300 shadow-sm font-semibold'
                      : 'bg-emerald-50 text-emerald-900 shadow-sm font-semibold'
                    : 'text-gray-400 hover:text-gray-300'
                }`}
              >
                <span>↙</span> Income {type === 'income' && '✓'}
              </button>
            </div>

            <div>
              <div className="flex justify-between items-center text-xs text-gray-400 mb-1.5 font-medium">
                <span>Amount</span>
                <span>{currency}</span>
              </div>
              <div
                className={`rounded-2xl px-4 py-3 flex items-center gap-2.5 border ${
                  isDark ? 'bg-[#151c19] border-transparent' : 'bg-[#f8f9f5] border-transparent'
                }`}
              >
                <span className="text-gray-400 font-medium text-lg shrink-0">{currentSymbol}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => {
                    const val = e.target.value
                    if (val === '' || parseFloat(val) >= 0) setAmount(val)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === '-' || e.key === 'e') e.preventDefault()
                  }}
                  className={`w-full min-w-0 bg-transparent text-2xl font-bold tabular-nums focus:outline-none ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="min-w-0">
                <label className="block text-xs text-gray-400 font-medium mb-1.5">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={type === 'income'}
                  className={`w-full min-w-0 border border-transparent rounded-2xl px-3.5 py-3 text-xs font-semibold focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f8f9f5] text-gray-700'
                  } ${type === 'income' ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {type === 'income' ? (
                    <option value="Income">Income</option>
                  ) : (
                    <>
                      <option value="Groceries">Groceries</option>
                      <option value="Food & drink">Food & drink</option>
                      <option value="Transport">Transport</option>
                      <option value="Utilities">Utilities</option>
                      <option value="Housing">Housing</option>
                      <option value="Entertainment">Entertainment</option>
                      <option value="Savings Goals">Savings Goals</option>
                    </>
                  )}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-xs text-gray-400 font-medium mb-1.5">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={`w-full min-w-0 border border-transparent rounded-2xl px-3.5 py-3 text-xs font-semibold tabular-nums focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-gray-200 scheme-dark' : 'bg-[#f8f9f5] text-gray-700'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-400 font-medium mb-1.5">Description</label>
              <input
                type="text"
                placeholder={type === 'income' ? 'eg. October salary' : 'eg. Weekly groceries'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`w-full min-w-0 border border-transparent rounded-2xl px-3.5 py-3 text-xs placeholder-gray-400 focus:outline-none ${
                  isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f8f9f5] text-gray-700'
                }`}
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`w-full py-3.5 rounded-2xl text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer ${
                isDark
                  ? 'bg-[#225039] text-emerald-100 hover:bg-[#1a3f2d]'
                  : 'bg-[#234232] text-white hover:bg-[#1a3327]'
              }`}
            >
              {loading ? 'Adding...' : `+ Add ${type}`}
            </button>
          </form>
        </div>

        {/* Footer */}
        <footer
          className={`mt-6 pt-3 border-t text-[10px] ${
            isDark ? 'border-gray-800/70 text-gray-500/80' : 'border-gray-200/80 text-gray-400'
          }`}
        >
          <div className="text-center">
            <a
              href="https://github.com/Kentcode245/expense-trackers/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-block py-1 underline decoration-dotted underline-offset-2 ${
                isDark ? 'hover:text-gray-300' : 'hover:text-gray-600'
              }`}
            >
              Open Source Licenses
            </a>
          </div>
        </footer>
      </main>

      {/* Profile Review Modal */}
      {isProfileOpen && (
        <div
          onClick={() => setIsProfileOpen(false)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-5 transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-base shrink-0 bg-[#ccf244] text-[#1a2e05]">
                  {mounted ? userInitials : 'U'}
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Profile Review
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5 truncate">
                    {mounted ? formattedMemberSince : 'Member'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer shrink-0 ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                aria-label="Close profile review"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                    Display Name
                  </label>
                  {!isEditingName && (
                    <button
                      type="button"
                      onClick={() => {
                        setNameInput(displayName)
                        setIsEditingName(true)
                      }}
                      className="text-[11px] font-semibold text-emerald-500 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>

                {isEditingName ? (
                  <form onSubmit={handleSaveDisplayName} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Enter display name"
                      className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl text-xs font-semibold border focus:outline-none ${
                        isDark
                          ? 'bg-[#151c19] border-emerald-700 text-white'
                          : 'bg-[#f8f9f5] border-emerald-400 text-gray-900'
                      }`}
                      autoFocus
                      required
                    />
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="px-3.5 py-2.5 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {savingProfile ? '...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingName(false)}
                      className={`px-2.5 py-2.5 rounded-2xl text-xs font-semibold cursor-pointer shrink-0 ${
                        isDark
                          ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div
                    className={`px-3.5 py-3 rounded-2xl border flex items-center justify-between ${
                      isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
                    }`}
                  >
                    <span className="text-xs font-semibold truncate">{displayName}</span>
                    <span className="text-[11px] text-gray-400 shrink-0">✎</span>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-2">
                  Status
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_OPTIONS.map((roleOpt) => {
                    const active = roleStatus === roleOpt
                    return (
                      <button
                        key={roleOpt}
                        type="button"
                        onClick={() => handleSelectRoleStatus(roleOpt)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#ccf244] text-[#1a2e05] shadow-2xs'
                            : isDark
                            ? 'bg-[#151c19] text-gray-300 hover:bg-[#28342f]'
                            : 'bg-[#f5f6f2] text-gray-600 hover:bg-gray-200/70'
                        }`}
                      >
                        {roleOpt}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div
                className={`rounded-2xl p-3.5 border space-y-2.5 ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
                }`}
              >
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Email Address
                  </p>
                  <p className="text-xs font-semibold mt-0.5 truncate">
                    {mounted ? user?.email || '—' : '—'}
                  </p>
                </div>

                <div className="pt-2 border-t border-gray-700/20">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Member Since
                  </p>
                  <p className="text-xs font-semibold mt-0.5">
                    {mounted
                      ? user?.created_at
                        ? new Date(user.created_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })
                        : '—'
                      : '—'}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-1 text-right">
              <button
                type="button"
                onClick={() => setIsProfileOpen(false)}
                className={`px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#225039] text-white hover:bg-[#1a3f2d]'
                    : 'bg-[#234232] text-white hover:bg-[#1a3327]'
                }`}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Details Modal */}
      {selectedTransaction && (
        <div
          onClick={handleCloseTransactionDetail}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-5 ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
                  }`}
                >
                  {getCategoryIcon(selectedTransaction.category, selectedTransaction.type)}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Transaction Details
                  </p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      selectedTransaction.type === 'income'
                        ? isDark
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isDark
                        ? 'text-rose-400'
                        : 'text-rose-600'
                    }`}
                  >
                    {selectedTransaction.type === 'income' ? '+' : '-'}
                    {currentSymbol}
                    {Math.abs(Number(selectedTransaction.amount) * currentRate).toFixed(2)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseTransactionDetail}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer shrink-0 ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                aria-label="Close transaction details"
              >
                ✕
              </button>
            </div>

            <div
              className={`rounded-2xl p-4 space-y-3 border ${
                isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
              }`}
            >
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                  Name
                </p>
                <p
                  className={`text-sm font-semibold mt-0.5 wrap-break-word ${
                    isDark ? 'text-gray-100' : 'text-gray-900'
                  }`}
                >
                  {selectedTransaction.description}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-gray-700/20">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Category
                  </p>
                  <p
                    className={`text-xs font-semibold mt-0.5 ${
                      isDark ? 'text-gray-200' : 'text-gray-800'
                    }`}
                  >
                    {selectedTransaction.category || 'General'}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Date
                  </p>
                  <p
                    className={`text-xs font-semibold mt-0.5 tabular-nums ${
                      isDark ? 'text-gray-200' : 'text-gray-800'
                    }`}
                  >
                    {new Date(selectedTransaction.created_at).toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleDelete(selectedTransaction.id)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-rose-950/70 text-rose-300 hover:bg-rose-900/80'
                    : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                }`}
              >
                Delete
              </button>
              <button
                type="button"
                onClick={handleCloseTransactionDetail}
                className={`flex-1 py-2.5 rounded-2xl text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#225039] text-white hover:bg-[#1a3f2d]'
                    : 'bg-[#234232] text-white hover:bg-[#1a3327]'
                }`}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GPS Off Prompt Modal */}
      {isGpsPromptOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border space-y-4 ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center text-lg shrink-0">
                  📍
                </span>
                <div>
                  <h2 className="text-base font-bold">GPS is turned off</h2>
                  <p className="text-[11px] text-gray-400">
                    Turn on location for live map &amp; nearby spots
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGpsPromptOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#28342f] text-gray-300 hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                aria-label="Close GPS prompt"
              >
                ✕
              </button>
            </div>

            <p className={`text-xs leading-relaxed ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
              Your GPS toggle is currently off. Turn it on now to view the active map and nearby places, or open Nearby anyway with the map inactive.
            </p>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setUserGpsEnabled(true)
                  setIsGpsPromptOpen(false)
                  router.push('/nearby')
                }}
                className="w-full py-3 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer"
              >
                Turn on GPS &amp; open Nearby
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsGpsPromptOpen(false)
                  router.push('/nearby')
                }}
                className={`w-full py-2.5 rounded-2xl text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#151c19] text-gray-300 hover:bg-[#28342f]'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                Continue with map inactive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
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
                alt="FroggyBank logo"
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

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border transition-all ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 text-white'
                : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold">FroggyBank Settings</h2>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#28342f] text-[#e2e8f0] hover:bg-[#32423c]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                aria-label="Close settings"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-2">
                  Theme Preference
                </label>
                <div
                  className={`grid grid-cols-2 p-1 rounded-2xl text-xs font-medium ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleThemeChange('light')}
                    className={`py-3 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      theme === 'light'
                        ? 'bg-white text-gray-900 shadow-sm font-semibold'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <span>☀️</span> Light
                  </button>
                  <button
                    type="button"
                    onClick={() => handleThemeChange('dark')}
                    className={`py-3 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      theme === 'dark'
                        ? 'bg-[#28342f] text-emerald-400 shadow-sm font-semibold'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <span>🌙</span> Dark
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-3">
                  Location &amp; Alerts
                </label>

                <div className="space-y-2.5">
                  <div
                    className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                      isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">📍</span>
                      <div>
                        <p
                          className={`text-xs font-semibold ${
                            isDark ? 'text-gray-200' : 'text-gray-800'
                          }`}
                        >
                          GPS Location
                        </p>
                        <p className="text-[10px] text-gray-400">
                          {isGpsEnabled ? 'Enabled for map & nearby' : 'Turned off (map inactive)'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleGps}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        isGpsEnabled ? 'bg-emerald-500' : isDark ? 'bg-gray-700' : 'bg-gray-300'
                      }`}
                      role="switch"
                      aria-checked={isGpsEnabled}
                      aria-label="Toggle GPS Location"
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          isGpsEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div
                    className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                      isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">🔔</span>
                      <div>
                        <p
                          className={`text-xs font-semibold ${
                            isDark ? 'text-gray-200' : 'text-gray-800'
                          }`}
                        >
                          Push Notifications
                        </p>
                        <p className="text-[10px] text-gray-400">
                          {isPushEnabled ? 'Active on this device' : 'Currently turned off'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleTogglePush}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        isPushEnabled ? 'bg-emerald-500' : isDark ? 'bg-gray-700' : 'bg-gray-300'
                      }`}
                      role="switch"
                      aria-checked={isPushEnabled}
                      aria-label="Toggle Push Notifications"
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          isPushEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={handleSignOut}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-rose-950/70 text-rose-300 hover:bg-rose-900/80'
                    : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                }`}
              >
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className={`px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#225039] text-white hover:bg-[#1a3f2d]'
                    : 'bg-[#234232] text-white hover:bg-[#1a3327]'
                }`}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <RibbitWidget
        user={user}
        displayName={displayName}
        isDark={isDark}
        isGpsEnabled={isGpsEnabled}
        isPushEnabled={isPushEnabled}
        theme={theme}
        currency={currency}
        isAndroid={isAndroidBridgeAvailable()}
        spendingSummary={{
          monthLabel: new Date().toLocaleDateString('en-US', {
            month: 'short',
            year: 'numeric',
          }),
          currency,
          totalIncome,
          totalSpent: totalExpense,
          monthlyIncome: transactions
            .filter((t) => {
              const d = new Date(t.created_at)
              const now = new Date()
              return (
                t.type === 'income' &&
                d.getMonth() === now.getMonth() &&
                d.getFullYear() === now.getFullYear()
              )
            })
            .reduce((acc, t) => acc + Number(t.amount) * currentRate, 0),
          monthlyExpense: transactions
            .filter((t) => {
              const d = new Date(t.created_at)
              const now = new Date()
              return (
                t.type === 'expense' &&
                d.getMonth() === now.getMonth() &&
                d.getFullYear() === now.getFullYear()
              )
            })
            .reduce((acc, t) => acc + Number(t.amount) * currentRate, 0),
          top3Categories: categoryBreakdown.slice(0, 3).map((c) => ({
            name: c.name,
            amount: c.amount,
            percentage: c.percentage,
          })),
          goals: goals.map((g) => ({
            title: g.title,
            current: Number(g.current || 0) * currentRate,
            target: Number(g.target || 0) * currentRate,
            deadline: g.deadline || null,
          })),
          recentTransactions: transactions.slice(0, 120).map((t) => ({
            description: t.description,
            amount: Number(t.amount || 0) * currentRate,
            type: t.type,
            category: t.category || 'Other',
            created_at: t.created_at,
          })),
        }}
        onToast={(msg, title) => showToast(msg, title)}
        onLogTransaction={async ({ type: txType, amount: txAmount, category: txCategory, note }) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const normalizedType = txType === 'income' ? 'income' : 'expense'
          const normalizedCategory = normalizedType === 'income' ? 'Income' : txCategory || 'Other'
          const descriptionText = (note || normalizedCategory).trim()
          const rawAmount = Number(txAmount) / (currentRate || 1)
          const { error } = await supabase.from('transactions').insert([
            {
              user_id: user.id,
              description: descriptionText,
              amount: Number(rawAmount.toFixed(4)),
              type: normalizedType,
              category: normalizedCategory,
              created_at: new Date().toISOString(),
            },
          ])
          if (error) throw new Error(error.message)
          await fetchAllTransactions(user.id)
        }}
        onPinLocation={async (candidate) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const { error } = await supabase.from('saved_places').insert([
            {
              user_id: user.id,
              place_name: candidate.name,
              category: candidate.category || 'Food & drink',
              latitude: candidate.lat,
              longitude: candidate.lng,
              radius_meters: 60,
            },
          ])
          if (error) throw new Error(error.message)
          await fetchSavedPlaces(user.id)
        }}
        onCreateGoal={async ({ title, icon, target, deadline }) => {
          if (!user?.id) throw new Error('Please sign in first.')
          const rawTarget = Number(target) / (currentRate || 1)
          const payload = {
            user_id: user.id,
            title,
            icon: icon || '🎯',
            current: 0,
            target: Number(rawTarget.toFixed(4)),
            deadline,
          }
          let { error } = await supabase.from('goals').insert([payload])
          if (error && /deadline/i.test(error.message)) {
            const { deadline: _omit, ...fallbackPayload } = payload
            const retry = await supabase.from('goals').insert([fallbackPayload])
            error = retry.error
          }
          if (error) throw new Error(error.message)
          await fetchGoals(user.id)
        }}
      />
    </div>
  )
}