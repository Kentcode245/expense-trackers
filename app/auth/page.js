'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

const SAVED_ACCOUNTS_KEY = 'frog_saved_accounts'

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

  // Fast Login Saved Accounts
  const [savedAccounts, setSavedAccounts] = useState([])
  const [saveForFastLogin, setSaveForFastLogin] = useState(true)

  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [infoMsg, setInfoMsg] = useState('')

  const router = useRouter()

  const syncAndroidActiveAccount = (userEmail) => {
    const clean = userEmail?.trim()?.toLowerCase()
    if (
      clean &&
      typeof window !== 'undefined' &&
      window.AndroidApp &&
      typeof window.AndroidApp.setActiveAccountEmail === 'function'
    ) {
      window.AndroidApp.setActiveAccountEmail(clean)
    }
  }

  const persistSavedAccount = (userEmail, userName, userPassword = '', existingList = savedAccounts) => {
    const cleanEmail = userEmail.trim().toLowerCase()
    const updated = [
      {
        email: cleanEmail,
        name: userName || cleanEmail.split('@')[0],
        token: userPassword ? btoa(userPassword) : '',
        lastUsed: Date.now(),
      },
      ...existingList.filter((acc) => acc.email !== cleanEmail),
    ].slice(0, 5)

    setSavedAccounts(updated)
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
  }

  useEffect(() => {
    let currentSaved = []
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            currentSaved = parsed
            setSavedAccounts(parsed)
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }

    // Complete Magic Link sign-in when user returns from email link
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session?.user?.email) {
        const signedInEmail = session.user.email.toLowerCase()
        const metaName = session.user.user_metadata?.display_name
        persistSavedAccount(signedInEmail, metaName, '', currentSaved)
        syncAndroidActiveAccount(signedInEmail)
        router.push('/')
      }
    })

    return () => {
      authListener?.subscription?.unsubscribe()
    }
  }, [router])

  const removeSavedAccount = (e, targetEmail) => {
    e.stopPropagation()
    const updated = savedAccounts.filter((acc) => acc.email !== targetEmail)
    setSavedAccounts(updated)
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
  }

  const handleFastLogin = async (account) => {
    setErrorMsg('')
    setInfoMsg('')
    setEmail(account.email)

    if (account.token) {
      setLoading(true)
      try {
        const decodedPassword = atob(account.token)
        const { data, error } = await supabase.auth.signInWithPassword({
          email: account.email,
          password: decodedPassword,
        })

        if (error) {
          setErrorMsg('Saved password expired. Enter your password or send a magic sign-in link.')
          setPassword('')
          setLoading(false)
          return
        }

        persistSavedAccount(
          account.email,
          data?.user?.user_metadata?.display_name || account.name,
          decodedPassword
        )
        syncAndroidActiveAccount(account.email)
        router.push('/')
      } catch {
        setErrorMsg('Could not complete fast login. Please enter your password.')
      } finally {
        setLoading(false)
      }
    }
  }

  const handleAuth = async (e) => {
    e.preventDefault()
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
        setErrorMsg(signUpError.message)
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
      syncAndroidActiveAccount(email)
      alert('Account created successfully!')
      router.push('/')
    } else if (mode === 'login') {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (signInError) {
        setErrorMsg(signInError.message)
      } else {
        if (saveForFastLogin) {
          persistSavedAccount(
            email,
            data?.user?.user_metadata?.display_name,
            password
          )
        }
        syncAndroidActiveAccount(email)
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
      setErrorMsg(error.message)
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
          <div className="w-12 h-12 rounded-2xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center text-xl font-bold mx-auto mb-3 shadow-md">
            🌿
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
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

        {/* In-App Fast Login Switcher */}
        {mode === 'login' && savedAccounts.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              Fast Login
            </p>
            <div className="space-y-1.5">
              {savedAccounts.map((acc) => (
                <div
                  key={acc.email}
                  onClick={() => handleFastLogin(acc)}
                  className="flex items-center justify-between p-2.5 rounded-2xl bg-[#f8f9f5] hover:bg-[#eef4dc] border border-gray-200/70 transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center text-xs font-bold shrink-0">
                      {(acc.name || acc.email)[0]?.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1c2a23] truncate">
                        {acc.name}
                      </p>
                      <p className="text-[11px] text-gray-500 truncate">
                        {acc.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-[#1a2e05] border border-gray-200">
                      {acc.token ? 'Tap to Login' : 'Fill'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => removeSavedAccount(e, acc.email)}
                      title="Remove saved account"
                      className="text-gray-400 hover:text-rose-500 text-xs px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs text-center font-medium">
            {errorMsg}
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

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Email Address
              </label>
              <input
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-gray-500">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot')
                      setErrorMsg('')
                      setInfoMsg('')
                      setLinkSent(false)
                    }}
                    className="text-[11px] font-semibold text-[#4d6b08] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="******"
                className="w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none bg-[#f8f9f5] text-gray-900"
                required
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveForFastLogin}
                onChange={(e) => setSaveForFastLogin(e.target.checked)}
                className="accent-[#ccf244] w-3.5 h-3.5 rounded cursor-pointer"
              />
              Save account for 1-tap fast login
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer shadow-md disabled:opacity-50"
            >
              {loading
                ? 'Processing...'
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