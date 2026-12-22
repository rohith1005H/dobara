// Dev-only fake of the App API (docs/SPEC.md), used by `npm run dev:mock` while the real
// backend is not running. It runs inside the Vite dev server in Node; the browser bundle never
// imports it. Password: demo. Everything is in memory and resets on restart.
import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'

type Msg = { id: string; type: string; at: string; actor: string; text?: string; data?: Record<string, unknown> }
type Conv = {
  id: string; awb: string; brand: string; customerName: string; city: string; reasonCode: string; language: string
  status: string; outcome: string | null; createdAt: string; resolvedAt: string | null; token: string; timeline: Msg[]
}

const minsAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString()
let seq = 0
const ev = (actor: string, type: string, at: string, text?: string, data?: Msg['data']): Msg => ({ id: 'e' + ++seq, type, at, actor, text, data })

const OPENER: Record<string, string> = {
  en: 'Hi {n}, your {b} order could not be delivered today. Which day and time suits you: morning, afternoon or evening?',
  hinglish: 'Namaste {n}, aapka {b} order aaj deliver nahi ho paya. Kaunsa din aur time theek rahega: subah, dopahar ya shaam?',
  hi: 'नमस्ते {n}, आपका {b} ऑर्डर आज डिलीवर नहीं हो पाया। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
  te: 'నమస్తే {n}, మీ {b} ఆర్డర్ ఈరోజు డెలివరీ కాలేదు. ఏ రోజు, ఏ సమయం వీలవుతుంది: ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం?',
  ta: 'வணக்கம் {n}, உங்கள் {b} ஆர்டர் இன்று டெலிவரி செய்ய முடியவில்லை. எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
}
const REPLY: Record<string, string> = {
  en: 'Tomorrow evening works', hinglish: 'kal shaam theek hai', hi: 'कल शाम ठीक है', ta: 'நாளை மாலை சரி', te: 'రేపు సాయంత్రం సరే',
}
const CONFIRM: Record<string, string> = {
  en: 'Please confirm: tomorrow, evening (4 pm to 8 pm). Reply yes to book.',
  hinglish: 'Confirm karein: kal, shaam (4 se 8 baje). Book karne ke liye haan likhein.',
  hi: 'कृपया पुष्टि करें: कल, शाम (4 से 8 बजे)। बुक करने के लिए हाँ लिखें।',
  te: 'నిర్ధారించండి: రేపు, సాయంత్రం (4 నుండి 8). బుక్ చేయడానికి అవును అని పంపండి.',
  ta: 'உறுதிப்படுத்தவும்: நாளை, மாலை (4 முதல் 8 மணி). பதிவு செய்ய ஆம் என அனுப்பவும்.',
}
const DONE: Record<string, string> = {
  en: 'Done. Your delivery is booked for tomorrow evening.',
  hinglish: 'Ho gaya. Aapki delivery kal shaam ke liye book hai.',
  hi: 'हो गया। आपकी डिलीवरी कल शाम के लिए बुक है।',
  te: 'అయిపోయింది. మీ డెలివరీ రేపు సాయంత్రానికి బుక్ అయింది.',
  ta: 'முடிந்தது. உங்கள் டெலிவரி நாளை மாலைக்கு பதிவு செய்யப்பட்டது.',
}
const PEOPLE = [
  ['Kavya Sharma', 'Mumbai', 'en'], ['Sneha Yadav', 'Delhi', 'hinglish'], ['Karthik Pillai', 'Chennai', 'ta'], ['Rakesh Gupta', 'Patna', 'hi'],
  ['Meena Iyer', 'Coimbatore', 'ta'], ['Arjun Singh', 'Lucknow', 'hinglish'], ['Pooja Nair', 'Bengaluru', 'en'], ['Suresh Kumar', 'Jaipur', 'hi'],
  ['Farhan Qureshi', 'Hyderabad', 'hinglish'], ['Lakshmi Sundaram', 'Chennai', 'ta'], ['Neha Joshi', 'Pune', 'en'], ['Manoj Tiwari', 'Patna', 'hi'],
  ['Divya Menon', 'Bengaluru', 'en'], ['Imran Khan', 'Lucknow', 'hinglish'], ['Anitha Raman', 'Coimbatore', 'ta'], ['Vikram Rathore', 'Jaipur', 'hinglish'],
  ['Sunita Devi', 'Patna', 'hi'], ['Srinivasa Venkata Ramanujacharyulu', 'Hyderabad', 'te'], ['Priya Venkatesh', 'Chennai', 'ta'], ['Amit Verma', 'Delhi', 'hinglish'],
  ['Geeta Mishra', 'Lucknow', 'hi'], ['Siddharth Rao', 'Hyderabad', 'en'], ['Kalaiselvi M', 'Coimbatore', 'ta'], ['Nikhil Agarwal', 'Jaipur', 'hinglish'],
  ['Shabnam Ali', 'Mumbai', 'hinglish'], ['Ramesh Yadav', 'Delhi', 'hi'],
]
const BRANDS = ['Wakefit', 'Plum', 'boAt', 'Snitch', 'Mamaearth', 'Bewakoof', 'The Souled Store', 'Lenskart Lite', 'Sugar Cosmetics', 'Bombay Shaving Co']
const REASONS = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED']
const STATUSES = ['needs_human', 'active', 'awaiting_customer', 'resolved', 'human', 'resolved', 'opted_out', 'awaiting_customer', 'write_failed']

function makeConv(i: number, name: string, city: string, language: string, reasonCode: string, status: string, age: number): Conv {
  const brand = BRANDS[i % BRANDS.length]
  const t = (m: number) => minsAgo(age - m)
  const c: Conv = {
    id: 'c' + (100 + i), awb: 'DLVMOCK' + (100000 + i), brand, customerName: name, city, reasonCode, language, status,
    outcome: status === 'resolved' ? 'reattempt' : status === 'opted_out' ? 'opted_out' : null,
    createdAt: t(0), resolvedAt: status === 'resolved' ? t(9) : null, token: 'tok' + i + Math.random().toString(36).slice(2), timeline: [],
  }
  c.timeline.push(ev('tms', 'ndr_received', t(0), undefined, { reason: reasonCode, attempt: 1 }))
  c.timeline.push(ev('agent', 'message_out', t(1), OPENER[language].replace('{n}', name.split(' ')[0]).replace('{b}', brand)))
  if (status === 'awaiting_customer') return c
  c.timeline.push(ev('customer', 'message_in', t(4), status === 'opted_out' ? 'STOP' : REPLY[language]))
  c.timeline.push(ev('system', 'model_parse', t(4), undefined, { intent: status === 'opted_out' ? 'opt_out' : 'reschedule', day: '+1', slot: 'evening', source: 'llm' }))
  if (status === 'opted_out') {
    c.timeline.push(ev('tms', 'write_succeeded', t(5), undefined, { action: 'opt-out', idempotencyKey: c.id + ':opt-out:1', status: 200 }))
    c.timeline.push(ev('agent', 'message_out', t(5), 'You will not get more messages from us about this order.'))
  } else if (status === 'write_failed') {
    // The customer said yes, every write to the TMS failed, so a person has to look.
    c.status = 'needs_human'
    c.timeline.push(ev('agent', 'message_out', t(5), 'Please confirm: tomorrow, evening (4 pm to 8 pm). Reply yes to book.'))
    c.timeline.push(ev('customer', 'message_in', t(7), 'yes'))
    const key = c.id + ':reattempt:1'
    for (let n = 1; n <= 3; n++) {
      c.timeline.push(ev('tms', n === 1 ? 'write_attempt' : 'write_retry', t(7 + n), undefined, { action: 'reattempt', idempotencyKey: key, attempt: n }))
      c.timeline.push(ev('tms', 'write_failed', t(7 + n), undefined, { action: 'reattempt', idempotencyKey: key, status: 500 }))
    }
    c.timeline.push(ev('agent', 'message_out', t(11), 'We are finalising your booking and will confirm shortly.'))
    c.timeline.push(ev('system', 'handoff', t(11), undefined, { reason: 'write_gave_up' }))
  } else if (status === 'needs_human') {
    c.timeline.push(ev('agent', 'message_out', t(5), 'Please confirm: tomorrow, evening (4 pm to 8 pm). Reply yes to book.'))
    c.timeline.push(ev('customer', 'message_in', t(9), 'yes but can the courier call me first? last time he did not come'))
    c.timeline.push(ev('system', 'handoff', t(9), 'Customer asked for something the bot cannot promise.', { reason: 'unsupported_request' }))
  } else if (status !== 'active') {
    c.timeline.push(ev('agent', 'message_out', t(5), 'Please confirm: tomorrow, evening (4 pm to 8 pm). Reply yes to book.'))
    c.timeline.push(ev('customer', 'message_in', t(7), 'yes'))
    const key = c.id + ':reattempt:1'
    c.timeline.push(ev('tms', 'write_attempt', t(7), undefined, { action: 'reattempt', idempotencyKey: key, attempt: 1 }))
    c.timeline.push(ev('tms', 'write_failed', t(7), undefined, { action: 'reattempt', idempotencyKey: key, status: 500, retryInMs: 800 }))
    c.timeline.push(ev('tms', 'write_retry', t(8), undefined, { action: 'reattempt', idempotencyKey: key, attempt: 2 }))
    c.timeline.push(ev('tms', 'write_succeeded', t(8), undefined, { action: 'reattempt', idempotencyKey: key, status: 200, tmsStatus: 'REATTEMPT_SCHEDULED' }))
    c.timeline.push(ev('agent', 'message_out', t(9), 'Done. Your delivery is booked for tomorrow evening.'))
    if (status === 'human') c.timeline.push(ev('human', 'takeover', t(10), undefined, { by: 'desk' }))
  }
  return c
}

const convs: Conv[] = Array.from({ length: 26 }, (_, i) => {
  const [name, city, lang] = PEOPLE[i % PEOPLE.length]
  return makeConv(i, name, city, lang, REASONS[i % REASONS.length], STATUSES[i % STATUSES.length], 20 + i * 37)
})
const brands = BRANDS.map((brand) => ({ brand, tone: 'friendly', languages: ['en', 'hinglish', 'hi', 'ta', 'te'], allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'] }))
const streams = new Set<ServerResponse>()
const changed = (c: Conv) => streams.forEach((s) => s.write(`event: conversation\ndata: ${JSON.stringify({ id: c.id })}\n\n`))

const summary = (c: Conv) => {
  const last = [...c.timeline].reverse().find((e) => e.text && e.actor !== 'system')
  return {
    id: c.id, awb: c.awb, brand: c.brand, customerName: c.customerName, city: c.city, reasonCode: c.reasonCode, language: c.language,
    status: c.status, outcome: c.outcome, lastMessage: last?.text ?? null, lastMessageAt: last?.at ?? null, createdAt: c.createdAt, resolvedAt: c.resolvedAt,
  }
}
const detail = (c: Conv) => ({
  ...summary(c), customerPhoneMasked: '98XXXXXX21', address: { line1: '108, Civil Lines', landmark: 'SBI ATM', city: c.city, pincode: '400013' },
  codAmount: 749, paymentMode: 'COD', items: [{ name: 'Kurta', qty: 1 }], chatUrl: '/chat/' + c.token, timeline: c.timeline,
})
const chatView = (c: Conv) => ({
  brand: c.brand, customerFirstName: c.customerName.split(' ')[0], status: c.status,
  messages: c.timeline.filter((e) => e.text && e.actor !== 'system').map((e) => ({ id: e.id, from: e.actor, text: e.text, at: e.at })),
})

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x')
  const parts = url.pathname.split('/').filter(Boolean)
  const method = req.method ?? 'GET'
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const send = (status: number, data?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers })
    res.end(data === undefined ? undefined : JSON.stringify(data))
  }
  const fail = (status: number, code: string, message: string) => send(status, { error: { code, message } })
  await new Promise((r) => setTimeout(r, 250)) // feel like a network

  if (parts[0] === 'login' && method === 'POST')
    return body.password === 'demo' ? send(204, undefined, { 'set-cookie': 'sid=mock; Path=/; HttpOnly; SameSite=Lax' }) : fail(401, 'BAD_PASSWORD', 'Wrong password')
  if (parts[0] === 'chat') {
    const c = convs.find((x) => x.token === parts[1])
    if (!c) return fail(404, 'NOT_FOUND', 'Unknown chat')
    if (method === 'POST') {
      if (c.status === 'opted_out' || c.status === 'resolved') return send(200, chatView(c))
      c.timeline.push(ev('customer', 'message_in', new Date().toISOString(), body.text))
      if (/^\s*stop\s*$/i.test(body.text)) {
        c.status = 'opted_out'
        c.outcome = 'opted_out'
        c.timeline.push(ev('tms', 'write_succeeded', new Date().toISOString(), undefined, { action: 'opt-out', status: 200 }))
        c.timeline.push(ev('agent', 'message_out', new Date().toISOString(), 'You will not get more messages from us about this order.'))
      } else if (c.status !== 'human') {
        // A tiny fake bot: anything is read as "tomorrow evening"; a yes books it, with one failed try first.
        await new Promise((r) => setTimeout(r, 1200))
        const now = () => new Date().toISOString()
        if (/^(yes|haan|हाँ|ஆம்|అవును)/i.test(body.text.trim()) && c.status === 'active') {
          const key = c.id + ':reattempt:1'
          c.timeline.push(ev('tms', 'write_attempt', now(), undefined, { action: 'reattempt', idempotencyKey: key, attempt: 1 }))
          c.timeline.push(ev('tms', 'write_failed', now(), undefined, { action: 'reattempt', idempotencyKey: key, status: 500, retryInMs: 800 }))
          c.timeline.push(ev('tms', 'write_retry', now(), undefined, { action: 'reattempt', idempotencyKey: key, attempt: 2 }))
          c.timeline.push(ev('tms', 'write_succeeded', now(), undefined, { action: 'reattempt', idempotencyKey: key, status: 200, tmsStatus: 'REATTEMPT_SCHEDULED' }))
          c.timeline.push(ev('agent', 'message_out', now(), DONE[c.language]))
          Object.assign(c, { status: 'resolved', outcome: 'reattempt', resolvedAt: now() })
        } else {
          c.timeline.push(ev('system', 'model_parse', now(), undefined, { intent: 'reschedule', day: '+1', slot: 'evening', source: 'mock' }))
          c.timeline.push(ev('agent', 'message_out', now(), CONFIRM[c.language]))
          c.status = 'active'
        }
      }
      changed(c)
    }
    return send(200, chatView(c))
  }
  if (!(req.headers.cookie ?? '').includes('sid=mock')) return fail(401, 'UNAUTHENTICATED', 'Sign in first')
  if (parts[0] === 'logout') return send(204, undefined, { 'set-cookie': 'sid=; Path=/; Max-Age=0' })
  if (parts[0] === 'me') return send(200, { ok: true })
  if (parts[0] === 'stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    res.write(': hi\n\n')
    streams.add(res)
    req.on('close', () => streams.delete(res))
    return
  }
  if (parts[0] === 'brands') {
    if (method === 'PUT') {
      const b = brands.find((x) => x.brand === decodeURIComponent(parts[1]))
      if (!b) return fail(404, 'NOT_FOUND', 'Unknown brand')
      Object.assign(b, body)
      return send(200, b)
    }
    return send(200, brands)
  }
  if (parts[0] === 'metrics') {
    const rescued = convs.filter((c) => c.outcome === 'reattempt').length
    const contacted = convs.length
    return send(200, {
      ndrs: 60, contacted, replied: convs.filter((c) => c.status !== 'awaiting_customer').length, resolved: rescued, rescued,
      rescuedPct: (rescued / contacted) * 100, medianResolveMinutes: 47, needsHuman: convs.filter((c) => c.status === 'needs_human').length,
      optedOut: convs.filter((c) => c.status === 'opted_out').length, llmCostInr: 18.4, costPerRescueInr: rescued ? 18.4 / rescued : null, byReason: REASONS.map((reason) => ({
        reason, contacted: convs.filter((c) => c.reasonCode === reason).length,
        rescued: convs.filter((c) => c.reasonCode === reason && c.outcome === 'reattempt').length,
      })), byOutcome: [],
    })
  }
  if (parts[0] === 'demo') {
    const c = makeConv(convs.length, body.customerName, 'Delhi', body.language, body.reasonCode, 'awaiting_customer', 2)
    convs.unshift(c)
    changed(c)
    return send(200, { conversationId: c.id, chatUrl: '/chat/' + c.token })
  }
  if (parts[0] === 'conversations' && !parts[1]) {
    const p = url.searchParams
    const q = (p.get('q') ?? '').toLowerCase()
    const all = convs
      .filter((c) => (!p.get('status') || c.status === p.get('status')) && (!p.get('reason') || c.reasonCode === p.get('reason')))
      .filter((c) => (!p.get('brand') || c.brand === p.get('brand')) && (!p.get('language') || c.language === p.get('language')))
      .filter((c) => !q || [c.customerName, c.awb, c.city].some((s) => s.toLowerCase().includes(q)))
    const from = Number(p.get('cursor') ?? 0)
    return send(200, { items: all.slice(from, from + 20).map(summary), nextCursor: from + 20 < all.length ? String(from + 20) : null })
  }
  const c = convs.find((x) => x.id === parts[1])
  if (!c) return fail(404, 'NOT_FOUND', 'No such conversation')
  if (method === 'GET') return send(200, detail(c))
  const now = new Date().toISOString()
  if (parts[2] === 'takeover') { c.status = 'human'; c.timeline.push(ev('human', 'takeover', now)) }
  else if (parts[2] === 'release') { c.status = 'active'; c.timeline.push(ev('human', 'release', now)) }
  else if (parts[2] === 'resolve') { c.status = 'resolved'; c.outcome = body.outcome; c.resolvedAt = now; c.timeline.push(ev('human', 'resolved', now, undefined, { outcome: body.outcome })) }
  else if (parts[2] === 'retry-write') {
    if (c.timeline.findLast((e) => e.type === 'handoff')?.data?.reason !== 'write_gave_up' || c.status === 'resolved') return fail(409, 'NOTHING_TO_RETRY', 'Nothing is waiting to be sent')
    const key = c.id + ':reattempt:1'
    c.timeline.push(ev('human', 'write_requeued', now, undefined, { requeued: 1 }), ev('system', 'write_attempt', now, undefined, { action: 'reattempt', key, attempt: 4 }))
    c.timeline.push(ev('tms', 'write_ok', now, undefined, { action: 'reattempt', httpStatus: 200, tmsStatus: 'REATTEMPT_SCHEDULED' }), ev('agent', 'message_out', now, DONE[c.language]))
    Object.assign(c, { status: 'resolved', outcome: 'reattempt', resolvedAt: now })
    changed(c)
    return send(202, { requeued: 1 })
  } else if (parts[2] === 'messages') {
    if (c.status === 'opted_out') return fail(403, 'OPTED_OUT', 'Customer opted out')
    if (c.status !== 'human') return fail(409, 'NOT_TAKEN_OVER', 'Take over the conversation first')
    c.timeline.push(ev('human', 'message_out', now, body.text))
  } else return fail(404, 'NOT_FOUND', 'Unknown action')
  changed(c)
  return send(204)
}

export function mockApi(): Plugin {
  return {
    name: 'mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        handle(req, res).catch((e) => {
          res.writeHead(500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { code: 'MOCK_ERROR', message: String(e) } }))
        })
      })
    },
  }
}
