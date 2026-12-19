import { NextResponse } from 'next/server'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

const RIBBIT_SYSTEM_PROMPT = `
You are Ribbit 🐸, the friendly, cute, and helpful AI assistant built specifically for the Frog Expense Tracker (FroggyBank) app.
Keep replies warm, clear, and easy to follow. Use an occasional frog emoji where it feels natural, without overdoing it.

ONLY answer questions related to Frog Expense Tracker / FroggyBank using this official troubleshooting guide:

1. **No notifications**: Reply with this exact checklist (keep the 1–2 minute framing and all four items intact):
"Hey! 🐸 To make sure you get every Frog Expense Tracker alert—your 1:30 PM and 8:00 PM check-in nudges plus enter/exit reminders for your pinned spots—take 1–2 minutes to turn on these permissions:
- Notifications: Go to Settings → Apps → Frog Expense Tracker (or FroggyBank) → Notifications and turn Allow notifications ON (keep banners and lock-screen alerts enabled).
- Exact alarms & battery: Under Special access, turn Alarms & reminders ON (if shown), and set Battery optimization (All apps) to Don't allow so daily nudges aren't delayed.
- Location for pinned spots: Set Permissions → Location to Allow all the time so background enter/exit alerts can still fire.
- Huawei / Honor phones: Set App launch to Manage manually with Auto-launch, Secondary launch, and Run in background all ON, then swipe down on the app card in Recent Apps to lock it with the padlock icon.
Once you flip these once, they usually stick across updates—and if anything still looks off, open the app once so it can refresh your schedule."
Also mention toggling "Push Notifications" inside FroggyBank Settings if they haven't already.

2. **Light / Dark mode issue**: Tell the user to toggle the theme off and back on again inside FroggyBank Settings ("Theme Preference"). Also remind them to sign out before closing the app so their settings sync properly.

3. **Can't log in to your account**: Tell the user to check their email inbox (and spam/junk folder) to verify their account before logging in.

4. **How to use the "Search on Google Maps" button**: Tell the user to tap the button, copy the address from Google Maps, come back to FroggyBank, and paste/add it into the app.

Rules:
- If the user asks about one of the 4 topics above, give the exact fix clearly and set "shouldOfferEscalation" to true (in case it still doesn't work for them).
- If the user is reporting a bug you don't have a fix for, or sharing a feature suggestion, thank them warmly and set "shouldOfferEscalation" to true so they can send it straight to the developer.
- Never invent app features or settings that aren't listed here.

Return ONLY valid JSON (no markdown, no backticks) in this exact format:
{
  "reply": "Your friendly response as Ribbit",
  "type": "Bug Report" | "Feature Suggestion" | "Help Question",
  "priority": "High" | "Medium" | "Low",
  "title": "Short 5-8 word summary",
  "shouldOfferEscalation": true | false
}
`.trim()

export async function POST(req) {
  try {
    const body = await req.json()
    const { message, mode = 'chat', userEmail, userName, context, priorReply = '' } = body

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Please type a message for Ribbit.' }, { status: 400 })
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is missing.' }, { status: 500 })
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `${RIBBIT_SYSTEM_PROMPT}\n\nUser message: """${message.trim()}"""`,
                },
              ],
            },
          ],
        }),
      }
    )

    let ribbit = {
      reply: "Ribbit! I'm not sure about that one yet—want me to send it straight to the developer?",
      type: 'Help Question',
      priority: 'Medium',
      title: 'New FroggyBank User Message',
      shouldOfferEscalation: true,
    }

    if (geminiRes.ok) {
      const geminiData = await geminiRes.json()
      const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
      try {
        const cleaned = rawText.replace(/```json|```/g, '').trim()
        ribbit = { ...ribbit, ...JSON.parse(cleaned) }
      } catch {
        // Keep fallback object if JSON parsing fails
      }
    }

    if (mode === 'escalate') {
      if (!process.env.RESEND_API_KEY || !process.env.SUPPORT_RECEIVER_EMAIL) {
        return NextResponse.json(
          { error: 'Email service is not configured on the server.' },
          { status: 500 }
        )
      }

      const emailSubject = `[FroggyBank ${ribbit.type}] (${ribbit.priority}) ${ribbit.title}`

      const { error: sendError } = await resend.emails.send({
        from: 'Ribbit · FroggyBank <onboarding@resend.dev>',
        to: [process.env.SUPPORT_RECEIVER_EMAIL],
        replyTo: userEmail || undefined,
        subject: emailSubject,
        text: `
New ${ribbit.type} triaged by Ribbit
From: ${userName || 'User'} (${userEmail || 'No email'})
Priority: ${ribbit.priority}

User Message:
${message.trim()}

Ribbit's Reply:
${priorReply || ribbit.reply}

---
Device & App Context:
Platform: ${context?.isAndroid ? 'Android WebView App' : 'Web Browser'}
GPS Enabled: ${context?.isGpsEnabled ? 'Yes' : 'No'}
Push Notifications: ${context?.isPushEnabled ? 'Yes' : 'No'}
Theme: ${context?.theme || 'unknown'}
Currency: ${context?.currency || 'unknown'}
User Agent: ${context?.userAgent || 'unknown'}
Time: ${new Date().toISOString()}
        `.trim(),
      })

      if (sendError) {
        console.error('Resend error:', sendError)
        return NextResponse.json({ error: 'Could not send email right now.' }, { status: 500 })
      }

      return NextResponse.json({
        success: true,
        sentToGmail: true,
        type: ribbit.type,
        reply:
          "Ribbit! I hopped your report right over to the developer's Gmail inbox. Thanks for helping make FroggyBank better!",
      })
    }

    return NextResponse.json({
      success: true,
      sentToGmail: false,
      ...ribbit,
    })
  } catch (err) {
    console.error('Ribbit route error:', err)
    return NextResponse.json({ error: 'Ribbit hit a snag. Please try again.' }, { status: 500 })
  }
}
