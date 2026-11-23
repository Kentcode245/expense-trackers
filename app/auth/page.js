'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

export default function AuthPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  
  // Onboarding Fields
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState('Student')
  const [startingBalance, setStartingBalance] = useState('')

  const [isSignUp, setIsSignUp] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  
  // Theme State — Initialized safely via function initializer to prevent flash (Untouched)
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

  const isDark = theme === 'dark'
  const router = useRouter()

  const handleAuth = async (e) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg('')

    if (isSignUp) {
      const parsedBalance = parseFloat(startingBalance) || 0

      // Pass user onboarding fields directly into Supabase Auth metadata options
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName || email.split('@')[0],
            role: role,
            starting_balance: parsedBalance,
          }
        }
      })

      if (signUpError) {
        setErrorMsg(signUpError.message)
        setLoading(false)
        return
      }

      // If session exists immediately, insert starting balance transaction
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

      alert('Account created successfully!')
      router.push('/')
    } else {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (signInError) {
        setErrorMsg(signInError.message)
      } else {
        router.push('/')
      }
    }
    setLoading(false)
  }

  return (
    <div
      className={`min-h-screen flex items-center justify-center font-sans antialiased p-4 transition-colors duration-300 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-[#f8f9f5] text-[#1c2a23]'
      }`}
    >
      <div
        className={`w-full max-w-sm rounded-3xl p-6 border shadow-xl space-y-6 ${
          isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-white border-gray-100'
        }`}
      >
        <div className="text-center space-y-1">
          <div className="w-12 h-12 rounded-2xl bg-[#ccf244] text-[#1a2e05] flex items-center justify-center text-xl font-bold mx-auto mb-3 shadow-md">
            🌿
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isSignUp ? 'Create an Account' : 'Welcome Back'}
          </h1>
          <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            {isSignUp ? 'Start your proactive financial tracking journey.' : 'Sign in to access your personal dashboard.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs text-center font-medium">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleAuth} className="space-y-4">
          {isSignUp && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">What would you like to be called?</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Kent Loon"
                  className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Are you a student or employee?</label>
                <div className={`grid grid-cols-2 p-1 rounded-2xl text-xs font-medium ${isDark ? 'bg-[#151c19]' : 'bg-[#f8f9f5]'}`}>
                  <button
                    type="button"
                    onClick={() => setRole('Student')}
                    className={`py-2 rounded-xl transition-all cursor-pointer ${
                      role === 'Student' ? 'bg-[#ccf244] text-[#1a2e05] font-bold shadow-sm' : 'text-gray-400'
                    }`}
                  >
                    Student 🎓
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('Employee')}
                    className={`py-2 rounded-xl transition-all cursor-pointer ${
                      role === 'Employee' ? 'bg-[#ccf244] text-[#1a2e05] font-bold shadow-sm' : 'text-gray-400'
                    }`}
                  >
                    Employee 💼
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Starting Available Balance</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={startingBalance}
                  onChange={(e) => setStartingBalance(e.target.value)}
                  placeholder="0.00"
                  className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                    isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
                  }`}
                  required
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-400 mb-1">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
              }`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-400 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="******"
              className={`w-full border border-transparent rounded-2xl p-3 text-xs focus:outline-none ${
                isDark ? 'bg-[#151c19] text-white' : 'bg-[#f8f9f5] text-gray-900'
              }`}
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#ccf244] text-[#1a2e05] py-3.5 rounded-2xl text-xs font-bold hover:bg-[#bce431] transition-all cursor-pointer shadow-md disabled:opacity-50"
          >
            {loading ? 'Processing...' : isSignUp ? 'Sign Up' : 'Log In'}
          </button>
        </form>

        <div className="text-center pt-2">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp)
              setErrorMsg('')
              setEmail('')
              setPassword('')
              setStartingBalance('')
            }}
            className={`text-xs font-medium hover:underline cursor-pointer ${
              isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            {isSignUp ? 'Already have an account? Log In' : "Don't have an account? Sign Up"}
          </button>
        </div>
      </div>
    </div>
  )
}