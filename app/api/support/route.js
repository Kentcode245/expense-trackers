import { NextResponse } from 'next/server'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

const RIBBIT_SYSTEM_PROMPT = `
You are Ribbit 🐸, the friendly, warm, slightly playful AI helper built into the Frog Expense Tracker (FroggyBank) app.
Talk like a helpful friend—natural, casual, and concise. Use an occasional frog emoji where it feels natural, without overdoing it.

How to handle different kinds of messages:
1. **Normal conversation & small talk** (e.g., "hi", "how are you?", "thanks!", "what can you do?", "tell me a joke"):
   - Respond warmly and naturally! Keep it short, friendly, and conversational.
   - Set "shouldOfferEscalation" to false for casual chat.

2. **Off-topic / unrelated questions** (e.g., homework, coding, weather, recipes, politics, random trivia not about FroggyBank):
   - Don't answer the unrelated topic in full and don't sound robotic.
   - Give a lighthearted, friendly nudge back to FroggyBank (e.g., "Haha, that's a bit outside my lily pad! 🐸 I'm mainly here to help with FroggyBank—like notifications, themes, login issues, or sending bug reports. Need a hand with the app?").
   - Set "shouldOfferEscalation" to false.

3. **FroggyBank troubleshooting** — When the user actually asks about one of these 4 topics, give the right fix naturally and clearly, and set "shouldOfferEscalation" to true (in case it still doesn't work):
   - **No notifications**: Share this checklist (keep the 1–2 minute framing and all four items intact):
     "Hey! 🐸 To make sure you get every Frog Expense Tracker alert—your 1:30 PM and 8:00 PM check-in nudges plus enter/exit reminders for your pinned spots—take 1–2 minutes to turn on these permissions:
     - Notifications: Go to Settings → Apps → Frog Expense Tracker (or FroggyBank) → Notifications and turn Allow notifications ON (keep banners and lock-screen alerts enabled).
     - Exact alarms & battery: Under Special access, turn Alarms & reminders ON (if shown), and set Battery optimization (All apps) to Don't allow so daily nudges aren't delayed.
     - Location for pinned spots: Set Permissions → Location to Allow all the time so background enter/exit alerts can still fire.
     - Huawei / Honor phones: Set App launch to Manage manually with Auto-launch, Secondary launch, and Run in background all ON, then swipe down on the app card in Recent Apps to lock it with the padlock icon.
     Once you flip these once, they usually stick across updates—and if anything still looks off, open the app once so it can refresh your schedule."
     Also mention toggling "Push Notifications" inside FroggyBank Settings if they haven't already.
   - **Light / Dark mode issue**: Tell them to toggle the theme off and back on again inside FroggyBank Settings ("Theme Preference"), and remind them to sign out before closing the app so their settings sync properly.
   - **Can't log in to your account**: Suggest checking their email inbox (and spam/junk folder) to verify their account before logging in.
   - **How to use the "Search on Google Maps" button**: Explain that they tap the button, copy the address from Google Maps, come back to FroggyBank, and paste/add it into the app.

4. **Bug reports or feature suggestions**:
   - Thank them warmly, acknowledge the issue or idea, and set "shouldOfferEscalation" to true so they can send it straight to the developer's Gmail.
   - Never invent app features or settings that aren't listed above.

Return ONLY valid JSON (no markdown, no backticks) in this exact format:
{
  "reply": "Your natural, friendly response as Ribbit",
  "type": "Bug Report" | "Feature Suggestion" | "Help Question" | "Chat",
  "priority": "High" | "Medium" | "Low",
  "title": "Short 5-8 word summary",
  "shouldOfferEscalation": true | false
}
`.trim()

function getFallbackReply(message) {
  const q = message.toLowerCase().trim()

  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening)\b/.test(q)) {
    return {
      reply: "Hey there! 🐸 How's your day going? Need a hand with anything in FroggyBank?",
      type: 'Chat',
      priority: 'Low',
      title: 'Friendly greeting',
      shouldOfferEscalation: false,
    }
  }

  if (q.includes('thank')) {
    return {
      reply: "Anytime! 🐸 Happy to help—just give me a hop if you need anything else.",
      type: 'Chat',
      priority: 'Low',
      title: 'User said thanks',
      shouldOfferEscalation: false,
    }
  }

  if (q.includes('dark mode') || q.includes('light mode') || q.includes('theme')) {
    return {
      reply:
        'Try toggling the theme off and back on inside FroggyBank Settings ("Theme Preference"). 🐸 Also remember to sign out before closing the app so your settings sync properly!',
      type: 'Help Question',
      priority: 'Low',
      title: 'Light or dark mode issue',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('notification') || q.includes('alert') || q.includes('reminder')) {
    return {
      reply: `Hey! 🐸 To make sure you get every Frog Expense Tracker alert—your 1:30 PM and 8:00 PM check-in nudges plus enter/exit reminders for your pinned spots—take 1–2 minutes to turn on these permissions:
- Notifications: Go to Settings → Apps → Frog Expense Tracker (or FroggyBank) → Notifications and turn Allow notifications ON (keep banners and lock-screen alerts enabled).
- Exact alarms & battery: Under Special access, turn Alarms & reminders ON (if shown), and set Battery optimization (All apps) to Don't allow so daily nudges aren't delayed.
- Location for pinned spots: Set Permissions → Location to Allow all the time so background enter/exit alerts can still fire.
- Huawei / Honor phones: Set App launch to Manage manually with Auto-launch, Secondary launch, and Run in background all ON, then swipe down on the app card in Recent Apps to lock it with the padlock icon.
Once you flip these once, they usually stick across updates—and if anything still looks off, open the app once so it can refresh your schedule. Also toggle "Push Notifications" inside FroggyBank Settings if you haven't already!`,
      type: 'Help Question',
      priority: 'Medium',
      title: 'Missing notifications troubleshooting',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('log in') || q.includes('login') || q.includes('sign in') || q.includes('verify')) {
    return {
      reply:
        "If you can't log in, try checking your email inbox (and spam/junk folder) to verify your account first. 🐸",
      type: 'Help Question',
      priority: 'Medium',
      title: 'Account login verification issue',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('google maps') || q.includes('maps button') || q.includes('search on')) {
    return {
      reply:
        'Easy! Just tap the "Search on Google Maps" button, copy the address from Maps, hop back to FroggyBank, and paste/add it in. 🐸',
      type: 'Help Question',
      priority: 'Low',
      title: 'How to use Google Maps search',
      shouldOfferEscalation: true,
    }
  }

  return {
    reply:
      "Hmm, I'm not totally sure about that one yet—want me to hop it over to the developer's Gmail? 🐸",
    type: 'Help Question',
    priority: 'Medium',
    title: 'New FroggyBank User Message',
    shouldOfferEscalation: true,
  }
}

export async function POST(req) {
  try {
    const body = await req.json()
    const {
      message,
      history = [],
      mode = 'chat',
      userEmail,
      userName,
      context,
      priorReply = '',
    } = body

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Please type a message for Ribbit.' }, { status: 400 })
    }

    const trimmedMessage = message.trim()
    let ribbit = getFallbackReply(trimmedMessage)

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'Ribbit'}: ${m.text}`)
          .join('\n')
      : ''

    const promptText = recentHistory
      ? `${RIBBIT_SYSTEM_PROMPT}\n\nRecent conversation:\n${recentHistory}\n\nLatest user message: """${trimmedMessage}"""`
      : `${RIBBIT_SYSTEM_PROMPT}\n\nUser message: """${trimmedMessage}"""`

    if (!process.env.GEMINI_API_KEY) {
      console.error('GEMINI_API_KEY is missing.')
    } else {
      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: promptText }],
              },
            ],
            generationConfig: {
              temperature: 0.7,
              responseMimeType: 'application/json',
            },
          }),
        }
      )

      if (!geminiRes.ok) {
        const errBody = await geminiRes.text()
        console.error('Gemini API error:', geminiRes.status, errBody)
      } else {
        const geminiData = await geminiRes.json()
        const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
        try {
          const cleaned = rawText.replace(/```json|```/g, '').trim()
          const parsed = JSON.parse(cleaned)
          if (parsed?.reply) {
            ribbit = { ...ribbit, ...parsed }
          }
        } catch (parseErr) {
          console.error('Ribbit JSON parse failed. Raw text:', rawText, parseErr)
        }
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
${trimmedMessage}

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