'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

// Native Android WebView bridge helpers (window.AndroidApp @JavascriptInterface)
function isAndroidBridgeAvailable() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.AndroidApp) &&
    typeof window.AndroidApp.showNotification === 'function'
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

// Distance calculation utility (Haversine formula in meters)
function getDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3 // Earth radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLon = (lon2 - lon1) * Math.PI / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

export default function Home() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const router = useRouter()

  async function fetchProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (!error && data) {
      setProfile(data)
    }
  }

  useEffect(() => {
    async function checkUser() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.push('/auth')
      } else {
        setUser(session.user)
        fetchProfile(session.user.id)
      }
    }

    checkUser()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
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

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/auth')
  }

  // All transactions (powers main balance & monthly spending chart)
  const [transactions, setTransactions] = useState([])

  // Filtered transactions (powers search & filter history list)
  const [filteredTransactions, setFilteredTransactions] = useState([])

  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [type, setType] = useState('expense')
  const [category, setCategory] = useState('Groceries')
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0])
  const [loading, setLoading] = useState(false)

  // Savings Goals Live State
  const [goals, setGoals] = useState([])

  // Search & Streamlined Filter States
  const [searchQuery, setSearchQuery] = useState('')
  const [filterCategory, setFilterCategory] = useState('all')
  const [timePreset, setTimePreset] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  // In-App Toast Notification State
  const [toast, setToast] = useState(null)

  const showToast = (message, title = 'Success') => {
    setToast({ title, message })
    setTimeout(() => {
      setToast(null)
    }, 3000)
  }

  // Ref to target history section
  const historySectionRef = useRef(null)

  // Settings & Theme State — Initialized safely via function initializer to prevent flash
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('app_theme') || 'light'
    }
    return 'light'
  })

  useEffect(() => {
    const handleStorageChange = () => {
      setTheme(localStorage.getItem('app_theme') || 'light')
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [])

  const handleThemeChange = (newTheme) => {
    setTheme(newTheme)
    localStorage.setItem('app_theme', newTheme)
  }

  // Push Notification Toggle State & Handlers
  const [isPushEnabled, setIsPushEnabled] = useState(false)

  useEffect(() => {
    async function checkPushStatus() {
      if (isAndroidBridgeAvailable()) {
        const savedAndroidPref = localStorage.getItem('android_native_notifications')
        setIsPushEnabled(savedAndroidPref === null ? true : savedAndroidPref === 'true')
        return
      }

      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const registration = await navigator.serviceWorker.getRegistration()
          if (registration) {
            const subscription = await registration.pushManager.getSubscription()
            setIsPushEnabled(!!subscription && Notification.permission === 'granted')
          }
        } catch (err) {
          console.error('Error checking push status:', err)
        }
      }
    }
    if (isSettingsOpen) {
      checkPushStatus()
    }
  }, [isSettingsOpen])

  // 📍 Live Geofence Watcher Effect
  useEffect(() => {
    let watchId
    let lastTriggeredPlaceId = null

    async function startGeofenceWatcher() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      const { data: savedPlaces } = await supabase
        .from('saved_places')
        .select('*')
        .eq('user_id', session.user.id)

      if (!savedPlaces || savedPlaces.length === 0) return

      if ('geolocation' in navigator) {
        watchId = navigator.geolocation.watchPosition(
          async (position) => {
            const currentLat = position.coords.latitude
            const currentLng = position.coords.longitude

            for (const place of savedPlaces) {
              const distance = getDistanceInMeters(currentLat, currentLng, place.latitude, place.longitude)

              if (distance <= place.radius_meters && lastTriggeredPlaceId !== place.id) {
                lastTriggeredPlaceId = place.id

                const geofenceTitle = `Geofence Alert: ${place.place_name}`
                const geofenceBody = `You just entered ${place.place_name}! Tap to log your ${place.category} expense.`

                triggerNativeNotification(geofenceTitle, geofenceBody)

                try {
                  await fetch('/api/send-push', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      userId: session.user.id,
                      title: `${geofenceTitle} 🐸📍`,
                      body: geofenceBody
                    })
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
  }, [])

  const urlBase64ToUint8Array = (base64String) => {
    const padding = '='.repeat((4 - base64String.length % 4) % 4)
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/')
    const rawData = window.atob(base64)
    const outputArray = new Uint8Array(rawData.length)
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i)
    }
    return outputArray
  }

  const handleTogglePush = async () => {
    if (isAndroidBridgeAvailable()) {
      if (isPushEnabled) {
        localStorage.setItem('android_native_notifications', 'false')
        setIsPushEnabled(false)
        showToast('Native notification alerts paused in app.', 'Notifications Paused')
      } else {
        requestNativeNotificationPermission()
        localStorage.setItem('android_native_notifications', 'true')
        setIsPushEnabled(true)
        triggerNativeNotification(
          'Frog Expense Track',
          'Native Android notifications are active!'
        )
        showToast('Native Android notifications enabled!', 'Notifications Active')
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

        const { data: { session } } = await supabase.auth.getSession()
        if (session) {
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('user_id', session.user.id)
        }

        setIsPushEnabled(false)
        showToast('Successfully disabled push notifications.', 'Push Disabled 🔕')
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
          applicationServerKey: convertedVapidKey
        })

        const { data: { session } } = await supabase.auth.getSession()
        if (!session) return

        const { error } = await supabase.from('push_subscriptions').insert({
          user_id: session.user.id,
          subscription: subscription
        })

        if (error) {
          console.error('Error saving subscription:', error)
          alert('Error saving subscription: ' + error.message)
        } else {
          setIsPushEnabled(true)
          showToast('Successfully subscribed to device push notifications! 🎉', 'Push Enabled')
        }
      } catch (err) {
        console.error('Failed to subscribe the user: ', err)
        alert('Failed to subscribe: ' + err.message)
      }
    }
  }

  // Currency selection state
  const [currency, setCurrency] = useState('MYR')
  const [isCurrencyDropdownOpen, setIsCurrencyDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsCurrencyDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const blessings = [
    "Quiet habits build loud financial freedom.",
    "Count your blessings, not your expenses.",
    "Small steps lead to big financial freedom.",
    "May your days be light and your balance bright.",
    "Every thoughtful choice shapes a wealthier tomorrow.",
    "Peace of mind starts with clear awareness.",
    "Every penny saved is a step toward your goals.",
    "Appreciate what you hold, protect what you earn."
  ]

  const [mounted, setMounted] = useState(false)
  const [blessing, setBlessing] = useState("A little clarity for your everyday.")

  useEffect(() => {
    setMounted(true)
    const randomIndex = Math.floor(Math.random() * blessings.length)
    setBlessing(blessings[randomIndex])
  }, [])

  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'User'
  const userInitials = displayName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'U'

  async function fetchAllTransactions() {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return

    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })

    if (error) console.error('Error fetching transactions:', error)
    else {
      setTransactions(data || [])
      setFilteredTransactions(data || [])
    }
  }

  const handleTimePresetChange = (preset) => {
    setTimePreset(preset)
    const now = new Date()

    if (preset === 'all') {
      setStartDate('')
      setEndDate('')
    } else if (preset === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0]
      setStartDate(firstDay)
      setEndDate(lastDay)
    } else if (preset === 'last_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0]
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0]
      setStartDate(firstDay)
      setEndDate(lastDay)
    } else if (preset === 'last_30') {
      const pastDate = new Date()
      pastDate.setDate(now.getDate() - 30)
      setStartDate(pastDate.toISOString().split('T')[0])
      setEndDate(now.toISOString().split('T')[0])
    }
  }

  async function fetchFilteredTransactions() {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return

    let query = supabase
      .from('transactions')
      .select('*')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })

    if (searchQuery.trim() !== '') {
      query = query.ilike('description', `%${searchQuery.trim()}%`)
    }

    if (filterCategory !== 'all') {
      query = query.eq('category', filterCategory)
    }

    if (startDate) {
      query = query.gte('created_at', `${startDate}T00:00:00.000Z`)
    }
    if (endDate) {
      query = query.lte('created_at', `${endDate}T23:59:59.999Z`)
    }

    const { data, error } = await query

    if (error) console.error('Error fetching filtered transactions:', error)
    else setFilteredTransactions(data || [])
  }

  useEffect(() => {
    fetchAllTransactions()
    fetchGoals()
  }, [])

  useEffect(() => {
    fetchFilteredTransactions()
  }, [searchQuery, filterCategory, startDate, endDate])

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (historySectionRef.current) {
        historySectionRef.current.scrollIntoView({ behavior: 'smooth' })
      }
    }
  }

  async function fetchGoals() {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return

    const { data, error } = await supabase
      .from('goals')
      .select('*')
      .eq('user_id', session.user.id)

    if (error) console.error('Error fetching goals:', error)
    else setGoals(data || [])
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

    setLoading(true)
    const { error } = await supabase.from('transactions').insert([
      {
        user_id: user.id,
        description,
        amount: parseFloat(amount),
        type,
        category: type === 'income' ? 'Income' : category,
        created_at: date ? new Date(date).toISOString() : new Date().toISOString(),
      },
    ])

    if (error) {
      alert('Error adding transaction: ' + error.message)
    } else {
      showToast(
        `${type === 'income' ? '+' : '-'}${currentSymbol}${parseFloat(amount).toFixed(2)} logged under ${type === 'income' ? 'Income' : category}.`,
        'Transaction Added ✨'
      )

      const alertTitle = type === 'income'
        ? 'New Income Logged!'
        : category === 'Savings Goals'
          ? 'Savings Added'
          : 'New Expense Logged!'
      const alertBody = `${description} — ${currentSymbol}${parseFloat(amount).toFixed(2)}`

      const nativePref = typeof window !== 'undefined' ? localStorage.getItem('android_native_notifications') : null
      if (nativePref !== 'false') {
        triggerNativeNotification(alertTitle, alertBody)
      }

      try {
        await fetch('/api/send-push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            userId: user.id,
            title: type === 'income'
              ? 'New Income 💰 Logged!'
              : category === 'Savings Goals'
                ? 'Savings Added 🎯'
                : 'New Expense 💸 Logged!',
            body: alertBody
          })
        })
      } catch (pushErr) {
        console.error('Failed to send automatic push notification:', pushErr)
      }

      setDescription('')
      setAmount('')
      fetchAllTransactions()
    }
    setLoading(false)
  }

  async function handleDelete(id) {
    const { error } = await supabase.from('transactions').delete().eq('id', id)
    if (error) alert('Error deleting transaction: ' + error.message)
    else {
      showToast('Transaction removed successfully.', 'Removed')
      fetchAllTransactions()
    }
  }

  const exchangeRates = {
    MYR: 1.0,
    USD: 0.22,
    CNY: 1.58,
    JPY: 34.50,
    GBP: 0.17,
    THB: 7.90
  }

  const currencySymbols = {
    MYR: 'RM',
    USD: '$',
    CNY: '¥',
    JPY: '¥',
    GBP: '£',
    THB: '฿'
  }

  const currentRate = exchangeRates[currency] || 1.0
  const currentSymbol = currencySymbols[currency] || 'RM'

  const totalIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((acc, t) => acc + Number(t.amount), 0) * currentRate

  const totalExpense = transactions
    .filter((t) => t.type === 'expense')
    .reduce((acc, t) => acc + Number(t.amount), 0) * currentRate

  const balance = totalIncome - totalExpense

  const rawTotalCurrentSaved = goals.reduce((acc, g) => acc + Number(g.current || 0), 0)
  const rawTotalTarget = goals.reduce((acc, g) => acc + Number(g.target || 0), 0)

  const totalCurrentSavedScaled = rawTotalCurrentSaved * currentRate
  const overallPercentage = rawTotalTarget > 0 ? Math.min(Math.round((rawTotalCurrentSaved / rawTotalTarget) * 100), 100) : 0
  const activeGoalTitles = goals.map((g) => g.title).join(' · ') || 'No active goals'

  const getProgressColorHex = (percentage) => {
    if (percentage < 35) return '#f43f5e'
    if (percentage < 70) return '#f59e0b'
    return '#ccf244'
  }

  const getCategoryIcon = (cat, itemType) => {
    if (itemType === 'income' || cat === 'Income') return '💼'
    switch (cat) {
      case 'Groceries': return '🧺'
      case 'Food & drink': return '☕'
      case 'Transport': return '🚆'
      case 'Utilities': return '⚡'
      case 'Housing': return '🏠'
      case 'Savings Goals': return '🎯'
      default: return '💸'
    }
  }

  const categoryColors = {
    'Housing': '#6366f1',
    'Utilities': '#f59e0b',
    'Groceries': '#10b981',
    'Food & drink': '#f43f5e',
    'Transport': '#0ea5e9',
    'Savings Goals': '#ccf244',
    'Other': '#a855f7'
  }

  const expensesList = transactions.filter((t) => t.type === 'expense')
  const categoryTotals = expensesList.reduce((acc, t) => {
    const cat = t.category || 'Other'
    acc[cat] = (acc[cat] || 0) + (Number(t.amount) * currentRate)
    return acc
  }, {})

  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([catName, amt]) => ({
      name: catName,
      amount: amt,
      percentage: totalExpense > 0 ? (amt / totalExpense) * 100 : 0,
      color: categoryColors[catName] || '#14b8a6'
    }))
    .sort((a, b) => b.amount - a.amount)

  let accumulatedPct = 0
  const gradientStops = categoryBreakdown.map((item) => {
    const start = accumulatedPct
    accumulatedPct += item.percentage
    return `${item.color} ${start}% ${accumulatedPct}%`
  })
  const conicGradientStyle = gradientStops.length > 0
    ? `conic-gradient(${gradientStops.join(', ')})`
    : 'conic-gradient(#e5e7eb 0% 100%)'

  const scrollToMonthlySpending = () => {
    const element = document.getElementById('monthly-spending-section')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const currencyOptions = [
    { code: 'MYR', country: 'Malaysia', flag: 'MY' },
    { code: 'USD', country: 'United States', flag: 'US' },
    { code: 'CNY', country: 'China', flag: 'CN' },
    { code: 'JPY', country: 'Japan', flag: 'JP' },
    { code: 'GBP', country: 'United Kingdom', flag: 'GB' },
    { code: 'THB', country: 'Thailand', flag: 'TH' }
  ]

  const activeCurrencyMeta = currencyOptions.find((c) => c.code === currency) || currencyOptions[0]
  const isDark = theme === 'dark'

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-7 space-y-7">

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
              {mounted ? blessing : "A little clarity for your everyday."}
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
              title="Settings"
              aria-label="Open settings"
            >
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-xs shadow-sm cursor-pointer transition-all hover:scale-105 ${
                isDark
                  ? 'bg-[#28342f] text-gray-200 hover:bg-rose-900/40'
                  : 'bg-[#e8ece5] text-gray-700 hover:bg-rose-100'
              }`}
              title="Sign Out"
              aria-label="Sign out"
            >
              {mounted ? userInitials : 'U'}
            </button>
          </div>
        </header>

        {/* Instant Search Bar with Integrated Nearby Button */}
        <div
          className={`relative flex items-center rounded-2xl border shadow-sm transition-all ${
            isDark
              ? 'bg-[#1e2723] border-gray-800 focus-within:border-emerald-600'
              : 'bg-white border-gray-100 focus-within:border-emerald-500'
          }`}
        >
          <span className="pl-3.5 text-sm shrink-0">🔍</span>
          <input
            type="text"
            placeholder="Search transactions..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className={`w-full min-w-0 px-3 py-3.5 text-xs bg-transparent focus:outline-none ${
              isDark ? 'text-white placeholder-gray-500' : 'text-gray-900 placeholder-gray-400'
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-2.5 py-2 text-xs text-gray-400 hover:text-gray-600 cursor-pointer shrink-0"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}

          <div className={`h-5 w-px shrink-0 ${isDark ? 'bg-gray-700' : 'bg-gray-200'}`} />

          <Link
            href="/nearby"
            className={`px-3.5 py-3.5 rounded-r-2xl text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
              isDark ? 'text-emerald-400 hover:bg-[#28342f]' : 'text-emerald-800 hover:bg-gray-50'
            }`}
            title="Explore Nearby Places"
          >
            <span>📍</span>
            <span>Nearby</span>
          </Link>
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
                  <p className="text-[10px] mt-0.5 text-gray-400">
                    {currency}
                  </p>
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
                        ? (isDark ? 'font-bold bg-[#28342f] text-emerald-400' : 'font-bold bg-gray-50/80 text-emerald-800')
                        : (isDark ? 'text-gray-300 hover:bg-[#28342f]' : 'text-gray-700 hover:bg-gray-50')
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

          <button
            type="button"
            onClick={scrollToMonthlySpending}
            className={`w-full min-w-0 backdrop-blur-sm px-3.5 py-3 rounded-2xl border shadow-sm flex items-center justify-between gap-2 text-left transition-all cursor-pointer group ${
              isDark
                ? 'bg-[#1e2723]/90 border-gray-800 hover:bg-[#28342f]'
                : 'bg-white/85 border-gray-100 hover:bg-white'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded-full p-0.5 flex items-center justify-center shrink-0"
                style={{ background: conicGradientStyle }}
              >
                <div className={`w-full h-full rounded-full ${isDark ? 'bg-[#1e2723]' : 'bg-white'}`} />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold leading-tight truncate ${
                    isDark ? 'group-hover:text-emerald-400' : 'group-hover:text-emerald-800'
                  }`}
                >
                  Monthly spending
                </p>
                <p className="text-[10px] text-gray-400 mt-0.5 truncate">View details {'>'}</p>
              </div>
            </div>
          </button>
        </div>

        {/* Balance Card */}
        <div className="bg-[#ccf244] rounded-3xl p-6 shadow-md shadow-lime-900/10 text-[#1a2e05] transition-all">
          <div className="flex justify-between items-center text-xs font-medium text-[#465a12] mb-2">
            <span>Available balance</span>
            <div className="flex items-center gap-1">
              <span>Oct 2026</span>
              <span>{">"}</span>
            </div>
          </div>

          <div className="flex items-baseline flex-wrap gap-2 mb-6">
            <h2 className="text-3xl font-bold tracking-tight tabular-nums break-all">
              {currentSymbol}{balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h2>
            <span className="text-xs font-semibold tracking-wider text-[#465a12]">{currency}</span>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-[#b2db2a]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#20402c] text-white flex items-center justify-center text-sm shrink-0">
                +
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[#465a12] font-medium">Income</p>
                <p className="text-sm font-bold tabular-nums truncate">
                  {currentSymbol}{totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-rose-200/80 text-rose-800 flex items-center justify-center text-sm font-bold shrink-0">
                −
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[#465a12] font-medium">Expenses</p>
                <p className="text-sm font-bold tabular-nums truncate">
                  {currentSymbol}{totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Savings Goals Banner */}
        <Link href="/goals" className="block">
          <div
            className={`px-4 py-3.5 rounded-3xl border shadow-sm flex items-center justify-between gap-3 transition-all ${
              isDark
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
                  {activeGoalTitles}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-[11px] font-bold px-3 py-2 rounded-xl bg-[#ccf244] text-[#1a2e05] border border-[#b2db2a] shadow-2xs flex items-center gap-1 whitespace-nowrap">
                <span>Goals</span>
                <span>→</span>
              </span>

              <div className="hidden sm:flex items-center gap-2 border-l border-stone-300/40 pl-2.5">
                <div
                  className="w-7 h-7 aspect-square shrink-0 rounded-full p-[2.5px] flex items-center justify-center"
                  style={{
                    background: `conic-gradient(${getProgressColorHex(overallPercentage)} ${overallPercentage}%, #e5e7eb 0%)`
                  }}
                >
                  <div className={`w-full h-full aspect-square rounded-full ${isDark ? 'bg-[#1e2723]' : 'bg-[#f7f4eb]'}`} />
                </div>
                <div className="text-[10px] leading-tight tabular-nums">
                  <p className={`font-bold ${isDark ? 'text-white' : 'text-gray-800'}`}>
                    {currentSymbol}{totalCurrentSavedScaled.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </p>
                  <p className={isDark ? 'text-gray-400' : 'text-gray-500'}>saved</p>
                </div>
              </div>
            </div>
          </div>
        </Link>

        {/* New Transaction Form Section */}
        <div className="space-y-3.5">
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
                    ? (isDark ? 'bg-[#3d2426] text-rose-200 shadow-sm font-semibold' : 'bg-[#fcedeb] text-gray-900 shadow-sm font-semibold')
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
                    ? (isDark ? 'bg-[#1a382b] text-emerald-300 shadow-sm font-semibold' : 'bg-emerald-50 text-emerald-900 shadow-sm font-semibold')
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
                placeholder={type === 'income' ? "eg. October salary" : "eg. Weekly groceries"}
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

        {/* Transaction History Section */}
        <div ref={historySectionRef} className="space-y-3.5 pt-2 scroll-mt-6">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-medium tracking-tight">Transaction history</h3>
            <span className="text-xs text-gray-400 tabular-nums">{filteredTransactions.length} found</span>
          </div>

          <div
            className={`rounded-3xl p-4 border shadow-sm space-y-3 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className={`w-full min-w-0 px-3 py-2.5 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none cursor-pointer truncate ${
                  isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f8f9f5] text-gray-700'
                }`}
              >
                <option value="all">All Categories</option>
                <option value="Income">Income</option>
                <option value="Groceries">Groceries</option>
                <option value="Food & drink">Food & drink</option>
                <option value="Transport">Transport</option>
                <option value="Utilities">Utilities</option>
                <option value="Housing">Housing</option>
                <option value="Savings Goals">Savings Goals</option>
              </select>

              <select
                value={timePreset}
                onChange={(e) => handleTimePresetChange(e.target.value)}
                className={`w-full min-w-0 px-3 py-2.5 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none cursor-pointer truncate ${
                  isDark ? 'bg-[#151c19] text-gray-200' : 'bg-[#f8f9f5] text-gray-700'
                }`}
              >
                <option value="all">All Time</option>
                <option value="this_month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="last_30">Last 30 Days</option>
                <option value="custom">Custom Range...</option>
              </select>
            </div>

            {timePreset === 'custom' && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="min-w-0">
                  <label className="block text-[10px] text-gray-400 mb-1 font-medium">From Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={`w-full min-w-0 px-2.5 py-2 rounded-xl text-xs tabular-nums border border-transparent focus:outline-none ${
                      isDark ? 'bg-[#151c19] text-gray-200 scheme-dark' : 'bg-[#f8f9f5] text-gray-700'
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[10px] text-gray-400 mb-1 font-medium">To Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={`w-full min-w-0 px-2.5 py-2 rounded-xl text-xs tabular-nums border border-transparent focus:outline-none ${
                      isDark ? 'bg-[#151c19] text-gray-200 scheme-dark' : 'bg-[#f8f9f5] text-gray-700'
                    }`}
                  />
                </div>
              </div>
            )}

            {(searchQuery || filterCategory !== 'all' || timePreset !== 'all' || startDate || endDate) && (
              <div className="text-right pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setFilterCategory('all')
                    setTimePreset('all')
                    setStartDate('')
                    setEndDate('')
                  }}
                  className="text-[11px] font-semibold text-emerald-500 hover:underline cursor-pointer"
                >
                  Clear all filters ↺
                </button>
              </div>
            )}
          </div>

          <div
            className={`rounded-3xl px-4 py-3 border shadow-sm ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            {filteredTransactions.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-6">No matching transactions found.</p>
            ) : (
              <div className={`divide-y ${isDark ? 'divide-gray-800' : 'divide-gray-100'}`}>
                {filteredTransactions.map((t) => {
                  const convertedAmount = Number(t.amount) * currentRate
                  return (
                    <div
                      key={t.id}
                      className="py-3.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center text-base shrink-0 ${
                            isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'
                          }`}
                        >
                          {getCategoryIcon(t.category, t.type)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-semibold truncate ${
                              isDark ? 'text-gray-200' : 'text-gray-800'
                            }`}
                          >
                            {t.description}
                          </p>
                          <p className="text-[10px] text-gray-400 mt-0.5 truncate">
                            {t.category || 'General'} ·{' '}
                            {new Date(t.created_at).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            t.type === 'income'
                              ? (isDark ? 'text-emerald-400' : 'text-emerald-700')
                              : (isDark ? 'text-rose-400' : 'text-rose-600')
                          }`}
                        >
                          {t.type === 'income' ? '+' : '-'}
                          {currentSymbol}
                          {Math.abs(convertedAmount).toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDelete(t.id)}
                          aria-label={`Delete ${t.description}`}
                          title="Delete transaction"
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                            isDark
                              ? 'bg-[#28342f] text-gray-300 hover:bg-rose-950 hover:text-rose-400'
                              : 'bg-gray-100 text-gray-500 hover:bg-rose-50 hover:text-rose-600'
                          }`}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="text-center pt-1">
            <p className="text-[11px] text-gray-400 flex items-center justify-center gap-1 font-medium">
              <span>✓</span> You&apos;re all caught up.
            </p>
          </div>
        </div>

        {/* Monthly Spending Summary Section */}
        <div id="monthly-spending-section" className="space-y-3.5 pt-2">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-medium tracking-tight">Monthly spending</h3>
            <span className="text-xs text-gray-400">Oct 2026 · {currency}</span>
          </div>

          <div
            className={`rounded-3xl p-6 border shadow-sm space-y-6 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
            }`}
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className={`text-sm font-bold ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
                  Monthly spending
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {categoryBreakdown.length} categories · Oct 2026
                </p>
              </div>
              <div
                className={`px-3 py-1.5 rounded-2xl flex items-center gap-2 shrink-0 ${
                  isDark ? 'bg-[#151c19]' : 'bg-[#f2f5f0]'
                }`}
              >
                <span className="text-xs text-gray-400 font-medium">Total</span>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    isDark ? 'text-gray-200' : 'text-gray-900'
                  }`}
                >
                  {currentSymbol}{totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex justify-center my-4">
              <div
                className="w-48 h-48 rounded-full flex items-center justify-center transition-all duration-500 shadow-inner"
                style={{ background: conicGradientStyle }}
              >
                <div
                  className={`w-32 h-32 rounded-full flex flex-col items-center justify-center shadow-sm px-2 text-center ${
                    isDark ? 'bg-[#1e2723]' : 'bg-white'
                  }`}
                >
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      isDark ? 'text-white' : 'text-gray-900'
                    }`}
                  >
                    {currentSymbol}{totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-[10px] text-gray-400 font-medium mt-0.5">Total spent</span>
                </div>
              </div>
            </div>

            {categoryBreakdown.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-4">No spending data to summarize yet.</p>
            ) : (
              <div className="space-y-3.5 pt-2">
                {categoryBreakdown.map((item) => (
                  <div key={item.name} className="flex justify-between items-center gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-semibold truncate ${
                            isDark ? 'text-gray-200' : 'text-gray-800'
                          }`}
                        >
                          {item.name}
                        </p>
                        <p className="text-[10px] text-gray-400 mt-0.5 tabular-nums">
                          {item.percentage.toFixed(1)}% of spending
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold tabular-nums shrink-0 ${
                        isDark ? 'text-gray-200' : 'text-gray-900'
                      }`}
                    >
                      {currentSymbol}{item.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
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

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl border transition-all ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold">Settings</h2>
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
                  Device Push Alerts
                </label>

                <div
                  className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                    isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">🔔</span>
                    <div>
                      <p className={`text-xs font-semibold ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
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
                      isPushEnabled ? 'bg-emerald-500' : (isDark ? 'bg-gray-700' : 'bg-gray-300')
                    }`}
                    role="switch"
                    aria-checked={isPushEnabled}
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

            <div className="mt-8 text-right">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className={`px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  isDark ? 'bg-[#225039] text-white hover:bg-[#1a3f2d]' : 'bg-[#234232] text-white hover:bg-[#1a3327]'
                }`}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}