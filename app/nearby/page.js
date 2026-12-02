'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'

const PROMPT_COOLDOWN_MS = 5 * 60 * 1000 // 5 minutes before re-alerting the same enter/exit event

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
}

function getInitialTheme() {
  if (typeof window === 'undefined') return 'light'
  return localStorage.getItem('app_theme') || 'light'
}

function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export default function NearbyPlacesPage() {
  const [user, setUser] = useState(null)
  const [theme, setTheme] = useState(getInitialTheme)
  const [searchQuery, setSearchQuery] = useState('')
  const [savedPlaces, setSavedPlaces] = useState([])
  const [currentCoords, setCurrentCoords] = useState(null)
  const [gpsStatus, setGpsStatus] = useState('Waiting for GPS...')
  const [activePrompt, setActivePrompt] = useState(null) // { type: 'enter' | 'exit', place, distance }
  const [recentEvents, setRecentEvents] = useState([])

  // Tracks whether the user is currently inside each place's geofence: { [placeId]: boolean }
  const insideStateRef = useRef({})
  // Tracks last prompt timestamp per `${placeId}:${type}` to avoid noisy duplicate triggers
  const lastAlertTimeRef = useRef({})
  const savedPlacesRef = useRef([])

  useEffect(() => {
    savedPlacesRef.current = savedPlaces
  }, [savedPlaces])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const savedTheme =
      localStorage.getItem(getThemeKey(user?.id)) ||
      localStorage.getItem('app_theme') ||
      'light'
    setTheme(savedTheme)
  }, [user?.id])

  const fetchSavedPlaces = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from('saved_places')
      .select('*')
      .eq('user_id', userId)

    if (!error && data) {
      setSavedPlaces(data)
    }
  }, [])

  useEffect(() => {
    async function getUser() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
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
  }, [fetchSavedPlaces])

  const evaluateGeofences = useCallback((lat, lng) => {
    const places = savedPlacesRef.current
    if (!places || places.length === 0) return

    const now = Date.now()

    for (const place of places) {
      const pLat = Number(place.latitude)
      const pLng = Number(place.longitude)
      const radius = Number(place.radius_meters || 60)

      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue

      const key = String(place.id ?? `${place.place_name}-${pLat}-${pLng}`)
      const distance = Math.round(getDistanceMeters(lat, lng, pLat, pLng))
      const isInsideNow = distance <= radius
      const wasInsideBefore = insideStateRef.current[key]

      // Initialize baseline state on first reading without firing a false entry prompt
      if (wasInsideBefore === undefined) {
        insideStateRef.current[key] = isInsideNow
        continue
      }

      if (isInsideNow && !wasInsideBefore) {
        insideStateRef.current[key] = true
        const alertKey = `${key}:enter`
        if (now - (lastAlertTimeRef.current[alertKey] || 0) >= PROMPT_COOLDOWN_MS) {
          lastAlertTimeRef.current[alertKey] = now
          const eventItem = {
            id: `${now}-${key}-enter`,
            type: 'enter',
            place,
            distance,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }
          setActivePrompt(eventItem)
          setRecentEvents((prev) => [eventItem, ...prev.slice(0, 4)])
        }
      } else if (!isInsideNow && wasInsideBefore) {
        insideStateRef.current[key] = false
        const alertKey = `${key}:exit`
        if (now - (lastAlertTimeRef.current[alertKey] || 0) >= PROMPT_COOLDOWN_MS) {
          lastAlertTimeRef.current[alertKey] = now
          const eventItem = {
            id: `${now}-${key}-exit`,
            type: 'exit',
            place,
            distance,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }
          setActivePrompt(eventItem)
          setRecentEvents((prev) => [eventItem, ...prev.slice(0, 4)])
        }
      }
    }
  }, [])

  // Watch live device movement continuously
  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('Geolocation not supported on this device')
      return
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        setCurrentCoords({
          lat: latitude,
          lng: longitude,
          accuracy: Math.round(accuracy || 0),
        })
        setGpsStatus(`Live GPS (±${Math.round(accuracy || 0)} m)`)
        evaluateGeofences(latitude, longitude)
      },
      (err) => {
        setGpsStatus(`GPS unavailable: ${err.message}`)
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    )

    return () => {
      navigator.geolocation.clearWatch(watchId)
    }
  }, [evaluateGeofences])

  // Re-evaluate immediately if savedPlaces updates while coordinates are already known
  useEffect(() => {
    if (currentCoords) {
      evaluateGeofences(currentCoords.lat, currentCoords.lng)
    }
  }, [savedPlaces, currentCoords, evaluateGeofences])

  const placesWithDistance = savedPlaces
    .map((place) => {
      const pLat = Number(place.latitude)
      const pLng = Number(place.longitude)
      const radius = Number(place.radius_meters || 60)
      const distance =
        currentCoords && Number.isFinite(pLat) && Number.isFinite(pLng)
          ? Math.round(getDistanceMeters(currentCoords.lat, currentCoords.lng, pLat, pLng))
          : null

      return {
        ...place,
        radius,
        distance,
        isInside: distance !== null ? distance <= radius : false,
      }
    })
    .filter((place) => {
      const q = searchQuery.trim().toLowerCase()
      if (!q) return true
      return (
        (place.place_name || '').toLowerCase().includes(q) ||
        (place.category || '').toLowerCase().includes(q)
      )
    })
    .sort((a, b) => {
      if (a.distance === null) return 1
      if (b.distance === null) return -1
      return a.distance - b.distance
    })

  const nearestPlace = placesWithDistance[0] || null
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
          <h1 className="text-2xl font-bold tracking-tight">Location prompts</h1>
          <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            Detects when you enter or leave saved spending spots like groceries, cafes, and malls.
          </p>
        </div>

        {/* Live GPS Status Pill */}
        <div
          className={`rounded-3xl p-4 border shadow-xs flex items-center justify-between gap-2 text-xs ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
          }`}
        >
          <span className="font-semibold">{gpsStatus}</span>
          <span className="text-[11px] text-gray-400">
            {currentCoords
              ? `${currentCoords.lat.toFixed(4)}, ${currentCoords.lng.toFixed(4)}`
              : '—'}
          </span>
        </div>

        {/* Active Enter / Exit Location Prompt Card */}
        {activePrompt ? (
          <div className="rounded-3xl p-5 bg-[#ccf244] text-[#1a2e05] space-y-3 shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase tracking-wider">
                {activePrompt.type === 'enter' ? 'Entered spending spot' : 'Left spending spot'}
              </p>
              <span className="text-[10px] font-bold opacity-80">{activePrompt.timestamp}</span>
            </div>

            <div>
              <h3 className="text-base font-bold">
                {activePrompt.type === 'enter'
                  ? `You arrived at ${activePrompt.place.place_name}`
                  : `You left ${activePrompt.place.place_name}`}
              </h3>
              <p className="text-xs opacity-90 mt-0.5">
                {activePrompt.place.category || 'Spending spot'} · {activePrompt.distance} m away
                {activePrompt.type === 'enter'
                  ? ' — ready to log a quick expense?'
                  : ' — did you pick up anything before heading out?'}
              </p>
            </div>

            <div className="flex gap-2">
              <Link
                href="/"
                className="flex-1 text-center py-3 rounded-2xl text-xs font-bold bg-[#1c2a23] text-[#ccf244] hover:bg-black transition-all"
              >
                Log expense
              </Link>
              <button
                type="button"
                onClick={() => setActivePrompt(null)}
                className="px-4 py-3 rounded-2xl text-xs font-bold bg-[#1a2e05]/10 text-[#1a2e05] hover:bg-[#1a2e05]/20 transition-all cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`rounded-3xl p-5 border space-y-2 ${
              isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#f7f8f4] border-[#eaebe5]'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Geofence Monitor Active
            </p>
            <p className="text-xs font-semibold">
              {nearestPlace && nearestPlace.distance !== null
                ? nearestPlace.isInside
                  ? `Inside ${nearestPlace.place_name} (${nearestPlace.distance} m / ${nearestPlace.radius} m zone)`
                  : `Nearest spot: ${nearestPlace.place_name} (${nearestPlace.distance} m away)`
                : 'Pin or save places to start enter/exit prompts.'}
            </p>
          </div>
        )}

        {/* Search / Filter Saved Places */}
        <div
          className={`rounded-3xl p-5 border shadow-xs space-y-2 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
          }`}
        >
          <label className="block text-xs font-semibold text-gray-400">
            Filter tracked spots
          </label>
          <input
            type="text"
            placeholder="Groceries, cafe, mall, or place name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full p-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none ${
              isDark ? 'bg-[#151c19] text-white' : 'bg-gray-100 text-gray-900'
            }`}
          />
        </div>

        {/* Tracked Saved Places List */}
        <div className="space-y-2.5">
          <h2 className="text-sm font-bold tracking-tight">
            Tracked Spending Locations ({placesWithDistance.length})
          </h2>

          {placesWithDistance.length === 0 ? (
            <div
              className={`rounded-3xl p-5 border text-xs text-gray-400 space-y-3 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
              }`}
            >
              <p>No saved places yet. Quick-pin a sample spot below to test enter/exit detection.</p>
              <button
                type="button"
                onClick={async () => {
                  if (!user) return alert('Please login first')
                  const lat = currentCoords?.lat ?? 3.1285
                  const lng = currentCoords?.lng ?? 101.6708
                  const { error } = await supabase.from('saved_places').insert([
                    {
                      user_id: user.id,
                      place_name: 'Sample Grocer',
                      category: 'Groceries',
                      latitude: lat,
                      longitude: lng,
                      radius_meters: 60,
                    },
                  ])
                  if (!error) fetchSavedPlaces(user.id)
                }}
                className="w-full py-3 rounded-2xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] transition-all cursor-pointer"
              >
                Pin sample spot at current location
              </button>
            </div>
          ) : (
            placesWithDistance.map((place) => (
              <div
                key={place.id ?? `${place.place_name}-${place.latitude}`}
                className={`rounded-3xl p-4 border shadow-xs flex items-center justify-between gap-3 ${
                  isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
                }`}
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">{place.place_name}</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {place.category || 'General'} · Radius {place.radius} m
                    {place.distance !== null ? ` · ${place.distance} m away` : ''}
                  </p>
                </div>

                <span
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 ${
                    place.isInside
                      ? 'bg-[#ccf244] text-[#1a2e05]'
                      : isDark
                      ? 'bg-[#151c19] text-gray-400'
                      : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {place.isInside ? 'Inside' : 'Outside'}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Recent Enter / Exit History */}
        {recentEvents.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Recent Enter / Exit Triggers
            </h2>
            {recentEvents.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-2xl px-4 py-2.5 border text-xs flex items-center justify-between ${
                  isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
                }`}
              >
                <span>
                  <strong>{ev.type === 'enter' ? 'Entered' : 'Left'}</strong> {ev.place.place_name} (
                  {ev.distance} m)
                </span>
                <span className="text-[11px] text-gray-400">{ev.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}