import { NextResponse } from 'next/server'
import * as webpush from 'web-push'
import { createClient } from '@supabase/supabase-js'

webpush.setVapidDetails(
  'mailto:kenloonyap@gmail.com',
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
)

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

export async function POST(request) {
  try {
    const { userId, title, body } = await request.json()

    // Fetch subscriptions for the user
    let query = supabase.from('push_subscriptions').select('*')
    if (userId) {
      query = query.eq('user_id', userId)
    }

    const { data: subs, error } = await query

    if (error || !subs || subs.length === 0) {
      return NextResponse.json({ success: false, error: 'No subscriptions found' }, { status: 404 })
    }

    const payload = JSON.stringify({
      title: title || 'Expense Tracker Notification 🚀',
      body: body || 'You have a new update!'
    })

    const results = await Promise.allSettled(
      subs.map(async (row) => {
        const subObj = typeof row.subscription === 'string' 
          ? JSON.parse(row.subscription) 
          : row.subscription
        return webpush.sendNotification(subObj, payload)
      })
    )

    return NextResponse.json({ success: true, results })
  } catch (err) {
    console.error('Error sending push notification:', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}