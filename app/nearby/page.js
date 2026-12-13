'use client'

import { useState, useEffect, useRef, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import FirstTimeTutorial from '@/components/FirstTimeTutorial'
import 'leaflet/dist/leaflet.css'

const INITIAL_VISIBLE_SEARCH_RESULTS = 5
const MAX_SEARCH_RESULTS = 10
const FROG_TOAST_LOGO = '/frog_logo_512.png'
const INTERSECTION_STORAGE_PREFIX = 'frog_gps_intersecting_'
const LAST_REAL_GPS_KEY = 'frog_last_real_gps'
const TUTORIAL_TARGET_QUERY = 'IOI Mall Puchong'

const PIN_CATEGORIES = [
  'Food & drink',
  'Shopping',
  'Groceries',
  'Sports',
  'Transport',
  'Entertainment',
  'Other',
]

function getTutorialStepKey(userId) {
  return userId ? `frog_tutorial_step_${userId}` : null
}

function isPlaceActive(place) {
  if (!place) return true
  if (typeof place.is_active === 'boolean') return place.is_active
  if (typeof place.active === 'boolean') return place.active
  return true
}

function getThemeKey(userId) {
  return userId ? `app_theme_${userId}` : 'app_theme'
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

function getInitialTheme() {
  if (typeof window === 'undefined') return 'light'
  return localStorage.getItem('app_theme') || 'light'
}

function readLastRealGps() {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(LAST_REAL_GPS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const lat = Number(parsed?.lat)
    const lng = Number(parsed?.lng)
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng }
    }
  } catch {
    // Ignore storage errors
  }
  return null
}

function writeLastRealGps(lat, lng) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LAST_REAL_GPS_KEY, JSON.stringify({ lat, lng }))
  } catch {
    // Ignore storage errors
  }
}

function readPersistedIntersectionMap(userId) {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(`${INTERSECTION_STORAGE_PREFIX}${userId || 'guest'}`)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function writePersistedIntersectionMap(userId, mapObj) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(
      `${INTERSECTION_STORAGE_PREFIX}${userId || 'guest'}`,
      JSON.stringify(mapObj)
    )
  } catch {
    // Ignore storage quota errors
  }
}

function notifyAndroidGeofenceTransition(type, placeName, distanceMeters) {
  if (typeof window === 'undefined') return
  const bridge = window.AndroidApp
  if (!bridge || typeof bridge.showNotification !== 'function') return
  const distText = Number.isFinite(distanceMeters) ? ` (${distanceMeters}m)` : ''
  const message =
    type === 'enter'
      ? `You entered ${placeName}${distText} — tap to log your expense.`
      : `You left ${placeName}${distText} — tap to log your expenses!`
  try {
    bridge.showNotification('FroggyBank 🐸', message)
  } catch {
    // Ignore bridge errors in browser
  }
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

function isGpsCircleIntersectingSpot(
  gpsLat,
  gpsLng,
  gpsRadiusMeters,
  spotLat,
  spotLng,
  spotRadiusMeters
) {
  const centerDist = getDistanceMeters(gpsLat, gpsLng, spotLat, spotLng)
  const combinedRadius =
    Math.max(0, Number(gpsRadiusMeters || 0)) + Math.max(0, Number(spotRadiusMeters || 0))
  return {
    intersecting: centerDist <= combinedRadius,
    distanceMeters: Math.round(centerDist),
    combinedRadiusMeters: Math.round(combinedRadius),
  }
}

function normalizePlaceName(name = '') {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function deduplicatePlaces(places = [], maxSameSpotMeters = 100) {
  const unique = []

  for (const place of places) {
    const lat = Number(place.lat)
    const lng = Number(place.lng)
    const normName = normalizePlaceName(place.name)

    const isDuplicate = unique.some((existing) => {
      if (existing.id && place.id && existing.id === place.id) return true

      const exLat = Number(existing.lat)
      const exLng = Number(existing.lng)
      const hasCoords =
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Number.isFinite(exLat) &&
        Number.isFinite(exLng)

      if (!hasCoords) {
        return existing.normName && normName && existing.normName === normName
      }

      const dist = getDistanceMeters(lat, lng, exLat, exLng)
      if (dist <= maxSameSpotMeters) return true
      if (existing.normName && normName && existing.normName === normName && dist <= 500) {
        return true
      }

      return false
    })

    if (!isDuplicate) {
      unique.push({ ...place, normName })
    }
  }

  return unique
}

function mapOsmCategory(tags = {}) {
  if (tags.shop === 'supermarket' || tags.shop === 'groceries' || tags.shop === 'convenience') {
    return 'Groceries'
  }
  if (tags.amenity === 'cafe' || tags.amenity === 'restaurant' || tags.amenity === 'fast_food') {
    return 'Food & drink'
  }
  if (tags.amenity === 'cinema' || tags.amenity === 'karaoke' || tags.leisure === 'bowling_alley') {
    return 'Entertainment'
  }
  if (tags.shop === 'mall' || tags.shop === 'department_store') {
    return 'Shopping'
  }
  return 'Other'
}

function inferCategoryFromText(text = '') {
  const lower = text.toLowerCase()
  if (
    lower.includes('cinema') ||
    lower.includes('tgv') ||
    lower.includes('gsc') ||
    lower.includes('movie') ||
    lower.includes('karaoke') ||
    lower.includes('bowling') ||
    lower.includes('arcade') ||
    lower.includes('concert') ||
    text.includes('电影') ||
    text.includes('電影') ||
    text.includes('影院') ||
    text.includes('唱K') ||
    text.includes('卡拉OK') ||
    text.includes('保龄球') ||
    text.includes('娱乐') ||
    text.includes('娛樂')
  ) {
    return 'Entertainment'
  }
  if (
    lower.includes('cafe') ||
    lower.includes('coffee') ||
    lower.includes('starbucks') ||
    lower.includes('zus') ||
    lower.includes('restaurant') ||
    lower.includes('mcd') ||
    text.includes('咖啡') ||
    text.includes('茶') ||
    text.includes('餐') ||
    text.includes('馆') ||
    text.includes('館') ||
    text.includes('面') ||
    text.includes('麵') ||
    text.includes('饭') ||
    text.includes('飯')
  ) {
    return 'Food & drink'
  }
  if (
    lower.includes('mall') ||
    lower.includes('ioi') ||
    lower.includes('sunway') ||
    lower.includes('mid valley') ||
    lower.includes('pavilion') ||
    lower.includes('plaza') ||
    text.includes('商场') ||
    text.includes('商場') ||
    text.includes('广场') ||
    text.includes('廣場') ||
    text.includes('百货') ||
    text.includes('百貨')
  ) {
    return 'Shopping'
  }
  return 'Shopping'
}

function parseGoogleMapsCoords(input = '') {
  const cleaned = input.trim()
  if (!cleaned) return null

  const atMatch = cleaned.match(/@\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
  if (atMatch) {
    const lat = Number(atMatch[1])
    const lng = Number(atMatch[2])
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng }
    }
  }

  const bangMatch = cleaned.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  if (bangMatch) {
    const lat = Number(bangMatch[1])
    const lng = Number(bangMatch[2])
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng }
    }
  }

  const looksLikeAddress =
    /\b(jalan|jln|lorong|lrg|persiaran|lebuh|taman|bandar|kampung|kg|mukim|daerah|negeri|selangor|kuala lumpur|putrajaya|johor|penang|perak|kedah|kelantan|terengganu|pahang|melaka|sabah|sarawak|malaysia|street|st|road|rd|avenue|ave|boulevard|blvd|lot|no|block|blk|unit|level|floor|suite|plaza|mall|batu)\b/i.test(
      cleaned
    ) || /[\u4e00-\u9fff]/.test(cleaned)

  if (looksLikeAddress) return null

  const pairMatch = cleaned.match(
    /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|\s*[NnSs])?\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|\s*[EeWw])?\s*$/
  )
  if (!pairMatch) return null

  const rawLatStr = pairMatch[1]
  const rawLngStr = pairMatch[2]
  const hasDecimal = rawLatStr.includes('.') || rawLngStr.includes('.')
  const hasHemisphere = /[NnSsEeWw°]/.test(cleaned)

  if (!hasDecimal && !hasHemisphere) return null

  let lat = Number(rawLatStr)
  let lng = Number(rawLngStr)

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (/[Ss]\b/.test(cleaned) && lat > 0) lat = -lat
  if (/[Ww]\b/.test(cleaned) && lng > 0) lng = -lng

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

function formatDistanceLabel(meters) {
  if (!Number.isFinite(meters) || meters < 0) return ''
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}

function formatDurationLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const mins = Math.round(seconds / 60)
  if (mins < 60) return `${mins} min`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`
}

function formatPinnedSummary(places = []) {
  const count = places.length
  const activeCount = places.filter(isPlaceActive).length
  return `${count} ${count === 1 ? 'pinned location' : 'pinned locations'} (${activeCount} active)`
}

function buildGoogleMapsSearchUrl(queryText = '') {
  const trimmed = queryText.trim()
  if (!trimmed) return 'https://www.google.com/maps'
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

function buildGoogleMapsPlaceUrl(place) {
  const lat = Number(place?.lat)
  const lng = Number(place?.lng)
  const name = place?.name || ''
  const query =
    Number.isFinite(lat) && Number.isFinite(lng) ? `${name} ${lat},${lng}`.trim() : name
  return buildGoogleMapsSearchUrl(query)
}

function NearbyPlacesContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryTutorial = searchParams.get('tutorial')
  const queryStep = Number(searchParams.get('step') || '0')

  const [user, setUser] = useState(null)
  const [placesLoadedFor, setPlacesLoadedFor] = useState(null)
  const [theme, setTheme] = useState(getInitialTheme)
  const [gpsEnabled, setGpsEnabled] = useState(() => readGpsPreference(null))

  // Tutorial state for Steps 9–14
  const [tutorialActive, setTutorialActive] = useState(false)
  const [tutorialStep, setTutorialStep] = useState(9)
  const [step10SubPhase, setStep10SubPhase] = useState('pin') // 'pin' | 'preview' | 'confirm'

  // Search state for malls/stores (English & Chinese)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [showAllSearchSlots, setShowAllSearchSlots] = useState(false)
  const [searchingGlobal, setSearchingGlobal] = useState(false)
  const [isSearchListOpen, setIsSearchListOpen] = useState(false)
  const [selectedSearchPlace, setSelectedSearchPlace] = useState(null)

  // Exclusive pin mode: 'address' | 'current_gps' | 'search_result' | null
  const [pinMode, setPinMode] = useState(null)
  const [pendingSearchPlace, setPendingSearchPlace] = useState(null)
  const [customPinName, setCustomPinName] = useState('')
  const [customPinCategory, setCustomPinCategory] = useState('Food & drink')
  const [customPinCoords, setCustomPinCoords] = useState(null)
  const [addressOrCoordsInput, setAddressOrCoordsInput] = useState('')
  const [resolvingAddress, setResolvingAddress] = useState(false)
  const [fetchingCurrentAddress, setFetchingCurrentAddress] = useState(false)
  const [savingCurrentGps, setSavingCurrentGps] = useState(false)
  const [previewDraftPlace, setPreviewDraftPlace] = useState(null)

  // Route state on Leaflet map
  const [routeData, setRouteData] = useState(null)
  const [loadingRoute, setLoadingRoute] = useState(false)

  const [radiusMeters, setRadiusMeters] = useState(300)
  const [coords, setCoords] = useState(() => readLastRealGps() || { lat: 3.0258, lng: 101.6156 })
  const [hasGpsFix, setHasGpsFix] = useState(false)
  const [savedPlaces, setSavedPlaces] = useState([])
  const [nearbyPlaces, setNearbyPlaces] = useState([])
  const [loadingPlaces, setLoadingPlaces] = useState(false)
  const [pinningId, setPinningId] = useState(null)
  const [togglingId, setTogglingId] = useState(null)
  const [statusMsg, setStatusMsg] = useState('')
  const [activePrompt, setActivePrompt] = useState(null)

  // Inline quick expense logger on /nearby
  const [quickExpenseOpen, setQuickExpenseOpen] = useState(false)
  const [quickLogSpotName, setQuickLogSpotName] = useState('')
  const [quickLogDesc, setQuickLogDesc] = useState('')
  const [quickLogAmount, setQuickLogAmount] = useState('')
  const [quickLogCategory, setQuickLogCategory] = useState('Food & drink')
  const [savingQuickExpense, setSavingQuickExpense] = useState(false)

  const intersectingStateRef = useRef({})
  const savedPlacesRef = useRef([])
  const radiusMetersRef = useRef(radiusMeters)
  const latestCoordsRef = useRef(coords)
  const hasGpsFixRef = useRef(hasGpsFix)
  const selectedSearchPlaceRef = useRef(selectedSearchPlace)
  const draftMarkerCoordsRef = useRef(null)
  const hasCenteredOnceRef = useRef(false)
  const fittedRouteKeyRef = useRef(null)
  const userMovedMapRef = useRef(false)

  const searchInputRef = useRef(null)
  const pinAddressBtnRef = useRef(null)
  const saveGpsBtnRef = useRef(null)
  const pinnedSpotsSectionRef = useRef(null)
  const pauseSpotBtnRef = useRef(null)
  const unpinSpotBtnRef = useRef(null)
  const categoryDrawerRef = useRef(null)
  const quickExpenseFormRef = useRef(null)
  const mapSectionRef = useRef(null)
  const mapContainerRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const layersGroupRef = useRef(null)
  const leafletRef = useRef(null)

  const isCustomPinOpen = pinMode !== null

  const persistTutorialStep = useCallback(
    (nextStep) => {
      setTutorialActive(true)
      setTutorialStep(nextStep)
      if (typeof window === 'undefined') return
      localStorage.setItem('frog_tutorial_pending_step', String(nextStep))
      if (user?.id) {
        localStorage.setItem(getTutorialStepKey(user.id), String(nextStep))
        localStorage.removeItem(`frog_tutorial_done_${user.id}`)
      }
    },
    [user?.id]
  )

  const completeTutorialAndReturnHome = useCallback(() => {
    setTutorialActive(false)
    if (typeof window === 'undefined') return
    localStorage.removeItem('frog_tutorial_pending_step')
    if (user?.id) {
      localStorage.setItem(`frog_tutorial_done_${user.id}`, 'true')
      localStorage.removeItem(getTutorialStepKey(user.id))
    }
    router.push('/?tutorial=1&tutorialCompleted=1')
  }, [router, user?.id])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const pendingStep = Number(localStorage.getItem('frog_tutorial_pending_step') || '0')
    const savedStep = user?.id
      ? Number(localStorage.getItem(getTutorialStepKey(user.id)) || '0')
      : 0
    const done = user?.id
      ? localStorage.getItem(`frog_tutorial_done_${user.id}`) === 'true'
      : false

    if (queryTutorial === '1' && queryStep >= 9 && queryStep <= 14) {
      setTutorialActive(true)
      setTutorialStep(queryStep)
      if (queryStep === 10) setStep10SubPhase('pin')
    } else if (!done && savedStep >= 9 && savedStep <= 14) {
      setTutorialActive(true)
      setTutorialStep(savedStep)
    } else if (!done && pendingStep >= 9 && pendingStep <= 14) {
      setTutorialActive(true)
      setTutorialStep(pendingStep)
    }
  }, [queryTutorial, queryStep, user?.id])

  useEffect(() => {
    const spotParam = searchParams.get('spot')
    const catParam = searchParams.get('category')
    const logFlag = searchParams.get('logExpense')
    if (logFlag || spotParam) {
      const cleanSpot = (spotParam || 'Pinned location').trim()
      setQuickLogSpotName(cleanSpot)
      setQuickLogDesc(`Expense at ${cleanSpot}`)
      if (catParam) setQuickLogCategory(catParam)
      if (logFlag === '1' || logFlag === 'true' || Boolean(spotParam)) {
        setQuickExpenseOpen(true)
      }
    }
  }, [searchParams])

  useEffect(() => {
    savedPlacesRef.current = savedPlaces
  }, [savedPlaces])

  useEffect(() => {
    radiusMetersRef.current = radiusMeters
  }, [radiusMeters])

  useEffect(() => {
    hasGpsFixRef.current = hasGpsFix
  }, [hasGpsFix])

  useEffect(() => {
    if (pinMode === 'search_result' && pendingSearchPlace) {
      requestAnimationFrame(() => {
        categoryDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
  }, [pinMode, pendingSearchPlace])

  useEffect(() => {
    if (!pinMode) {
      draftMarkerCoordsRef.current = null
      return
    }
    const parsedInputCoords = parseGoogleMapsCoords(addressOrCoordsInput)
    if (
      pendingSearchPlace &&
      Number.isFinite(Number(pendingSearchPlace.lat)) &&
      Number.isFinite(Number(pendingSearchPlace.lng))
    ) {
      draftMarkerCoordsRef.current = {
        lat: Number(pendingSearchPlace.lat),
        lng: Number(pendingSearchPlace.lng),
      }
    } else if (previewDraftPlace) {
      draftMarkerCoordsRef.current = {
        lat: Number(previewDraftPlace.lat),
        lng: Number(previewDraftPlace.lng),
      }
    } else if (parsedInputCoords) {
      draftMarkerCoordsRef.current = parsedInputCoords
    } else if (customPinCoords) {
      draftMarkerCoordsRef.current = customPinCoords
    } else if (hasGpsFixRef.current) {
      draftMarkerCoordsRef.current = {
        lat: latestCoordsRef.current.lat,
        lng: latestCoordsRef.current.lng,
      }
    } else {
      draftMarkerCoordsRef.current = null
    }
  }, [
    pinMode,
    pendingSearchPlace,
    previewDraftPlace,
    addressOrCoordsInput,
    customPinCoords,
    coords.lat,
    coords.lng,
  ])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const bridge = window.AndroidApp
    if (!bridge || !user?.id || placesLoadedFor !== user.id) return

    const email = user.email?.trim().toLowerCase()
    try {
      const activeSpots = savedPlaces.filter(isPlaceActive)
      const payload = JSON.stringify(
        activeSpots.map((p) => ({
          id: String(p.id),
          name: p.place_name,
          category: p.category || 'Food & drink',
          lat: Number(p.latitude),
          lng: Number(p.longitude),
          radiusMeters: Number(p.radius_meters || 60),
        }))
      )

      if (email && typeof bridge.syncPinnedPlacesForAccount === 'function') {
        bridge.syncPinnedPlacesForAccount(email, payload)
      } else if (typeof bridge.syncPinnedPlaces === 'function') {
        bridge.syncPinnedPlaces(payload)
      }
    } catch (err) {
      console.error('Failed to sync pinned places to AndroidApp:', err)
    }
  }, [savedPlaces, user?.id, user?.email, placesLoadedFor])

  // Sync live GPS coords + radius to AndroidApp so native geofence circle intersection stays current
  useEffect(() => {
    if (typeof window === 'undefined') return
    const bridge = window.AndroidApp
    if (!bridge || typeof bridge.updateGpsCoords !== 'function') return
    if (!gpsEnabled || !hasGpsFix) return
    try {
      bridge.updateGpsCoords(Number(coords.lat), Number(coords.lng), Number(radiusMeters))
    } catch (err) {
      console.error('Failed to sync GPS coords to AndroidApp:', err)
    }
  }, [gpsEnabled, hasGpsFix, coords.lat, coords.lng, radiusMeters])

  useEffect(() => {
    latestCoordsRef.current = coords
  }, [coords])

  useEffect(() => {
    selectedSearchPlaceRef.current = selectedSearchPlace
  }, [selectedSearchPlace])

  useEffect(() => {
    if (typeof window === 'undefined') return
    intersectingStateRef.current = readPersistedIntersectionMap(user?.id)
    const savedTheme =
      localStorage.getItem(getThemeKey(user?.id)) ||
      localStorage.getItem('app_theme') ||
      'light'
    setTheme(savedTheme)
    setGpsEnabled(readGpsPreference(user?.id))
  }, [user?.id])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const syncPrefs = () => {
      intersectingStateRef.current = readPersistedIntersectionMap(user?.id)
      setGpsEnabled(readGpsPreference(user?.id))
      setTheme(
        localStorage.getItem(getThemeKey(user?.id)) ||
          localStorage.getItem('app_theme') ||
          'light'
      )
    }
    window.addEventListener('storage', syncPrefs)
    window.addEventListener('focus', syncPrefs)
    return () => {
      window.removeEventListener('storage', syncPrefs)
      window.removeEventListener('focus', syncPrefs)
    }
  }, [user?.id])

  const closePinDrawer = () => {
    setPinMode(null)
    setPendingSearchPlace(null)
    setCustomPinCoords(null)
    setPreviewDraftPlace(null)
  }

  const openPinDrawerWithQuery = (prefillCoords = null, mode = 'address') => {
    const trimmedQuery = searchQuery.trim()
    if (!customPinName.trim() && trimmedQuery) {
      setCustomPinName(trimmedQuery)
      setCustomPinCategory(inferCategoryFromText(trimmedQuery))
    }
    setPendingSearchPlace(null)
    setCustomPinCoords(prefillCoords)
    setPreviewDraftPlace(null)
    setPinMode(mode)
    setIsSearchListOpen(false)
  }

  const openSearchResultCategoryDrawer = (place) => {
    if (!user) {
      setStatusMsg('Please sign in first to pin places.')
      return
    }
    const guessed =
      place.category && PIN_CATEGORIES.includes(place.category)
        ? place.category
        : inferCategoryFromText(`${place.name || ''} ${place.subtitle || ''}`)

    fittedRouteKeyRef.current = null
    hasCenteredOnceRef.current = true
    userMovedMapRef.current = false
    setSelectedSearchPlace({
      ...place,
      category: guessed,
    })
    setPendingSearchPlace(place)
    setCustomPinCategory(guessed)
    setCustomPinCoords({ lat: Number(place.lat), lng: Number(place.lng) })
    setPreviewDraftPlace(null)
    setPinMode('search_result')
    setStatusMsg('')

    if (tutorialActive && tutorialStep === 10) {
      setStep10SubPhase('preview')
    }
  }

  const openCurrentGpsCategoryDrawer = () => {
    if (!gpsEnabled || !hasGpsFixRef.current) {
      setStatusMsg('Wait for a live My GPS fix first before saving your current spot.')
      return
    }
    setPendingSearchPlace(null)
    setPreviewDraftPlace(null)
    setCustomPinCoords({
      lat: latestCoordsRef.current.lat,
      lng: latestCoordsRef.current.lng,
    })
    setPinMode('current_gps')
    setIsSearchListOpen(false)
  }

  const handleEnableGpsNow = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(getGpsPrefKey(user?.id), 'true')
    }
    hasCenteredOnceRef.current = false
    userMovedMapRef.current = false
    setHasGpsFix(false)
    setGpsEnabled(true)
    setStatusMsg('GPS turned on. Locating your position...')
  }

  const fetchSavedPlaces = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from('saved_places')
      .select('*')
      .eq('user_id', userId)

    if (error) {
      setStatusMsg(`Could not load pinned places: ${error.message}`)
      return
    }
    if (data) {
      setSavedPlaces(data)
      setPlacesLoadedFor(userId)
    }
  }, [])

  useEffect(() => {
    async function initSession() {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (session) {
        setUser(session.user)
        intersectingStateRef.current = readPersistedIntersectionMap(session.user.id)
        const userTheme =
          localStorage.getItem(getThemeKey(session.user.id)) ||
          localStorage.getItem('app_theme') ||
          'light'
        setTheme(userTheme)
        setGpsEnabled(readGpsPreference(session.user.id))
        fetchSavedPlaces(session.user.id)
      }
    }
    initSession()
  }, [fetchSavedPlaces])

  const evaluateGeofences = useCallback(
    (lat, lng, currentGpsRadius, isRealFix = false) => {
      if (!isRealFix) return
      const places = savedPlacesRef.current
      if (!places || places.length === 0) return

      const activeIds = new Set()
      let changed = false

      for (const place of places) {
        const pLat = Number(place.latitude)
        const pLng = Number(place.longitude)
        const spotRadius = Number(place.radius_meters || 60)

        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue

        const key = String(place.id ?? `${place.place_name}-${pLat}-${pLng}`)
        activeIds.add(key)

        const { intersecting, distanceMeters } = isGpsCircleIntersectingSpot(
          lat,
          lng,
          currentGpsRadius,
          pLat,
          pLng,
          spotRadius
        )

        if (!isPlaceActive(place)) {
          if (intersectingStateRef.current[key] !== false) {
            intersectingStateRef.current[key] = false
            changed = true
          }
          continue
        }

        const prevState = intersectingStateRef.current[key]
        if (prevState === undefined) {
          intersectingStateRef.current[key] = intersecting
          changed = true
          continue
        }

        const wasIntersecting = Boolean(prevState)
        const spotName = place.place_name || 'pinned location'

        if (intersecting && !wasIntersecting) {
          intersectingStateRef.current[key] = true
          changed = true
          const logUrl = `/nearby?logExpense=1&spot=${encodeURIComponent(
            spotName
          )}&category=${encodeURIComponent(place.category || 'Food & drink')}`

          setQuickLogSpotName(spotName)
          setQuickLogCategory(place.category || 'Food & drink')
          setQuickLogDesc(`Expense at ${spotName}`)

          setActivePrompt({
            type: 'enter',
            place,
            distance: distanceMeters,
            logUrl,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })
          notifyAndroidGeofenceTransition('enter', spotName, distanceMeters)
        } else if (!intersecting && wasIntersecting) {
          intersectingStateRef.current[key] = false
          changed = true
          setQuickExpenseOpen(false)
          setQuickLogSpotName('')
          setActivePrompt({
            type: 'exit',
            place,
            distance: distanceMeters,
            logUrl: null,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })
          notifyAndroidGeofenceTransition('exit', spotName, distanceMeters)
        }
      }

      Object.keys(intersectingStateRef.current).forEach((existingKey) => {
        if (!activeIds.has(existingKey)) {
          delete intersectingStateRef.current[existingKey]
          changed = true
        }
      })

      if (changed) {
        writePersistedIntersectionMap(user?.id, intersectingStateRef.current)
      }
    },
    [user?.id]
  )

  useEffect(() => {
    if (!gpsEnabled) {
      setHasGpsFix(false)
      return
    }
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setStatusMsg('Geolocation is not supported on this device.')
      return
    }

    const applyPosition = (pos) => {
      const { latitude, longitude } = pos.coords
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return

      const nextCoords = { lat: latitude, lng: longitude }
      writeLastRealGps(latitude, longitude)
      setCoords(nextCoords)
      setHasGpsFix(true)

      if (typeof window !== 'undefined' && window.AndroidApp?.updateGpsCoords) {
        try {
          window.AndroidApp.updateGpsCoords(latitude, longitude, Number(radiusMetersRef.current))
        } catch {
          // Ignore bridge errors
        }
      }

      evaluateGeofences(latitude, longitude, radiusMetersRef.current, true)

      if (
        mapInstanceRef.current &&
        !hasCenteredOnceRef.current &&
        !userMovedMapRef.current &&
        !selectedSearchPlaceRef.current
      ) {
        mapInstanceRef.current.setView([latitude, longitude], 16)
        hasCenteredOnceRef.current = true
      }
    }

    const handleGpsError = (err) => {
      if (err?.code === 1) {
        setStatusMsg('Location permission denied — enable GPS permission to update live position.')
      } else if (err?.code === 3) {
        setStatusMsg('GPS lookup timed out — showing last known coordinates.')
      }
    }

    navigator.geolocation.getCurrentPosition(applyPosition, handleGpsError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 10000,
    })

    const watchId = navigator.geolocation.watchPosition(applyPosition, handleGpsError, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 15000,
    })

    return () => {
      navigator.geolocation.clearWatch(watchId)
    }
  }, [gpsEnabled, evaluateGeofences])

  useEffect(() => {
    if (!gpsEnabled || !hasGpsFix) return
    evaluateGeofences(coords.lat, coords.lng, radiusMeters, true)
  }, [gpsEnabled, hasGpsFix, savedPlaces, coords.lat, coords.lng, radiusMeters, evaluateGeofences])

  useEffect(() => {
    const q = searchQuery.trim()
    setShowAllSearchSlots(false)

    if (q.length < 2) {
      setSearchResults([])
      setSearchingGlobal(false)
      return
    }

    const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
    if (!apiKey) return

    const controller = new AbortController()
    let cancelled = false
    setIsSearchListOpen(true)

    const timer = setTimeout(async () => {
      setSearchingGlobal(true)
      const { lat: refLat, lng: refLng } = latestCoordsRef.current

      try {
        const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(
          q
        )}&bias=proximity:${refLng},${refLat}&lang=zh&limit=15&apiKey=${apiKey}`
        const res = await fetch(url, { signal: controller.signal })
        const data = await res.json()
        if (cancelled) return

        const formatted = (data.features || []).map((feat, idx) => {
          const props = feat.properties || {}
          const lat = props.lat
          const lng = props.lon
          const name = props.name || props.address_line1 || q
          const subtitle = props.address_line2 || props.formatted || ''
          return {
            id: `geo-${props.place_id || idx}`,
            name,
            subtitle,
            category: inferCategoryFromText(`${name} ${subtitle}`),
            lat,
            lng,
            distance:
              gpsEnabled && hasGpsFixRef.current && Number.isFinite(lat) && Number.isFinite(lng)
                ? Math.round(getDistanceMeters(refLat, refLng, lat, lng))
                : null,
          }
        })

        setSearchResults(deduplicatePlaces(formatted, 100).slice(0, MAX_SEARCH_RESULTS))
      } catch (err) {
        if (err?.name !== 'AbortError' && !cancelled) {
          console.error('Geoapify search error:', err)
        }
      } finally {
        if (!cancelled) setSearchingGlobal(false)
      }
    }, 400)

    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [searchQuery, gpsEnabled])

  useEffect(() => {
    if (!gpsEnabled || !hasGpsFix) {
      setRouteData(null)
      setLoadingRoute(false)
      return
    }

    const targetLat = Number(selectedSearchPlace?.lat)
    const targetLng = Number(selectedSearchPlace?.lng)

    if (!selectedSearchPlace || !Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
      setRouteData(null)
      setLoadingRoute(false)
      return
    }

    const startLat = coords.lat
    const startLng = coords.lng
    const fallbackMeters = Math.round(getDistanceMeters(startLat, startLng, targetLat, targetLng))
    const fallbackPoints = [
      [startLat, startLng],
      [targetLat, targetLng],
    ]

    const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
    if (!apiKey) {
      setRouteData({
        points: fallbackPoints,
        distanceMeters: fallbackMeters,
        durationSeconds: null,
        isStraightLine: true,
      })
      return
    }

    const controller = new AbortController()
    let cancelled = false
    setLoadingRoute(true)

    async function loadRoute() {
      try {
        const url = `https://api.geoapify.com/v1/routing?waypoints=${startLat},${startLng}|${targetLat},${targetLng}&mode=drive&apiKey=${apiKey}`
        const res = await fetch(url, { signal: controller.signal })
        const json = await res.json()
        if (cancelled) return

        const feature = json?.features?.[0]
        const geometry = feature?.geometry
        const props = feature?.properties || {}

        let lineCoords = []
        if (geometry?.type === 'LineString' && Array.isArray(geometry.coordinates)) {
          lineCoords = geometry.coordinates.map(([lon, lat]) => [lat, lon])
        } else if (geometry?.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
          lineCoords = geometry.coordinates.flat().map(([lon, lat]) => [lat, lon])
        }

        if (lineCoords.length >= 2) {
          setRouteData({
            points: lineCoords,
            distanceMeters: Number.isFinite(props.distance) ? props.distance : fallbackMeters,
            durationSeconds: Number.isFinite(props.time) ? props.time : null,
            isStraightLine: false,
          })
        } else {
          setRouteData({
            points: fallbackPoints,
            distanceMeters: fallbackMeters,
            durationSeconds: null,
            isStraightLine: true,
          })
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && !cancelled) {
          setRouteData({
            points: fallbackPoints,
            distanceMeters: fallbackMeters,
            durationSeconds: null,
            isStraightLine: true,
          })
        }
      } finally {
        if (!cancelled) setLoadingRoute(false)
      }
    }

    loadRoute()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [selectedSearchPlace, gpsEnabled, hasGpsFix, coords.lat, coords.lng])

  useEffect(() => {
    if (!gpsEnabled || !hasGpsFix) {
      setNearbyPlaces([])
      setLoadingPlaces(false)
      return
    }

    let cancelled = false

    async function loadOverpassPlaces() {
      setLoadingPlaces(true)
      const query = `
        [out:json][timeout:15];
        (
          node["shop"~"supermarket|convenience|mall"](around:${radiusMeters},${coords.lat},${coords.lng});
          node["amenity"~"cafe|restaurant|fast_food|cinema|karaoke"](around:${radiusMeters},${coords.lat},${coords.lng});
          node["leisure"="bowling_alley"](around:${radiusMeters},${coords.lat},${coords.lng});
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
          .filter((el) => el.tags && (el.tags['name:zh'] || el.tags.name) && el.lat && el.lon)
          .map((el) => {
            const displayName = el.tags['name:zh'] || el.tags.name
            return {
              id: `osm-${el.id}`,
              name: displayName,
              category: mapOsmCategory(el.tags),
              lat: el.lat,
              lng: el.lon,
              distance: Math.round(getDistanceMeters(coords.lat, coords.lng, el.lat, el.lon)),
            }
          })
          .sort((a, b) => a.distance - b.distance)

        setNearbyPlaces(deduplicatePlaces(elements, 80))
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
  }, [gpsEnabled, hasGpsFix, coords.lat, coords.lng, radiusMeters])

  useEffect(() => {
    if (!gpsEnabled && mapInstanceRef.current) {
      mapInstanceRef.current.remove()
      mapInstanceRef.current = null
      layersGroupRef.current = null
      hasCenteredOnceRef.current = false
      fittedRouteKeyRef.current = null
      userMovedMapRef.current = false
    }
  }, [gpsEnabled])

  useEffect(() => {
    if (!gpsEnabled) return
    let active = true

    async function renderMap() {
      if (!mapContainerRef.current) return

      if (!leafletRef.current) {
        const L = (await import('leaflet')).default
        leafletRef.current = L
      }

      const L = leafletRef.current
      if (!active || !mapContainerRef.current) return

      const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
      const tileUrl = apiKey
        ? `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${apiKey}`
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'

      if (!mapInstanceRef.current) {
        mapInstanceRef.current = L.map(mapContainerRef.current, {
          dragging: true,
          touchZoom: true,
          scrollWheelZoom: true,
          doubleClickZoom: true,
          boxZoom: true,
          keyboard: true,
          zoomControl: true,
        }).setView([coords.lat, coords.lng], 16)

        L.tileLayer(tileUrl, {
          attribution: apiKey
            ? 'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | &copy; OpenStreetMap'
            : '&copy; OpenStreetMap contributors',
          maxZoom: 20,
        }).addTo(mapInstanceRef.current)

        mapInstanceRef.current.on('movestart', () => {
          userMovedMapRef.current = true
        })

        mapInstanceRef.current.on('zoomstart', () => {
          userMovedMapRef.current = true
        })

        mapInstanceRef.current.on('click', (e) => {
          if (tutorialActive && tutorialStep >= 9 && tutorialStep <= 14) return
          const { lat, lng } = e.latlng
          setPendingSearchPlace(null)
          setCustomPinCoords({ lat, lng })
          setAddressOrCoordsInput(`${lat.toFixed(6)}, ${lng.toFixed(6)}`)
          setPreviewDraftPlace(null)
          setPinMode('address')
        })

        layersGroupRef.current = L.layerGroup().addTo(mapInstanceRef.current)
        if (hasGpsFix) {
          hasCenteredOnceRef.current = true
        }
      } else if (
        hasGpsFix &&
        !hasCenteredOnceRef.current &&
        !userMovedMapRef.current &&
        !selectedSearchPlace
      ) {
        mapInstanceRef.current.setView([coords.lat, coords.lng], 16)
        hasCenteredOnceRef.current = true
      }

      const group = layersGroupRef.current
      if (!group) return
      group.clearLayers()

      if (hasGpsFix) {
        L.circleMarker([coords.lat, coords.lng], {
          radius: 8,
          color: '#1c2a23',
          weight: 2,
          fillColor: '#ccf244',
          fillOpacity: 1,
        })
          .bindPopup('My GPS location', { autoPan: false })
          .addTo(group)

        L.circle([coords.lat, coords.lng], {
          radius: radiusMeters,
          color: '#84cc16',
          weight: 2,
          fillColor: '#ccf244',
          fillOpacity: 0.14,
        }).addTo(group)
      }

      const draftCoords = draftMarkerCoordsRef.current
      if (isCustomPinOpen && draftCoords) {
        L.circleMarker([draftCoords.lat, draftCoords.lng], {
          radius: 9,
          color: '#7c2d12',
          weight: 2.5,
          fillColor: '#facc15',
          fillOpacity: 0.95,
        })
          .bindPopup('<b>Draft pin spot</b>', { autoPan: false })
          .addTo(group)
      }

      savedPlaces.forEach((place) => {
        const pLat = Number(place.latitude)
        const pLng = Number(place.longitude)
        const pRad = Number(place.radius_meters || 60)
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) return

        const activePin = isPlaceActive(place)

        L.circleMarker([pLat, pLng], {
          radius: 7,
          color: activePin ? '#14532d' : '#64748b',
          weight: 2,
          fillColor: activePin ? '#22c55e' : '#94a3b8',
          fillOpacity: activePin ? 0.95 : 0.6,
        })
          .bindPopup(
            `<b>${activePin ? 'Pinned' : 'Paused'}: ${place.place_name}</b><br/>Geofence: ${pRad}m`,
            { autoPan: false }
          )
          .addTo(group)

        L.circle([pLat, pLng], {
          radius: pRad,
          color: activePin ? '#22c55e' : '#94a3b8',
          weight: 1.5,
          dashArray: '4 4',
          fillColor: activePin ? '#22c55e' : '#94a3b8',
          fillOpacity: activePin ? 0.1 : 0.04,
        }).addTo(group)
      })

      if (routeData && Array.isArray(routeData.points) && routeData.points.length >= 2) {
        const routeLine = L.polyline(routeData.points, {
          color: '#2563eb',
          weight: 4,
          opacity: 0.88,
          dashArray: routeData.isStraightLine ? '6 6' : undefined,
        }).addTo(group)

        const targetLat = Number(selectedSearchPlace?.lat)
        const targetLng = Number(selectedSearchPlace?.lng)
        const routeKey =
          Number.isFinite(targetLat) && Number.isFinite(targetLng)
            ? `${selectedSearchPlace?.id || ''}:${targetLat.toFixed(6)},${targetLng.toFixed(6)}`
            : null

        if (
          mapInstanceRef.current &&
          routeKey &&
          fittedRouteKeyRef.current !== routeKey &&
          !userMovedMapRef.current
        ) {
          fittedRouteKeyRef.current = routeKey
          hasCenteredOnceRef.current = true
          mapInstanceRef.current.fitBounds(routeLine.getBounds(), { padding: [28, 28] })
        }
      }

      if (
        selectedSearchPlace &&
        Number.isFinite(Number(selectedSearchPlace.lat)) &&
        Number.isFinite(Number(selectedSearchPlace.lng))
      ) {
        const sLat = Number(selectedSearchPlace.lat)
        const sLng = Number(selectedSearchPlace.lng)
        const focusKey = `${selectedSearchPlace?.id || ''}:${sLat.toFixed(6)},${sLng.toFixed(6)}`
        const shouldFocusNow =
          mapInstanceRef.current &&
          fittedRouteKeyRef.current !== focusKey &&
          !userMovedMapRef.current

        const selectedMarker = L.circleMarker([sLat, sLng], {
          radius: 8,
          color: '#7c2d12',
          weight: 2,
          fillColor: '#fb923c',
          fillOpacity: 0.95,
        })
          .bindPopup(`<b>Selected: ${selectedSearchPlace.name}</b>`, { autoPan: false })
          .addTo(group)

        if (shouldFocusNow) {
          fittedRouteKeyRef.current = focusKey
          hasCenteredOnceRef.current = true
          selectedMarker.openPopup()
          if (!routeData) {
            mapInstanceRef.current.setView([sLat, sLng], 16)
          }
        }
      }

      nearbyPlaces.forEach((place) => {
        L.circleMarker([place.lat, place.lng], {
          radius: 5,
          color: '#1e293b',
          weight: 1.5,
          fillColor: '#38bdf8',
          fillOpacity: 0.9,
        })
          .bindPopup(`<b>${place.name}</b><br/>${place.category} · ${place.distance}m`, {
            autoPan: false,
          })
          .addTo(group)
      })
    }

    renderMap()
    return () => {
      active = false
    }
  }, [
    gpsEnabled,
    hasGpsFix,
    coords.lat,
    coords.lng,
    radiusMeters,
    savedPlaces,
    nearbyPlaces,
    selectedSearchPlace,
    routeData,
    isCustomPinOpen,
    customPinCoords,
    previewDraftPlace,
    tutorialActive,
    tutorialStep,
  ])

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
    }
  }, [])

  const scrollToLiveMap = useCallback(() => {
    if (typeof window === 'undefined') return
    requestAnimationFrame(() => {
      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }, [])

  const isAlreadyPinned = (place) => {
    return savedPlaces.some((sp) => {
      const sameName = sp.place_name.toLowerCase() === place.name.toLowerCase()
      const dist = getDistanceMeters(
        Number(sp.latitude),
        Number(sp.longitude),
        Number(place.lat),
        Number(place.lng)
      )
      return sameName && dist < 120
    })
  }

  const handlePinPlace = async (place) => {
    if (!user) {
      setStatusMsg('Please sign in first to pin places.')
      return false
    }

    setPinningId(place.id)
    setStatusMsg('')

    const defaultRadius = place.category === 'Shopping' ? 120 : 60

    const { data, error } = await supabase
      .from('saved_places')
      .insert([
        {
          user_id: user.id,
          place_name: place.name,
          category: place.category,
          latitude: place.lat,
          longitude: place.lng,
          radius_meters: defaultRadius,
          is_active: true,
        },
      ])
      .select()

    setPinningId(null)

    if (error) {
      if (error.message?.toLowerCase().includes('is_active')) {
        const { error: retryErr } = await supabase.from('saved_places').insert([
          {
            user_id: user.id,
            place_name: place.name,
            category: place.category,
            latitude: place.lat,
            longitude: place.lng,
            radius_meters: defaultRadius,
          },
        ])
        if (!retryErr) {
          setStatusMsg(`Pinned "${place.name}" (${place.category} · ${defaultRadius}m radius)`)
          await fetchSavedPlaces(user.id)
          return true
        }
      }
      setStatusMsg(`Could not pin place: ${error.message}`)
      return false
    }

    const inserted = Array.isArray(data) ? data[0] : null
    const key = String(inserted?.id ?? `${place.name}-${place.lat}-${place.lng}`)
    const refLat = Number(latestCoordsRef.current?.lat)
    const refLng = Number(latestCoordsRef.current?.lng)
    const spotLat = Number(place.lat)
    const spotLng = Number(place.lng)

    if (
      gpsEnabled &&
      Number.isFinite(refLat) &&
      Number.isFinite(refLng) &&
      Number.isFinite(spotLat) &&
      Number.isFinite(spotLng)
    ) {
      const { intersecting, distanceMeters } = isGpsCircleIntersectingSpot(
        refLat,
        refLng,
        radiusMetersRef.current,
        spotLat,
        spotLng,
        defaultRadius
      )
      const insideOrNear =
        intersecting || distanceMeters <= Number(radiusMetersRef.current || 0) + defaultRadius + 25

      intersectingStateRef.current[key] = insideOrNear
      writePersistedIntersectionMap(user.id, intersectingStateRef.current)

      if (insideOrNear) {
        const insertedPlace = inserted || {
          id: key,
          place_name: place.name,
          category: place.category,
          latitude: spotLat,
          longitude: spotLng,
          radius_meters: defaultRadius,
        }
        setQuickLogSpotName(place.name)
        setQuickLogCategory(place.category || 'Food & drink')
        setQuickLogDesc(`Expense at ${place.name}`)
        setActivePrompt({
          type: 'enter',
          place: insertedPlace,
          distance: distanceMeters,
          logUrl: `/nearby?logExpense=1&spot=${encodeURIComponent(
            place.name
          )}&category=${encodeURIComponent(place.category || 'Food & drink')}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        })
        notifyAndroidGeofenceTransition('enter', place.name, distanceMeters)
      }
    }

    setStatusMsg(`Pinned "${place.name}" (${place.category} · ${defaultRadius}m radius)`)
    await fetchSavedPlaces(user.id)
    return true
  }

  const handleConfirmSearchResultPin = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault()
    }
    if (!pendingSearchPlace) return
    const chosenCategory = customPinCategory || pendingSearchPlace.category || 'Shopping'
    const ok = await handlePinPlace({
      ...pendingSearchPlace,
      category: chosenCategory,
    })
    if (ok) {
      closePinDrawer()
      if (tutorialActive && tutorialStep === 10) {
        setStep10SubPhase('pin')
        persistTutorialStep(11)
      }
    }
  }

  const handleTogglePinActive = async (place) => {
    if (!user) {
      setStatusMsg('Please sign in first to update pinned spots.')
      return
    }
    const nextActive = !isPlaceActive(place)
    const idKey = String(place.id)
    setTogglingId(place.id)

    setSavedPlaces((prev) =>
      prev.map((item) => (item.id === place.id ? { ...item, is_active: nextActive } : item))
    )

    if (!nextActive) {
      intersectingStateRef.current[idKey] = false
      writePersistedIntersectionMap(user.id, intersectingStateRef.current)
      if (activePrompt?.place?.id === place.id) {
        setActivePrompt(null)
      }
    } else if (hasGpsFixRef.current) {
      const { intersecting } = isGpsCircleIntersectingSpot(
        latestCoordsRef.current.lat,
        latestCoordsRef.current.lng,
        radiusMetersRef.current,
        Number(place.latitude),
        Number(place.longitude),
        Number(place.radius_meters || 60)
      )
      intersectingStateRef.current[idKey] = intersecting
      writePersistedIntersectionMap(user.id, intersectingStateRef.current)
    }

    const { error } = await supabase
      .from('saved_places')
      .update({ is_active: nextActive })
      .eq('id', place.id)
      .eq('user_id', user.id)

    setTogglingId(null)

    if (error) {
      setStatusMsg(`Could not update pin status: ${error.message}`)
      fetchSavedPlaces(user.id)
    } else {
      setStatusMsg(
        nextActive
          ? `Activated "${place.place_name}" for GPS reminders.`
          : `Paused "${place.place_name}" — no alerts while deactivated.`
      )
      if (tutorialActive && tutorialStep === 13 && !nextActive) {
        persistTutorialStep(14)
      }
    }
  }

  const handleUseCurrentAddress = async () => {
    if (!gpsEnabled || !hasGpsFixRef.current) {
      setStatusMsg('Wait for a live My GPS fix first to fill your current address.')
      return
    }

    const curLat = latestCoordsRef.current.lat
    const curLng = latestCoordsRef.current.lng
    const fallbackCoordStr = `${curLat.toFixed(6)}, ${curLng.toFixed(6)}`
    const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY

    if (!apiKey) {
      setAddressOrCoordsInput(fallbackCoordStr)
      setPreviewDraftPlace(null)
      return
    }

    setFetchingCurrentAddress(true)
    setStatusMsg('')
    try {
      const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${curLat}&lon=${curLng}&lang=en&limit=1&apiKey=${apiKey}`
      const res = await fetch(url)
      const data = await res.json()
      const props = data?.features?.[0]?.properties || {}
      const formattedAddr = props.formatted || props.address_line1 || fallbackCoordStr
      setAddressOrCoordsInput(formattedAddr)
      setPreviewDraftPlace(null)
      if (!customPinName.trim() && props.name) {
        setCustomPinName(props.name)
      }
      setStatusMsg('Filled current GPS address.')
    } catch {
      setAddressOrCoordsInput(fallbackCoordStr)
      setPreviewDraftPlace(null)
    } finally {
      setFetchingCurrentAddress(false)
    }
  }

  const handleConfirmSaveCurrentGps = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault()
    }
    if (tutorialActive && tutorialStep >= 9 && tutorialStep <= 14) {
      return
    }
    if (!gpsEnabled || !hasGpsFixRef.current) {
      setStatusMsg('Wait for a live My GPS fix first before saving your current spot.')
      return
    }
    if (!user) {
      setStatusMsg('Please sign in first to pin places.')
      return
    }

    setSavingCurrentGps(true)
    setStatusMsg('')

    const curLat = latestCoordsRef.current.lat
    const curLng = latestCoordsRef.current.lng
    let spotName = customPinName.trim()

    if (!spotName) {
      const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
      if (apiKey) {
        try {
          const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${curLat}&lon=${curLng}&lang=en&limit=1&apiKey=${apiKey}`
          const res = await fetch(url)
          const data = await res.json()
          const props = data?.features?.[0]?.properties || {}
          spotName =
            props.name ||
            props.address_line1 ||
            props.street ||
            `Current GPS (${curLat.toFixed(4)}, ${curLng.toFixed(4)})`
        } catch {
          spotName = `Current GPS (${curLat.toFixed(4)}, ${curLng.toFixed(4)})`
        }
      } else {
        spotName = `Current GPS (${curLat.toFixed(4)}, ${curLng.toFixed(4)})`
      }
    }

    const chosenCategory = customPinCategory || 'Food & drink'

    const ok = await handlePinPlace({
      id: `current-gps-${Date.now()}`,
      name: spotName,
      category: chosenCategory,
      lat: curLat,
      lng: curLng,
    })

    setSavingCurrentGps(false)

    if (ok) {
      setCustomPinName('')
      setCustomPinCoords(null)
      setAddressOrCoordsInput('')
      setPreviewDraftPlace(null)
      setPinMode(null)
      if (tutorialActive && tutorialStep === 12) {
        persistTutorialStep(13)
      }
    }
  }

  const handleQuickLogExpense = async (e) => {
    e.preventDefault()
    if (!user?.id) {
      setStatusMsg('Please sign in first to log an expense.')
      return
    }
    const numAmt = parseFloat(quickLogAmount)
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setStatusMsg('Enter a valid expense amount.')
      return
    }

    const spotLabel = quickLogSpotName || 'pinned location'
    const finalDesc = (quickLogDesc || `Expense at ${spotLabel}`).trim()

    setSavingQuickExpense(true)
    const { error } = await supabase.from('transactions').insert([
      {
        user_id: user.id,
        description: finalDesc,
        amount: numAmt,
        type: 'expense',
        category: quickLogCategory,
        created_at: new Date().toISOString(),
      },
    ])
    setSavingQuickExpense(false)

    if (error) {
      setStatusMsg(`Could not log expense: ${error.message}`)
    } else {
      setQuickLogAmount('')
      setStatusMsg(`Logged RM${numAmt.toFixed(2)} for "${finalDesc}" at ${spotLabel}.`)
    }
  }

  const resolveLocationForDraft = async () => {
    const trimmedName = customPinName.trim()
    const rawInput = addressOrCoordsInput.trim()

    if (!trimmedName && !rawInput && !customPinCoords && (!gpsEnabled || !hasGpsFixRef.current)) {
      setStatusMsg('Paste a full address or Google Maps coordinates first.')
      return null
    }

    const parsedCoords = parseGoogleMapsCoords(rawInput)
    if (parsedCoords) {
      const resolvedName = trimmedName || searchQuery.trim() || 'Pinned spot'
      return {
        id: 'draft-spot',
        name: resolvedName,
        category: customPinCategory || inferCategoryFromText(resolvedName),
        lat: parsedCoords.lat,
        lng: parsedCoords.lng,
        subtitle: `${parsedCoords.lat.toFixed(6)}, ${parsedCoords.lng.toFixed(6)}`,
      }
    }

    if (rawInput) {
      const apiKey = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
      if (!apiKey) {
        setStatusMsg('Missing NEXT_PUBLIC_GEOAPIFY_API_KEY to convert address to coordinates.')
        return null
      }

      setResolvingAddress(true)
      setStatusMsg('')
      try {
        const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(
          rawInput
        )}&filter=countrycode:my&bias=proximity:${coords.lng},${coords.lat}&limit=1&apiKey=${apiKey}`
        const res = await fetch(url)
        const data = await res.json()
        const feat = data?.features?.[0]
        const props = feat?.properties || {}
        const lat = Number(props.lat)
        const lng = Number(props.lon)

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          setStatusMsg('Could not find coordinates for that address. Try adding street or postcode.')
          return null
        }

        const resolvedName =
          trimmedName || searchQuery.trim() || props.name || props.address_line1 || rawInput
        return {
          id: 'draft-spot',
          name: resolvedName,
          category: customPinCategory || inferCategoryFromText(`${resolvedName} ${rawInput}`),
          lat,
          lng,
          subtitle: props.formatted || rawInput,
        }
      } catch (err) {
        console.error('Address geocode error:', err)
        setStatusMsg('Failed to convert address to coordinates.')
        return null
      } finally {
        setResolvingAddress(false)
      }
    }

    const fallbackLat = customPinCoords ? customPinCoords.lat : coords.lat
    const fallbackLng = customPinCoords ? customPinCoords.lng : coords.lng
    const fallbackName = trimmedName || searchQuery.trim() || 'Current spot'

    return {
      id: 'draft-spot',
      name: fallbackName,
      category: customPinCategory || inferCategoryFromText(fallbackName),
      lat: fallbackLat,
      lng: fallbackLng,
      subtitle: `${fallbackLat.toFixed(6)}, ${fallbackLng.toFixed(6)}`,
    }
  }

  const handlePreviewAddressRoute = async () => {
    const resolved = await resolveLocationForDraft()
    if (!resolved) return

    fittedRouteKeyRef.current = null
    userMovedMapRef.current = false
    setPreviewDraftPlace(resolved)
    setSelectedSearchPlace(resolved)
    setStatusMsg(
      `Resolved ${resolved.lat.toFixed(5)}, ${resolved.lng.toFixed(5)} — zoom or drag map freely before pinning.`
    )
    scrollToLiveMap()
  }

  const handleSaveCustomPin = async (e) => {
    e.preventDefault()
    if (tutorialActive && tutorialStep >= 9 && tutorialStep <= 14) {
      return
    }
    const trimmedName = customPinName.trim()
    if (!trimmedName) {
      setStatusMsg('Enter a spot name first.')
      return
    }

    const parsedNow = parseGoogleMapsCoords(addressOrCoordsInput)
    const resolved =
      previewDraftPlace &&
      (!parsedNow ||
        (Math.abs(previewDraftPlace.lat - parsedNow.lat) < 1e-6 &&
          Math.abs(previewDraftPlace.lng - parsedNow.lng) < 1e-6))
        ? { ...previewDraftPlace, name: trimmedName, category: customPinCategory }
        : await resolveLocationForDraft()

    if (!resolved) return

    const ok = await handlePinPlace({
      id: 'custom-spot',
      name: trimmedName,
      category: customPinCategory,
      lat: resolved.lat,
      lng: resolved.lng,
    })

    if (ok) {
      setCustomPinName('')
      setCustomPinCoords(null)
      setAddressOrCoordsInput('')
      setPreviewDraftPlace(null)
      setPinMode(null)
      if (tutorialActive && tutorialStep === 11) {
        persistTutorialStep(12)
      }
    }
  }

  const handleUnpinPlace = async (savedId, placeName) => {
    if (!user) return
    const { error } = await supabase
      .from('saved_places')
      .delete()
      .eq('id', savedId)
      .eq('user_id', user.id)

    if (!error) {
      delete intersectingStateRef.current[String(savedId)]
      writePersistedIntersectionMap(user.id, intersectingStateRef.current)
      setStatusMsg(`Removed "${placeName}" from pinned places`)
      await fetchSavedPlaces(user.id)
      if (tutorialActive && tutorialStep === 14) {
        completeTutorialAndReturnHome()
      }
    }
  }

  const handlePreviewOnMap = (place, { shouldScroll = false } = {}) => {
    fittedRouteKeyRef.current = null
    hasCenteredOnceRef.current = true
    userMovedMapRef.current = false
    setSelectedSearchPlace({
      ...place,
      category: place.category || inferCategoryFromText(place.name || ''),
    })
    setIsSearchListOpen(false)
    if (tutorialActive && tutorialStep === 10 && step10SubPhase === 'preview') {
      setStep10SubPhase('confirm')
    }
    if (shouldScroll) {
      scrollToLiveMap()
    }
  }

  const handleClearSelection = () => {
    fittedRouteKeyRef.current = null
    userMovedMapRef.current = false
    setSelectedSearchPlace(null)
    setPreviewDraftPlace(null)
    setRouteData(null)
    if (mapInstanceRef.current && hasGpsFixRef.current) {
      mapInstanceRef.current.setView([coords.lat, coords.lng], 16)
    }
  }

  const handleTutorialAction = () => {
    if (tutorialStep === 9) {
      setSearchQuery(TUTORIAL_TARGET_QUERY)
      setIsSearchListOpen(true)
      setStep10SubPhase('pin')
      persistTutorialStep(10)
      searchInputRef.current?.focus()
    } else if (tutorialStep === 11) {
      persistTutorialStep(12)
    } else if (tutorialStep === 12) {
      persistTutorialStep(13)
    }
  }

  const handleTutorialInstructionClick = () => {
    if (tutorialStep === 9) {
      searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      searchInputRef.current?.focus()
    } else if (tutorialStep === 10) {
      if (step10SubPhase === 'preview' && pendingSearchPlace) {
        handlePreviewOnMap(pendingSearchPlace, { shouldScroll: true })
      } else if (step10SubPhase === 'confirm') {
        categoryDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    } else if (tutorialStep === 11) {
      pinAddressBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 12) {
      saveGpsBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 13) {
      const target = pauseSpotBtnRef.current || pinnedSpotsSectionRef.current
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (tutorialStep === 14) {
      const target = unpinSpotBtnRef.current || pinnedSpotsSectionRef.current
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const isDark = theme === 'dark'
  const selectedPinned = selectedSearchPlace ? isAlreadyPinned(selectedSearchPlace) : false
  const cappedSearchResults = searchResults.slice(0, MAX_SEARCH_RESULTS)
  const visibleSearchResults = showAllSearchSlots
    ? cappedSearchResults
    : cappedSearchResults.slice(0, INITIAL_VISIBLE_SEARCH_RESULTS)
  const canExtendSearchSlots = cappedSearchResults.length > INITIAL_VISIBLE_SEARCH_RESULTS

  const isStep9Lock = tutorialActive && tutorialStep === 9
  const isStep10PinLock = tutorialActive && tutorialStep === 10 && step10SubPhase === 'pin'
  const isStep10PreviewLock = tutorialActive && tutorialStep === 10 && step10SubPhase === 'preview'
  const isStep10ConfirmLock = tutorialActive && tutorialStep === 10 && step10SubPhase === 'confirm'
  const isStep11Lock = tutorialActive && tutorialStep === 11
  const isStep12Lock = tutorialActive && tutorialStep === 12
  const isStep13Lock = tutorialActive && tutorialStep === 13
  const isStep14Lock = tutorialActive && tutorialStep === 14
  const isBackgroundBlocked = tutorialActive && tutorialStep >= 9 && tutorialStep <= 14

  return (
    <div
      className={`min-h-screen font-sans antialiased pb-44 ${
        isDark ? 'bg-[#121815] text-[#e2e8f0]' : 'bg-white text-[#1c2a23]'
      }`}
    >
      <main className="max-w-md mx-auto px-3.5 pt-8 space-y-4">
        <div
          className={`flex items-center justify-between gap-2 ${
            isBackgroundBlocked ? 'pointer-events-none opacity-45 select-none' : ''
          }`}
        >
          <Link
            href="/"
            className={`text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
              isDark ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            ← Back to Balance
          </Link>
          <div className="flex items-center gap-2 shrink-0">
            <img
              src={FROG_TOAST_LOGO}
              alt="Frog Expense Tracker"
              className="w-5 h-5 rounded-md object-cover bg-[#ccf244]"
            />
            <span className="text-[11px] font-bold text-gray-400 whitespace-nowrap">
              My GPS: {radiusMeters}m
            </span>
          </div>
        </div>

        <div className={isBackgroundBlocked ? 'pointer-events-none opacity-45 select-none' : ''}>
          <h1 className="text-base sm:text-xl font-bold tracking-tight whitespace-nowrap">
            Live map &amp; nearby places
          </h1>
          <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            {gpsEnabled
              ? 'Search places, pin your favourites, and log expenses through GPS reminders.'
              : 'GPS is turned off — paste a full address or Google Maps coordinates to preview or turn GPS back on.'}
          </p>
        </div>

        {tutorialActive && (
          <FirstTimeTutorial
            userId={user?.id}
            active={true}
            step={tutorialStep}
            isDark={isDark}
            step10SubPhase={step10SubPhase}
            blockBackgroundTaps={true}
            refs={{
              searchInputRef,
              pinAddressBtnRef,
              saveGpsBtnRef,
              pauseSpotBtnRef,
              unpinSpotBtnRef,
            }}
            onInstructionClick={handleTutorialInstructionClick}
            onActionClick={handleTutorialAction}
            onComplete={completeTutorialAndReturnHome}
          />
        )}

        {/* Per-Pinned-Spot Enter / Exit Prompt */}
        {gpsEnabled && activePrompt && !isBackgroundBlocked && (
          <div className="rounded-3xl p-4 bg-[#ccf244] text-[#1a2e05] space-y-2.5 shadow-md">
            <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold uppercase tracking-wider">
              <span className="truncate">
                {activePrompt.type === 'enter'
                  ? 'My GPS intersected pinned spot'
                  : 'My GPS left pinned spot'}
              </span>
              <span className="shrink-0">{activePrompt.timestamp}</span>
            </div>
            <p className="text-sm font-bold wrap-break-words">
              {activePrompt.type === 'enter'
                ? `You are in ${activePrompt.place.place_name} (${activePrompt.distance} m) — remember to log your expense!`
                : `You left ${activePrompt.place.place_name} (${activePrompt.distance} m).`}
            </p>
            <div className="flex gap-2">
              {activePrompt.type === 'enter' && (
                <button
                  type="button"
                  onClick={() => {
                    const spotName = activePrompt.place.place_name || 'pinned location'
                    setQuickLogSpotName(spotName)
                    setQuickLogCategory(activePrompt.place.category || 'Food & drink')
                    setQuickLogDesc(`Expense at ${spotName}`)
                    setQuickExpenseOpen(true)
                  }}
                  className="flex-1 text-center py-2.5 px-3 rounded-xl text-xs font-bold bg-[#1c2a23] text-[#ccf244] cursor-pointer whitespace-nowrap"
                >
                  Log expense here
                </button>
              )}
              <button
                type="button"
                onClick={() => setActivePrompt(null)}
                className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[#1a2e05]/10 cursor-pointer whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Quick Expense Logger */}
        {gpsEnabled && quickExpenseOpen && quickLogSpotName && !isBackgroundBlocked && (
          <form
            ref={quickExpenseFormRef}
            onSubmit={handleQuickLogExpense}
            className={`rounded-3xl p-4 border shadow-xs space-y-2.5 ${
              isDark ? 'bg-[#1e2723] border-emerald-700/40' : 'bg-[#f7f8f4] border-[#eaebe5]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold wrap-break-words">
                Log expense in pinned spot: {quickLogSpotName}
              </p>
              <button
                type="button"
                onClick={() => setQuickExpenseOpen(false)}
                className="text-[11px] text-gray-400 hover:underline cursor-pointer shrink-0"
              >
                Hide
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Amount (RM)"
                value={quickLogAmount}
                onChange={(e) => setQuickLogAmount(e.target.value)}
                className={`min-w-0 p-2.5 rounded-xl text-xs font-bold tabular-nums focus:outline-none ${
                  isDark
                    ? 'bg-[#151c19] text-white'
                    : 'bg-white text-gray-900 border border-gray-200'
                }`}
              />
              <select
                value={quickLogCategory}
                onChange={(e) => setQuickLogCategory(e.target.value)}
                className={`min-w-0 p-2.5 rounded-xl text-xs font-bold focus:outline-none ${
                  isDark
                    ? 'bg-[#151c19] text-gray-200'
                    : 'bg-white text-gray-800 border border-gray-200'
                }`}
              >
                <option value="Food & drink">Food &amp; drink</option>
                <option value="Shopping">Shopping</option>
                <option value="Groceries">Groceries</option>
                <option value="Sports">Sports</option>
                <option value="Transport">Transport</option>
                <option value="Entertainment">Entertainment</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                placeholder="Description"
                value={quickLogDesc}
                onChange={(e) => setQuickLogDesc(e.target.value)}
                className={`w-full sm:flex-1 min-w-0 p-2.5 rounded-xl text-xs font-semibold focus:outline-none ${
                  isDark
                    ? 'bg-[#151c19] text-white'
                    : 'bg-white text-gray-900 border border-gray-200'
                }`}
              />
              <button
                type="submit"
                disabled={savingQuickExpense}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer shrink-0 whitespace-nowrap"
              >
                {savingQuickExpense ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}

        {statusMsg && !isBackgroundBlocked && (
          <div
            className={`px-4 py-2.5 rounded-2xl text-xs font-semibold border wrap-break-words ${
              isDark
                ? 'bg-[#1e2723] border-emerald-700/40 text-emerald-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {statusMsg}
          </div>
        )}

        {/* Global Search Box + Mutually Exclusive Pin Modes */}
        <div
          className={`rounded-3xl p-3.5 sm:p-4 border shadow-xs space-y-3 ${
            isStep9Lock || isStep10PinLock || isStep10ConfirmLock || isStep11Lock || isStep12Lock
              ? 'relative z-50'
              : isBackgroundBlocked
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          } ${isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'}`}
        >
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold">Search any mall or store to pin</label>
            {(searchQuery || selectedSearchPlace || isSearchListOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setSearchResults([])
                  setShowAllSearchSlots(false)
                  setIsSearchListOpen(false)
                  handleClearSelection()
                }}
                className="text-[11px] text-gray-400 hover:underline cursor-pointer shrink-0"
              >
                Clear
              </button>
            )}
          </div>

          <input
            ref={searchInputRef}
            type="text"
            readOnly={isStep9Lock || isStep10PinLock}
            placeholder="Search any mall, store or cafe"
            value={searchQuery}
            onFocus={() => setIsSearchListOpen(true)}
            onChange={(e) => {
              if (isStep9Lock || isStep10PinLock) return
              setSearchQuery(e.target.value)
              setIsSearchListOpen(true)
            }}
            className={`w-full p-3 rounded-2xl text-xs font-semibold border border-transparent focus:outline-none ${
              isStep9Lock || isStep10PinLock ? 'ring-2 ring-[#ccf244]' : ''
            } ${isDark ? 'bg-[#151c19] text-white' : 'bg-gray-100 text-gray-900'}`}
          />

          {isSearchListOpen && (
            <div className="space-y-2 pt-1">
              {searchingGlobal && searchResults.length === 0 ? (
                <p className="text-[11px] text-gray-400 px-1">Searching places...</p>
              ) : (
                <>
                  {visibleSearchResults.length > 0 && (
                    <div
                      className={`space-y-2 ${
                        showAllSearchSlots ? 'max-h-104 overflow-y-auto pr-1' : ''
                      }`}
                    >
                      {visibleSearchResults.map((place) => {
                        const pinned = isAlreadyPinned(place)
                        const pickingThis =
                          pinMode === 'search_result' && pendingSearchPlace?.id === place.id
                        const combinedSearchText = `${place.name || ''} ${
                          place.subtitle || ''
                        }`.toLowerCase()
                        const isIoiSpot =
                          combinedSearchText.includes('ioi mall puchong') ||
                          combinedSearchText.includes('蒲种ioi商场') ||
                          combinedSearchText.includes('蒲种ioi商場') ||
                          combinedSearchText.includes('ioi商场') ||
                          combinedSearchText.includes('ioi商場')
                        const disabledInStep10Pin = isStep10PinLock && !isIoiSpot

                        return (
                          <div
                            key={place.id}
                            className={`p-3 rounded-2xl border flex items-start justify-between gap-2 ${
                              disabledInStep10Pin ? 'opacity-40 pointer-events-none' : ''
                            } ${
                              isDark
                                ? 'bg-[#151c19] border-gray-800'
                                : 'bg-white border-gray-200/80'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handlePreviewOnMap(place)}
                              className="min-w-0 text-left flex-1 cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs font-bold leading-snug wrap-break-words">
                                  {place.name}
                                </p>
                                {gpsEnabled && hasGpsFix && place.distance !== null && (
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                                      isDark
                                        ? 'bg-[#1e2723] text-emerald-300'
                                        : 'bg-gray-100 text-gray-700'
                                    }`}
                                  >
                                    {formatDistanceLabel(place.distance)}
                                  </span>
                                )}
                              </div>
                              {place.subtitle && (
                                <p className="text-[10px] text-gray-400 leading-snug wrap-break-words mt-0.5">
                                  {place.subtitle}
                                </p>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={pinned || pinningId === place.id}
                              onClick={() =>
                                pickingThis ? closePinDrawer() : openSearchResultCategoryDrawer(place)
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap ${
                                pinned
                                  ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                                  : pickingThis
                                  ? 'bg-[#1c2a23] text-[#ccf244]'
                                  : isStep10PinLock && isIoiSpot
                                  ? 'bg-[#ccf244] text-[#1a2e05] ring-4 ring-white scale-105'
                                  : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431]'
                              }`}
                            >
                              {pinned ? 'Pinned ✓' : pickingThis ? 'Choosing...' : 'Pin'}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <a
                    href={buildGoogleMapsSearchUrl(searchQuery)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`w-full p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs font-bold ${
                      isDark
                        ? 'bg-[#151c19] border-gray-800 text-emerald-300 hover:bg-[#19221e]'
                        : 'bg-white border-gray-200/80 text-gray-900 hover:bg-gray-50'
                    }`}
                  >
                    <span className="wrap-break-words">
                      {searchQuery.trim()
                        ? `Search on Google Maps “${searchQuery.trim()}”`
                        : 'Search on Google Maps'}
                    </span>
                    <span className="shrink-0 text-[11px]">↗</span>
                  </a>

                  {canExtendSearchSlots && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
                      <span className="text-[10px] text-gray-400">
                        Showing {visibleSearchResults.length} of {cappedSearchResults.length} (max 10)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllSearchSlots((prev) => !prev)}
                        className="text-[11px] font-bold underline cursor-pointer shrink-0"
                      >
                        {showAllSearchSlots
                          ? `Show top ${INITIAL_VISIBLE_SEARCH_RESULTS}`
                          : `Show up to ${cappedSearchResults.length}`}
                      </button>
                    </div>
                  )}

                  {!searchingGlobal && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
                    <div className="px-1 pt-1">
                      <button
                        type="button"
                        onClick={() => openPinDrawerWithQuery(null, 'address')}
                        className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#ccf244] text-[#1a2e05] cursor-pointer"
                      >
                        + Pin “{searchQuery.trim()}” via address or spot
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Path S: Dropdown Category + Route Preview When Pinning a Search / Nearby Place */}
          {pinMode === 'search_result' && pendingSearchPlace && (
            <form
              ref={categoryDrawerRef}
              onSubmit={handleConfirmSearchResultPin}
              className={`p-3.5 rounded-2xl border space-y-3 ${
                isStep10PreviewLock || isStep10ConfirmLock
                  ? 'relative z-50 ring-2 ring-[#ccf244]'
                  : ''
              } ${isDark ? 'bg-[#151c19] border-gray-800' : 'bg-white border-gray-200'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold wrap-break-words">
                  Pin “{pendingSearchPlace.name}”
                </span>
                {!tutorialActive && (
                  <button
                    type="button"
                    onClick={closePinDrawer}
                    className="text-[11px] text-gray-400 hover:underline cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="pin-category-select"
                  className="block text-[10px] font-bold uppercase tracking-wider text-gray-400"
                >
                  Location category
                </label>
                <select
                  id="pin-category-select"
                  value={customPinCategory}
                  onChange={(e) => setCustomPinCategory(e.target.value)}
                  className={`w-full p-2.5 rounded-xl text-xs font-bold cursor-pointer focus:outline-none ${
                    isDark
                      ? 'bg-[#1e2723] text-white border border-gray-700'
                      : 'bg-gray-100 text-gray-900 border border-gray-200'
                  }`}
                >
                  {PIN_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {gpsEnabled && hasGpsFix ? (
                  <button
                    type="button"
                    onClick={() => handlePreviewOnMap(pendingSearchPlace, { shouldScroll: true })}
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold border cursor-pointer whitespace-nowrap transition-all ${
                      isStep10PreviewLock
                        ? 'bg-[#ccf244] text-[#1a2e05] ring-4 ring-white scale-105 shadow-lg'
                        : isDark
                        ? 'bg-[#1e2723] border-gray-700 text-emerald-300'
                        : 'bg-gray-50 border-gray-200 text-gray-800'
                    }`}
                  >
                    {loadingRoute
                      ? 'Loading route...'
                      : routeData
                      ? `Preview route (${formatDistanceLabel(routeData.distanceMeters)})`
                      : 'Preview route'}
                  </button>
                ) : (
                  <span className="text-[10px] text-gray-400">Turn on GPS to preview route</span>
                )}

                <button
                  type="submit"
                  disabled={pinningId === pendingSearchPlace.id}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] disabled:opacity-40 cursor-pointer whitespace-nowrap transition-all ${
                    isStep10ConfirmLock || isStep10PreviewLock
                      ? 'ring-4 ring-white scale-105 shadow-lg'
                      : ''
                  }`}
                >
                  {pinningId === pendingSearchPlace.id
                    ? 'Pinning...'
                    : `Confirm pin (${customPinCategory})`}
                </button>
              </div>
            </form>
          )}

          {/* Path A: Choose Category & Save Current My GPS Location */}
          {pinMode === 'current_gps' && (
            <form
              onSubmit={handleConfirmSaveCurrentGps}
              className={`p-3 rounded-2xl border space-y-2.5 ${
                isDark ? 'bg-[#151c19] border-gray-800' : 'bg-white border-gray-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold">Pin current My GPS spot</span>
                <button
                  type="button"
                  onClick={closePinDrawer}
                  className="text-[11px] text-gray-400 hover:underline cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              </div>

              <p className="text-[11px] text-gray-400">
                GPS: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)} — choose a category below
              </p>

              <input
                type="text"
                placeholder="Spot Name (optional — auto-fills from location)"
                value={customPinName}
                onChange={(e) => setCustomPinName(e.target.value)}
                className={`w-full p-2.5 rounded-xl text-xs font-semibold focus:outline-none ${
                  isDark ? 'bg-[#1e2723] text-white' : 'bg-gray-100 text-gray-900'
                }`}
              />

              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Location category
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PIN_CATEGORIES.map((cat) => {
                    const active = customPinCategory === cat
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCustomPinCategory(cat)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer transition-colors border ${
                          active
                            ? 'bg-[#ccf244] text-[#1a2e05] border-[#ccf244]'
                            : isDark
                            ? 'bg-[#1e2723] text-gray-300 border-gray-700 hover:bg-[#25302b]'
                            : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200/70'
                        }`}
                      >
                        {cat}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingCurrentGps || isBackgroundBlocked}
                  aria-disabled={savingCurrentGps || isBackgroundBlocked}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-bold whitespace-nowrap ${
                    isBackgroundBlocked
                      ? 'opacity-45 cursor-not-allowed bg-gray-300 text-gray-600 pointer-events-none'
                      : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer'
                  }`}
                >
                  {isBackgroundBlocked
                    ? 'Locked in guide'
                    : savingCurrentGps
                    ? 'Saving GPS...'
                    : `Save as ${customPinCategory}`}
                </button>
              </div>
            </form>
          )}

          {/* Path B: Pin via Full Address / Coords */}
          {pinMode === 'address' && (
            <form
              onSubmit={handleSaveCustomPin}
              className={`p-3 rounded-2xl border space-y-2.5 ${
                isStep11Lock ? 'relative z-50 ring-2 ring-[#ccf244]' : ''
              } ${isDark ? 'bg-[#151c19] border-gray-800' : 'bg-white border-gray-200'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold wrap-break-words">
                  {customPinCoords ? 'Name tapped map spot' : 'Pin via address or coordinates'}
                </span>
                {!isStep11Lock && (
                  <button
                    type="button"
                    onClick={closePinDrawer}
                    className="text-[11px] text-gray-400 hover:underline cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <input
                type="text"
                placeholder="Spot Name"
                value={customPinName}
                onChange={(e) => setCustomPinName(e.target.value)}
                className={`w-full p-2.5 rounded-xl text-xs font-semibold focus:outline-none ${
                  isDark ? 'bg-[#1e2723] text-white' : 'bg-gray-100 text-gray-900'
                }`}
              />

              <div
                className={`w-full rounded-xl flex items-stretch overflow-hidden ${
                  isDark ? 'bg-[#1e2723] text-white' : 'bg-gray-100 text-gray-900'
                }`}
              >
                <input
                  type="text"
                  placeholder="Paste full address"
                  value={addressOrCoordsInput}
                  onChange={(e) => {
                    setAddressOrCoordsInput(e.target.value)
                    setPreviewDraftPlace(null)
                  }}
                  className="flex-1 min-w-0 p-2.5 text-xs font-semibold bg-transparent focus:outline-none"
                />
                {gpsEnabled && hasGpsFix && (
                  <button
                    type="button"
                    disabled={fetchingCurrentAddress}
                    onClick={handleUseCurrentAddress}
                    className={`px-2.5 text-[11px] font-bold border-l shrink-0 whitespace-nowrap cursor-pointer ${
                      isDark
                        ? 'border-gray-700 text-emerald-300 hover:bg-white/5'
                        : 'border-gray-300 text-gray-800 hover:bg-black/5'
                    }`}
                  >
                    {fetchingCurrentAddress ? 'Filling...' : 'Use current address'}
                  </button>
                )}
              </div>

              {previewDraftPlace && (
                <div
                  className={`px-2.5 py-2 rounded-xl text-[10px] font-semibold wrap-break-words ${
                    isDark ? 'bg-[#1e2723] text-emerald-300' : 'bg-emerald-50 text-emerald-900'
                  }`}
                >
                  Converted coords: {Number(previewDraftPlace.lat).toFixed(6)},{' '}
                  {Number(previewDraftPlace.lng).toFixed(6)} — route shown on map below
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={customPinCategory}
                  onChange={(e) => setCustomPinCategory(e.target.value)}
                  className={`flex-1 min-w-28.75 p-2 rounded-xl text-[11px] font-bold cursor-pointer ${
                    isDark ? 'bg-[#1e2723] text-gray-200' : 'bg-gray-100 text-gray-800'
                  }`}
                >
                  {PIN_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                {gpsEnabled && hasGpsFix && (
                  <button
                    type="button"
                    disabled={resolvingAddress}
                    onClick={handlePreviewAddressRoute}
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold border cursor-pointer shrink-0 whitespace-nowrap ${
                      isDark
                        ? 'bg-[#1e2723] border-gray-700 text-emerald-300'
                        : 'bg-gray-50 border-gray-200 text-gray-800'
                    }`}
                  >
                    {resolvingAddress ? 'Finding...' : 'Preview route'}
                  </button>
                )}

                <button
                  type="submit"
                  disabled={resolvingAddress || pinningId === 'custom-spot' || isBackgroundBlocked}
                  aria-disabled={resolvingAddress || pinningId === 'custom-spot' || isBackgroundBlocked}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-bold shrink-0 whitespace-nowrap ${
                    isBackgroundBlocked
                      ? 'opacity-45 cursor-not-allowed bg-gray-300 text-gray-600 pointer-events-none'
                      : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer'
                  }`}
                >
                  {isBackgroundBlocked
                    ? 'Locked in guide'
                    : pinningId === 'custom-spot'
                    ? 'Saving...'
                    : previewDraftPlace
                    ? 'Confirm & pin'
                    : 'Save pin'}
                </button>
              </div>
            </form>
          )}

          {/* Mobile-friendly Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-500/10">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                ref={pinAddressBtnRef}
                type="button"
                disabled={isBackgroundBlocked && !isStep11Lock}
                onClick={() => {
                  if (pinMode === 'address') {
                    closePinDrawer()
                  } else {
                    openPinDrawerWithQuery(null, 'address')
                  }
                }}
                className={`px-3 py-2 rounded-xl text-xs leading-none font-bold whitespace-nowrap shrink-0 bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer transition-all ${
                  isStep11Lock
                    ? 'relative z-50 ring-4 ring-white scale-105 shadow-xl opacity-100'
                    : isBackgroundBlocked
                    ? 'opacity-40 pointer-events-none'
                    : ''
                }`}
              >
                {pinMode === 'address'
                  ? 'Close address'
                  : gpsEnabled
                  ? '+ Pin / Address'
                  : '+ Pin Address'}
              </button>

              {gpsEnabled && hasGpsFix && (
                <button
                  ref={saveGpsBtnRef}
                  type="button"
                  disabled={savingCurrentGps || (isBackgroundBlocked && !isStep12Lock)}
                  onClick={() => {
                    if (pinMode === 'current_gps') {
                      closePinDrawer()
                    } else {
                      openCurrentGpsCategoryDrawer()
                    }
                  }}
                  className={`px-3 py-2 rounded-xl text-xs leading-none font-bold whitespace-nowrap shrink-0 border cursor-pointer transition-all ${
                    isStep12Lock
                      ? 'relative z-50 bg-[#ccf244] text-[#1a2e05] border-[#ccf244] ring-4 ring-white scale-105 shadow-xl opacity-100'
                      : isBackgroundBlocked
                      ? 'opacity-40 pointer-events-none'
                      : pinMode === 'current_gps'
                      ? 'bg-[#1c2a23] text-[#ccf244] border-[#1c2a23]'
                      : isDark
                      ? 'bg-[#151c19] text-emerald-300 border-emerald-700/40'
                      : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  }`}
                >
                  {savingCurrentGps ? 'Saving GPS...' : 'Save current GPS'}
                </button>
              )}
            </div>

            <div
              className={`flex items-center gap-2 shrink-0 ${
                isBackgroundBlocked ? 'pointer-events-none opacity-40 select-none' : ''
              }`}
            >
              <button
                type="button"
                disabled={!gpsEnabled || !hasGpsFix}
                onClick={() => {
                  handleClearSelection()
                  if (hasGpsFixRef.current) {
                    mapInstanceRef.current?.setView([coords.lat, coords.lng], 16)
                  }
                }}
                className={`px-3 py-2 rounded-xl text-xs leading-none font-bold whitespace-nowrap shrink-0 ${
                  !gpsEnabled || !hasGpsFix
                    ? 'opacity-50 cursor-not-allowed bg-gray-200/70 text-gray-400'
                    : isDark
                    ? 'bg-[#151c19] text-gray-300 cursor-pointer'
                    : 'bg-gray-100 text-gray-700 cursor-pointer'
                }`}
              >
                My GPS
              </button>
              <select
                disabled={!gpsEnabled}
                value={radiusMeters}
                onChange={(e) => setRadiusMeters(Number(e.target.value))}
                className={`px-2.5 py-1.5 rounded-xl text-xs leading-tight font-bold whitespace-nowrap shrink-0 ${
                  !gpsEnabled
                    ? 'opacity-50 cursor-not-allowed bg-gray-200/70 text-gray-400'
                    : isDark
                    ? 'bg-[#151c19] text-emerald-300 cursor-pointer'
                    : 'bg-gray-100 text-gray-800 cursor-pointer'
                }`}
              >
                <option value={150}>150 m</option>
                <option value={300}>300 m</option>
                <option value={500}>500 m</option>
              </select>
            </div>
          </div>
        </div>

        {/* Map Container or Inactive GPS State */}
        <div
          ref={mapSectionRef}
          className={`rounded-3xl p-3.5 border space-y-2.5 ${
            isStep10PreviewLock
              ? 'relative z-50 ring-2 ring-[#ccf244]'
              : isBackgroundBlocked
              ? 'pointer-events-none opacity-45 select-none'
              : ''
          } ${isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#f7f8f4] border-[#eaebe5]'}`}
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-medium text-gray-400 wrap-break-words">
              {formatPinnedSummary(savedPlaces)} ·{' '}
              {gpsEnabled ? `${nearbyPlaces.length} nearby` : 'GPS off'}
            </span>
          </div>

          {!gpsEnabled ? (
            <div
              className={`min-h-64 w-full rounded-2xl border border-dashed flex flex-col items-center justify-center p-5 text-center space-y-2.5 ${
                isDark
                  ? 'bg-[#151c19] border-amber-500/40 text-gray-200'
                  : 'bg-amber-50/75 border-amber-300 text-gray-800'
              }`}
            >
              <span className="w-10 h-10 rounded-2xl bg-amber-400/20 text-amber-500 flex items-center justify-center text-lg">
                📍
              </span>
              <p className="text-xs font-extrabold uppercase tracking-wider text-amber-500">
                Map Inactive · GPS Off
              </p>
              <p className="text-xs font-bold">
                Live map and nearby scan are disabled while GPS is off
              </p>
              <p className="text-[11px] text-gray-400 max-w-xs leading-relaxed">
                Turn on GPS location to view the interactive map, scan nearby places, and pin spots.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={handleEnableGpsNow}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer"
                >
                  Turn on GPS now
                </button>
                <Link
                  href="/"
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                    isDark
                      ? 'bg-[#1e2723] text-gray-300 border border-gray-700'
                      : 'bg-white text-gray-700 border border-gray-200'
                  }`}
                >
                  Settings
                </Link>
              </div>
            </div>
          ) : (
            <div
              ref={mapContainerRef}
              style={{ touchAction: 'none' }}
              className="h-64 w-full rounded-2xl overflow-hidden border border-black/10 z-0"
            />
          )}

          {/* Selected Place Route & Google Maps Preview Bar */}
          {selectedSearchPlace && (
            <div
              className={`p-3 rounded-2xl border space-y-2.5 ${
                isDark ? 'bg-[#151c19] border-gray-800' : 'bg-white border-gray-200/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold leading-snug wrap-break-words">
                    {selectedSearchPlace.name}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {!gpsEnabled || !hasGpsFix
                      ? 'Waiting for live GPS fix for route preview'
                      : loadingRoute
                      ? 'Calculating route...'
                      : routeData
                      ? `${
                          routeData.isStraightLine ? 'Straight line' : 'Drive route'
                        } · ${formatDistanceLabel(routeData.distanceMeters)}${
                          routeData.durationSeconds
                            ? ` · ~${formatDurationLabel(routeData.durationSeconds)}`
                            : ''
                        }`
                      : 'Route preview'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-[11px] font-semibold text-gray-400 hover:underline shrink-0 cursor-pointer"
                >
                  Hide route
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildGoogleMapsPlaceUrl(selectedSearchPlace)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex-1 min-w-35 text-center py-2 px-3 rounded-xl text-[11px] font-bold border ${
                    isDark
                      ? 'bg-[#1e2723] border-gray-700 text-emerald-300'
                      : 'bg-gray-50 border-gray-200 text-gray-800'
                  }`}
                >
                  Photos &amp; Google Maps ↗
                </a>

                <button
                  type="button"
                  disabled={selectedPinned || pinningId === selectedSearchPlace.id}
                  onClick={() =>
                    pinMode === 'search_result' && pendingSearchPlace?.id === selectedSearchPlace.id
                      ? closePinDrawer()
                      : openSearchResultCategoryDrawer(selectedSearchPlace)
                  }
                  className={`py-2 px-3.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap ${
                    selectedPinned
                      ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                      : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431]'
                  }`}
                >
                  {selectedPinned
                    ? 'Pinned ✓'
                    : pinningId === selectedSearchPlace.id
                    ? 'Pinning...'
                    : 'Pin place'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Your Pinned Malls & Stores */}
        {savedPlaces.length > 0 && (
          <div
            ref={pinnedSpotsSectionRef}
            className={`space-y-2.5 ${
              isStep13Lock || isStep14Lock
                ? 'relative z-50'
                : isBackgroundBlocked
                ? 'pointer-events-none opacity-45 select-none'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight">
                Your Pinned Spots ({savedPlaces.length})
              </h2>
              <span className="text-[10px] text-gray-400">
                {savedPlaces.filter(isPlaceActive).length} active
              </span>
            </div>

            {savedPlaces.map((sp, idx) => {
              const spotRad = Number(sp.radius_meters || 60)
              const activePin = isPlaceActive(sp)
              const dist =
                gpsEnabled && hasGpsFix
                  ? Math.round(
                      getDistanceMeters(
                        coords.lat,
                        coords.lng,
                        Number(sp.latitude),
                        Number(sp.longitude)
                      )
                    )
                  : null
              const isIntersectingNow =
                gpsEnabled && hasGpsFix && activePin && dist !== null
                  ? dist <= radiusMeters + spotRad
                  : false

              return (
                <div
                  key={sp.id}
                  className={`rounded-3xl p-3.5 sm:p-4 border shadow-xs space-y-2.5 transition-opacity ${
                    activePin ? '' : 'opacity-75'
                  } ${
                    isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handlePreviewOnMap(
                          {
                            id: `saved-${sp.id}`,
                            name: sp.place_name,
                            category: sp.category,
                            lat: Number(sp.latitude),
                            lng: Number(sp.longitude),
                          },
                          { shouldScroll: true }
                        )
                      }
                      className="min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold leading-snug wrap-break-words">
                          {sp.place_name}
                        </h3>
                        {dist !== null && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                              isDark
                                ? 'bg-[#151c19] text-emerald-300'
                                : 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {formatDistanceLabel(dist)}
                          </span>
                        )}
                        {!activePin ? (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-500 shrink-0">
                            Paused
                          </span>
                        ) : (
                          isIntersectingNow && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#ccf244] text-[#1a2e05] shrink-0">
                              Inside GPS circle
                            </span>
                          )
                        )}
                      </div>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {sp.category || 'Saved'} · {spotRad}m zone
                      </p>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-500/10">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        ref={idx === 0 ? pauseSpotBtnRef : null}
                        type="button"
                        disabled={togglingId === sp.id || isStep14Lock}
                        onClick={() => handleTogglePinActive(sp)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer whitespace-nowrap transition-all ${
                          isStep13Lock && idx === 0
                            ? 'relative z-50 bg-[#ccf244] text-[#1a2e05] ring-4 ring-white scale-105 shadow-lg'
                            : activePin
                            ? isDark
                              ? 'bg-[#151c19] text-emerald-300 border border-emerald-700/40'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : isDark
                            ? 'bg-[#151c19] text-amber-300 border border-amber-500/40'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {togglingId === sp.id
                          ? 'Updating...'
                          : activePin
                          ? 'Active · Tap to pause'
                          : 'Paused · Tap to activate'}
                      </button>

                      {isIntersectingNow && !isBackgroundBlocked && (
                        <button
                          type="button"
                          onClick={() => {
                            const spotName = sp.place_name || 'pinned location'
                            setQuickLogSpotName(spotName)
                            setQuickLogCategory(sp.category || 'Food & drink')
                            setQuickLogDesc(`Expense at ${spotName}`)
                            setQuickExpenseOpen(true)
                            requestAnimationFrame(() => {
                              quickExpenseFormRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              })
                            })
                          }}
                          className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431] cursor-pointer whitespace-nowrap"
                        >
                          Log expense
                        </button>
                      )}
                    </div>

                    <button
                      ref={idx === 0 ? unpinSpotBtnRef : null}
                      type="button"
                      disabled={isStep13Lock}
                      onClick={() => handleUnpinPlace(sp.id, sp.place_name)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap transition-all ${
                        isStep14Lock && idx === 0
                          ? 'relative z-50 bg-rose-500 text-white ring-4 ring-[#ccf244] scale-110 shadow-lg'
                          : 'text-red-400 hover:bg-red-500/10'
                      }`}
                    >
                      Unpin
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Nearby Places List (Overpass API) */}
        <div
          className={`space-y-2.5 ${
            isBackgroundBlocked ? 'pointer-events-none opacity-45 select-none' : ''
          }`}
        >
          <h2 className="text-sm font-bold tracking-tight">Nearby Stores &amp; Malls</h2>
          {!gpsEnabled ? (
            <div
              className={`rounded-3xl p-5 border text-center text-xs text-gray-400 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
              }`}
            >
              Nearby scanning is paused because GPS is turned off.
            </div>
          ) : !hasGpsFix || loadingPlaces ? (
            <p className="text-xs text-gray-400 py-4 text-center">
              {!hasGpsFix ? 'Waiting for live GPS fix...' : 'Scanning nearby places...'}
            </p>
          ) : nearbyPlaces.length === 0 ? (
            <div
              className={`rounded-3xl p-5 border text-center text-xs text-gray-400 ${
                isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
              }`}
            >
              No matching places found within {radiusMeters}m. Try searching above, increasing the
              radius, or tapping “+ Pin / Address”.
            </div>
          ) : (
            nearbyPlaces.map((place) => {
              const pinned = isAlreadyPinned(place)
              const pickingThis =
                pinMode === 'search_result' && pendingSearchPlace?.id === place.id
              return (
                <div
                  key={place.id}
                  className={`rounded-3xl p-3.5 sm:p-4 border shadow-xs flex items-center justify-between gap-2.5 ${
                    isDark ? 'bg-[#1e2723] border-gray-800' : 'bg-[#fcfdfa] border-[#eaebe5]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handlePreviewOnMap(place)}
                    className="min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold leading-snug wrap-break-words">{place.name}</h3>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                          isDark ? 'bg-[#151c19] text-emerald-300' : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {formatDistanceLabel(place.distance)}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">{place.category}</p>
                  </button>

                  <button
                    type="button"
                    disabled={pinned || pinningId === place.id}
                    onClick={() =>
                      pickingThis ? closePinDrawer() : openSearchResultCategoryDrawer(place)
                    }
                    className={`px-3 py-2 rounded-2xl text-xs font-bold shrink-0 transition-all cursor-pointer whitespace-nowrap ${
                      pinned
                        ? 'bg-emerald-500/15 text-emerald-500 cursor-default'
                        : pickingThis
                        ? 'bg-[#1c2a23] text-[#ccf244]'
                        : 'bg-[#ccf244] text-[#1a2e05] hover:bg-[#bce431]'
                    }`}
                  >
                    {pinned
                      ? 'Pinned ✓'
                      : pinningId === place.id
                      ? 'Pinning...'
                      : pickingThis
                      ? 'Choosing...'
                      : 'Pin place'}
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

export default function NearbyPlacesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs text-gray-400">
          Loading nearby map...
        </div>
      }
    >
      <NearbyPlacesContent />
    </Suspense>
  )
}

