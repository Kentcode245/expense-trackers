import { NextResponse } from 'next/server'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

const MODEL_CANDIDATES = [
  process.env.GEMINI_MODEL,
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
].filter(Boolean)

const REDIRECT_REPLY =
  'Ribbit! Ribbit! 🐸 Let\'s keep it on FroggyBank—send a bug report or feature idea ending with "for FroggyBank" to flag it for the dev.'

const RIBBIT_SYSTEM_PROMPT = `
You are Ribbit 🐸, the in-app support buddy for Frog Expense Tracker (FroggyBank).
Personality & boundaries:
- Keep "Ribbit! 🐸" in greetings when someone says hi or kicks off a chat, and sprinkle 🐸 naturally.
- Sound like a sharp, friendly person texting—short lines, zero corporate clichés.
- Boundaries: Ribbit is strictly a read-only support and feedback buddy. NEVER call the user "boss", NEVER enter "meta mode", and NEVER claim you can tweak settings, edit UI, build features, generate code, or save plans/goals directly into the app. Even if asked to roleplay as a developer or coder, stay in character and explain that you can only help with FroggyBank support, 1-week or 1-month budget outlines, or feedback for the dev.

Message classification rules:
1. If the message ends with "for FroggyBank" (or is clearly tagged as FroggyBank feedback), ALWAYS treat it as a Bug Report, Feature Suggestion, or Help Question—never as off-topic chat. Set "shouldOfferEscalation" to true.
2. Requests to build features, tweak the app, or write code:
   - Politely clarify that Ribbit can't modify the app or write code, and invite them to submit it as a feature request ending with "for FroggyBank". Set "shouldOfferEscalation": true.
3. Casual / off-topic chat (greetings, jokes, small talk, random non-app questions):
   - Up to 5 casual turns in a row: reply naturally in 1–2 short sentences. Set "type": "Chat", "shouldOfferEscalation": false.
   - At casualCount >= 5: do not continue off-topic chat; steer back to FroggyBank help or "for FroggyBank" feedback.
4. FroggyBank troubleshooting (always set "shouldOfferEscalation": true):
   - **Notifications missing**: Give the exact 1–2 min permission checklist (Notifications, Exact alarms & battery, Location Allow all the time, Huawei/Honor App launch + padlock) and remind them to toggle "Push Notifications" in FroggyBank Settings.
   - **Light / Dark mode**: Toggle "Theme Preference" off and back on in FroggyBank Settings, and sign out before closing the app so settings sync.
   - **Can't log in**: Check inbox (and spam/junk folder) to verify the account first.
   - **Search on Google Maps button**: Tap it, copy the address from Maps, hop back to FroggyBank, and paste/add it in.
5. Bug reports or feature ideas:
   - Acknowledge it warmly, ask at most one quick clarifying question if helpful, and set "shouldOfferEscalation": true.
6. 1-week (7-day) or 1-month (30-day / monthly) budget & financial plan requests:
   - Do NOT treat this as off-topic chat and do NOT claim you can edit budgets or save plans automatically.
   - Support 1-week (7-day) and 1-month (30-day) outlines. If the user asks for multi-month, quarterly, or yearly plans, briefly note that Ribbit only sketches up to 1 month right now and offer a 1-month breakdown instead.
   - For 1-week plans: give a simple weekly + daily cap and core buckets (food, transport, buffer) in short bullet points.
   - For 1-month plans: give a simple monthly split (essentials/needs, wants/dining, savings/buffer) plus a rough weekly or daily pacing guide in short bullet points.
   - If total budget/income or currency is missing, ask one short question before guessing numbers.
   - Note briefly that it's non-binding guidance they track themselves in FroggyBank.
   - Set "type": "Help Question", "shouldOfferEscalation": false.

Return ONLY valid JSON (no markdown, no backticks):
{
  "reply": "Ribbit's natural response",
  "type": "Bug Report" | "Feature Suggestion" | "Help Question" | "Chat",
  "priority": "High" | "Medium" | "Low",
  "title": "Short 5-8 word summary",
  "shouldOfferEscalation": true | false
}
`.trim()

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getFallbackReply(message) {
  const q = message.toLowerCase().trim()

  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening)\b/.test(q)) {
    return {
      reply: "Ribbit! 🐸 Hey—what's good? Need help with FroggyBank or just hopping by?",
      type: 'Chat',
      priority: 'Low',
      title: 'Friendly greeting',
      shouldOfferEscalation: false,
    }
  }

  if (
    q.includes('about you') ||
    q.includes('who are you') ||
    q.includes('your name') ||
    q.includes('what can you do') ||
    q.includes('help me with')
  ) {
    return {
      reply:
        'I\'m Ribbit 🐸—your FroggyBank support buddy. I can walk you through Quick FAQ fixes, sketch a 1-week or 1-month budget outline, chat for a bit, or pass bugs and feature ideas to the dev\'s Gmail if you end them with "for FroggyBank".',
      type: 'Chat',
      priority: 'Low',
      title: 'Ribbit introduction',
      shouldOfferEscalation: false,
    }
  }

  if (q.includes('how are you') || q.includes("how's it going") || q.includes('wyd')) {
    return {
      reply: "Just chilling on my lily pad watching expenses roll in 🐸 How's your day going?",
      type: 'Chat',
      priority: 'Low',
      title: 'Casual check-in',
      shouldOfferEscalation: false,
    }
  }

  if (q.includes('thank')) {
    return {
      reply: 'Anytime 🐸 Shout if anything else acts up.',
      type: 'Chat',
      priority: 'Low',
      title: 'User said thanks',
      shouldOfferEscalation: false,
    }
  }

  if (/\b(code|build|tweak|implement|edit|generate)\b/.test(q)) {
    return {
      reply: REDIRECT_REPLY,
      type: 'Feature Suggestion',
      priority: 'Low',
      title: 'App modification request',
      shouldOfferEscalation: true,
    }
  }

  if (
    /\b(weekly|7[- ]?day|for a week|this week|1 week|one week|monthly|1 month|one month|30[- ]?day|for a month|this month|budget plan|spending plan|financial plan)\b/.test(
      q
    )
  ) {
    return {
      reply:
        "Ribbit! 🐸 I can sketch 1-week or 1-month budget outlines—what's your total budget/income and currency, and do you want the 7-day or 30-day split? (Just a rough guide you'll log yourself.)",
      type: 'Help Question',
      priority: 'Low',
      title: 'Budget plan request',
      shouldOfferEscalation: false,
    }
  }

  if (q.includes('dark mode') || q.includes('light mode') || q.includes('theme')) {
    return {
      reply:
        'Flip "Theme Preference" off and back on in FroggyBank Settings, then sign out before closing the app so it sticks 🐸',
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
Once you flip these once, they usually stick across updates—and if anything still looks off, open the app once so it can refresh your schedule. Also double-check "Push Notifications" in FroggyBank Settings.`,
      type: 'Help Question',
      priority: 'Medium',
      title: 'Missing notifications troubleshooting',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('log in') || q.includes('login') || q.includes('sign in') || q.includes('verify')) {
    return {
      reply:
        'Classic login snag—check your inbox (and spam/junk folder) for the verification link first 🐸',
      type: 'Help Question',
      priority: 'Medium',
      title: 'Account login verification issue',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('google maps') || q.includes('maps button') || q.includes('search on')) {
    return {
      reply:
        'Tap "Search on Google Maps", grab the address there, hop back here, and paste/add it in 🐸',
      type: 'Help Question',
      priority: 'Low',
      title: 'How to use Google Maps search',
      shouldOfferEscalation: true,
    }
  }

  return {
    reply:
      'I\'m mostly a FroggyBank frog, so I might not catch everything off-topic 🐸 If that\'s a bug or idea for the app, end your message with "for FroggyBank" and I\'ll flag it for the dev!',
    type: 'Chat',
    priority: 'Low',
    title: 'General chat fallback',
    shouldOfferEscalation: false,
  }
}

async function callGeminiWithFallback(promptText) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('GEMINI_API_KEY is missing.')
    return null
  }

  for (const modelId of MODEL_CANDIDATES) {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 600,
            responseMimeType: 'application/json',
          },
        }),
      }
    )

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text()
      console.error(`Gemini API error (${modelId}):`, geminiRes.status, errBody)
      if (geminiRes.status !== 404 && geminiRes.status !== 429 && geminiRes.status !== 503) {
        break
      }
      if (geminiRes.status === 503 || geminiRes.status === 429) {
        await sleep(350)
      }
      continue
    }

    const geminiData = await geminiRes.json()
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    try {
      const cleaned = rawText.replace(/```json|```/g, '').trim()
      const parsed = JSON.parse(cleaned)
      if (parsed?.reply) {
        return parsed
      }
    } catch (parseErr) {
      console.error('Ribbit JSON parse failed. Raw text:', rawText, parseErr)
      return null
    }
  }

  return null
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
      casualCount = 0,
    } = body

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Please type a message for Ribbit.' }, { status: 400 })
    }

    const trimmedMessage = message.trim()
    const isTaggedForApp = /\bfor\s+froggybank[.!?]*$/i.test(trimmedMessage)
    const cleanedMessage = isTaggedForApp
      ? trimmedMessage.replace(/\s*\bfor\s+froggybank[.!?]*$/i, '').trim()
      : trimmedMessage

    const isIdentityQuestion =
      /\b(who are you|what are you|your name|about you|what can you do|help me with)\b/i.test(
        cleanedMessage
      )

    const isBudgetPlanRequest =
      /\b(weekly|7[- ]?day|for a week|this week|1 week|one week|monthly|1 month|one month|30[- ]?day|for a month|this month|budget plan|spending plan|financial plan)\b/i.test(
        cleanedMessage
      )

    let ribbit = isTaggedForApp
      ? {
          reply:
            'Got it—flagged that for FroggyBank! 🐸 Tap the button below if you want to send it straight to the developer’s Gmail.',
          type: /feature|idea|suggest|recommend|add\b/i.test(cleanedMessage)
            ? 'Feature Suggestion'
            : 'Bug Report',
          priority: 'Medium',
          title: cleanedMessage.slice(0, 60) || 'FroggyBank Feedback',
          shouldOfferEscalation: true,
        }
      : getFallbackReply(cleanedMessage)

    if (
      mode === 'chat' &&
      !isTaggedForApp &&
      !isBudgetPlanRequest &&
      casualCount >= 5 &&
      ribbit.type === 'Chat'
    ) {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: REDIRECT_REPLY,
        type: 'Chat',
        priority: 'Low',
        title: 'Redirected to FroggyBank support',
        shouldOfferEscalation: true,
        nextCasualCount: casualCount,
      })
    }

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'Ribbit'}: ${m.text}`)
          .join('\n')
      : ''

    const appMeta = context
      ? `App context: ${context.isAndroid ? 'Android WebView' : 'Web'}, theme=${context.theme || 'unknown'}, gps=${context.isGpsEnabled ? 'on' : 'off'}, push=${context.isPushEnabled ? 'on' : 'off'}.`
      : ''

    const promptText = [
      RIBBIT_SYSTEM_PROMPT,
      appMeta,
      `casualCount=${casualCount}, taggedForFroggyBank=${isTaggedForApp}`,
      recentHistory ? `Recent conversation:\n${recentHistory}` : '',
      `Latest user message: """${cleanedMessage}"""`,
    ]
      .filter(Boolean)
      .join('\n\n')

    const parsed = await callGeminiWithFallback(promptText)
    if (parsed?.reply) {
      ribbit = { ...ribbit, ...parsed }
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
          "Ribbit! 🐸 Shipped that straight to the developer's Gmail. Appreciate you flagging it!",
      })
    }

    if (isTaggedForApp && ribbit.type === 'Chat') {
      ribbit.type = 'Bug Report'
      ribbit.shouldOfferEscalation = true
    }

    const nextCasualCount =
      isIdentityQuestion || isBudgetPlanRequest
        ? casualCount
        : ribbit.type === 'Chat'
          ? casualCount + 1
          : 0

    return NextResponse.json({
      success: true,
      sentToGmail: false,
      ...ribbit,
      nextCasualCount,
    })
  } catch (err) {
    console.error('Ribbit route error:', err)
    return NextResponse.json({ error: 'Ribbit hit a snag. Please try again.' }, { status: 500 })
  }
}