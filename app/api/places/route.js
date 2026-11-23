import { NextResponse } from 'next/server'

export async function GET(request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('mode') // 'nearby' or 'search'
  const query = searchParams.get('q')
  const lat = searchParams.get('lat')
  const lng = searchParams.get('lng')

  try {
    // MODE 1: Scan real shops/cafes within 150m of user's current GPS
    if (mode === 'nearby' && lat && lng) {
      const overpassQuery = `
        [out:json][timeout:15];
        (
          node["shop"]["name"](around:150,${lat},${lng});
          node["amenity"~"cafe|restaurant|fast_food|pharmacy|bank"]["name"](around:150,${lat},${lng});
          way["shop"]["name"](around:150,${lat},${lng});
          way["amenity"~"cafe|restaurant|fast_food|pharmacy|bank"]["name"](around:150,${lat},${lng});
        );
        out center 15;
      `
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'FrogExpenseTrackerPWA/1.0'
        },
        body: `data=${encodeURIComponent(overpassQuery)}`
      })

      const data = await res.json()
      const places = (data.elements || []).map((el) => ({
        id: el.id,
        name: el.tags.name,
        type: el.tags.shop || el.tags.amenity || 'store',
        lat: el.lat || el.center?.lat,
        lng: el.lon || el.center?.lon
      }))

      // Remove duplicate shop names
      const uniquePlaces = Array.from(new Map(places.map((p) => [p.name, p])).values())
      return NextResponse.json({ places: uniquePlaces })
    }

    // MODE 2: Search by keyword (e.g., "Pavilion Bukit Jalil" or "ZUS Coffee")
    if (mode === 'search' && query) {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=6&countrycodes=my`
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'FrogExpenseTrackerPWA/1.0'
        }
      })

      const data = await res.json()
      const places = data.map((item) => ({
        id: item.place_id,
        name: item.name || item.display_name.split(',')[0],
        subtitle: item.display_name,
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon)
      }))

      return NextResponse.json({ places })
    }

    return NextResponse.json({ places: [] })
  } catch (err) {
    console.error('Places API error:', err)
    return NextResponse.json({ places: [], error: err.message }, { status: 500 })
  }
}