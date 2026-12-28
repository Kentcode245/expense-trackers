import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const MAX_ATTEMPTS = 5
const LOCKOUT_MS = 60 * 1000 // 1 minute

// Per-email in-memory store (replace with Redis/Upstash or a Supabase table for multi-instance prod)
const loginAttempts = new Map()

function getSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY')
  }
  return createClient(url, anonKey)
}

function getEmailKey(email) {
  return email.trim().toLowerCase()
}

export async function POST(request) {
  try {
    const body = await request.json()
    const cleanEmail = body?.email?.trim()?.toLowerCase()
    const password = body?.password

    if (!cleanEmail || !password) {
      return NextResponse.json(
        { error: 'Incorrect email or password.' },
        { status: 400 }
      )
    }

    const emailKey = getEmailKey(cleanEmail)
    const now = Date.now()
    const record = loginAttempts.get(emailKey)

    // 1. Check if this email address is currently locked
    if (record?.lockedUntil && record.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((record.lockedUntil - now) / 1000)
      return NextResponse.json(
        {
          error: `This email account has been locked due to failed attempts. Try again in ${retryAfterSeconds}s.`,
          locked: true,
          lockedUntil: record.lockedUntil,
          retryAfterSeconds,
          attemptsRemaining: 0,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfterSeconds) },
        }
      )
    }

    // 2. Attempt sign-in with Supabase
    const supabase = getSupabaseClient()
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    })

    // 3. On failure, increment per-email counter and lock after 5 attempts
    if (error) {
      const previousCount =
        record?.lockedUntil && record.lockedUntil <= now ? 0 : record?.count || 0
      const newCount = previousCount + 1

      if (newCount >= MAX_ATTEMPTS) {
        const lockedUntil = now + LOCKOUT_MS
        loginAttempts.set(emailKey, { count: newCount, lockedUntil })

        return NextResponse.json(
          {
            error: 'This email account has been locked due to failed attempts. Try again in 60s.',
            locked: true,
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

      loginAttempts.set(emailKey, { count: newCount, lockedUntil: null })
      const attemptsRemaining = MAX_ATTEMPTS - newCount

      return NextResponse.json(
        {
          error: error.message || 'Invalid login credentials',
          locked: false,
          attemptsRemaining,
        },
        { status: 401 }
      )
    }

    // 4. On success, clear per-email counter
    loginAttempts.delete(emailKey)

    return NextResponse.json({
      user: data.user,
      session: data.session
        ? {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
          }
        : null,
    })
  } catch (err) {
    console.error('POST /api/auth/login error:', err)
    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === 'development'
            ? err?.message || 'Unable to sign in right now. Please try again.'
            : 'Unable to sign in right now. Please try again.',
      },
      { status: 500 }
    )
  }
}