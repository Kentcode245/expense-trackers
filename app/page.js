'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import FirstTimeTutorial from '@/components/FirstTimeTutorial'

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

function getTutorialStepKey(userId) {
  return userId ? `frog_tutorial_step_${userId}` : null
}

const ROLE_OPTIONS = ['Student', 'Employee', 'Freelancer', 'Business Owner', 'Other']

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

const INITIAL_HISTORY_LIMIT = 10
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

  const [tutorialActive, setTutorialActive] = useState(false)
  const [tutorialStep, setTutorialStep] = useState(1)
  const [step8Phase, setStep8Phase] = useState('nearby')
  const [step15Phase, setStep15Phase] = useState('back_to_balance')
  const [tutorialCompletedBanner, setTutorialCompletedBanner] = useState(false)
  const [tutorialProgress, setTutorialProgress] = useState({
    hasIncome: false,
    hasExpense: false,
    expenseName: '',
    viewedDetail: false,
    searchedRecord: false,
    openedRecord: false,
    closedRecord: false,
    deletedAll: false,
  })

  const tutorialCardRef = useRef(null)
  const loginContainerRef = useRef(null)
  const historySectionRef = useRef(null)
  const searchInputRef = useRef(null)
  const step4FooterRef = useRef(null)
  const savingsGoalsBannerRef = useRef(null)
  const backToBalanceBtnRef = useRef(null)
  const monthlySpendingBtnRef = useRef(null)
  const nearbyBtnRef = useRef(null)
  const lastScrolledStepKeyRef = useRef('')

  const [selectedTransaction, setSelectedTransaction] = useState(null)

  function isSectionLocked(section) {
    if (!tutorialActive) return false
    if (selectedTransaction && section === 'modal') return false
    if (tutorialStep === 8) return section !== 'nearby'
    if (tutorialStep === 15) {
      return step15Phase === 'back_to_balance'
        ? section !== 'back_to_balance'
        : section !== 'monthly_spending'
    }

    const allowedByStep = {
      1: ['login'],
      2: ['history'],
      3: ['search'],
      4: ['history', 'modal'],
      5: ['goals'],
    }

    return !(allowedByStep[tutorialStep] || []).includes(section)
  }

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
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const completedParam =
      params.get('tutorial_completed') === '1' || params.get('tutorial_ended') === '1'
    const qTutorial = params.get('tutorial')
    const qStep = Number(params.get('step') || '0')
    const qPhase = params.get('phase')

    if (completedParam) {
      setTutorialCompletedBanner(true)
      setTutorialActive(false)
      localStorage.removeItem('frog_tutorial_pending_step')
      localStorage.removeItem('frog_tutorial_phase')
      if (user?.id) {
        localStorage.setItem(`frog_tutorial_done_${user.id}`, 'true')
        localStorage.removeItem(getTutorialStepKey(user.id))
      }
      return
    }

    if (!user?.id) {
      const pendingStep = Number(localStorage.getItem('frog_tutorial_pending_step') || '0')
      const activeStep = qTutorial === '1' && qStep >= 8 && qStep <= 16 ? qStep : pendingStep
      if (activeStep === 8) {
        setTutorialActive(true)
        setTutorialStep(8)
        setStep8Phase('nearby')
      } else if (activeStep === 15) {
        setTutorialActive(true)
        setTutorialStep(15)
        setStep15Phase(
          qPhase || localStorage.getItem('frog_tutorial_phase') || 'back_to_balance'
        )
      }
      return
    }

    const savedRole = localStorage.getItem(getRoleKey(user.id))
    if (savedRole && ROLE_OPTIONS.includes(savedRole)) {
      setRoleStatus(savedRole)
    }

    const done = localStorage.getItem(`frog_tutorial_done_${user.id}`) === 'true'
    const savedStep = Number(
      localStorage.getItem(getTutorialStepKey(user.id)) ||
        localStorage.getItem('frog_tutorial_pending_step') ||
        '0'
    )
    const resolvedStep = qTutorial === '1' && qStep >= 1 && qStep <= 16 ? qStep : savedStep
    const resolvedPhase =
      qPhase || localStorage.getItem('frog_tutorial_phase') || 'back_to_balance'

    if (!done && [5, 6, 7].includes(resolvedStep)) {
      localStorage.setItem(getTutorialStepKey(user.id), String(resolvedStep))
      router.replace(`/goals?tutorial=1&step=${resolvedStep}`)
    } else if (!done && resolvedStep >= 9 && resolvedStep <= 14) {
      localStorage.setItem(getTutorialStepKey(user.id), String(resolvedStep))
      router.replace(`/nearby?tutorial=1&step=${resolvedStep}`)
    } else if (!done && resolvedStep === 15 && resolvedPhase === 'monthly_spending') {
      setTutorialActive(true)
      setTutorialStep(15)
      setStep15Phase('monthly_spending')
    } else if (!done && resolvedStep === 15) {
      setTutorialActive(true)
      setTutorialStep(15)
      setStep15Phase('back_to_balance')
    } else if (!done && resolvedStep === 16) {
      localStorage.setItem(getTutorialStepKey(user.id), '16')
      router.replace('/spending?tutorial=1&step=16')
    } else if (!done && resolvedStep === 8) {
      setTutorialActive(true)
      setTutorialStep(8)
      setStep8Phase('nearby')
    } else if (!done && [1, 2, 3, 4].includes(resolvedStep)) {
      setTutorialActive(true)
      setTutorialStep(resolvedStep)
    }
  }, [user?.id, router])

  const handleSignOut = async () => {
    setIsSettingsOpen(false)
    setIsProfileOpen(false)
    setTutorialActive(false)
    setTutorialCompletedBanner(false)
    lastScrolledStepKeyRef.current = ''
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    router.push('/auth')
  }

  const [transactions, setTransactions] = useState([])
  const [filteredTransactions, setFilteredTransactions] = useState([])
  const [showAllHistory, setShowAllHistory] = useState(false)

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

  const [searchQuery, setSearchQuery] = useState('')
  const [filterCategory, setFilterCategory] = useState('all')
  const [timePreset, setTimePreset] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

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

  const resetTutorialState = () => {
    lastScrolledStepKeyRef.current = ''
    setTutorialCompletedBanner(false)
    setTutorialStep(1)
    setStep8Phase('nearby')
    setStep15Phase('back_to_balance')
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      localStorage.removeItem('frog_tutorial_phase')
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), '1')
      }
    }
    setTutorialProgress({
      hasIncome: false,
      hasExpense: false,
      expenseName: '',
      viewedDetail: false,
      searchedRecord: false,
      openedRecord: false,
      closedRecord: false,
      deletedAll: false,
    })
  }

  const handleStartTutorial = () => {
    resetTutorialState()
    setType('income')
    setCategory('Income')
    setTutorialActive(true)
  }

  const handleCompleteTutorial = () => {
    setTutorialActive(false)
    setTutorialCompletedBanner(false)
    lastScrolledStepKeyRef.current = ''
    if (typeof window !== 'undefined') {
      localStorage.removeItem('frog_tutorial_pending_step')
      localStorage.removeItem('frog_tutorial_phase')
      if (user?.id) {
        localStorage.setItem(`frog_tutorial_done_${user.id}`, 'true')
        localStorage.removeItem(getTutorialStepKey(user.id))
      }
    }
    showToast('Tutorial completed!', 'FroggyBank Guide Finished')
  }

  const prepareStep5Navigation = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('frog_tutorial_pending_step', '5')
      localStorage.removeItem('frog_tutorial_phase')
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), '5')
        localStorage.removeItem(`frog_tutorial_done_${user.id}`)
      }
    }
  }

  const prepareStep9Navigation = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('frog_tutorial_pending_step', '9')
      localStorage.removeItem('frog_tutorial_phase')
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), '9')
        localStorage.removeItem(`frog_tutorial_done_${user.id}`)
      }
    }
  }

  const handleStep8Action = () => {
    if (step8Phase === 'back_to_balance') {
      setStep8Phase('nearby')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      setTimeout(() => {
        nearbyBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 150)
      return
    }
    prepareStep9Navigation()
    router.push('/nearby?tutorial=1&step=9')
  }

  const handleConfirmBackToBalanceStep15 = () => {
    setStep15Phase('monthly_spending')
    if (typeof window !== 'undefined') {
      localStorage.setItem('frog_tutorial_pending_step', '15')
      localStorage.setItem('frog_tutorial_phase', 'monthly_spending')
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), '15')
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
    setTimeout(() => {
      monthlySpendingBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 120)
  }

  const handleStep15Action = () => {
    if (step15Phase === 'back_to_balance') {
      handleConfirmBackToBalanceStep15()
      return
    }
    router.push(`/spending?currency=${currency}&tutorial=1&step=15`)
  }

  useEffect(() => {
    if (!tutorialActive || tutorialStep !== 1) return

    if (!tutorialProgress.hasIncome && type !== 'income') {
      setType('income')
      setCategory('Income')
    } else if (
      tutorialProgress.hasIncome &&
      !tutorialProgress.hasExpense &&
      type !== 'expense'
    ) {
      setType('expense')
      setCategory('Groceries')
    }
  }, [tutorialActive, tutorialStep, tutorialProgress.hasIncome, tutorialProgress.hasExpense, type])

  useEffect(() => {
    if (!tutorialActive) {
      lastScrolledStepKeyRef.current = ''
      return
    }

    const stepKey = `${tutorialStep}-${step8Phase}-${step15Phase}`
    if (lastScrolledStepKeyRef.current === stepKey) return
    lastScrolledStepKeyRef.current = stepKey

    const timer = setTimeout(() => {
      if (tutorialStep === 8) {
        if (step8Phase === 'back_to_balance' && backToBalanceBtnRef.current) {
          backToBalanceBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } else if (nearbyBtnRef.current) {
          nearbyBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      } else if (tutorialStep === 15) {
        if (step15Phase === 'back_to_balance' && backToBalanceBtnRef.current) {
          backToBalanceBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } else if (monthlySpendingBtnRef.current) {
          monthlySpendingBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      } else if (tutorialStep === 5 && savingsGoalsBannerRef.current) {
        savingsGoalsBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (tutorialStep === 4 && step4FooterRef.current) {
        step4FooterRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (tutorialCardRef.current) {
        tutorialCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 120)

    return () => clearTimeout(timer)
  }, [tutorialActive, tutorialStep, step8Phase, step15Phase])

  const handleInstructionCardClick = () => {
    if (!tutorialActive) return

    if (tutorialStep === 1) {
      if (!tutorialProgress.hasIncome) {
        setType('income')
        setCategory('Income')
      } else if (!tutorialProgress.hasExpense) {
        setType('expense')
        setCategory('Groceries')
      }
      loginContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 2) {
      historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 3) {
      searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      searchInputRef.current?.focus()
    } else if (tutorialStep === 4) {
      historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 5) {
      savingsGoalsBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 8) {
      if (step8Phase === 'back_to_balance') {
        backToBalanceBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        nearbyBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    } else if (tutorialStep === 15) {
      if (step15Phase === 'back_to_balance') {
        backToBalanceBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        monthlySpendingBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }
  }

  const handleOpenTransactionDetail = (tx) => {
    setSelectedTransaction(tx)

    if (!tutorialActive) return

    if (tutorialStep === 2) {
      setTutorialProgress((prev) => ({ ...prev, viewedDetail: true }))
      if (tutorialProgress.expenseName) {
        setSearchQuery(tutorialProgress.expenseName)
      }
      setTutorialStep(3)
    } else if (tutorialStep === 4) {
      setTutorialProgress((prev) => ({ ...prev, openedRecord: true }))
    }
  }

  const handleCloseTransactionDetail = () => {
    setSelectedTransaction(null)
    if (tutorialActive && tutorialStep === 4) {
      setTutorialProgress((prev) => ({ ...prev, closedRecord: true }))
    }
  }

  const handleTriggerTutorialSearch = () => {
    setIsSearchDropdownOpen(false)
    const queryToUse = (searchQuery.trim() || tutorialProgress.expenseName || '').trim()
    if (queryToUse && !searchQuery.trim()) {
      setSearchQuery(queryToUse)
    }
    if (tutorialActive && tutorialStep === 3) {
      setTutorialProgress((prev) => ({
        ...prev,
        searchedRecord: true,
        expenseName: queryToUse || prev.expenseName,
      }))
      setTutorialStep(4)
    }
    if (historySectionRef.current) {
      historySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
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
    }
    if (boolVal && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        () => {},
        () => {},
        { enableHighAccuracy: true, timeout: 10000 }
      )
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
    if (tutorialActive && tutorialStep === 8) {
      e.preventDefault()
      prepareStep9Navigation()
      router.push('/nearby?tutorial=1&step=9')
      return
    }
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
          subscription: subscription,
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
      setFilteredTransactions([])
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
    setFilteredTransactions(rows)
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

  async function fetchFilteredTransactions(activeUserId = user?.id) {
    if (!activeUserId) {
      setFilteredTransactions([])
      return
    }

    let query = supabase
      .from('transactions')
      .select('*')
      .eq('user_id', activeUserId)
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

  useEffect(() => {
    if (!user?.id) return
    fetchAllTransactions(user.id)
    fetchSavedPlaces(user.id)
    fetchGoals(user.id)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    setShowAllHistory(false)
    fetchFilteredTransactions(user.id)
  }, [user?.id, searchQuery, filterCategory, startDate, endDate])

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleTriggerTutorialSearch()
    }
  }

  const handleTypeChange = (newType) => {
    if (tutorialActive && tutorialStep === 1) {
      if (!tutorialProgress.hasIncome && newType !== 'income') {
        showToast('Please log 1 income entry first.', 'Step 1a: Income First')
        return
      }
      if (tutorialProgress.hasIncome && !tutorialProgress.hasExpense && newType !== 'expense') {
        showToast('Income logged! Now log 1 expense entry next.', 'Step 1b: Expense Next')
        return
      }
    }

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
    const entryType =
      tutorialActive && tutorialStep === 1
        ? !tutorialProgress.hasIncome
          ? 'income'
          : 'expense'
        : type
    const entryCategory = entryType === 'income' ? 'Income' : category

    setLoading(true)
    const { error } = await supabase.from('transactions').insert([
      {
        user_id: user.id,
        description: trimmedDesc,
        amount: parseFloat(amount),
        type: entryType,
        category: entryCategory,
        created_at: date ? new Date(date).toISOString() : new Date().toISOString(),
      },
    ])

    if (error) {
      alert('Error adding transaction: ' + error.message)
    } else {
      const formattedAmt = `${currentSymbol}${parseFloat(amount).toFixed(2)}`
      const toastTitle =
        entryType === 'income'
          ? 'New Income Logged'
          : entryCategory === 'Savings Goals'
          ? 'Savings Allocated'
          : 'New Expense Logged'

      showToast(`${trimmedDesc} — ${formattedAmt}`, toastTitle)

      setDescription('')
      setAmount('')
      await fetchAllTransactions(user.id)

      if (tutorialActive && tutorialStep === 1) {
        const justLoggedIncome = tutorialProgress.hasIncome || entryType === 'income'
        const justLoggedExpense = tutorialProgress.hasExpense || entryType === 'expense'

        setTutorialProgress((prev) => ({
          ...prev,
          hasIncome: justLoggedIncome,
          hasExpense: justLoggedExpense,
          expenseName:
            entryType === 'expense' ? trimmedDesc || prev.expenseName : prev.expenseName,
        }))

        if (entryType === 'income' && !tutorialProgress.hasIncome) {
          setType('expense')
          setCategory('Groceries')
        } else if (justLoggedIncome && justLoggedExpense) {
          setTutorialStep(2)
        }
      }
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
      const remaining = await fetchAllTransactions(user.id)
      await fetchFilteredTransactions(user.id)

      const isStep4Complete =
        remaining.length === 0 &&
        (tutorialStep === 4 ||
          (typeof window !== 'undefined' &&
            localStorage.getItem(getTutorialStepKey(user.id)) === '4'))

      if (isStep4Complete) {
        lastScrolledStepKeyRef.current = ''
        setTutorialActive(true)
        setTutorialProgress((prev) => ({ ...prev, deletedAll: true }))
        setTutorialStep(5)
        prepareStep5Navigation()
        setTimeout(() => {
          savingsGoalsBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }, 120)
      }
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

  const currentMonthLabel = new Date().toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  })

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

  const totalCurrentSavedScaled = rawTotalCurrentSaved * currentRate
  const overallPercentage =
    rawTotalTarget > 0 ? Math.min(Math.round((rawTotalCurrentSaved / rawTotalTarget) * 100), 100) : 0
  const activeGoalTitles = goals.map((g) => g.title).join(' · ') || 'No active goals'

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

  const visibleTransactions = showAllHistory
    ? filteredTransactions
    : filteredTransactions.slice(0, INITIAL_HISTORY_LIMIT)
  const remainingTransactionsCount = Math.max(
    filteredTransactions.length - INITIAL_HISTORY_LIMIT,
    0
  )

  const isStep5GoalsTarget = tutorialActive && tutorialStep === 5
  const isStep8NearbyTarget = tutorialActive && tutorialStep === 8
  const isStep15Target = tutorialActive && tutorialStep === 15
  const isStep15BackToBalance = isStep15Target && step15Phase === 'back_to_balance'
  const isStep15MonthlySpending = isStep15Target && step15Phase === 'monthly_spending'

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-28 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      {(isStep5GoalsTarget || isStep8NearbyTarget || isStep15Target) && (
        <div
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (isStep15Target) {
              if (isStep15BackToBalance) {
                backToBalanceBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              } else {
                monthlySpendingBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            } else if (isStep8NearbyTarget) {
              if (step8Phase === 'back_to_balance') {
                backToBalanceBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              } else {
                nearbyBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            } else {
              savingsGoalsBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
          }}
          className="fixed inset-0 z-30 bg-black/30 backdrop-blur-[1px] cursor-not-allowed"
          aria-hidden="true"
        />
      )}

      <main className="max-w-md mx-auto px-4 pt-12 space-y-6">
        {tutorialCompletedBanner && (
          <div
            className={`rounded-3xl p-4 border-2 shadow-lg flex items-start justify-between gap-3 ${
              isDark
                ? 'bg-[#1e2723] border-[#ccf244] text-white'
                : 'bg-[#f7fce8] border-[#b2db2a] text-[#1a2e05]'
            }`}
          >
            <div className="space-y-1 min-w-0">
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#ccf244] text-[#1a2e05]">
                Tutorial completed ✓
              </span>
              <h2 className="text-sm font-bold">Tutorial completed</h2>
              <p className={`text-xs ${isDark ? 'text-gray-300' : 'text-[#465a12]'}`}>
                You&apos;re back on the main dashboard with full access to balances, goals, and nearby pins.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTutorialCompletedBanner(false)}
              className="px-2.5 py-1 rounded-xl text-xs font-bold bg-[#1c2a23] text-[#ccf244] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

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
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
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

        <div
          ref={tutorialCardRef}
          className={isStep8NearbyTarget || isStep15Target ? 'relative z-40' : ''}
        >
          <FirstTimeTutorial
            userId={user?.id}
            active={tutorialActive && (tutorialStep < 4 || tutorialStep === 8 || tutorialStep === 15)}
            step={tutorialStep}
            step8Phase={step8Phase}
            step15Phase={step15Phase}
            isDark={isDark}
            progress={tutorialProgress}
            refs={{
              loginContainerRef,
              historySectionRef,
              searchInputRef,
              footerInstructionRef: step4FooterRef,
              backToBalanceBtnRef,
              monthlySpendingBtnRef,
              nearbyBtnRef,
            }}
            onInstructionClick={handleInstructionCardClick}
            onActionClick={tutorialStep === 15 ? handleStep15Action : handleStep8Action}
            onStart={handleStartTutorial}
            onComplete={handleCompleteTutorial}
            onReset={handleStartTutorial}
          />
        </div>

        <div
          ref={searchBoxRef}
          className={`relative transition-opacity ${
            isStep8NearbyTarget
              ? 'relative z-40'
              : isSectionLocked('search')
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          }`}
        >
          <div
            className={`relative flex items-center rounded-2xl border shadow-sm transition-all ${
              tutorialActive && tutorialStep === 3
                ? 'ring-2 ring-[#ccf244] border-[#ccf244]'
                : ''
            } ${
              isDark
                ? 'bg-[#1e2723] border-gray-800 focus-within:border-emerald-600'
                : 'bg-white border-gray-100 focus-within:border-emerald-500'
            }`}
          >
            <span className="pl-3.5 text-sm shrink-0">🔍</span>
            <input
              ref={searchInputRef}
              type="text"
              disabled={isStep8NearbyTarget}
              placeholder="Search transactions or locations..."
              value={searchQuery}
              onFocus={() => {
                if (!isStep8NearbyTarget && searchQuery.trim()) setIsSearchDropdownOpen(true)
              }}
              onChange={(e) => {
                const nextVal = e.target.value
                setSearchQuery(nextVal)
                setIsSearchDropdownOpen(Boolean(nextVal.trim()))
              }}
              onKeyDown={handleSearchKeyDown}
              className={`w-full min-w-0 px-3 py-3.5 text-xs bg-transparent focus:outline-none ${
                isStep8NearbyTarget ? 'opacity-45 cursor-not-allowed' : ''
              } ${isDark ? 'text-white placeholder-gray-500' : 'text-gray-900 placeholder-gray-400'}`}
            />
            {tutorialActive && tutorialStep === 3 && (
              <button
                type="button"
                onClick={handleTriggerTutorialSearch}
                className="px-3 py-1.5 mr-1.5 rounded-xl text-[11px] font-bold bg-[#ccf244] text-[#1a2e05] cursor-pointer shrink-0"
              >
                Search
              </button>
            )}
            {searchQuery && !isStep8NearbyTarget && (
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
              ref={nearbyBtnRef}
              href={isStep8NearbyTarget ? '/nearby?tutorial=1&step=9' : '/nearby'}
              onClick={handleNearbyClick}
              className={`px-3.5 py-3.5 rounded-r-2xl text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${
                isStep8NearbyTarget && step8Phase === 'nearby'
                  ? 'relative z-50 ring-4 ring-[#ccf244] bg-[#ccf244] text-[#1a2e05] font-extrabold scale-105'
                  : isDark
                  ? 'text-emerald-400 hover:bg-[#28342f]'
                  : 'text-emerald-800 hover:bg-gray-50'
              }`}
              title="Explore Nearby Places"
            >
              <span>📍</span>
              <span>Nearby</span>
            </Link>
          </div>

          {isSearchDropdownOpen && trimmedQuery && !isStep8NearbyTarget && (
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
                        historySectionRef.current?.scrollIntoView({ behavior: 'smooth' })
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

        {/* Top Badges: Currency & Monthly Spending */}
        <div
          className={`grid grid-cols-2 gap-3.5 transition-opacity ${
            isStep15MonthlySpending
              ? 'relative z-40'
              : tutorialActive
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          }`}
        >
          <div
            className={`relative min-w-0 ${
              isStep15MonthlySpending ? 'pointer-events-none opacity-45 select-none' : ''
            }`}
            ref={dropdownRef}
          >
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
            ref={monthlySpendingBtnRef}
            href={
              isStep15MonthlySpending
                ? `/spending?currency=${currency}&tutorial=1&step=15`
                : `/spending?currency=${currency}`
            }
            className={`w-full min-w-0 backdrop-blur-sm px-3.5 py-3 rounded-2xl border shadow-sm flex items-center gap-2.5 text-left transition-all cursor-pointer group ${
              isStep15MonthlySpending
                ? 'relative z-50 ring-4 ring-[#ccf244] bg-[#ccf244] text-[#1a2e05] font-extrabold scale-105'
                : isDark
                ? 'bg-[#1e2723]/90 border-gray-800 hover:bg-[#28342f]'
                : 'bg-white/85 border-gray-100 hover:bg-white'
            }`}
          >
            <div
              className="w-7 h-7 rounded-full p-0.5 flex items-center justify-center shrink-0"
              style={{ background: conicGradientStyle }}
            >
              <div
                className={`w-full h-full rounded-full ${isDark ? 'bg-[#1e2723]' : 'bg-white'}`}
              />
            </div>
            <div className="min-w-0 leading-tight">
              <p
                className={`text-xs font-semibold ${
                  isStep15MonthlySpending
                    ? 'text-[#1a2e05] font-extrabold'
                    : isDark
                    ? 'group-hover:text-emerald-400'
                    : 'group-hover:text-emerald-800'
                }`}
              >
                Monthly
              </p>
              <p
                className={`text-xs font-semibold ${
                  isStep15MonthlySpending
                    ? 'text-[#1a2e05] font-extrabold'
                    : isDark
                    ? 'group-hover:text-emerald-400'
                    : 'group-hover:text-emerald-800'
                }`}
              >
                spending
              </p>
            </div>
          </Link>
        </div>

        {/* Balance Card */}
        <div
          className={`bg-[#ccf244] rounded-3xl p-5 shadow-md shadow-lime-900/10 text-[#1a2e05] transition-all ${
            isStep15BackToBalance
              ? 'relative z-40 ring-4 ring-white'
              : tutorialActive
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          }`}
        >
          <div className="flex justify-between items-center text-xs font-medium text-[#465a12] mb-2">
            <button
              ref={backToBalanceBtnRef}
              type="button"
              onClick={() => {
                if (isStep15BackToBalance) {
                  handleConfirmBackToBalanceStep15()
                  return
                }
                setStep8Phase('nearby')
                nearbyBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
              className={`text-left hover:underline cursor-pointer ${
                isStep15BackToBalance
                  ? 'relative z-50 px-2.5 py-1 rounded-xl bg-[#1c2a23] text-[#ccf244] font-extrabold shadow-sm'
                  : ''
              }`}
            >
              {isStep15BackToBalance ? '← Back to Balance' : 'Available balance'}
            </button>
            <div className="flex items-center gap-1 whitespace-nowrap">
              <span>{currentMonthLabel}</span>
              <span>{'>'}</span>
            </div>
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

        {/* Savings Goals Banner */}
        <div
          ref={savingsGoalsBannerRef}
          className={`scroll-mt-6 space-y-2.5 transition-opacity ${
            isStep5GoalsTarget
              ? 'relative z-40'
              : isSectionLocked('goals')
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          }`}
        >
          {isStep5GoalsTarget && (
            <div
              className={`p-3.5 rounded-2xl border-2 flex items-center justify-between gap-2 shadow-md ${
                isDark
                  ? 'bg-[#1e2723] border-[#ccf244] text-white'
                  : 'bg-white border-[#ccf244] text-[#1c2a23]'
              }`}
            >
              <div className="min-w-0">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#ccf244] text-[#1a2e05]">
                  FROGGYBANK · STEP 5 OF 16
                </span>
                <p className="text-xs font-bold mt-1">
                  Tap &ldquo;Goals →&rdquo; to set up your Savings Goal
                </p>
              </div>
              <Link
                href="/goals?tutorial=1&step=5"
                onClick={prepareStep5Navigation}
                className="text-[11px] font-bold px-3 py-2 rounded-xl bg-[#ccf244] text-[#1a2e05] shrink-0"
              >
                Goals →
              </Link>
            </div>
          )}

          <Link
            href={isStep5GoalsTarget ? '/goals?tutorial=1&step=5' : '/goals'}
            onClick={isStep5GoalsTarget ? prepareStep5Navigation : undefined}
            className="block"
          >
            <div
              className={`animate-pulse-subtle px-4 py-3.5 rounded-3xl border shadow-sm flex items-center justify-between gap-3 ${
                isStep5GoalsTarget ? 'ring-2 ring-[#ccf244] border-[#ccf244]' : ''
              } ${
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
                <span
                  className={`text-[11px] font-bold px-3 py-2 rounded-xl bg-[#ccf244] text-[#1a2e05] border border-[#b2db2a] shadow-2xs flex items-center gap-1 whitespace-nowrap ${
                    isStep5GoalsTarget ? 'ring-2 ring-emerald-700 scale-105' : ''
                  }`}
                >
                  <span>Goals</span>
                  <span>→</span>
                </span>

                <div className="hidden sm:flex items-center gap-2 border-l border-stone-300/40 pl-2.5">
                  <div
                    className="w-7 h-7 aspect-square shrink-0 rounded-full p-[2.5px] flex items-center justify-center"
                    style={{
                      background: `conic-gradient(${getProgressColorHex(overallPercentage)} ${overallPercentage}%, #e5e7eb 0%)`,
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
        </div>

        <div
          ref={loginContainerRef}
          className={`space-y-3.5 pt-2 scroll-mt-6 transition-opacity ${
            isSectionLocked('login') ? 'pointer-events-none opacity-45 select-none' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-medium tracking-tight">New transaction</h3>
            <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-600 text-[11px] font-medium flex items-center gap-1 shrink-0">
              <span>!</span> Reminder 😋
            </span>
          </div>

          <form
            onSubmit={handleAddTransaction}
            className={`rounded-3xl p-5 border shadow-sm space-y-4 ${
              tutorialActive && tutorialStep === 1 ? 'ring-2 ring-[#ccf244]' : ''
            } ${isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'}`}
          >
            {tutorialActive && tutorialStep === 1 && (
              <div
                className={`min-h-9 px-3.5 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 ${
                  isDark ? 'bg-[#151c19] text-[#ccf244]' : 'bg-[#f4fce3] text-[#365314]'
                }`}
              >
                <span>
                  {!tutorialProgress.hasIncome
                    ? 'Step 1a: Log 1 Income first'
                    : 'Step 1b: Now log 1 Expense'}
                </span>
                <span className="text-[11px] opacity-80 shrink-0">
                  Income: {tutorialProgress.hasIncome ? '✓' : 'Pending'} · Expense:{' '}
                  {tutorialProgress.hasExpense ? '✓' : 'Pending'}
                </span>
              </div>
            )}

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
                className={`rounded-2xl px-4 py-3 flex items-center gap-2.5 border border-transparent focus-within:border-emerald-500/50 transition-all ${
                  isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                }`}
              >
                <span className="text-sm font-semibold text-gray-400 shrink-0">{currentSymbol}</span>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className={`w-full min-w-0 text-sm font-semibold bg-transparent focus:outline-none tabular-nums ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                />
              </div>
            </div>

            {type === 'expense' && (
              <div>
                <span className="block text-xs text-gray-400 mb-1.5 font-medium">Category</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { name: 'Groceries', icon: '🧺' },
                    { name: 'Food & drink', icon: '☕' },
                    { name: 'Transport', icon: '🚆' },
                    { name: 'Utilities', icon: '⚡' },
                    { name: 'Housing', icon: '🏠' },
                    { name: 'Entertainment', icon: '🎟️' },
                  ].map((item) => {
                    const isSelected = category === item.name
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => setCategory(item.name)}
                        className={`px-3 py-2.5 rounded-2xl text-xs font-medium flex items-center gap-2 transition-all border cursor-pointer ${
                          isSelected
                            ? isDark
                              ? 'bg-[#2a3832] border-emerald-500 text-white font-semibold'
                              : 'bg-[#e8f0eb] border-emerald-700/40 text-gray-900 font-semibold'
                            : isDark
                            ? 'bg-[#151c19] border-transparent text-gray-400 hover:bg-[#1a221e]'
                            : 'bg-[#f8f9f5] border-transparent text-gray-600 hover:bg-gray-100/70'
                        }`}
                      >
                        <span className="text-sm shrink-0">{item.icon}</span>
                        <span className="truncate">{item.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div>
              <span className="block text-xs text-gray-400 mb-1.5 font-medium">Note</span>
              <input
                type="text"
                placeholder="What was this for? (e.g. Nasi Lemak)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                className={`w-full px-4 py-3 rounded-2xl text-xs border border-transparent focus:border-emerald-500/50 focus:outline-none ${
                  isDark
                    ? 'bg-[#151c19] text-white placeholder-gray-500'
                    : 'bg-[#f8f9f5] text-gray-900 placeholder-gray-400'
                }`}
              />
            </div>

            <div>
              <span className="block text-xs text-gray-400 mb-1.5 font-medium">Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className={`w-full px-4 py-3 rounded-2xl text-xs border border-transparent focus:border-emerald-500/50 focus:outline-none ${
                  isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                }`}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`w-full py-3.5 px-4 rounded-2xl font-semibold text-xs shadow-sm transition-all cursor-pointer ${
                isDark
                  ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c] disabled:opacity-50'
                  : 'bg-[#1c2a23] text-white hover:bg-[#293d33] disabled:opacity-50'
              }`}
            >
              {loading ? 'Saving...' : 'Save transaction'}
            </button>
          </form>
        </div>

        <div
          ref={historySectionRef}
          className={`space-y-3.5 pt-2 scroll-mt-6 transition-opacity ${
            isSectionLocked('history') ? 'pointer-events-none opacity-45 select-none' : ''
          }`}
        >
          <div className="flex justify-between items-center gap-2">
            <h3 className="text-lg font-medium tracking-tight">Recent history</h3>
            <div className="flex items-center gap-2 shrink-0">
              {tutorialActive && tutorialStep === 4 && (
                <span className="px-2.5 py-1 rounded-full bg-[#ccf244] text-[#1a2e05] text-[10px] font-bold">
                  Step 4: Delete records
                </span>
              )}
              <span className="text-xs text-gray-400">{filteredTransactions.length} entries</span>
            </div>
          </div>

          <div
            className={`rounded-3xl p-4 border shadow-sm space-y-3 ${
              tutorialActive && (tutorialStep === 2 || tutorialStep === 4)
                ? 'ring-2 ring-[#ccf244]'
                : ''
            } ${isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'}`}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <div
                className={`rounded-2xl px-3 py-2 border ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-transparent'
                }`}
              >
                <span className="block text-[10px] text-gray-400 mb-0.5">Category</span>
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className={`w-full min-w-0 text-xs font-medium bg-transparent focus:outline-none cursor-pointer ${
                    isDark ? 'text-gray-200' : 'text-gray-700'
                  }`}
                >
                  <option value="all" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    All categories
                  </option>
                  <option value="Groceries" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Groceries
                  </option>
                  <option value="Food & drink" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Food &amp; drink
                  </option>
                  <option value="Transport" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Transport
                  </option>
                  <option value="Utilities" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Utilities
                  </option>
                  <option value="Housing" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Housing
                  </option>
                  <option value="Entertainment" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Entertainment
                  </option>
                  <option value="Savings Goals" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Savings Goals
                  </option>
                  <option value="Income" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Income
                  </option>
                </select>
              </div>

              <div
                className={`rounded-2xl px-3 py-2 border ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-transparent'
                }`}
              >
                <span className="block text-[10px] text-gray-400 mb-0.5">Period</span>
                <select
                  value={timePreset}
                  onChange={(e) => handleTimePresetChange(e.target.value)}
                  className={`w-full min-w-0 text-xs font-medium bg-transparent focus:outline-none cursor-pointer ${
                    isDark ? 'text-gray-200' : 'text-gray-700'
                  }`}
                >
                  <option value="all" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    All time
                  </option>
                  <option value="this_month" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    This month
                  </option>
                  <option value="last_month" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Last month
                  </option>
                  <option value="last_30" className={isDark ? 'bg-[#1e2723]' : 'bg-white'}>
                    Last 30 days
                  </option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div
                className={`rounded-2xl px-3 py-2 border ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-transparent'
                }`}
              >
                <span className="block text-[10px] text-gray-400 mb-0.5">From date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setTimePreset('custom')
                    setStartDate(e.target.value)
                  }}
                  className={`w-full min-w-0 text-xs font-medium bg-transparent focus:outline-none ${
                    isDark ? 'text-gray-200' : 'text-gray-700'
                  }`}
                />
              </div>

              <div
                className={`rounded-2xl px-3 py-2 border ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-transparent'
                }`}
              >
                <span className="block text-[10px] text-gray-400 mb-0.5">To date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setTimePreset('custom')
                    setEndDate(e.target.value)
                  }}
                  className={`w-full min-w-0 text-xs font-medium bg-transparent focus:outline-none ${
                    isDark ? 'text-gray-200' : 'text-gray-700'
                  }`}
                />
              </div>
            </div>

            {(searchQuery || filterCategory !== 'all' || startDate || endDate) && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setFilterCategory('all')
                    setTimePreset('all')
                    setStartDate('')
                    setEndDate('')
                  }}
                  className={`text-xs font-medium hover:underline cursor-pointer ${
                    isDark ? 'text-emerald-400' : 'text-emerald-800'
                  }`}
                >
                  Clear filters
                </button>
              </div>
            )}

            <div className="divide-y divide-gray-100/10 pt-1">
              {filteredTransactions.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-6">
                  No transactions match your current filter.
                </p>
              ) : (
                visibleTransactions.map((t) => {
                  const isInc = t.type === 'income'
                  const formattedDate = new Date(t.created_at).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  })
                  const convertedAmt = Math.abs(Number(t.amount) * currentRate)

                  return (
                    <div
                      key={t.id}
                      onClick={() => handleOpenTransactionDetail(t)}
                      className={`py-3.5 px-2 -mx-2 rounded-2xl flex items-center justify-between gap-3 transition-colors cursor-pointer group ${
                        isDark ? 'hover:bg-[#28342f]' : 'hover:bg-gray-50/80'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-base shrink-0 ${
                            isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                          }`}
                        >
                          {getCategoryIcon(t.category, t.type)}
                        </div>
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold truncate ${
                              isDark ? 'text-gray-200' : 'text-gray-800'
                            }`}
                          >
                            {t.description}
                          </p>
                          <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                            {t.category || 'General'} · {formattedDate}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            isInc
                              ? isDark
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                              : isDark
                              ? 'text-gray-100'
                              : 'text-gray-900'
                          }`}
                        >
                          {isInc ? '+' : '−'}
                          {currentSymbol}
                          {convertedAmt.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDelete(t.id)
                          }}
                          className="text-gray-400 hover:text-rose-500 text-xs p-1 transition-colors cursor-pointer"
                          title="Delete transaction"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {filteredTransactions.length > INITIAL_HISTORY_LIMIT && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowAllHistory((prev) => !prev)}
                  className={`w-full py-2.5 px-4 rounded-2xl text-xs font-semibold border transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-[#151c19] border-gray-800 text-gray-200 hover:bg-[#1e2723]'
                      : 'bg-[#f8f9f5] border-gray-200 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {showAllHistory
                    ? `Show less (latest ${INITIAL_HISTORY_LIMIT})`
                    : `Show more (${remainingTransactionsCount} more)`}
                </button>
              </div>
            )}

            {tutorialActive && tutorialStep === 4 && (
              <div
                ref={step4FooterRef}
                className={`mt-3 p-3.5 rounded-2xl border-2 space-y-1.5 ${
                  isDark
                    ? 'bg-[#151c19] border-[#ccf244] text-white'
                    : 'bg-[#f7fce8] border-[#b2db2a] text-[#1a2e05]'
                }`}
              >
                <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#ccf244] text-[#1a2e05]">
                  FroggyBank · Step 4 of 16 · Delete Entries
                </span>
                <p className="text-xs font-bold">
                  Tap a transaction to view details, then click ✕ to delete entries until Recent history is empty ({filteredTransactions.length} left).
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Transaction Detail Modal */}
      {selectedTransaction && (
        <div
          onClick={handleCloseTransactionDetail}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 border shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-200 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-start gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                    isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                  }`}
                >
                  {getCategoryIcon(selectedTransaction.category, selectedTransaction.type)}
                </div>
                <div className="min-w-0">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                      selectedTransaction.type === 'income'
                        ? isDark
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                        : isDark
                        ? 'bg-rose-950 text-rose-300'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {selectedTransaction.type}
                  </span>
                  <h3 className="text-base font-bold mt-1 truncate">
                    {selectedTransaction.description}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseTransactionDetail}
                className="text-gray-400 hover:text-gray-200 text-sm p-1 cursor-pointer shrink-0"
                aria-label="Close transaction detail"
              >
                ✕
              </button>
            </div>

            <div className={`p-4 rounded-2xl ${isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'}`}>
              <p className="text-xs text-gray-400 mb-1">Amount ({currency})</p>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  selectedTransaction.type === 'income'
                    ? isDark
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : isDark
                    ? 'text-gray-100'
                    : 'text-gray-900'
                }`}
              >
                {selectedTransaction.type === 'income' ? '+' : '−'}
                {currentSymbol}
                {(Math.abs(Number(selectedTransaction.amount)) * currentRate).toLocaleString(
                  'en-US',
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }
                )}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-gray-500/10">
                <span className="text-gray-400">Category</span>
                <span className="font-semibold">{selectedTransaction.category || 'General'}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-gray-500/10">
                <span className="text-gray-400">Date &amp; Time</span>
                <span className="font-semibold">
                  {new Date(selectedTransaction.created_at).toLocaleString('en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5">
                <span className="text-gray-400">Base Amount (MYR)</span>
                <span className="font-semibold tabular-nums">
                  RM{Number(selectedTransaction.amount).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleDelete(selectedTransaction.id)}
                className="flex-1 py-2.5 px-3 rounded-2xl text-xs font-semibold bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer"
              >
                Delete entry
              </button>
              <button
                type="button"
                onClick={handleCloseTransactionDetail}
                className={`flex-1 py-2.5 px-3 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                    : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
                }`}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GPS Disabled Prompt Modal */}
      {isGpsPromptOpen && (
        <div
          onClick={() => setIsGpsPromptOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 border shadow-2xl space-y-4 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center text-xl shrink-0">
                  📍
                </div>
                <div>
                  <h3 className="text-base font-bold">GPS Location is Off</h3>
                  <p className="text-xs text-gray-400 mt-0.5">Nearby places &amp; geofencing</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGpsPromptOpen(false)}
                className="text-gray-400 hover:text-gray-200 text-sm p-1 cursor-pointer"
                aria-label="Close GPS prompt"
              >
                ✕
              </button>
            </div>

            <p className={`text-xs leading-relaxed ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
              Turn on GPS location tracking to view nearby places and receive automatic expense
              reminders when entering or leaving pinned spots.
            </p>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsGpsPromptOpen(false)}
                className={`flex-1 py-2.5 px-3 rounded-2xl text-xs font-semibold border transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-[#151c19] border-gray-800 text-gray-300 hover:bg-[#24302b]'
                    : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Keep Off
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserGpsEnabled(true)
                  setIsGpsPromptOpen(false)
                  showToast('GPS location tracking turned on.', 'GPS Enabled')
                  router.push('/nearby')
                }}
                className="flex-1 py-2.5 px-3 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#d8fa5c] transition-colors cursor-pointer"
              >
                Turn On GPS
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {isProfileOpen && (
        <div
          onClick={() => {
            setIsProfileOpen(false)
            setIsEditingName(false)
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 border shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-200 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 ${
                    isDark ? 'bg-[#28342f] text-[#ccf244]' : 'bg-[#e8ece5] text-[#1c2a23]'
                  }`}
                >
                  {userInitials}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-base font-bold truncate">{displayName}</h3>
                    <button
                      type="button"
                      onClick={() => {
                        setNameInput(displayName)
                        setIsEditingName((prev) => !prev)
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer shrink-0 ${
                        isDark
                          ? 'bg-[#151c19] text-gray-300 hover:bg-[#28342f]'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {isEditingName ? 'Cancel' : 'Edit name'}
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 truncate mt-0.5">
                    {user?.email || 'Signed in account'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false)
                  setIsEditingName(false)
                }}
                className="text-gray-400 hover:text-gray-200 text-sm p-1 cursor-pointer shrink-0"
                aria-label="Close profile modal"
              >
                ✕
              </button>
            </div>

            {isEditingName && (
              <form
                onSubmit={handleSaveDisplayName}
                className={`p-3 rounded-2xl border space-y-2.5 ${
                  isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#f8f9f5] border-gray-200/80'
                }`}
              >
                <label className="block text-[11px] font-medium text-gray-400">
                  Display name
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Enter your name"
                    maxLength={40}
                    required
                    className={`flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none ${
                      isDark
                        ? 'bg-[#1e2723] border-gray-700 text-white'
                        : 'bg-white border-gray-200 text-gray-900'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={savingProfile || !nameInput.trim()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                      isDark
                        ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                        : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
                    }`}
                  >
                    {savingProfile ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            )}

            <div className={`p-3.5 rounded-2xl space-y-2.5 ${isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'}`}>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-400">Status</span>
                <span className="font-semibold">{roleStatus}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {ROLE_OPTIONS.map((roleOpt) => {
                  const selected = roleStatus === roleOpt
                  return (
                    <button
                      key={roleOpt}
                      type="button"
                      onClick={() => handleSelectRoleStatus(roleOpt)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
                        selected
                          ? isDark
                            ? 'bg-[#ccf244] text-[#121815] font-bold'
                            : 'bg-[#1c2a23] text-white font-semibold'
                          : isDark
                          ? 'bg-[#1e2723] text-gray-300 hover:bg-[#28342f]'
                          : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200/70'
                      }`}
                    >
                      {roleOpt}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className={`p-4 rounded-2xl space-y-3 text-xs ${isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'}`}>
              <div className="flex justify-between items-center py-1 border-b border-gray-500/10">
                <span className="text-gray-400">Member Since</span>
                <span className="font-semibold">{formattedMemberSince}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-500/10">
                <span className="text-gray-400">Transactions Logged</span>
                <span className="font-semibold tabular-nums">{transactions.length}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-400">Active Savings Goals</span>
                <span className="font-semibold tabular-nums">{goals.length}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsProfileOpen(false)
                setIsEditingName(false)
              }}
              className={`w-full py-2.5 px-4 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                  : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
              }`}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div
          onClick={() => setIsSettingsOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-6 border shadow-2xl space-y-6 animate-in fade-in zoom-in-95 duration-200 ${
              isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-white border-gray-100 text-gray-900'
            }`}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Settings</h3>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="text-gray-400 hover:text-gray-200 text-sm p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-xs text-gray-400 font-medium">Appearance</span>
              <div className={`grid grid-cols-2 p-1 rounded-2xl gap-1 ${isDark ? 'bg-[#151c19]' : 'bg-[#f5f6f2]'}`}>
                <button
                  type="button"
                  onClick={() => handleThemeChange('light')}
                  className={`py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    !isDark
                      ? 'bg-white text-gray-900 shadow-xs font-semibold'
                      : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <span>☀️</span> Light
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChange('dark')}
                  className={`py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isDark
                      ? 'bg-[#28342f] text-white shadow-xs font-semibold'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <span>🌙</span> Dark
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs text-gray-400 font-medium">GPS Location Tracking</span>
              <div
                className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 ${
                  isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold">Location &amp; Geofence Alerts</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {isGpsEnabled ? 'Active for nearby reminders' : 'Paused — nearby map locked'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleGps}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    isGpsEnabled
                      ? isDark
                        ? 'bg-[#28342f] text-emerald-400 hover:bg-[#32423c]'
                        : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#d8fa5c]'
                  }`}
                >
                  {isGpsEnabled ? 'Turn Off' : 'Turn On'}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs text-gray-400 font-medium">Push Notifications</span>
              <div
                className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 ${
                  isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold">Expense &amp; Goal Reminders</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {isPushEnabled ? 'Active on this device' : 'Not enabled'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTogglePush}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    isPushEnabled
                      ? isDark
                        ? 'bg-[#28342f] text-rose-400 hover:bg-[#32423c]'
                        : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                      : isDark
                      ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                      : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
                  }`}
                >
                  {isPushEnabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-500/10 space-y-2.5">
              {user ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-2.5 px-4 rounded-2xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors text-center cursor-pointer"
                >
                  Sign out
                </button>
              ) : (
                <Link
                  href="/auth"
                  className={`block w-full text-center py-2.5 px-4 rounded-2xl text-xs font-semibold transition-colors ${
                    isDark
                      ? 'bg-[#ccf244] text-[#121815] hover:bg-[#d8fa5c]'
                      : 'bg-[#1c2a23] text-white hover:bg-[#293d33]'
                  }`}
                >
                  Sign In / Sign Up
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Frog Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-sm pointer-events-none animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div
            className={`rounded-2xl p-3.5 border shadow-xl flex items-center gap-3 ${
              isDark
                ? 'bg-[#1e2723]/95 border-emerald-500/30 text-white backdrop-blur-md'
                : 'bg-white/95 border-gray-200/80 text-gray-900 backdrop-blur-md'
            }`}
          >
            <img
              src={toast.iconSrc || FROG_TOAST_LOGO}
              alt="FroggyBank"
              className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-xs bg-[#ccf244]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold leading-tight">{toast.title}</p>
              <p className="text-[11px] text-gray-400 truncate mt-0.5">{toast.message}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}