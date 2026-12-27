import { NextResponse } from 'next/server'
import * as webpush from 'web-push'
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey) {
    throw new Error('Missing Supabase URL or service role key')
  }

  return createClient(url, serviceKey)
}

function initWebPush() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY

  if (!publicKey || !privateKey) {
    throw new Error('Missing VAPID public or private key')
  }

  webpush.setVapidDetails('mailto:kenloonyap@gmail.com', publicKey, privateKey)
}

export async function POST(request) {
  try {
    // 1) The caller must be a logged-in user (Supabase access token in the Authorization header)
    const authHeader = request.headers.get('authorization') || ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!token) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
    }

    const supabaseAdmin = getSupabaseAdmin()
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !authData?.user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
    }

    // 2) The notification can only go to the caller's own devices. Any userId in the body is ignored.
    const userId = authData.user.id

    initWebPush()

    const input = await request.json().catch(() => ({}))
    const title = String(input?.title || 'Expense Tracker Notification 🚀').slice(0, 100)
    const body = String(input?.body || 'You have a new update!').slice(0, 300)
    const url =
      typeof input?.url === 'string' && input.url.startsWith('/')
        ? input.url.slice(0, 200)
        : '/'
    const tag =
      typeof input?.tag === 'string' && input.tag.trim()
        ? input.tag.trim().slice(0, 80)
        : undefined

    const { data: subs, error } = await supabaseAdmin
      .from('push_subscriptions')
      .select('subscription')
      .eq('user_id', userId)

    if (error || !subs || subs.length === 0) {
      return NextResponse.json({ success: false, error: 'No subscriptions found' }, { status: 404 })
    }

    const payload = JSON.stringify({ title, body, url, tag })

    const results = await Promise.allSettled(
      subs.map(async (row) => {
        const subObj =
          typeof row.subscription === 'string' ? JSON.parse(row.subscription) : row.subscription
        return webpush.sendNotification(subObj, payload)
      })
    )

    const sent = results.filter((r) => r.status === 'fulfilled').length
    return NextResponse.json({ success: true, sent, failed: results.length - sent })
  } catch (err) {
    console.error('Error sending push notification:', err)
    return NextResponse.json({ success: false, error: 'Failed to send notification' }, { status: 500 })
  }
}
