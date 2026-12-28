'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

const SAVED_ACCOUNTS_KEY = 'frog_saved_accounts'

const formatAuthError = (message = '') => {
  const normalized = message.toLowerCase()
  if (normalized.includes('invalid login credentials')) {
    return 'Incorrect email or password. Check your spelling, or verify your email if you just signed up.'
  }
  if (normalized.includes('email not confirmed')) {
    return 'Please check your inbox (and spam folder) to verify your account before logging in.'
  }
  return message || 'Incorrect email or password. Please try again.'
}

export default function AuthPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Onboarding Fields
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState('Student')
  const [startingBalance, setStartingBalance] = useState('')

  // Modes: 'login' | 'signup' | 'forgot'
  const [mode, setMode] = useState('login')
  const [linkSent, setLinkSent] = useState(false)

  // Fast Login Saved Accounts & Dropdown State
  const [savedAccounts, setSavedAccounts] = useState([])
  const savedAccountsRef = useRef([])
  const [saveForFastLogin, setSaveForFastLogin] = useState(true)
  const [showAccountDropdown, setShowAccountDropdown] = useState(false)
  const emailBoxRef = useRef(null)

  // Per-email server-reported lockout state
  const [lockedEmails, setLockedEmails] = useState({})
  const [nowTs, setNowTs] = useState(() => Date.now())

  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [infoMsg, setInfoMsg] = useState('')

  const router = useRouter()

  const normalizedEmail = email.trim().toLowerCase()
  const activeLockUntil = lockedEmails[normalizedEmail] || 0
  const lockSecondsLeft = Math.max(0, Math.ceil((activeLockUntil - nowTs) / 1000))
  const isEmailLocked = lockSecondsLeft > 0

  // Red box message: live countdown when locked, otherwise latest errorMsg
  const displayedError =
    mode === 'login' && isEmailLocked
      ? `This email account has been locked due to failed attempts. Try again in ${lockSecondsLeft}s.`
      : errorMsg

  useEffect(() => {
    savedAccountsRef.current = savedAccounts
  }, [savedAccounts])

  useEffect(() => {
    const hasActiveLock = Object.values(lockedEmails).some((ts) => ts > Date.now())
    if (!hasActiveLock) return

    const timer = setInterval(() => {
      setNowTs(Date.now())
    }, 1000)

    return () => clearInterval(timer)
  }, [lockedEmails])

  const syncAndroidActiveAccount = useCallback((userEmail, userName = '') => {
    const cleanEmail = userEmail?.trim()?.toLowerCase()
    if (!cleanEmail || typeof window === 'undefined' || !window.AndroidApp) return

    try {
      if (typeof window.AndroidApp.setActiveAccountEmail === 'function') {
        window.AndroidApp.setActiveAccountEmail(cleanEmail)
      }
      const cleanName = userName?.trim()
      if (cleanName && typeof window.AndroidApp.setActiveAccountName === 'function') {
        window.AndroidApp.setActiveAccountName(cleanEmail, cleanName)
      }
    } catch (err) {
      console.error('Failed to sync active account to AndroidApp:', err)
    }
  }, [])

  const persistSavedAccount = useCallback(
    (userEmail, userName, userPassword = '', existingList = savedAccountsRef.current) => {
      const cleanEmail = userEmail.trim().toLowerCase()
      const updated = [
        {
          email: cleanEmail,
          name: userName || cleanEmail.split('@')[0],
          token: userPassword ? btoa(userPassword) : '',
          lastUsed: Date.now(),
        },
        ...existingList.filter((acc) => acc.email !== cleanEmail),
      ].slice(0, 20)

      savedAccountsRef.current = updated
      setSavedAccounts(updated)
      if (typeof window !== 'undefined') {
        localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
      }
    },
    []
  )

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            savedAccountsRef.current = parsed
            setSavedAccounts(parsed)
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session?.user?.email) {
        const signedInEmail = session.user.email.toLowerCase()
        const metaName = session.user.user_metadata?.display_name || ''
        persistSavedAccount(signedInEmail, metaName, '')
        syncAndroidActiveAccount(signedInEmail, metaName)
        router.push('/')
      }
    })

    const handleOutsideClick = (e) => {
      if (emailBoxRef.current && !emailBoxRef.current.contains(e.target)) {
        setShowAccountDropdown(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)

    return () => {
      authListener?.subscription?.unsubscribe()
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [router, persistSavedAccount, syncAndroidActiveAccount])

  const loginWithRateLimit = async (targetEmail, targetPassword) => {
    const cleanEmail = targetEmail.trim().toLowerCase()
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: targetPassword }),
    })

    const payload = await res.json().catch(() => ({}))

    if (!res.ok) {
      if (res.status === 429 && payload.lockedUntil) {
        setNowTs(Date.now())
        setLockedEmails((prev) => ({ ...prev, [cleanEmail]: payload.lockedUntil }))
      }
      return {
        error: {
          ...payload,
          status: res.status,
        },
      }
    }

    if (payload.session?.access_token && payload.session?.refresh_token) {
      await supabase.auth.setSession({
        access_token: payload.session.access_token,
        refresh_token: payload.session.refresh_token,
      })
    }

    setLockedEmails((prev) => {
      if (!prev[cleanEmail]) return prev
      const next = { ...prev }
      delete next[cleanEmail]
      return next
    })

    return { data: payload }
  }

  const removeSavedAccount = (e, targetEmail) => {
    e.stopPropagation()
    const updated = savedAccounts.filter((acc) => acc.email !== targetEmail)
    savedAccountsRef.current = updated
    setSavedAccounts(updated)
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
  }

  const handleSelectSavedAccount = async (account) => {
    setShowAccountDropdown(false)
    setErrorMsg('')
    setInfoMsg('')
    setEmail(account.email)

    const cleanAccountEmail = account.email.trim().toLowerCase()
    const accountLockUntil = lockedEmails[cleanAccountEmail] || 0
    if (accountLockUntil > Date.now()) {
      setNowTs(Date.now())
      return
    }

    if (account.token) {
      setLoading(true)
      try {
        const decodedPassword = atob(account.token)
        const { data, error } = await loginWithRateLimit(account.email, decodedPassword)

        if (error) {
          if (!error.lockedUntil) {
            const remainingText =
              typeof error.attemptsRemaining === 'number'
                ? ` (${error.attemptsRemaining} ${
                    error.attemptsRemaining === 1 ? 'attempt' : 'attempts'
                  } left before lock)`
                : ''
            setErrorMsg(
              `Saved password is incorrect or expired.${remainingText} Enter your password or send a magic sign-in link.`
            )
          }
          setPassword('')
          setLoading(false)
          return
        }

        const resolvedName = data?.user?.user_metadata?.display_name || account.name || ''
        persistSavedAccount(account.email, resolvedName, decodedPassword)
        syncAndroidActiveAccount(account.email, resolvedName)
        router.push('/')
      } catch {
        setErrorMsg('Could not complete fast login. Please enter your password.')
      } finally {
        setLoading(false)
      }
    }
  }

  const filteredAccounts = savedAccounts.filter((acc) => {
    const query = email.trim().toLowerCase()
    if (!query) return true
    return (
      acc.email.toLowerCase().includes(query) ||
      (acc.name && acc.name.toLowerCase().includes(query))
    )
  })

  const handleAuth = async (e) => {
    e.preventDefault()
    setShowAccountDropdown(false)
    setLoading(true)
    setErrorMsg('')
    setInfoMsg('')

    if (mode === 'signup') {
      const parsedBalance = parseFloat(startingBalance) || 0
      const chosenName = displayName || email.split('@')[0]

      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: chosenName,
            role: role,
            starting_balance: parsedBalance,
          },
        },
      })

      if (signUpError) {
        setErrorMsg(formatAuthError(signUpError.message))
        setLoading(false)
        return
      }

      const userId = data?.user?.id
      if (userId && parsedBalance > 0) {
        const { error: txError } = await supabase.from('transactions').insert([
          {
            user_id: userId,
            description: 'Initial Starting Balance',
            amount: parsedBalance,
            type: 'income',
            category: 'Income',
            created_at: new Date().toISOString(),
          },
        ])

        if (txError) {
          console.error('Starting balance transaction error:', txError.message)
        }
      }

      if (saveForFastLogin) {
        persistSavedAccount(email, chosenName, password)
      }
      syncAndroidActiveAccount(email, chosenName)
      alert('Account created successfully!')
      router.push('/')
    } else if (mode === 'login') {
      if (isEmailLocked) {
        setLoading(false)
        return
      }

      const { data, error: signInError } = await loginWithRateLimit(email, password)

      if (signInError) {
        if (!signInError.lockedUntil) {
          const baseMsg = formatAuthError(signInError.error)
          const remainingText =
            typeof signInError.attemptsRemaining === 'number'
              ? ` (${signInError.attemptsRemaining} ${
                  signInError.attemptsRemaining === 1 ? 'attempt' : 'attempts'
                } left before lock)`
              : ''
          setErrorMsg(`${baseMsg}${remainingText}`)
        }
      } else {
        const resolvedName = data?.user?.user_metadata?.display_name || ''
        if (saveForFastLogin) {
          persistSavedAccount(email, resolvedName, password)
        }
        syncAndroidActiveAccount(email, resolvedName)
        router.push('/')
      }
    }

    setLoading(false)
  }

  const handleSendMagicLink = async (e) => {
    e.preventDefault()
    if (!email.trim()) {
      setErrorMsg('Please enter your email address first.')
      return
    }

    setLoading(true)
    setErrorMsg('')
    setInfoMsg('')

    const cleanEmail = email.trim().toLowerCase()
    const redirectUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/auth`
        : undefined

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: redirectUrl,
      },
    })

    if (error) {
      setErrorMsg(formatAuthError(error.message))
    } else {
      setLinkSent(true)
      setInfoMsg(`Sign-in link sent to ${cleanEmail}. Open your email and tap "Sign in" to log in.`)
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen flex items-center justify-center font-sans antialiased p-4 bg-[#f8f9f5] text-[#1c2a23]">
      <div className="w-full max-w-sm rounded-3xl p-6 border shadow-xl space-y-5 bg-white border-gray-100">
        {/* Header */}
        <div className="text-center space-y-1">
          <div className="w-16 h-16 rounded-2xl bg-[#ccf244] flex items-center justify-center mx-auto mb-3 shadow-md overflow-hidden p-1.5">
            <img
              src="/frog_logo_512.png"
              alt="FrogExpenseTrack logo"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight whitespace-nowrap">
            {mode === 'signup'
              ? 'Create an Account'
              : mode === 'forgot'
              ? 'Magic Link Sign-In'
              : 'Welcome Back'}
          </h1>
          <p className="text-xs text-gray-500">
            {mode === 'signup'
              ? 'Start your proactive financial tracking journey.'
              : mode === 'forgot'
              ? 'Forgot your password? Get a one-tap sign-in link via email.'
              : 'Sign in to access your personal dashboard.'}
          </p>
        </div>

        {displayedError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs text-center font-medium">
            {displayedError}
          </div>
        )}

        {infoMsg && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-xs text-center font-medium">
            {infoMsg}
          </div>
        )}

        {/* Magic Link Flow (Forgot Password / Passwordless Email Sign-In) */}
        {mode === 'forgot' ? (
          <form onSubmit={handleSendMagicLink} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer shadow-md disabled:opacity-50"
            >
              {loading
                ? 'Sending Link...'
                : linkSent
                ? 'Resend Sign-In Link'
                : 'Send Sign-In Link'}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login')
                  setLinkSent(false)
                  setErrorMsg('')
                  setInfoMsg('')
                }}
                className="text-xs font-medium text-gray-500 hover:text-gray-900 hover:underline cursor-pointer"
              >
                ← Back to Password Login
              </button>
            </div>
          </form>
        ) : (
          /* Standard Login / Sign Up Form */
          <form onSubmit={handleAuth} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    What would you like to be called?
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Kent Loon"
                    className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Are you a student or employee?
                  </label>
                  <div className="grid grid-cols-2 p-1 rounded-2xl text-xs font-medium bg-[#f8f9f5]">
                    <button
                      type="button"
                      onClick={() => setRole('Student')}
                      className={`py-2 rounded-xl transition-all cursor-pointer ${
                        role === 'Student'
                          ? 'bg-[#ccf244] text-[#1a2e05] font-bold shadow-sm'
                          : 'text-gray-500'
                      }`}
                    >
                      Student 🎓
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('Employee')}
                      className={`py-2 rounded-xl transition-all cursor-pointer ${
                        role === 'Employee'
                          ? 'bg-[#ccf244] text-[#1a2e05] font-bold shadow-sm'
                          : 'text-gray-500'
                      }`}
                    >
                      Employee 💼
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Starting Available Balance
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={startingBalance}
                    onChange={(e) => setStartingBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                    required
                  />
                </div>
              </>
            )}

            {/* Email Input with Dropdown Fast Login */}
            <div ref={emailBoxRef} className="relative">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-gray-500">
                  Email Address
                </label>
                {mode === 'login' && savedAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAccountDropdown((prev) => !prev)}
                    className="text-[11px] font-semibold text-[#4d6b08] hover:underline cursor-pointer"
                  >
                    {showAccountDropdown ? 'Hide list' : `Saved (${savedAccounts.length})`}
                  </button>
                )}
              </div>

              <input
                type="email"
                autoComplete="off"
                value={email}
                onFocus={() => {
                  if (mode === 'login' && savedAccounts.length > 0) {
                    setShowAccountDropdown(true)
                  }
                }}
                onClick={() => {
                  if (mode === 'login' && savedAccounts.length > 0) {
                    setShowAccountDropdown(true)
                  }
                }}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (mode === 'login' && savedAccounts.length > 0) {
                    setShowAccountDropdown(true)
                  }
                }}
                placeholder="you@example.com"
                className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                required
              />

              {mode === 'login' && showAccountDropdown && filteredAccounts.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 z-30 max-h-48 overflow-y-auto rounded-2xl bg-white border border-gray-200 shadow-lg divide-y divide-gray-100">
                  {filteredAccounts.map((acc) => (
                    <div
                      key={acc.email}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        handleSelectSavedAccount(acc)
                      }}
                      className="flex items-center justify-between px-3 py-2.5 hover:bg-[#f8f9f5] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center text-[11px] font-bold shrink-0">
                          {(acc.name || acc.email)[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1c2a23] truncate">
                            {acc.email}
                          </p>
                          <p className="text-[10px] text-gray-400 truncate">
                            {acc.name} · {acc.token ? '1-tap login' : 'Fill email'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          removeSavedAccount(e, acc.email)
                        }}
                        title="Remove saved account"
                        className="text-gray-400 hover:text-rose-500 text-xs px-1.5 py-0.5 cursor-pointer shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Password Input with Forgot Password underneath */}
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="******"
                className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                required
              />
              {mode === 'login' && (
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot')
                      setShowAccountDropdown(false)
                      setErrorMsg('')
                      setInfoMsg('')
                      setLinkSent(false)
                    }}
                    className="text-[11px] font-semibold text-[#4d6b08] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveForFastLogin}
                onChange={(e) => setSaveForFastLogin(e.target.checked)}
                className="accent-[#ccf244] w-3.5 h-3.5 rounded cursor-pointer"
              />
              Save account for fast login
            </label>

            <button
              type="submit"
              disabled={loading || (mode === 'login' && isEmailLocked)}
              className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer shadow-md disabled:opacity-50"
            >
              {loading
                ? 'Processing...'
                : mode === 'login' && isEmailLocked
                ? `Locked (${lockSecondsLeft}s)`
                : mode === 'signup'
                ? 'Sign Up'
                : 'Log In'}
            </button>
          </form>
        )}

        {mode !== 'forgot' && (
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'signup' ? 'login' : 'signup')
                setShowAccountDropdown(false)
                setErrorMsg('')
                setInfoMsg('')
                setEmail('')
                setPassword('')
                setStartingBalance('')
              }}
              className="text-xs font-medium text-gray-500 hover:text-gray-900 hover:underline cursor-pointer"
            >
              {mode === 'signup'
                ? 'Already have an account? Log In'
                : "Don't have an account? Sign Up"}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
