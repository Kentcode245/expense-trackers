'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import 'leaflet/dist/leaflet.css'

const PROMPT_COOLDOWN_MS = 5 * 60 * 1000 // 5 minutes per place + enter/exit event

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

function mapOsmCategory(tags = {}) {
  if (tags.shop === 'supermarket' || tags.shop === 'groceries' || tags.shop === 'convenience') {
    return 'Groceries'
  }
  if (tags.amenity === 'cafe' || tags.amenity === 'restaurant' || tags.amenity === 'fast_food') {
    return 'Food & drink'
  }
  if (tags.shop === 'mall' || tags.shop === 'department_store') {
    return 'Shopping'
  }
  return 'Other'
}

export default function NearbyPlacesPage() {
  const [user, setUser] = useState(null)
  const [theme, setTheme] = useState(getInitialTheme)
  const [searchQuery, setSearchQuery] = useState('')
  const [radiusMeters, setRadiusMeters] = useState(300)
  const [coords, setCoords] = useState({ lat: 3.1285, lng: 101.6708 })
  const [gpsStatus, setGpsStatus] = useState('Default: Bangsar, KL (waiting for GPS...)')
  const [savedPlaces, setSavedPlaces] = useState([])
  const [nearbyPlaces, setNearbyPlaces] = useState([])
  const [loadingPlaces, setLoadingPlaces] = useState(false)
  const [pinningId, setPinningId] = useState(null)
  const [statusMsg, setStatusMsg] = useState('')
  const [activePrompt, setActivePrompt] = useState(null)

  const insideStateRef = useRef({})
  const lastAlertTimeRef = useRef({})
  const savedPlacesRef = useRef([])
  const hasCenteredOnceRef = useRef(false)

  const mapContainerRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const layersGroupRef = useRef(null)
  const leafletRef = useRef(null)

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
    async function initSession() {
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
    initSession()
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

      if (wasInsideBefore === undefined) {
        insideStateRef.current[key] = isInsideNow
        continue
      }

      if (isInsideNow && !wasInsideBefore) {
        insideStateRef.current[key] = true
        const alertKey = `${key}:enter`
        if (now - (lastAlertTimeRef.current[alertKey] || 0) >= PROMPT_COOLDOWN_MS) {
          lastAlertTimeRef.current[alertKey] = now
          setActivePrompt({
            type: 'enter',
            place,
            distance,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })
        }
      } else if (!isInsideNow && wasInsideBefore) {
        insideStateRef.current[key] = false
        const alertKey = `${key}:exit`
        if (now - (lastAlertTimeRef.current[alertKey] || 0) >= PROMPT_COOLDOWN_MS) {
          lastAlertTimeRef.current[alertKey] = now
          setActivePrompt({
            type: 'exit',
            place,
            distance,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })
        }
      }
    }
  }, [])

  // Continuous movement tracking via native/WebView geolocation
  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('Geolocation not supported')
      return
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        setCoords({ lat: latitude, lng: longitude })
        setGpsStatus(`Live GPS (±${Math.round(accuracy || 0)} m)`)
        evaluateGeofences(latitude, longitude)
      },
      (err) => {
        setGpsStatus(`Fallback location · ${err.message}`)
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

  useEffect(() => {
    evaluateGeofences(coords.lat, coords.lng)
  }, [savedPlaces, coords.lat, coords.lng, evaluateGeofences])

  // Fetch nearby stores, cafes, and malls from Overpass API
  useEffect(() => {
    let cancelled = false

    async function loadOverpassPlaces() {
      setLoadingPlaces(true)
      const query = `
        [out:json][timeout:15];
        (
          node["shop"~"supermarket|convenience|mall"](around:${radiusMeters},${coords.lat},${coords.lng});
          node["amenity"~"cafe|restaurant|fast_food"](around:${radiusMeters},${coords.lat},${coords.lng});
        );
        out body 30;
      `

      try {
        const res = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          body: query,
        })
        const json = await res.json()
        if (cancelled) return

        const elements = (json.elements || [])
          .filter((el) => el.tags && el.tags.name && el.lat && el.lon)
          .map((el) => ({
            id: `osm-${el.id}`,
            name: el.tags.name,
            category: mapOsmCategory(el.tags),
            lat: el.lat,
            lng: el.lon,
            distance: Math.round(getDistanceMeters(coords.lat, coords.lng, el.lat, el.lon)),
          }))
          .sort((a, b) => a.distance - b.distance)

        setNearbyPlaces(elements)
      } catch (err) {
        console.error('Overpass fetch error:', err)
      } finally {
        if (!cancelled) setLoadingPlaces(false)
      }
    }

    loadOverpassPlaces()
    return () => {
      cancelled = true
    }
  }, [coords.lat, coords.lng, radiusMeters])

  // Render Leaflet map with Geoapify tiles + visual radius zones
  useEffect(() => {
    let active = true

    async function renderMap() {
      if (!mapContainerRef.current) return

      if (!leafletRef.current) {
        const L = (await import('leaflet')).default
        leafletRef.current = L
      }

      const L = leafletRef.current
      if (!active) return

      const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
      const tileUrl = apiKey
        ? `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${apiKey}`
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'

      if (!mapInstanceRef.current) {
        mapInstanceRef.current = L.map(mapContainerRef.current).setView([coords.lat, coords.lng], 16)
        L.tileLayer(tileUrl, {
          attribution: apiKey
            ? 'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | &copy; OpenStreetMap'
            : '&copy; OpenStreetMap contributors',
          maxZoom: 20,
        }).addTo(mapInstanceRef.current)
        layersGroupRef.current = L.layerGroup().addTo(mapInstanceRef.current)
        hasCenteredOnceRef.current = true
      } else if (!hasCenteredOnceRef.current) {
        mapInstanceRef.current.setView([coords.lat, coords.lng], 16)
        hasCenteredOnceRef.current = true
      }

      const group = layersGroupRef.current
      group.clearLayers()

      // Current user position + discovery radius circle
      L.circleMarker([coords.lat, coords.lng], {
        radius: 8,
        color: '#1c2a23',
        weight: 2,
        fillColor: '#ccf244',
        fillOpacity: 1,
      })
        .bindPopup('You are here')
        .addTo(group)

      L.circle([coords.lat, coords.lng], {
        radius: radiusMeters,
        color: '#84cc16',
        weight: 2,
        fillColor: '#ccf244',
        fillOpacity: 0.14,
      }).addTo(group)

      // Saved places + individual geofence radius circles
      savedPlaces.forEach((place) => {
        const pLat = Number(place.latitude)
        const pLng = Number(place.longitude)
        const pRad = Number(place.radius_meters || 60)
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) return

        L.circleMarker([pLat, pLng], {
          radius: 7,
          color: '#14532d',
          weight: 2,
          fillColor: '#22c55e',
          fillOpacity: 0.95,
        })
          .bindPopup(`<b>Saved: ${place.place_name}</b><br/>Geofence: ${pRad}m`)
          .addTo(group)

        L.circle([pLat, pLng], {
          radius: pRad,
          color: '#22c55e',
          weight: 1.5,
          dashArray: '4 4',
          fillColor: '#22c55e',
          fillOpacity: 0.1,
        }).addTo(group)
      })

      // Nearby Overpass stores / cafes / malls
      nearbyPlaces.forEach((place) => {
        L.circleMarker([place.lat, place.lng], {
          radius: 5,
          color: '#1e293b',
          weight: 1.5,
          fillColor: '#38bdf8',
          fillOpacity: 0.9,
        })
          .bindPopup(`<b>${place.name}</b><br/>${place.category} · ${place.distance}m`)
          .addTo(group)
      })
    }

    renderMap()
    return () => {
      active = false
    }
  }, [coords.lat, coords.lng, radiusMeters, savedPlaces, nearbyPlaces])

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [])

  const handlePinPlace = async (place) => {
    if (!user) {
      setStatusMsg('Please sign in first to pin places.')
      return
    }

    setPinningId(place.id)
    setStatusMsg('')

    const { error } = await supabase.from('saved_places').insert([
      {
        user_id: user.id,
        place_name: place.name,
        category: place.category,
        latitude: place.lat,
        longitude: place.lng,
        radius_meters: 60,
      },
    ])

    setPinningId(null)

    if (error) {
      setStatusMsg(`Could not pin place: ${error.message}`)
    } else {
      setStatusMsg(`Pinned "${place.name}" (${place.category})`)
      fetchSavedPlaces(user.id)
    }
  }

  const filteredPlaces = nearbyPlaces.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      p.category.toLowerCase().includes(searchQuery.trim().toLowerCase())
  )

  const isDark = theme === 'dark'

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-24 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-white text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-4 pt-6 space-y-5">
        <Link
          href="/"
          className={`text-xs font-semibold flex items-center gap-1 ${
            isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
          }`}
        >
          ← Back to Balance
        </Link>

        <div>
          <h1 className="text-2xl font-bold tracking-tight">Live map &amp; nearby places</h1>
          <p className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            Live movement via Leaflet + Geoapify, radius zones, and entry/exit prompts.
          </p>
        </div>

        {/* Location-Based Enter / Exit Prompt */}
        {activePrompt && (
          <div className="rounded-3xl p-4 bg-[#ccf244] text-[#1a2e05] space-y-2.5 shadow-md">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider">
              <span>
                {activePrompt.type === 'enter' ? 'Entered spending spot' : 'Left spending spot'}
              </span>
              <span>{activePrompt.timestamp}</span>
            </div>
            <p className="text-sm font-bold">
              {activePrompt.type === 'enter'
                ? `Arrived at ${activePrompt.place.place_name} (${activePrompt.distance} m)`
                : `Left ${activePrompt.place.place_name} (${activePrompt.distance} m)`}
            </p>
            <div className="flex gap-2">
              <Link
                href="/"
                className="flex-1 text-center py-2.5 rounded-xl text-xs font-bold bg-[#1c2a23] text-[#ccf244]"
              >
                Log expense
              </Link>
              <button
                type="button"
                onClick={() => setActivePrompt(null)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[#1a2e05]/10 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div
            className={`px-4 py-2.5 rounded-2xl text-xs font-semibold border ${
              isDark
                ? 'bg-[#1e2723] border-emerald-700/40 text-emerald-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {statusMsg}
          </div>
        )}

        {/* Search & Radius Controls */}
        <div
          className={`rounded-3xl p-4 border shadow-xs space-y-3 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
          }`}
        >
          <input
            type="text"
            placeholder="Filter nearby stores, cafes, or malls..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full p-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none ${
              isDark ? 'bg-[#151c19] text-white' : 'bg-gray-100 text-gray-900'
            }`}
          />

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-gray-400 font-medium truncate">{gpsStatus}</span>
            <select
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(Number(e.target.value))}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer shrink-0 ${
                isDark ? 'bg-[#151c19] text-emerald-300' : 'bg-gray-100 text-gray-800'
              }`}
            >
              <option value={150}>150 m radius</option>
              <option value={300}>300 m radius</option>
              <option value={500}>500 m radius</option>
            </select>
          </div>
        </div>

        {/* Live Leaflet + Geoapify Map */}
        <div
          className={`rounded-3xl p-3 border space-y-2.5 ${
            isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#f7f8f4] border-[#eaebe5]'
          }`}
        >
          <div className="flex justify-between items-center px-1">
            <span className="text-[10px] font-bold tracking-wider uppercase text-gray-400">
              Live Map · Leaflet + Geoapify
            </span>
            <span className="text-[10px] text-gray-400">
              {savedPlaces.length} saved · {filteredPlaces.length} nearby
            </span>
          </div>

          <div
            ref={mapContainerRef}
            className="h-64 w-full rounded-2xl overflow-hidden border border-black/10 z-0"
          />
        </div>

        {/* Nearby Places List */}
        <div className="space-y-2.5">
          <h2 className="text-sm font-bold tracking-tight">Nearby Stores &amp; Malls</h2>
          {loadingPlaces ? (
            <p className="text-xs text-gray-400 py-4 text-center">Scanning nearby places...</p>
          ) : filteredPlaces.length === 0 ? (
            <div
              className={`rounded-3xl p-5 border text-center text-xs text-gray-400 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
              }`}
            >
              No matching places found within {radiusMeters}m. Try increasing the radius.
            </div>
          ) : (
            filteredPlaces.map((place) => {
              const alreadyPinned = savedPlaces.some(
                (sp) => sp.place_name.toLowerCase() === place.name.toLowerCase()
              )
              return (
                <div
                  key={place.id}
                  className={`rounded-3xl p-4 border shadow-xs flex items-center justify-between gap-3 ${
                    isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
                  }`}
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">{place.name}</h3>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      {place.category} · {place.distance} m away
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={alreadyPinned || pinningId === place.id}
                    onClick={() => handlePinPlace(place)}
                    className={`px-3.5 py-2 rounded-2xl text-xs font-bold shrink-0 transition-all cursor-pointer ${
                      alreadyPinned
                        ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                        : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431]'
                    }`}
                  >
                    {alreadyPinned ? 'Pinned ✓' : pinningId === place.id ? 'Pinning...' : 'Pin place'}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </main>
    </div>
  )
}