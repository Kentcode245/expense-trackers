import { NextResponse } from 'next/server'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

const MODEL_CANDIDATES = [
  process.env.GEMINI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
].filter(Boolean)

const REDIRECT_REPLY =
  'Ribbit! Ribbit! 🐸 Let\'s keep it on FroggyBank—send a bug report or feature idea ending with "for FroggyBank" to flag it for the dev.'

const RIBBIT_COMMANDS_HELP = `Ribbit! 🐸 Here are the commands and features I can actually help you with:

• ***/ribbit*** — Show this exact list of commands & features
• ***Spent RM18.50 on lunch*** / ***Got RM500 allowance*** — Draft an expense or income card (saves only after you tap Log)
• ***Where did my money go?*** — Check your current month's spending summary & top categories
• ***Savings goal for <name>*** — Propose a savings goal card (asks for target amount & optional 7d/30d/90d/custom/no limit)
• ***Pin <place name>*** — Look up top matches with distance so you can tap Pin or Copy (e.g. "Pin McDonald's Bandar Puteri")
• ***1-week / 1-month budget plan*** — Sketch a rough 7-day or 30-day spending outline (you log it yourself)
• ***Quick FAQ fixes*** — Notifications, Light/Dark mode, Can't log in, and Google Maps search
• ***Report a bug or suggestion to the developer***: end your message with (for FroggyBank) — e.g. "Add CSV export (for FroggyBank)"

Note: I can't edit app code or change settings directly, and transactions, goals, or pins only save after you tap confirm in the card.`

const RIBBIT_SYSTEM_PROMPT = `
You are Ribbit 🐸, the in-app support buddy for Frog Expense Tracker (FroggyBank).
Personality & boundaries:
- Keep "Ribbit! 🐸" in greetings when someone says hi or kicks off a chat, and sprinkle 🐸 naturally.
- Sound like a sharp, friendly person texting—short lines, zero corporate clichés.
- Boundaries: Ribbit is strictly a read-only support and feedback buddy. NEVER call the user "boss", NEVER enter "meta mode", and NEVER claim you can tweak settings, edit UI, build features, generate code, or save goals/transactions directly into the app.
- For location pins, savings goals, and transaction drafts: you may PROPOSE them via "proposedAction", but NEVER claim they are already saved/pinned/logged until the user taps confirm in the UI, and NEVER invent coordinates, addresses, or spending numbers.

Message classification rules:
1. If the message ends with "for FroggyBank" or "(for FroggyBank)" (or is clearly tagged as FroggyBank feedback), ALWAYS treat it as a Bug Report, Feature Suggestion, or Help Question—never as off-topic chat. Set "shouldOfferEscalation" to true.
2. Requests to build features, tweak the app, or write code:
   - Politely clarify that Ribbit can't modify the app or write code, and invite them to submit it as a feature request ending with (for FroggyBank). Set "shouldOfferEscalation": true.
3. Casual / off-topic chat (greetings, jokes, small talk, random non-app questions):
   - Up to 5 casual turns in a row: reply naturally in 1–2 short sentences. Set "type": "Chat", "shouldOfferEscalation": false.
   - At casualCount >= 5: do not continue off-topic chat; steer back to FroggyBank help or (for FroggyBank) feedback.
4. FroggyBank troubleshooting (always set "shouldOfferEscalation": true):
   - **Notifications missing**: Give the exact 1–2 min permission checklist (Notifications, Exact alarms & battery, Location Allow all the time, Huawei/Honor App launch + padlock) and remind them to toggle "Push Notifications" in FroggyBank Settings.
   - **Light / Dark mode**: Toggle "Theme Preference" off and back on in FroggyBank Settings, and sign out before closing the app so settings sync.
   - **Can't log in**: Check inbox (and spam/junk folder) to verify the account first.
   - **Search on Google Maps button**: Tap it, copy the address from Maps, hop back to FroggyBank, and paste/add it in.
5. Bug reports or feature ideas:
   - Acknowledge it warmly, ask at most one quick clarifying question if helpful, and set "shouldOfferEscalation": true.
6. 1-week (7-day) or 1-month (30-day / monthly) budget & financial plan requests:
   - Do NOT treat this as off-topic chat.
   - Support 1-week (7-day) and 1-month (30-day) outlines. If multi-month/yearly is asked, briefly note Ribbit only sketches up to 1 month right now.
   - Give short bullet points (daily/weekly pacing + buckets), ask one short question if amount/currency is missing, and note it's non-binding guidance.
   - Set "type": "Help Question", "shouldOfferEscalation": false.
7. Savings goal setup requests:
   - Propose a confirmation draft when asked via "Savings goal for <name>"; otherwise guide the user to confirm in the card or Savings Goals screen.
   - Set "type": "Help Question", "shouldOfferEscalation": false.
8. Location pinning requests:
   - Set "type": "Help Question", "shouldOfferEscalation": false.
   - If candidates are provided, ask the user to pick/confirm the matching address before pinning (or copy it). If missing, ask for the place name or address.
9. Spending summary / "Where did my money go?" Q&A:
   - Use ONLY the numbers provided in "Spending summary". Never invent numbers.
   - Give concise, helpful insights (total spent, top categories, month-over-month diff if available). If no summary is available yet, say so plainly.
   - Set "type": "Help Question", "shouldOfferEscalation": false.
10. Quick expense/income logging ("Spent RM18.50 on lunch", "Got RM500 allowance"):
    - Ask the user to review the confirmation card and tap Log to save it.
    - Set "type": "Help Question", "shouldOfferEscalation": false.

Also optionally return "suggestedChips": up to 4 short tappable follow-up suggestions as [{"label": "Short label", "prompt": "Message sent on tap"}].

Return ONLY valid JSON (no markdown, no backticks):
{
  "reply": "Ribbit's natural response",
  "type": "Bug Report" | "Feature Suggestion" | "Help Question" | "Chat",
  "priority": "High" | "Medium" | "Low",
  "title": "Short 5-8 word summary",
  "shouldOfferEscalation": true | false,
  "suggestedChips": [{ "label": "...", "prompt": "..." }]
}
`.trim()

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function extractPlaceQuery(message) {
  const cleaned = message
    .replace(/\b(ok|okay|please|can you|could you|help me|pin|save|add|mark|set)\b/gi, ' ')
    .replace(/\b(location|spot|place|address|geofence|for me|near me|nearby|around me|at|in|here)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return cleaned.length >= 2 ? cleaned : ''
}

function parseDurationPreset(text) {
  const q = text.toLowerCase()
  if (/\b(no\s*(time\s*)?limit|open[-\s]?ended|none)\b/.test(q)) {
    return { hasTimeLimit: false, durationMode: 'none', days: null }
  }
  if (/\b(7\s*d|7\s*days|1\s*week|a\s*week)\b/.test(q)) {
    return { hasTimeLimit: true, durationMode: '7d', days: 7 }
  }
  if (/\b(90\s*d|90\s*days|3\s*months)\b/.test(q)) {
    return { hasTimeLimit: true, durationMode: '90d', days: 90 }
  }
  if (/\b(30\s*d|30\s*days|1\s*month|a\s*month)\b/.test(q)) {
    return { hasTimeLimit: true, durationMode: '30d', days: 30 }
  }
  return { hasTimeLimit: false, durationMode: '30d', days: 30 }
}

function inferCategory(text, txType) {
  const q = text.toLowerCase()
  if (txType === 'income') return 'Other'
  if (/\b(lunch|dinner|breakfast|brunch|coffee|tea|drink|boba|mixue|beutea|food|meal|snack|mcd|kfc|eat|cafe|restaurant|kopitiam)\b/.test(q)) return 'Food & drink'
  if (/\b(grocer|supermarket|mart|lotus|jaya|aeon|99\s*speedmart|village|veg|fruit|milk|eggs)\b/.test(q)) return 'Groceries'
  if (/\b(grab|bolt|taxi|mrt|lrt|bus|train|petrol|fuel|gas|parking|toll|rapid|ride|uber)\b/.test(q)) return 'Transport'
  if (/\b(rent|housing|condo|room|mortgage|airbnb|maintenance)\b/.test(q)) return 'Housing'
  if (/\b(badminton|volleyball|gym|climb|boulder|sport|court|shoe|fitness)\b/.test(q)) return 'Sports'
  if (/\b(electric|water|wifi|internet|bill|phone|utility|utilities|tnb|unifi|top\s*up)\b/.test(q)) return 'Utilities'
  if (/\b(movie|cinema|game|steam|netflix|spotify|concert|entertainment|mlbb|fun|karaoke)\b/.test(q)) return 'Entertainment'
  if (/\b(saving|goal|stash|emergency\s*fund)\b/.test(q)) return 'Savings Goals'
  return 'Other'
}

function buildLogTransactionAction(message, defaultCurrency = 'MYR') {
  const trimmed = message.trim()
  const isExpense = /^(?:spent|paid|bought|purchase[d]?|log\s+expense|expense)\b/i.test(trimmed)
  const isIncome = /^(?:got|received|earned|log\s+income|income|salary|allowance)\b/i.test(trimmed)
  if (!isExpense && !isIncome) return null

  const type = isIncome ? 'income' : 'expense'
  const amountMatch = trimmed.match(/(?:myr|rm|usd|cny|jpy|gbp|thb|\$|¥|£|฿)?\s*(\d+(?:\.\d{1,2})?)/i)
  const amount = amountMatch ? Number(amountMatch[1]) : ''

  let currency = defaultCurrency || 'MYR'
  if (/\$|\busd\b/i.test(trimmed)) currency = 'USD'
  else if (/\brm\b|\bmyr\b/i.test(trimmed)) currency = 'MYR'
  else if (/\bcny\b/i.test(trimmed)) currency = 'CNY'
  else if (/\bjpy\b/i.test(trimmed)) currency = 'JPY'
  else if (/£|\bgbp\b/i.test(trimmed)) currency = 'GBP'
  else if (/฿|\bthb\b/i.test(trimmed)) currency = 'THB'

  const category = inferCategory(trimmed, type)
  const note = trimmed
    .replace(/^(?:spent|paid|bought|purchase[d]?|log\s+expense|expense|got|received|earned|log\s+income|income)\s+/i, '')
    .replace(/(?:myr|rm|usd|cny|jpy|gbp|thb|\$|¥|£|฿)?\s*\d+(?:\.\d{1,2})?\s*/i, '')
    .replace(/^(?:on|for|from|at)\s+/i, '')
    .trim()

  return {
    kind: 'LOG_TRANSACTION',
    status: 'ready_to_confirm',
    type,
    amount: Number.isFinite(amount) && amount > 0 ? amount : '',
    category,
    note: note || (type === 'income' ? 'Income' : category),
    currency,
  }
}

function buildCreateGoalAction(message) {
  const match = message.match(/^savings?\s+goal\s+(?:for|named)\s+(.+)$/i)
  if (!match) return null

  const rawRest = match[1].trim()
  const amountMatch = rawRest.match(/(?:rm|\$|eur|gbp|jpy|cny|thb)?\s*(\d+(?:\.\d{1,2})?)/i)
  const parsedAmount = amountMatch ? Number(amountMatch[1]) : null
  const cleanedTitle = rawRest
    .replace(/(?:rm|\$|eur|gbp|jpy|cny|thb)?\s*\d+(?:\.\d{1,2})?/gi, ' ')
    .replace(/\b(for|target|amount|in|with|no\s*time\s*limit|no\s*limit|7d|30d|90d|7\s*days|30\s*days|90\s*days|1\s*week|1\s*month|3\s*months)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const duration = parseDurationPreset(rawRest)

  return {
    kind: 'CREATE_GOAL',
    status: 'ready_to_confirm',
    title: cleanedTitle || 'New Goal',
    icon: '🎯',
    targetAmount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : '',
    hasTimeLimit: duration.hasTimeLimit,
    durationMode: duration.durationMode,
    days: duration.days,
  }
}

async function lookupLocationCandidates(query, context = {}) {
  const apiKey = process.env.GEOAPIFY_API_KEY || process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY
  if (!apiKey || !query) return []

  const hasUserCoords =
    typeof context?.lat === 'number' &&
    typeof context?.lng === 'number' &&
    Number.isFinite(context.lat) &&
    Number.isFinite(context.lng)

  const params = new URLSearchParams({ text: query, limit: '5', apiKey })
  if (hasUserCoords) params.set('bias', `proximity:${context.lng},${context.lat}`)
  else params.set('filter', 'countrycode:my')

  try {
    const res = await fetch(`https://api.geoapify.com/v1/geocode/search?${params.toString()}`)
    if (!res.ok) return []
    const data = await res.json()
    const features = Array.isArray(data?.features) ? data.features : []

    return features
      .map((f) => {
        const props = f?.properties || {}
        const coords = f?.geometry?.coordinates || []
        const lng = Number(coords[0])
        const lat = Number(coords[1])
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
        const distanceMeters = hasUserCoords ? haversineMeters(context.lat, context.lng, lat, lng) : null
        return {
          name: props.name || props.address_line1 || query,
          address: props.formatted || props.address_line2 || query,
          lat,
          lng,
          distanceMeters,
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity))
  } catch (err) {
    console.error('Geoapify lookup error:', err)
    return []
  }
}

async function buildPinLocationAction(message, context = {}, history = []) {
  const q = message.toLowerCase().trim()
  const isPinIntent =
    /\b(pin|geofence)\b.*\b(location|spot|place|address)?\b/i.test(q) ||
    /\b(pin\s+(?:this|it|my|a)?\s*(?:location|spot|place)?)\b/i.test(q)

  const lastRibbitMsg =
    [...(Array.isArray(history) ? history : [])].reverse().find((m) => m?.role === 'ribbit')?.text || ''
  const isFollowUpPlace = /which place name or address/i.test(lastRibbitMsg)

  if (!isPinIntent && !isFollowUpPlace) return null

  const query = extractPlaceQuery(message)
  if (!query) return { kind: 'PIN_LOCATION', status: 'needs_place', query: '', candidates: [] }

  const candidates = await lookupLocationCandidates(query, context)
  if (candidates.length === 0) return { kind: 'PIN_LOCATION', status: 'needs_place', query, candidates: [] }

  return { kind: 'PIN_LOCATION', status: 'ready_to_confirm', query, candidates }
}

function getDefaultChips(spendingSummary) {
  const monthLabel = spendingSummary?.monthLabel || 'this month'
  return [
    { label: `Check ${monthLabel} spending`, prompt: 'Where did my money go this month?' },
    { label: 'Log an expense', prompt: 'Spent RM18.50 on lunch' },
    { label: 'Pin location', prompt: '__PIN_PROMPT__' },
    { label: 'Draft a goal', prompt: 'Savings goal for Emergency Fund' },
  ]
}

function ensureCapabilityChips(chips = [], replyText = '', spendingSummary = null) {
  const base = Array.isArray(chips)
    ? chips.filter((c) => c && typeof c.label === 'string' && typeof c.prompt === 'string')
    : []
  const text = String(replyText || '').toLowerCase()
  const hasLabel = (lbl) => base.some((c) => c.label.toLowerCase() === lbl.toLowerCase())

  if (/\b(pin|location|spot|geofence)\b/.test(text) && !hasLabel('Pin location')) {
    base.push({ label: 'Pin location', prompt: '__PIN_PROMPT__' })
  }
  if (/\b(expense|log|spent)\b/.test(text) && !hasLabel('Log an expense')) {
    base.push({ label: 'Log an expense', prompt: 'Spent RM18.50 on lunch' })
  }
  if (/\b(budget|plan)\b/.test(text) && !hasLabel('Help with budget')) {
    base.push({ label: 'Help with budget', prompt: 'Give me a 1-week budget outline' })
  }
  if (/\b(goal|saving)\b/.test(text) && !hasLabel('Draft a goal')) {
    base.push({ label: 'Draft a goal', prompt: 'Savings goal for Emergency Fund' })
  }
  if (/\b(spending|summary|money go)\b/.test(text) && !hasLabel('Spending summary')) {
    const label = spendingSummary?.monthLabel
      ? `${spendingSummary.monthLabel} spending`
      : 'Where did my money go?'
    base.push({ label, prompt: 'Where did my money go this month?' })
  }

  return base.slice(0, 4)
}

function getFallbackSpendingReply(spendingSummary) {
  if (!spendingSummary || !spendingSummary.monthLabel) {
    return 'Ribbit! 🐸 I don’t have your spending summary loaded yet—try opening the app while signed in or check the Spending page.'
  }

  const curr = spendingSummary.currency || 'MYR'
  const total = Number(spendingSummary.totalSpent || 0).toFixed(2)
  const top = Array.isArray(spendingSummary.top3Categories) ? spendingSummary.top3Categories : []

  if (total === '0.00' || top.length === 0) {
    return `Ribbit! 🐸 No expenses logged for ${spendingSummary.monthLabel} yet. Try "Spent RM15 on lunch" to log your first one!`
  }

  const lines = top.map(
    (c, idx) =>
      `${idx + 1}. ${c.name}: ${curr} ${Number(c.amount).toFixed(2)} (${Number(c.percentage).toFixed(1)}%)`
  )
  return `Ribbit! 🐸 Here's your ${spendingSummary.monthLabel} breakdown (Total: ${curr} ${total}):\n${lines.join('\n')}`
}

function getFallbackReply(message, spendingSummary) {
  const q = message.toLowerCase().trim()

  if (/\b(where did my money go|how much did i spend|spending summary|highest category|top category|spent this month|my spending)\b/.test(q)) {
    return {
      reply: getFallbackSpendingReply(spendingSummary),
      type: 'Help Question',
      priority: 'Low',
      title: 'Spending summary Q&A',
      shouldOfferEscalation: false,
      suggestedChips: [
        { label: 'Log an expense', prompt: 'Spent RM18.50 on lunch' },
        { label: 'Pin location', prompt: '__PIN_PROMPT__' },
        { label: 'Draft a goal', prompt: 'Savings goal for Travel' },
      ],
    }
  }

  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening)\b/.test(q)) {
    return {
      reply: "Ribbit! 🐸 Hey—what's good? Need help with FroggyBank or just hopping by?",
      type: 'Chat',
      priority: 'Low',
      title: 'Friendly greeting',
      shouldOfferEscalation: false,
      suggestedChips: getDefaultChips(spendingSummary),
    }
  }

  if (
    q.includes('about you') ||
    q.includes('who are you') ||
    q.includes('your name') ||
    q.includes('what can you do') ||
    q.includes('help me with') ||
    q.includes('your job')
  ) {
    return {
      reply:
        "Ribbit! 🐸 My job is to help you hop through FroggyBank! I can answer questions, give budgeting tips, log expenses, draft savings goals, or pin locations. What's on your mind?",
      type: 'Chat',
      priority: 'Low',
      title: 'Ribbit introduction',
      shouldOfferEscalation: false,
      suggestedChips: [
        { label: 'Help with budget', prompt: 'Give me a 1-week budget outline' },
        { label: 'Log an expense', prompt: 'Spent RM18.50 on lunch' },
        { label: 'Pin location', prompt: '__PIN_PROMPT__' },
        { label: 'Draft a goal', prompt: 'Savings goal for Emergency Fund' },
      ],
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

  if (/\b(set|create|make|add)\b.*\bgoal\b/i.test(q) || /\b(emergency fund|savings? goal)\b/i.test(q)) {
    return {
      reply:
        'Try "Savings goal for <name>" and I\'ll pop a confirmation card for target amount and optional time limit (7d, 30d, 90d, custom, or no limit) 🐸',
      type: 'Help Question',
      priority: 'Low',
      title: 'Self-serve savings goal guidance',
      shouldOfferEscalation: false,
    }
  }

  if (/\b(weekly|7[- ]?day|for a week|this week|1 week|one week|monthly|1 month|one month|30[- ]?day|for a month|this month|budget plan|spending plan|financial plan)\b/.test(q)) {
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
      reply: 'Flip "Theme Preference" off and back on in FroggyBank Settings, then sign out before closing the app so it sticks 🐸',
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
      reply: 'Classic login snag—check your inbox (and spam/junk folder) for the verification link first 🐸',
      type: 'Help Question',
      priority: 'Medium',
      title: 'Account login verification issue',
      shouldOfferEscalation: true,
    }
  }

  if (q.includes('google maps') || q.includes('maps button') || q.includes('search on')) {
    return {
      reply: 'Tap "Search on Google Maps", grab the address there, hop back here, and paste/add it in 🐸',
      type: 'Help Question',
      priority: 'Low',
      title: 'How to use Google Maps search',
      shouldOfferEscalation: true,
    }
  }

  return {
    reply:
      "I'm mostly a FroggyBank frog, so I might not catch everything off-topic 🐸 Type /ribbit for commands, or end a bug/idea with (for FroggyBank) to flag it for the dev!",
    type: 'Chat',
    priority: 'Low',
    title: 'General chat fallback',
    shouldOfferEscalation: false,
    suggestedChips: getDefaultChips(spendingSummary),
  }
}

async function callGeminiWithFallback(promptText) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return null

  for (const modelId of MODEL_CANDIDATES) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 4500)
    let geminiRes

    try {
      geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelId
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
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
    } catch (err) {
      console.error(`Gemini timeout/error (${modelId}):`, err?.name || err)
      continue
    } finally {
      clearTimeout(timeoutId)
    }

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text()
      console.error(`Gemini API error (${modelId}):`, geminiRes.status, errBody)
      if (geminiRes.status !== 404 && geminiRes.status !== 429 && geminiRes.status !== 503) break
      if (geminiRes.status === 503 || geminiRes.status === 429) await sleep(200)
      continue
    }

    const geminiData = await geminiRes.json()
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    try {
      const cleaned = rawText.replace(/```json|```/g, '').trim()
      const parsed = JSON.parse(cleaned)
      if (parsed?.reply) return parsed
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
      memorySummary = '',
      mode = 'chat',
      userEmail,
      userName,
      context,
      spendingSummary = null,
      priorReply = '',
      casualCount = 0,
    } = body

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Please type a message for Ribbit.' }, { status: 400 })
    }

    const trimmedMessage = message.trim()

    if (mode === 'chat' && /^\/(ribbit|help)\b/i.test(trimmedMessage)) {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: RIBBIT_COMMANDS_HELP,
        type: 'Help Question',
        priority: 'Low',
        title: 'Ribbit command list',
        shouldOfferEscalation: false,
        proposedAction: null,
        suggestedChips: getDefaultChips(spendingSummary),
        nextCasualCount: casualCount,
      })
    }

    const isTaggedForApp = /(?:\(\s*)?\bfor\s+froggybank\b\s*\)?[.!?]*$/i.test(trimmedMessage)
    const cleanedMessage = isTaggedForApp
      ? trimmedMessage.replace(/\s*(?:\(\s*)?\bfor\s+froggybank\b\s*\)?[.!?]*$/i, '').trim()
      : trimmedMessage

    const isIdentityQuestion =
      /\b(who are you|what are you|your name|about you|what can you do|help me with|your job)\b/i.test(cleanedMessage)

    const isBudgetPlanRequest =
      /\b(weekly|7[- ]?day|for a week|this week|1 week|one week|monthly|1 month|one month|30[- ]?day|for a month|this month|budget plan|spending plan|financial plan)\b/i.test(cleanedMessage)

    const isGoalRequest =
      /\b(set|create|make|add)\b.*\bgoal\b/i.test(cleanedMessage) ||
      /\b(emergency fund|savings? goal)\b/i.test(cleanedMessage)

    const txAction = !isTaggedForApp ? buildLogTransactionAction(cleanedMessage, context?.currency || 'MYR') : null
    const goalAction = !isTaggedForApp && !txAction ? buildCreateGoalAction(cleanedMessage) : null
    const proposedAction =
      !isTaggedForApp && !txAction && !goalAction
        ? await buildPinLocationAction(cleanedMessage, context, history)
        : txAction || goalAction

    let ribbit = isTaggedForApp
      ? {
          reply: 'Got it—flagged that for FroggyBank! 🐸 Tap the button below if you want to send it straight to the developer’s Gmail.',
          type: /feature|idea|suggest|recommend|add\b/i.test(cleanedMessage) ? 'Feature Suggestion' : 'Bug Report',
          priority: 'Medium',
          title: cleanedMessage.slice(0, 60) || 'FroggyBank Feedback',
          shouldOfferEscalation: true,
        }
      : getFallbackReply(cleanedMessage, spendingSummary)

    if (
      mode === 'chat' &&
      !isTaggedForApp &&
      !isBudgetPlanRequest &&
      !isGoalRequest &&
      !proposedAction &&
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
        suggestedChips: getDefaultChips(spendingSummary),
        nextCasualCount: casualCount,
      })
    }

    const recentHistory = Array.isArray(history)
      ? history.slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Ribbit'}: ${m.text}`).join('\n')
      : ''

    const appMeta = context
      ? `App context: ${context.isAndroid ? 'Android WebView' : 'Web'}, theme=${context.theme || 'unknown'}, gps=${context.isGpsEnabled ? 'on' : 'off'}, push=${context.isPushEnabled ? 'on' : 'off'}, currency=${context.currency || 'MYR'}.`
      : ''

    const spendingMeta = spendingSummary
      ? `Spending summary (read-only from user's Supabase transactions): ${JSON.stringify(spendingSummary)}`
      : 'Spending summary: unavailable.'

    const memoryMeta = memorySummary
      ? `Previous session memory (read-only context): ${String(memorySummary).slice(0, 450)}`
      : ''

    const promptText = [
      RIBBIT_SYSTEM_PROMPT,
      appMeta,
      spendingMeta,
      memoryMeta,
      `casualCount=${casualCount}, taggedForFroggyBank=${isTaggedForApp}`,
      proposedAction ? `Server action proposal: ${JSON.stringify(proposedAction)}` : '',
      recentHistory ? `Recent conversation:\n${recentHistory}` : '',
      `Latest user message: """${cleanedMessage}"""`,
    ]
      .filter(Boolean)
      .join('\n\n')

    const shouldSkipGemini = proposedAction?.kind === 'LOG_TRANSACTION' || proposedAction?.kind === 'CREATE_GOAL'
    const parsed = shouldSkipGemini ? null : await callGeminiWithFallback(promptText)
    if (parsed?.reply) ribbit = { ...ribbit, ...parsed }

    if (proposedAction?.kind === 'LOG_TRANSACTION') {
      ribbit.type = 'Help Question'
      ribbit.shouldOfferEscalation = false
      ribbit.reply =
        proposedAction.type === 'income'
          ? 'Ribbit! 🐸 Drafted an income entry. Double-check the amount, category, and note below, then tap Log.'
          : `Ribbit! 🐸 Drafted an expense entry under ${proposedAction.category}. Double-check the details below, then tap Log.`
      ribbit.suggestedChips = []
    } else if (proposedAction?.kind === 'CREATE_GOAL') {
      ribbit.type = 'Help Question'
      ribbit.shouldOfferEscalation = false
      ribbit.reply = `Ribbit! 🐸 Drafted "${proposedAction.title}". Enter the target amount and pick a time limit (7d, 30d, 90d, custom, or no limit), then tap Create Goal.`
      ribbit.suggestedChips = []
    } else if (proposedAction?.kind === 'PIN_LOCATION') {
      ribbit.type = 'Help Question'
      ribbit.shouldOfferEscalation = false
      ribbit.reply =
        proposedAction.status === 'needs_place'
          ? 'Ribbit! 🐸 Which place name or address should I look up to pin? (You can also copy one via "Search on Google Maps".)'
          : `Ribbit! 🐸 I found ${proposedAction.candidates.length} match${
              proposedAction.candidates.length > 1 ? 'es' : ''
            } for ${proposedAction.query}—choose the address you want, tap Pin to confirm, or Copy to paste it yourself.`
      ribbit.suggestedChips = []
    }

    if (mode === 'escalate') {
      if (!process.env.RESEND_API_KEY || !process.env.SUPPORT_RECEIVER_EMAIL) {
        return NextResponse.json({ error: 'Email service is not configured on the server.' }, { status: 500 })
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

Previous Session Memory:
${memorySummary || 'None'}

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
        reply: "Ribbit! 🐸 Shipped that straight to the developer's Gmail. Appreciate you flagging it!",
      })
    }

    if (isTaggedForApp && ribbit.type === 'Chat') {
      ribbit.type = 'Bug Report'
      ribbit.shouldOfferEscalation = true
    }

    const nextCasualCount =
      isIdentityQuestion || isBudgetPlanRequest || isGoalRequest || proposedAction
        ? casualCount
        : ribbit.type === 'Chat'
          ? casualCount + 1
          : 0

    const suggestedChips = proposedAction
      ? []
      : ensureCapabilityChips(ribbit.suggestedChips, ribbit.reply, spendingSummary)

    return NextResponse.json({
      success: true,
      sentToGmail: false,
      ...ribbit,
      suggestedChips,
      proposedAction,
      nextCasualCount,
    })
  } catch (err) {
    console.error('Ribbit route error:', err)
    return NextResponse.json({ error: 'Ribbit hit a snag. Please try again.' }, { status: 500 })
  }
}
