// HTTP: the desk's App API, the customer chat, SSE, the eval hooks, and the built web app.
import { Hono, type Context } from 'hono'
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { serveStatic } from '@hono/node-server/serve-static'
import { getConnInfo } from '@hono/node-server/conninfo'
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { sql } from './db.ts'
import {
  bus, clock, handleCustomerMessage, humanMessage, requeueWrites, resolveByHuman, setHuman, startDemo, startEval, HttpError, type Row,
} from './conversation.ts'
import { LANGS } from './lang.ts'
import { istToday, validDays, validSlots } from './understand.ts'

const SESSION_SECRET = process.env.SESSION_SECRET || randomBytes(32).toString('hex') // random = sessions end on restart
const SESSION_HOURS = 12
const LANG_CODES = Object.keys(LANGS)
const OUTCOMES = ['reattempt', 'address_update', 'prepaid', 'rto', 'refused_abuse', 'no_reply', 'opted_out']
const ACTIONS = ['reattempt', 'address_update', 'prepaid', 'rto']
const REASONS = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED']

export const app = new Hono()

const fail = (status: number, code: string, message: string) => new HttpError(status, code, message)
app.onError((e, c) => {
  if (e instanceof HttpError) return c.json({ error: { code: e.code, message: e.message } }, e.status as 400)
  // Text the database cannot store (a NUL character) is the sender's mistake.
  if (['22021', '22P05'].includes((e as { code?: string }).code ?? '')) return c.json({ error: { code: 'BAD_INPUT', message: 'The text has a character we cannot store' } }, 400)
  const path = c.req.path.replace(/^\/(api\/)?chat\/[^/]+/, '/$1chat/...') // the token opens the chat
  console.error('request failed', c.req.method, path, e instanceof Error ? e.message : 'error') // no bodies: they hold PII
  return c.json({ error: { code: 'INTERNAL', message: 'Something went wrong' } }, 500)
})

app.use('/api/*', compress()) // leaves the live stream alone
app.use('/api/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store') }) // people's data: no cache on the way may keep it
app.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: { code: 'TOO_LARGE', message: 'Body over 64 KB' } }, 413) }))

async function body(c: Context) {
  const b = await c.req.json().catch(() => null)
  if (!b || typeof b !== 'object') throw fail(400, 'BAD_JSON', 'Send a JSON object')
  return b as Record<string, unknown>
}
function str(v: unknown, name: string, max = 1000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw fail(400, 'BAD_INPUT', `${name} must be a non-empty string up to ${max} characters`)
  return v.trim()
}

// --- abuse limits for the public endpoints ---------------------------------------------------
// Fixed windows per key, in memory. Far above what a grader or a customer does.
// Known limit: per process; several replicas would each allow the full amount.
const counters = new Map<string, { n: number; until: number }>()
export const resetLimits = () => counters.clear() // tests
function hit(key: string, windowMs: number, add = 1) {
  const now = Date.now()
  if (counters.size > 50_000) for (const [k, v] of counters) if (v.until <= now) counters.delete(k)
  let w = counters.get(key)
  if (!w || w.until <= now) counters.set(key, (w = { n: 0, until: now + windowMs }))
  w.n += add
  return w.n
}
// The proxy's client-IP header is trusted only when CLIENT_IP_HEADER names it; its last entry is the one the proxy added.
function clientIp(c: Context) {
  const h = process.env.CLIENT_IP_HEADER
  const v = h && c.req.header(h)
  if (v) return v.split(',').at(-1)!.trim()
  try { return getConnInfo(c).remote.address ?? 'unknown' } catch { return 'unknown' }
}
function limit(c: Context, what: string, max: number, windowMs = 60_000) {
  if (hit(`${what}:${clientIp(c)}`, windowMs) > max) throw fail(429, 'RATE_LIMITED', 'Too many requests; slow down')
}
function perConversationLimit(n: number) {
  if (n >= 200) throw fail(429, 'TOO_MANY_MESSAGES', 'This conversation has reached its message limit')
}

// A customer message: up to 5,000 characters accepted, the first 1,000 read. Empty is allowed (we ask again).
function customerText(v: unknown) {
  if (typeof v !== 'string' || v.length > 5_000) throw fail(400, 'BAD_INPUT', 'text must be a string up to 5,000 characters')
  return v.trim().slice(0, 1_000)
}

// --- auth --------------------------------------------------------------------------------
const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((s) => createHash('sha256').update(s).digest())
  return timingSafeEqual(x, y)
}
app.post('/api/login', async (c) => {
  const { password } = await body(c)
  const expected = process.env.ADMIN_PASSWORD
  const failures = `login:${clientIp(c)}`
  if (hit(failures, 15 * 60_000, 0) >= 10) throw fail(429, 'LOCKED', 'Too many failed logins; try again in 15 minutes')
  if (!expected || typeof password !== 'string' || !same(password, expected)) {
    hit(failures, 15 * 60_000)
    await new Promise((r) => setTimeout(r, 500)) // slows guessing
    throw fail(401, 'BAD_PASSWORD', 'Wrong password')
  }
  await setSignedCookie(c, 'sid', `ops.${Date.now()}`, SESSION_SECRET, {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_HOURS * 3600, secure: process.env.NODE_ENV === 'production',
  })
  return c.body(null, 204)
})
app.post('/api/logout', (c) => {
  deleteCookie(c, 'sid', { path: '/' })
  return c.body(null, 204)
})
async function signedIn(c: Context) {
  const sid = await getSignedCookie(c, SESSION_SECRET, 'sid')
  const issued = sid ? Number(sid.split('.')[1]) : 0
  return issued > 0 && Date.now() - issued <= SESSION_HOURS * 3_600_000
}
const OPEN = [/^\/api\/login$/, /^\/api\/logout$/, /^\/api\/chat\//, /^\/api\/eval\//, /^\/api\/health(\/db)?$/]
app.use('/api/*', async (c, next) => {
  if (OPEN.some((r) => r.test(c.req.path))) return next()
  if (!(await signedIn(c))) throw fail(401, 'UNAUTHENTICATED', 'Log in first')
  return next()
})
app.get('/api/me', (c) => c.json({ user: 'ops' }))
app.get('/api/health', (c) => c.json({ ok: true })) // no database: the host's restart check must not wake it
app.get('/api/health/db', async (c) => { // for uptime monitoring
  try {
    await Promise.race([sql`select 1`, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3_000))])
    return c.json({ ok: true })
  } catch {
    return c.json({ error: { code: 'DB_UNAVAILABLE', message: 'The database did not answer' } }, 503)
  }
})

// --- conversations -----------------------------------------------------------------------
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)
// A chat that needs a person also carries when it was handed over, and why.
type Listed = Row & { handed_at?: Date; handed_why?: string }
const summary = (r: Listed) => ({
  id: r.id, awb: r.awb, brand: r.brand, customerName: r.customer_name, city: r.city, reasonCode: r.reason_code,
  language: r.language, status: r.status, outcome: r.outcome, lastMessage: r.last_message, lastMessageAt: iso(r.last_message_at),
  createdAt: iso(r.created_at), resolvedAt: iso(r.resolved_at),
  ...(r.handed_at && { waitingSince: iso(r.handed_at), waitingWhy: r.handed_why }),
})
const chatUrl = (r: Row) => `${process.env.PUBLIC_URL ?? ''}/chat/${r.chat_token}`

app.get('/api/conversations', async (c) => {
  const q = c.req.query()
  let after: [string, string] | undefined
  if (q.cursor) {
    try { after = JSON.parse(Buffer.from(q.cursor, 'base64url').toString()) } catch { /* checked next */ }
    if (!Array.isArray(after) || typeof after[1] !== 'string' || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(after[0]) || Number.isNaN(Date.parse(after[0]))) throw fail(400, 'BAD_CURSOR', 'Bad cursor')
  }
  // Every word of a search must be somewhere in the row: "asha verma" also finds Asha Rani Verma.
  const words = (q.q ?? '').split(/\s+/).filter(Boolean).map((w) => `%${w}%`)
  // The newest first, but among those who need a person, whoever has waited longest.
  const waiting = q.status === 'needs_human'
  const key = waiting ? sql`coalesce(handed_at, created_at)` : sql`created_at`
  const rows = (await sql`
    select * from conversations left join lateral (
      select date_trunc('milliseconds', at) as handed_at, data->>'reason' as handed_why from events
      where conversation_id = conversations.id and type = 'handoff' order by events.id desc limit 1
    ) handed on status = 'needs_human'
    where true
    ${q.status ? sql`and status = ${q.status}` : sql``}
    ${q.reason ? sql`and reason_code = ${q.reason}` : sql``}
    ${q.brand ? sql`and brand = ${q.brand}` : sql``}
    ${q.language ? sql`and language = ${q.language}` : sql``}
    ${words.length ? sql`and concat_ws(' ', awb, customer_name, city, brand) ilike all (${words}::text[])` : sql``}
    ${after ? sql`and (${key}, id) ${waiting ? sql`>` : sql`<`} (${after[0]}::timestamptz, ${after[1]})` : sql``}
    order by ${waiting ? sql`${key}, id` : sql`${key} desc, id desc`} limit 51`) as unknown as Listed[]
  const page = rows.slice(0, 50)
  const last = page.at(-1)
  const nextCursor = rows.length > 50 && last ? Buffer.from(JSON.stringify([iso((waiting && last.handed_at) || last.created_at), last.id])).toString('base64url') : null
  return c.json({ items: page.map(summary), nextCursor })
})

app.get('/api/conversations/:id', async (c) => {
  const id = c.req.param('id')
  const [[r], events] = await Promise.all([
    sql<Row[]>`select * from conversations where id = ${id}`,
    sql`select id, type, at, actor, text, data from events where conversation_id = ${id} order by id`,
  ])
  if (!r) throw fail(404, 'NOT_FOUND', 'No such conversation')
  return c.json({
    ...summary(r),
    customerPhoneMasked: 'XXXXXX' + r.phone.slice(-4),
    address: { line1: r.address.line1, ...(r.address.landmark && { landmark: r.address.landmark }), city: r.address.city, pincode: r.address.pincode },
    codAmount: r.cod_amount, paymentMode: r.payment_mode, items: r.items, chatUrl: chatUrl(r), booked: r.state.booked ?? null,
    timeline: events.map((e) => ({ id: String(e.id), type: e.type, at: iso(e.at), actor: e.actor, ...(e.text && { text: e.text }), ...(e.data && { data: e.data }) })),
  })
})
app.post('/api/conversations/:id/takeover', async (c) => { await setHuman(c.req.param('id'), true); return c.body(null, 204) })
app.post('/api/conversations/:id/release', async (c) => { await setHuman(c.req.param('id'), false); return c.body(null, 204) })
app.post('/api/conversations/:id/messages', async (c) => {
  await humanMessage(c.req.param('id'), str((await body(c)).text, 'text'))
  return c.body(null, 204)
})
app.post('/api/conversations/:id/retry-write', async (c) => c.json({ requeued: await requeueWrites(c.req.param('id')) }, 202))
app.post('/api/conversations/:id/resolve', async (c) => {
  const { outcome } = await body(c)
  if (outcome !== null && !OUTCOMES.includes(outcome as string)) throw fail(400, 'BAD_INPUT', `outcome must be one of ${OUTCOMES.join(', ')} or null`)
  await resolveByHuman(c.req.param('id'), outcome as string | null)
  return c.body(null, 204)
})

// --- metrics -----------------------------------------------------------------------------
app.get('/api/metrics', async (c) => {
  const range = c.req.query('range') ?? 'today'
  const now = clock.now()
  const istMidnight = new Date(Date.parse(new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)) - 330 * 60_000)
  const since = range === 'today' ? istMidnight : range === '7d' ? new Date(now.getTime() - 7 * 86_400_000) : new Date(0)
  // Six questions, asked together: the answers do not depend on each other.
  // Eval (grader) chats are left out; pilot and demo chats count. See ARCHITECTURE.md for each definition.
  const chats = () => sql`
    select c.*,
      exists (select 1 from events e where e.conversation_id = c.id and e.type in ('message_out', 'reminder')) as was_contacted,
      exists (select 1 from events e where e.conversation_id = c.id and e.type = 'message_in') as has_replied,
      -- Rescued = the TMS booked a courier visit. A new address or online payment alone brings nobody.
      (select min(o.updated_at) from outbox o where o.conversation_id = c.id and o.status = 'done' and o.action = 'reattempt') as rescued_at,
      coalesce((n.data->>'attempted_at')::timestamptz, c.created_at) as attempted_at
    from conversations c left join ndrs n on n.tenant = c.tenant and n.ndr_id = c.ndr_id
    where c.tenant not like 'eval:%' and c.created_at >= ${since}`
  const rescued = sql`(rescued_at is not null and coalesce(outcome, '') <> 'rto')`
  const totals = sql`
    with c as (${chats()})
    select count(*) filter (where was_contacted)::int as contacted,
      count(*) filter (where has_replied)::int as replied,
      count(*) filter (where status = 'resolved')::int as resolved,
      count(*) filter (where ${rescued})::int as rescued,
      percentile_cont(0.5) within group (order by extract(epoch from rescued_at - attempted_at) / 60) filter (where ${rescued}) as median,
      count(*) filter (where status = 'needs_human')::int as needs_human,
      count(*) filter (where status = 'opted_out')::int as opted_out
    from c`
  const received = sql`select count(*)::int as ndrs from ndrs where tenant not like 'eval:%' and received_at >= ${since}`
  // Who read each customer message: the rules alone, the model (by provider and model), or the rules after a
  // failed model call. Cost is the logged model cost: 0 on the free providers.
  const reads = sql`select coalesce(sum((e.data->>'costInr')::numeric), 0)::float8 as cost,
      count(*) filter (where e.data->>'source' = 'rules' and not e.data ? 'fallback')::int as rules,
      count(*) filter (where e.data ? 'fallback')::int as failed
    from events e join conversations c on c.id = e.conversation_id
    where e.type = 'model_parse' and c.tenant not like 'eval:%' and e.at >= ${since}`
  const byModel = sql`select e.data->>'reader' as reader, count(*)::int as messages
    from events e join conversations c on c.id = e.conversation_id
    where e.type = 'model_parse' and e.data->>'source' = 'llm' and c.tenant not like 'eval:%' and e.at >= ${since}
    group by 1 order by 2 desc`
  const reasons = sql`with c as (${chats()}) select reason_code as reason,
    count(*) filter (where was_contacted)::int as contacted, count(*) filter (where ${rescued})::int as rescued
    from c group by 1 order by 2 desc, 1`
  const outcomes = sql`with c as (${chats()}) select coalesce(outcome, 'open') as outcome, count(*)::int as count
    from c group by 1 order by 2 desc, 1`
  const [[m], [{ ndrs }], [{ cost, rules, failed }], models, byReason, byOutcome] = await Promise.all([totals, received, reads, byModel, reasons, outcomes])
  const round = (x: number) => Math.round(x * 100) / 100
  return c.json({
    ndrs, contacted: m.contacted, replied: m.replied, resolved: m.resolved, rescued: m.rescued,
    rescuedPct: m.contacted ? round((100 * m.rescued) / m.contacted) : 0,
    medianResolveMinutes: m.median === null ? null : round(Number(m.median)),
    needsHuman: m.needs_human, optedOut: m.opted_out,
    llmCostInr: round(cost), costPerRescueInr: m.rescued ? round(cost / m.rescued) : null,
    readers: { rules, model: [...models], modelFailedRulesUsed: failed },
    byReason: [...byReason], byOutcome: [...byOutcome],
  })
})

// --- brands ------------------------------------------------------------------------------
const brandOut = (b: any) => ({ brand: b.name, tone: b.tone, languages: b.languages, allowedActions: b.allowed_actions })
app.get('/api/brands', async (c) => {
  await sql`insert into brands (name) select distinct brand from conversations on conflict do nothing`
  return c.json((await sql`select * from brands order by name`).map(brandOut))
})
app.put('/api/brands/:brand', async (c) => {
  const b = await body(c)
  const ok = (b.tone === 'formal' || b.tone === 'friendly')
    && Array.isArray(b.languages) && b.languages.length > 0 && b.languages.every((l) => LANG_CODES.includes(l))
    && Array.isArray(b.allowedActions) && b.allowedActions.every((a) => ACTIONS.includes(a))
  if (!ok) throw fail(400, 'BAD_INPUT', `tone: formal|friendly, languages: non-empty subset of ${LANG_CODES}, allowedActions: subset of ${ACTIONS}`)
  const [row] = await sql`insert into brands (name, tone, languages, allowed_actions)
    values (${c.req.param('brand')}, ${b.tone as string}, ${b.languages as string[]}::text[], ${b.allowedActions as string[]}::text[])
    on conflict (name) do update set tone = excluded.tone, languages = excluded.languages, allowed_actions = excluded.allowed_actions returning *`
  return c.json(brandOut(row))
})

// --- demo and live updates -------------------------------------------------------------------
app.post('/api/demo/ndr', async (c) => {
  const b = await body(c)
  if (!REASONS.includes(b.reasonCode as string) || !LANG_CODES.includes(b.language as string)) {
    throw fail(400, 'BAD_INPUT', `reasonCode: one of ${REASONS}; language: one of ${LANG_CODES}`)
  }
  const r = await startDemo(b.reasonCode as string, b.language as string, str(b.customerName, 'customerName', 60))
  return c.json({ conversationId: r.conversation.id, chatUrl: chatUrl(r.conversation) })
})

app.get('/api/stream', (c) => streamSSE(c, async (stream) => {
  const send = (id: string) => void stream.writeSSE({ event: 'conversation', data: JSON.stringify({ id }) }).catch(() => {})
  bus.on('conversation', send)
  stream.onAbort(() => { bus.off('conversation', send) })
  while (!stream.aborted) {
    await stream.sleep(25_000)
    await stream.writeSSE({ event: 'ping', data: '{}' }) // keeps proxies from closing an idle stream
  }
}))

// --- the customer's chat (the random token is the only key) -------------------------------------
// What the bot's last message asks for, so that the chat can offer buttons that answer it, whatever its wording is.
// The first question depends on why the delivery failed; for all others the engine notes what it asked (state.asked).
const FIRST_QUESTION: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'day', FUTURE_DELIVERY_REQUESTED: 'day', ADDRESS_ISSUE: 'line1', COD_NOT_READY: 'pay_or_day', CUSTOMER_REFUSED: 'still_want',
}
function openQuestion(r: Row, template = '') {
  const { draft } = r.state, now = clock.now()
  // "What would you like to change?" stays open behind other answers ("thanks"), but its buttons fit only the question itself.
  const asked = r.state.asked === 'change' && template !== 'ask_change' ? undefined : r.state.asked
  const first = FIRST_QUESTION[r.reason_code]
  const what = /^(open|q)_/.test(template) ? first : asked ?? (/^(off_topic|reminder)$/.test(template) ? first : undefined)
  if (what === 'slot' && draft.date) return { what, slots: validSlots(draft.date, now) }
  if (what === 'day' || what === 'pay_or_day') return { what, day: validDays(now).find((d) => d !== istToday(now)) }
  return what ? { what } : null
}
async function chatView(token: string) {
  const [[r], msgs] = await Promise.all([
    sql<Row[]>`select * from conversations where chat_token = ${token}`,
    sql`select id, actor, text, at, data->>'template' as template from events where conversation_id = (select id from conversations where chat_token = ${token})
      and text is not null and actor in ('agent', 'customer', 'human') order by id`,
  ])
  if (!r) throw fail(404, 'NOT_FOUND', 'No such chat')
  const last = msgs.at(-1)
  const asks = last?.actor === 'agent' && ['awaiting_customer', 'active', 'needs_human', 'resolved'].includes(r.status) ? openQuestion(r, last.template) : null
  return {
    brand: r.brand, customerFirstName: r.customer_name.split(' ')[0], language: r.language, status: r.status, asks,
    waitsForTeam: ['needs_human', 'human'].includes(r.status) && !asks && last?.actor !== 'human',
    messages: msgs.map((m) => ({ id: String(m.id), from: m.actor, text: m.text, at: iso(m.at) })),
  }
}
app.get('/api/chat/:token', async (c) => c.json(await chatView(c.req.param('token'))))
app.post('/api/chat/:token/messages', async (c) => {
  limit(c, 'message', 180)
  const text = customerText((await body(c)).text)
  const [r] = await sql`select id, (select count(*)::int from events where conversation_id = c.id and type = 'message_in') as n
    from conversations c where chat_token = ${c.req.param('token')}`
  if (!r) throw fail(404, 'NOT_FOUND', 'No such chat')
  perConversationLimit(r.n)
  await handleCustomerMessage(r.id, text)
  return c.json(await chatView(c.req.param('token')))
})

// --- eval hooks (exact shapes from the spec; only with EVAL_HOOKS=1) -----------------------------
app.post('/api/eval/conversations', async (c) => {
  if (process.env.EVAL_HOOKS !== '1') throw fail(404, 'NOT_FOUND', 'Not found')
  limit(c, 'eval-start', 60)
  const b = await body(c)
  const r = await startEval(str(b.awb, 'awb', 64), str(b.tms_api_key, 'tms_api_key', 200))
  return c.json({ conversation_id: r.conversation.id, messages: r.messages.map((text) => ({ text })) })
})
app.post('/api/eval/conversations/:id/messages', async (c) => {
  if (process.env.EVAL_HOOKS !== '1') throw fail(404, 'NOT_FOUND', 'Not found')
  limit(c, 'message', 180)
  const text = customerText((await body(c)).text)
  const [r] = await sql`select tenant, (select count(*)::int from events where conversation_id = c.id and type = 'message_in') as n
    from conversations c where id = ${c.req.param('id')}`
  if (!r?.tenant.startsWith('eval:')) throw fail(404, 'NOT_FOUND', 'No such eval conversation')
  perConversationLimit(r.n)
  const texts = await handleCustomerMessage(c.req.param('id'), text)
  return c.json({ messages: texts.map((text) => ({ text })) })
})

app.all('/api/*', () => { throw fail(404, 'NOT_FOUND', 'Not found') })

// --- the built web app (web/dist): one page for every address, the routes are in the browser ---------
// Built files carry a hash in their name, so a browser can keep them for good. The build packs them (.br, see web/vite.config.ts);
// compress() only works for the rare client without Brotli. A file that is gone is a 404, never the page.
app.use('/assets/*', compress(), serveStatic({
  root: './web/dist',
  precompressed: true,
  onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable'),
}))
app.get('/assets/*', (c) => c.text('Not found', 404))
app.get('/favicon.ico', (c) => c.text('Not found', 404)) // the icon is inside the page (web/index.html)
// What each page asks the API first. Named in the answer that carries the page, so the browser fetches it while the scripts are still on
// their way, and the page's own fetch() picks it up. Must be the very same addresses, or they are fetched twice.
const FIRST: Record<string, string[]> = {
  '/': ['/me', '/metrics?range=all', '/conversations?status=needs_human', '/conversations?status=human', '/conversations?'],
  '/demo': ['/me'], '/settings': ['/me', '/brands'],
}
// Signed out, every address of the desk is the sign-in page, with its form already in it (door.html, see web/vite.config.ts).
// A browser may keep the page as long as a session lasts, so that a later visit starts at once; web/src/main.tsx then looks for a newer one.
// That request (sec-fetch-dest: empty, the page is not being opened) gets no Link: some browsers would load the data again and hand out that copy,
// by then old, at the next refresh.
// It keeps it for this very session cookie only: signed in or out, the same address is another page. The sign-in form it may keep for /login alone:
// Safari files an answer under the cookie of the moment it arrives, so whoever signs in quickly could later be handed a form kept for the desk.
const page = (name: string) => serveStatic({ path: `./web/dist/${name}.html`, precompressed: true })
const index = page('index'), door = page('door')
app.get('*', compress(), async (c, next) => {
  const { path, url } = c.req, chat = path.startsWith('/chat/'), signedOut = !chat && path !== '/login' && !(await signedIn(c))
  c.header('Cache-Control', signedOut ? 'no-store' : `private, max-age=${SESSION_HOURS * 3600}`)
  c.header('Vary', 'Cookie')
  if (signedOut || path === '/login') return door(c, next)
  const first = chat ? [path] : url.includes('?') ? [] : FIRST[path] ?? []
  if (first.length && c.req.header('sec-fetch-dest') !== 'empty') c.header('Link', first.map((u) => `</api${u}>; rel=preload; as=fetch; crossorigin`).join(', '))
  return index(c, next)
})
app.get('*', (c) => c.text('The web app is not built. Run: pnpm build:web', 404, { 'Cache-Control': 'no-store' }))
