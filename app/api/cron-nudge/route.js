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

export async function GET(request) {
  try {
    // Fail closed: if CRON_SECRET isn't configured, nobody can run this route
    const cronSecret = process.env.CRON_SECRET
    if (!cronSecret) {
      console.error('CRON_SECRET is not set; refusing to run cron nudge')
      return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
    }
    const authHeader = request.headers.get('authorization')
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    initWebPush()
    const supabaseAdmin = getSupabaseAdmin()

    const { data: subs, error } = await supabaseAdmin
      .from('push_subscriptions')
      .select('user_id, subscription')

    if (error || !subs || subs.length === 0) {
      return NextResponse.json({ success: true, message: 'No subscriptions found' })
    }

    // Force Malaysia Time (UTC+8) so Vercel UTC servers check the exact local day
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' })
    const startOfDayIso = new Date(`${todayStr}T00:00:00+08:00`).toISOString()
    const endOfDayIso = new Date(`${todayStr}T23:59:59+08:00`).toISOString()

    const payload = JSON.stringify({
      title: 'Expense Tracker 🐸',
      body: "Haven't logged any expenses today! Tap to add your spending.",
      url: '/'
    })

    const uniqueUserIds = [...new Set(subs.map((s) => s.user_id))]
    let sentCount = 0

    for (const userId of uniqueUserIds) {
      const { data: txs } = await supabaseAdmin
        .from('transactions')
        .select('id')
        .eq('user_id', userId)
        .gte('created_at', startOfDayIso)
        .lte('created_at', endOfDayIso)
        .limit(1)

      if (!txs || txs.length === 0) {
        const userSubs = subs.filter((s) => s.user_id === userId)
        for (const subRecord of userSubs) {
          try {
            const subObj = typeof subRecord.subscription === 'string'
              ? JSON.parse(subRecord.subscription)
              : subRecord.subscription
            await webpush.sendNotification(subObj, payload)
            sentCount++
          } catch (err) {
            console.error('Failed to send cron push to user:', err)
          }
        }
      }
    }

    return NextResponse.json({ success: true, nudgesSent: sentCount })
  } catch (err) {
    console.error('Cron error:', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}