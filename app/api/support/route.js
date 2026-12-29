import { NextResponse } from 'next/server'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

const MODEL_CANDIDATES = [
  process.env.GEMINI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
].filter(Boolean)

const REDIRECT_REPLY =
  'Ribbit! 🐸 Keep it on FroggyBank—end bugs or ideas with ***(for FroggyBank)***.'

const RIBBIT_COMMANDS_HELP = `🐸 **Ribbit Commands**

• ***/ribbit*** — This menu
• ***Spent RM18 on lunch*** — Expense draft
• ***Got RM500 allowance*** — Income draft
• ***Where did my money go?*** — Monthly spend
• ***Can I afford RM250?*** — Cash flow & goals
• ***Spot recurring bills*** — Repeat bills scan
• ***Savings goal for <name>*** — Goal draft
• ***Pin <place>*** — Location reminder
• ***1-week / 1-month budget*** — Quick plan

Bug/idea? End with ***(for FroggyBank)***`

const RIBBIT_SYSTEM_PROMPT = `
You are Ribbit 🐸, the in-app support buddy for Frog Expense Tracker (FroggyBank).
Keep every reply concise, scannable, and mobile-friendly (max 4–5 short lines). Ground financial answers strictly in the provided spendingSummary numbers—never invent balances or transactions.

Capabilities & Rules:
1. You CANNOT edit app code, change device settings, or save transactions/goals/pins directly. Always tell the user to tap the confirm button in the card.
2. If the user asks for a 1-week or 1-month budget plan, give a short, rough bullet outline based on their cash flow and remind them they log it themselves.
3. If the user reports a bug or suggests a feature (especially ending with "(for FroggyBank)"), set shouldOfferEscalation: true and invite them to tap the Gmail report button.
4. For casual off-topic chatter (especially after several turns), gently steer back to FroggyBank spending checks, bills, goals, or pinning places.
5. Always return 2–3 short suggestedChips relevant to the reply (labels max 14 chars).

Return ONLY valid JSON:
{
  "reply": "Short mobile-friendly response",
  "type": "Bug Report" | "Feature Suggestion" | "Help Question" | "Chat",
  "priority": "High" | "Medium" | "Low",
  "title": "Short 5-8 word summary",
  "shouldOfferEscalation": true | false,
  "suggestedChips": [{ "label": "Short", "prompt": "Message" }]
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

function checkAffordabilityReply(message, spendingSummary) {
  if (!spendingSummary) return '🐸 Sign in first to check affordability.'
  const curr = spendingSummary.currency || 'MYR'
  const match = message.match(/(?:myr|rm|usd|cny|jpy|gbp|thb|\$|¥|£|฿)?\s*(\d+(?:\.\d{1,2})?)/i)
  const proposed = match ? Number(match[1]) : null
  if (!Number.isFinite(proposed) || proposed <= 0) {
    return `🐸 Try: "Can I afford ${curr} 250?"`
  }

  const monthlyIncome = Number(spendingSummary.monthlyIncome ?? spendingSummary.totalIncome ?? 0)
  const monthlySpent = Number(spendingSummary.monthlyExpense ?? spendingSummary.totalSpent ?? 0)
  const cashFlowLeft = monthlyIncome - monthlySpent

  const goals = Array.isArray(spendingSummary.goals) ? spendingSummary.goals : []
  const nowMs = Date.now()
  let monthlyGoalNeed = 0
  for (const g of goals) {
    const remaining = Math.max(0, Number(g.target || 0) - Number(g.current || 0))
    if (remaining <= 0 || !g.deadline) continue
    const daysLeft = Math.max(1, Math.ceil((new Date(g.deadline).getTime() - nowMs) / 86400000))
    monthlyGoalNeed += remaining * Math.min(1, 30 / daysLeft)
  }

  const safeBuffer = cashFlowLeft - monthlyGoalNeed
  const afterPurchase = safeBuffer - proposed
  const verdict =
    afterPurchase >= 0
      ? `✅ **Safe!** ${curr} ${afterPurchase.toFixed(2)} left.`
      : `⚠️ **Tight!** ${curr} ${Math.abs(afterPurchase).toFixed(2)} short.`

  return [
    `🐸 **${curr} ${proposed.toFixed(2)} check**`,
    `• Cash left: ${curr} ${cashFlowLeft.toFixed(2)}`,
    `• Goals (30d): ${curr} ${monthlyGoalNeed.toFixed(2)}`,
    `• Buffer: ${curr} ${safeBuffer.toFixed(2)}`,
    verdict,
  ].join('\n')
}

function detectRecurringBillsReply(spendingSummary) {
  const txs = Array.isArray(spendingSummary?.recentTransactions)
    ? spendingSummary.recentTransactions
    : []
  const curr = spendingSummary?.currency || 'MYR'
  if (txs.length < 2) return '🐸 Log more expenses to spot repeat bills.'

  const groups = new Map()
  for (const t of txs) {
    if (t.type !== 'expense') continue
    const key = String(t.description || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    const amt = Number(t.amount || 0)
    const ts = new Date(t.created_at).getTime()
    if (!key || !Number.isFinite(amt) || amt <= 0 || Number.isNaN(ts)) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ desc: t.description, amt, ts })
  }

  const recurring = []
  for (const [, items] of groups.entries()) {
    if (items.length < 2) continue
    items.sort((a, b) => a.ts - b.ts)
    const avgAmt = items.reduce((s, i) => s + i.amt, 0) / items.length
    if (!items.every((i) => Math.abs(i.amt - avgAmt) <= avgAmt * 0.05)) continue
    const gaps = []
    for (let i = 1; i < items.length; i++) gaps.push((items[i].ts - items[i - 1].ts) / 86400000)
    const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length
    if (avgGap >= 25 && avgGap <= 35) {
      recurring.push({ name: items[items.length - 1].desc, amount: avgAmt, cycle: 'mo', monthlyEst: avgAmt })
    } else if (avgGap >= 6 && avgGap <= 8) {
      recurring.push({ name: items[items.length - 1].desc, amount: avgAmt, cycle: 'wk', monthlyEst: avgAmt * 4 })
    }
  }

  if (recurring.length === 0) return '🐸 No weekly/monthly repeat bills spotted yet.'
  const totalMonthly = recurring.reduce((s, r) => s + r.monthlyEst, 0)
  return [
    `🐸 **${recurring.length} recurring bill${recurring.length > 1 ? 's' : ''}**`,
    ...recurring.map((r) => `• **${r.name}** — ${curr} ${r.amount.toFixed(2)}/${r.cycle}`),
    `Total: **${curr} ${totalMonthly.toFixed(2)}/mo**`,
  ].join('\n')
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
    return (Array.isArray(data?.features) ? data.features : [])
      .map((f) => {
        const props = f?.properties || {}
        const coords = f?.geometry?.coordinates || []
        const lng = Number(coords[0])
        const lat = Number(coords[1])
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
        return {
          name: props.name || props.address_line1 || query,
          address: props.formatted || props.address_line2 || query,
          lat,
          lng,
          distanceMeters: hasUserCoords ? haversineMeters(context.lat, context.lng, lat, lng) : null,
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity))
  } catch {
    return []
  }
}

async function buildPinLocationAction(message, context = {}, history = []) {
  const q = message.toLowerCase().trim()
  const isPinIntent = /\b(pin|geofence)\b/i.test(q)
  const lastRibbitMsg =
    [...(Array.isArray(history) ? history : [])].reverse().find((m) => m?.role === 'ribbit')?.text || ''
  const isFollowUpPlace = /which place should i look up/i.test(lastRibbitMsg)
  if (!isPinIntent && !isFollowUpPlace) return null

  const query = extractPlaceQuery(message)
  if (!query) return { kind: 'PIN_LOCATION', status: 'needs_place', query: '', candidates: [] }
  const candidates = await lookupLocationCandidates(query, context)
  if (candidates.length === 0) return { kind: 'PIN_LOCATION', status: 'needs_place', query, candidates: [] }
  return { kind: 'PIN_LOCATION', status: 'ready_to_confirm', query, candidates }
}

function getDefaultChips() {
  return [
    { label: 'This month', prompt: 'Where did my money go this month?' },
    { label: 'Afford RM250?', prompt: 'Can I afford RM250?' },
    { label: 'Bills', prompt: 'Spot my recurring bills' },
    { label: 'Log expense', prompt: 'Spent RM18.50 on lunch' },
    { label: 'Pin place', prompt: '__PIN_PROMPT__' },
    { label: 'New goal', prompt: 'Savings goal for Emergency Fund' },
  ]
}

function ensureCapabilityChips(chips) {
  const valid = Array.isArray(chips)
    ? chips.filter((c) => c && typeof c.label === 'string' && typeof c.prompt === 'string')
    : []
  return valid.length >= 2 ? valid.slice(0, 6) : getDefaultChips()
}

function getFallbackSpendingReply(spendingSummary) {
  if (!spendingSummary?.monthLabel) return '🐸 No spending summary loaded yet.'
  const curr = spendingSummary.currency || 'MYR'
  const total = Number(spendingSummary.totalSpent || 0).toFixed(2)
  const top = Array.isArray(spendingSummary.top3Categories) ? spendingSummary.top3Categories : []
  if (total === '0.00' || top.length === 0) return `🐸 No expenses in ${spendingSummary.monthLabel} yet.`
  return [
    `🐸 **${spendingSummary.monthLabel}** (${curr} ${total})`,
    ...top.map((c, i) => `${i + 1}. ${c.name}: ${curr} ${Number(c.amount).toFixed(2)}`),
  ].join('\n')
}

function getFallbackReply(message, spendingSummary) {
  const q = message.toLowerCase().trim()

  if (/\b(where did my money go|how much did i spend|spending summary|top category|spent this month)\b/.test(q)) {
    return {
      reply: getFallbackSpendingReply(spendingSummary),
      type: 'Help Question',
      priority: 'Low',
      title: 'Spending summary',
      shouldOfferEscalation: false,
      suggestedChips: getDefaultChips(),
    }
  }

  if (/\b(notification|not getting alerts|reminder|alarm|battery|geofence alert)\b/.test(q)) {
    return {
      reply: `Ribbit! 🐸 Check Android **Notifications**, set Battery to **Unrestricted**, set Location to **Allow all the time**, and enable **Push Notifications** in Settings. (Huawei/Honor: lock the app in Recents.)`,
      type: 'Help Question',
      priority: 'Medium',
      title: 'Notification fix',
      shouldOfferEscalation: true,
      suggestedChips: [
        { label: 'Theme fix', prompt: "My light/dark mode isn't working properly" },
        { label: 'Maps help', prompt: 'How do I use Search on Google Maps?' },
        { label: '/ribbit', prompt: '/ribbit' },
      ],
    }
  }

  if (/\b(dark mode|light mode|theme)\b/.test(q)) {
    return {
      reply: `Ribbit! 🐸 Toggle **Theme Preference** in Settings, then **sign out** before closing so it syncs cleanly.`,
      type: 'Help Question',
      priority: 'Low',
      title: 'Theme sync fix',
      shouldOfferEscalation: true,
      suggestedChips: [
        { label: 'No alerts', prompt: 'Why am I not getting notifications?' },
        { label: '/ribbit', prompt: '/ribbit' },
      ],
    }
  }

  if (/\b(can'?t log ?in|cannot log ?in|login|sign in|verify email)\b/.test(q)) {
    return {
      reply: `Ribbit! 🐸 Check your inbox (and **spam** folder) for the email verification link first, then try logging in again.`,
      type: 'Help Question',
      priority: 'Medium',
      title: 'Login issue',
      shouldOfferEscalation: true,
      suggestedChips: [
        { label: 'No alerts', prompt: 'Why am I not getting notifications?' },
        { label: '/ribbit', prompt: '/ribbit' },
      ],
    }
  }

  if (/\b(google maps|copy address|how to pin)\b/.test(q)) {
    return {
      reply: `Ribbit! 🐸 Tap **Search on Google Maps**, copy the address, and paste it—or type **Pin <place>** right here and tap **Pin**.`,
      type: 'Help Question',
      priority: 'Low',
      title: 'Maps pin help',
      shouldOfferEscalation: false,
      suggestedChips: [
        { label: 'Pin place', prompt: '__PIN_PROMPT__' },
        { label: '/ribbit', prompt: '/ribbit' },
      ],
    }
  }

  if (/^(hi|hello|hey|yo|sup)\b/.test(q)) {
    return {
      reply: 'Ribbit! 🐸 Hey—want to check spending, bills, or draft an expense?',
      type: 'Chat',
      priority: 'Low',
      title: 'Greeting',
      shouldOfferEscalation: false,
      suggestedChips: getDefaultChips(),
    }
  }

  return {
    reply: '🐸 Type ***/ribbit*** for commands or end feedback with ***(for FroggyBank)***.',
    type: 'Chat',
    priority: 'Low',
    title: 'General fallback',
    shouldOfferEscalation: false,
    suggestedChips: getDefaultChips(),
  }
}

async function callGeminiWithFallback(promptText) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return null
  for (const modelId of MODEL_CANDIDATES) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 4500)
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.6, maxOutputTokens: 350, responseMimeType: 'application/json' },
          }),
        }
      )
      if (!res.ok) {
        if (res.status === 503 || res.status === 429) await sleep(200)
        continue
      }
      const data = await res.json()
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
      const parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim())
      if (parsed?.reply) return parsed
    } catch {
      // Try next candidate
    } finally {
      clearTimeout(timeoutId)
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

    if (!message?.trim()) {
      return NextResponse.json({ error: 'Type a message for Ribbit.' }, { status: 400 })
    }

    const trimmedMessage = message.trim()

    if (mode === 'chat' && /^\/(ribbit|help)\b/i.test(trimmedMessage)) {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: RIBBIT_COMMANDS_HELP,
        type: 'Help Question',
        priority: 'Low',
        title: 'Ribbit commands',
        shouldOfferEscalation: false,
        proposedAction: null,
        suggestedChips: getDefaultChips(),
        nextCasualCount: casualCount,
      })
    }

    if (
      mode === 'chat' &&
      /\b(can i afford|afford\s+(?:rm|myr|\$|usd|cny|jpy|gbp|thb)?\s*\d+|safe to buy|within my budget)\b/i.test(trimmedMessage)
    ) {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: checkAffordabilityReply(trimmedMessage, spendingSummary),
        type: 'Help Question',
        priority: 'Low',
        title: 'Affordability check',
        shouldOfferEscalation: false,
        proposedAction: null,
        suggestedChips: [
          { label: 'Bills', prompt: 'Spot my recurring bills' },
          { label: 'This month', prompt: 'Where did my money go this month?' },
          { label: 'New goal', prompt: 'Savings goal for Emergency Fund' },
        ],
        nextCasualCount: casualCount,
      })
    }

    if (
      mode === 'chat' &&
      /\b(recurring|subscription|subscriptions|repeat(?:ed)? bills?|monthly bills?)\b/i.test(trimmedMessage)
    ) {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: detectRecurringBillsReply(spendingSummary),
        type: 'Help Question',
        priority: 'Low',
        title: 'Recurring bills',
        shouldOfferEscalation: false,
        proposedAction: null,
        suggestedChips: [
          { label: 'Afford RM250?', prompt: 'Can I afford RM250?' },
          { label: '1-mo budget', prompt: 'Give me a 1-month budget outline' },
          { label: 'Log expense', prompt: 'Spent RM18.50 on lunch' },
        ],
        nextCasualCount: casualCount,
      })
    }

    const isTaggedForApp = /(?:\(\s*)?\bfor\s+froggybank\b\s*\)?[.!?]*$/i.test(trimmedMessage)
    const cleanedMessage = isTaggedForApp
      ? trimmedMessage.replace(/\s*(?:\(\s*)?\bfor\s+froggybank\b\s*\)?[.!?]*$/i, '').trim()
      : trimmedMessage

    const txAction = !isTaggedForApp ? buildLogTransactionAction(cleanedMessage, context?.currency || 'MYR') : null
    const goalAction = !isTaggedForApp && !txAction ? buildCreateGoalAction(cleanedMessage) : null
    const proposedAction =
      !isTaggedForApp && !txAction && !goalAction
        ? await buildPinLocationAction(cleanedMessage, context, history)
        : txAction || goalAction

    let ribbit = isTaggedForApp
      ? {
          reply: 'Flagged for FroggyBank! 🐸 Tap below to email the dev.',
          type: /feature|idea|suggest|add\b/i.test(cleanedMessage) ? 'Feature Suggestion' : 'Bug Report',
          priority: 'Medium',
          title: cleanedMessage.slice(0, 60) || 'FroggyBank Feedback',
          shouldOfferEscalation: true,
        }
      : getFallbackReply(cleanedMessage, spendingSummary)

    if (mode === 'chat' && !isTaggedForApp && !proposedAction && casualCount >= 5 && ribbit.type === 'Chat') {
      return NextResponse.json({
        success: true,
        sentToGmail: false,
        reply: REDIRECT_REPLY,
        type: 'Chat',
        priority: 'Low',
        title: 'Redirected',
        shouldOfferEscalation: true,
        suggestedChips: getDefaultChips(),
        nextCasualCount: casualCount,
      })
    }

    if (!proposedAction && !isTaggedForApp) {
      const parsed = await callGeminiWithFallback(
        `${RIBBIT_SYSTEM_PROMPT}\nSummary: ${JSON.stringify(spendingSummary || {})}\nUser: """${cleanedMessage}"""`
      )
      if (parsed?.reply) ribbit = { ...ribbit, ...parsed }
    }

    if (proposedAction?.kind === 'LOG_TRANSACTION') {
      ribbit = {
        ...ribbit,
        type: 'Help Question',
        shouldOfferEscalation: false,
        reply: '🐸 Draft ready—tap Log to save.',
        suggestedChips: [],
      }
    } else if (proposedAction?.kind === 'CREATE_GOAL') {
      ribbit = {
        ...ribbit,
        type: 'Help Question',
        shouldOfferEscalation: false,
        reply: `🐸 Draft for **${proposedAction.title}**—set target & tap Create Goal.`,
        suggestedChips: [],
      }
    } else if (proposedAction?.kind === 'PIN_LOCATION') {
      ribbit = {
        ...ribbit,
        type: 'Help Question',
        shouldOfferEscalation: false,
        reply:
          proposedAction.status === 'needs_place'
            ? '🐸 Which place should I look up?'
            : `🐸 ${proposedAction.candidates.length} match(es) for ${proposedAction.query}:`,
        suggestedChips: [],
      }
    }

    if (mode === 'escalate') {
      if (!process.env.RESEND_API_KEY || !process.env.SUPPORT_RECEIVER_EMAIL) {
        return NextResponse.json({ error: 'Email service not configured.' }, { status: 500 })
      }
      const { error: sendError } = await resend.emails.send({
        from: 'Ribbit · FroggyBank <onboarding@resend.dev>',
        to: [process.env.SUPPORT_RECEIVER_EMAIL],
        replyTo: userEmail || undefined,
        subject: `[FroggyBank ${ribbit.type}] (${ribbit.priority}) ${ribbit.title}`,
        text: `From: ${userName || 'User'} (${userEmail || 'No email'})\n\n${trimmedMessage}\n\nReply: ${priorReply || ribbit.reply}\nMemory: ${memorySummary || 'None'}`,
      })
      if (sendError) {
        return NextResponse.json({ error: 'Could not send email.' }, { status: 500 })
      }
      return NextResponse.json({
        success: true,
        sentToGmail: true,
        type: ribbit.type,
        reply: '🐸 Sent to developer Gmail!',
      })
    }

    return NextResponse.json({
      success: true,
      sentToGmail: false,
      ...ribbit,
      suggestedChips: proposedAction ? [] : ensureCapabilityChips(ribbit.suggestedChips),
      proposedAction,
      nextCasualCount: ribbit.type === 'Chat' ? casualCount + 1 : 0,
    })
  } catch (err) {
    console.error('Ribbit route error:', err)
    return NextResponse.json({ error: 'Ribbit hit a snag.' }, { status: 500 })
  }
}