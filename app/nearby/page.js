'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function getInitialTheme() {
  if (typeof window === 'undefined') return 'light'
  return localStorage.getItem('app_theme') || 'light'
}

export default function NearbyPlacesPage() {
  const [user, setUser] = useState(null)
  const [theme, setTheme] = useState(getInitialTheme)
  const [searchQuery, setSearchQuery] = useState('')
  const [savedPlaces, setSavedPlaces] = useState([])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const savedTheme =
      localStorage.getItem(getThemeKey(user?.id)) ||
      localStorage.getItem('app_theme') ||
      'light'
    setTheme(savedTheme)
  }, [user?.id])

  useEffect(() => {
    async function getUser() {
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        setUser(session.user)
        const userTheme =
          localStorage.getItem(getThemeKey(session.user.id)) ||
          localStorage.getItem('app_theme') ||
          'light'
        setTheme(userTheme)
        fetchSavedPlaces(session.user.id)
      }
    }
    getUser()
  }, [])

  async function fetchSavedPlaces(userId) {
    const { data } = await supabase.from('saved_places').select('*').eq('user_id', userId)
    if (data) setSavedPlaces(data)
  }

  const isDark = theme === 'dark'

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-20 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-white text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-6 space-y-6">

        {/* Back Link */}
        <Link
          href="/"
          className={`text-xs font-semibold flex items-center gap-1 ${
            isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
          }`}
        >
          ← Back to Balance
        </Link>

        {/* Heading */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Nearby places</h1>
          <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            Find your everyday stops. Keep the details close.
          </p>
        </div>

        {/* Search Bar Box */}
        <div
          className={`rounded-3xl p-5 border shadow-xs space-y-2 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
          }`}
        >
          <label className="block text-xs font-semibold text-gray-400">Search for a store</label>
          <input
            type="text"
            placeholder="Village Grocer"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full p-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none ${
              isDark ? 'bg-[#151c19] text-white' : 'bg-gray-100 text-gray-900'
            }`}
          />
          <p className="text-[10px] text-gray-400">Sample results near Bangsar, Kuala Lumpur</p>
        </div>

        {/* Map Preview Mock */}
        <div
          className={`rounded-3xl p-4 border space-y-3 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#f7f8f4] border-[#eaebe5]'
          }`}
        >
          <div className="flex justify-between items-center">
            <span className="text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-xl bg-gray-200/60 text-gray-600">
              MAP PREVIEW
            </span>
          </div>

          <div
            className={`h-36 rounded-2xl relative overflow-hidden flex items-center justify-center border ${
              isDark ? 'bg-[#151c19] border-gray-800' : 'bg-[#eef2e6] border-emerald-950/5'
            }`}
          >
            {/* Mock Radar Circle */}
            <div className="absolute w-24 h-24 rounded-full bg-[#ccf244]/20 border-2 border-[#ccf244] flex items-center justify-center">
              <div className="w-4 h-4 rounded-full bg-[#1c2a23] border-2 border-[#ccf244] animate-ping" />
            </div>
          </div>

          <div
            className={`p-3 rounded-2xl text-xs font-semibold flex justify-between items-center ${
              isDark ? 'bg-[#151c19] text-white' : 'bg-white text-gray-800'
            }`}
          >
            <span>You · Bangsar</span>
            <span className="text-[10px] text-gray-400 font-normal">100 m discovery radius</span>
          </div>
        </div>

        {/* Geofence Active Alert Card */}
        <div className="rounded-3xl p-5 bg-[#ccf244] text-[#1a2e05] space-y-3 shadow-md">
          <p className="text-[10px] font-extrabold uppercase tracking-wider">When you&apos;re close</p>
          <div>
            <h3 className="text-base font-bold">Village Grocer is nearby</h3>
            <p className="text-xs opacity-90 mt-0.5">80 m away · Tap below to explore this store.</p>
          </div>
          <button
            type="button"
            onClick={() => alert('Exploring store details...')}
            className="w-full py-3.5 rounded-2xl text-xs font-bold bg-[#1c2a23] text-[#ccf244] hover:bg-black transition-all cursor-pointer shadow-md"
          >
            View store details
          </button>
        </div>

        {/* Store Pin Card */}
        <div
          className={`rounded-3xl p-5 border shadow-sm space-y-4 ${
            isDark ? 'bg-[#1e2723] border-gray-800 text-white' : 'bg-[#fcfdfa] border-[#eaebe5] text-gray-900'
          }`}
        >
          <div>
            <h3 className="text-xl font-bold tracking-tight">Village Grocer</h3>
            <p className="text-xs text-gray-400 mt-0.5">Groceries · Bangsar Village</p>
            <p className="text-xs font-semibold text-emerald-500 mt-2">80 m away · About 1 min walk</p>
          </div>

          <button
            type="button"
            onClick={async () => {
              if (!user) return alert('Please login first')
              const { error } = await supabase.from('saved_places').insert([
                {
                  user_id: user.id,
                  place_name: 'Village Grocer',
                  category: 'Groceries',
                  latitude: 3.1285,
                  longitude: 101.6708,
                  radius_meters: 60,
                },
              ])
              if (error) alert('Error: ' + error.message)
              else {
                alert('Successfully pinned Village Grocer! 📍🐸')
                fetchSavedPlaces(user.id)
              }
            }}
            className="w-full py-3.5 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] transition-all cursor-pointer shadow-md"
          >
            Pin this place
          </button>
        </div>

      </main>
    </div>
  )
}

