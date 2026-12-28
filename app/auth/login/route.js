import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const MAX_ATTEMPTS = 5
const LOCKOUT_MS = 60 * 1000 // 1 minute

// In-memory store (replace with Redis/Upstash or a Supabase table for multi-instance prod)
const loginAttempts = new Map()

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
)

function getClientKey(request, email) {
  const forwardedFor = request.headers.get('x-forwarded-for')
  const ip = forwardedFor ? forwardedFor.split(',')[0].trim() : 'unknown'
  return `${email.trim().toLowerCase()}:${ip}`
}

export async function POST(request) {
  try {
    const { email, password } = await request.json()
    const cleanEmail = email?.trim()?.toLowerCase()

    if (!cleanEmail || !password) {
      return NextResponse.json(
        { error: 'Please enter both email and password.' },
        { status: 400 }
      )
    }

    const key = getClientKey(request, cleanEmail)
    const now = Date.now()
    const record = loginAttempts.get(key)

    // 1. Check if this email+IP is currently locked out
    if (record?.lockedUntil && record.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((record.lockedUntil - now) / 1000)
      return NextResponse.json(
        {
          error: `Too many failed attempts. Please wait ${retryAfterSeconds}s before trying again.`,
          lockedUntil: record.lockedUntil,
          retryAfterSeconds,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfterSeconds) },
        }
      )
    }

    // 2. Attempt sign-in with Supabase
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    })

    // 3. On failure, increment counter and lock after 5 attempts
    if (error) {
      const previousCount =
        record?.lockedUntil && record.lockedUntil <= now ? 0 : record?.count || 0
      const newCount = previousCount + 1

      if (newCount >= MAX_ATTEMPTS) {
        const lockedUntil = now + LOCKOUT_MS
        loginAttempts.set(key, { count: newCount, lockedUntil })
        return NextResponse.json(
          {
            error: 'Too many failed attempts. This email is temporarily locked for 60 seconds.',
            lockedUntil,
            retryAfterSeconds: 60,
            attemptsRemaining: 0,
          },
          {
            status: 429,
            headers: { 'Retry-After': '60' },
          }
        )
      }

      loginAttempts.set(key, { count: newCount, lockedUntil: null })
      const remaining = MAX_ATTEMPTS - newCount

      return NextResponse.json(
        {
          error: error.message,
          attemptsRemaining: remaining,
        },
        { status: 401 }
      )
    }

    // 4. On success, clear the failure counter and return the session tokens
    loginAttempts.delete(key)

    return NextResponse.json({
      user: data.user,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    })
  } catch {
    return NextResponse.json(
      { error: 'Unable to sign in right now. Please try again.' },
      { status: 500 }
    )
  }
}
