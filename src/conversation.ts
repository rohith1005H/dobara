// Runs a conversation: lock the row, understand the message, let the engine decide,
// do the TMS writes through the outbox, render templates, store everything as events.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { sql, lockSql, logEvent } from './db.ts'
import { tms, TmsError, type Ndr, type Shipment, type WriteAction } from './tms.ts'
import { closeOldQuestion, decide, newState, type Action, type Say, type State, type Status, type PincodeStatus } from './engine.ts'
import { parseRules, validDays, validSlots, hasPromiseWords, saysWhere, SLOT_START, SLOT_END, type Parsed } from './understand.ts'
import { LANGS, CITY_LANG, type Lang, type Slot, type TemplateKey } from './lang.ts'
import { llmEnabled, llmParse, llmResting, merge, rulesUnsure } from './llm.ts'

export const clock = { now: () => new Date() } // the eval pins this to a fixed date
export const bus = new EventEmitter() // 'conversation' -> id, for SSE
bus.setMaxListeners(100)
const OPS_CONTACT = process.env.OPS_CONTACT ?? 'support@dellivery.example'
const REMIND_AFTER_MIN = Number(process.env.REMIND_AFTER_MIN ?? 60)
const HANDOFF_AFTER_MIN = Number(process.env.HANDOFF_AFTER_MIN ?? 60)
const MAX_WRITE_ATTEMPTS = 30
const LLM_DAILY_CALLS = Number(process.env.LLM_DAILY_CALLS ?? 300) // stays within the trial API's free use; past it the rules read alone

export type Row = {
  id: string; tenant: string; ndr_id: string; awb: string; brand: string; customer_name: string; phone: string; city: string
  address: { line1: string; landmark?: string; city: string; pincode: string }; cod_amount: number; payment_mode: string
  items: { name: string; qty: number }[]; reason_code: string; language: Lang; status: Status; outcome: string | null
  state: State & { beforeHuman?: Status; deskClosed?: boolean }; chat_token: string; last_message: string | null; last_message_at: Date | null
  waiting_since: Date | null; reminder_at: Date | null; created_at: Date; resolved_at: Date | null
}
export class HttpError extends Error {
  status: number; code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

// --- tenants and keys -------------------------------------------------------------------
// Keys sent to the eval hooks are never logged or returned. They are kept in memory, and stored
// encrypted once the TMS has accepted them, so writes pending at a restart can still finish.
// EVAL_KEY_SECRET is required in production (main.ts); in development a random one means stored keys die with the process.
const sealKey = Buffer.from(hkdfSync('sha256', process.env.EVAL_KEY_SECRET || randomBytes(32), 'ndr-rescue', 'eval tms keys', 32))
function seal(tenant: string, text: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', sealKey, iv).setAAD(Buffer.from(tenant))
  const ct = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), ct])
}
function unseal(tenant: string, b: Buffer) {
  const d = createDecipheriv('aes-256-gcm', sealKey, b.subarray(0, 12)).setAAD(Buffer.from(tenant))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}
const evalKeys = new Map<string, string>()
export function evalTenant(apiKey: string) {
  const tenant = 'eval:' + createHash('sha256').update(apiKey).digest('hex').slice(0, 12)
  evalKeys.set(tenant, apiKey)
  return tenant
}
export const forgetEvalKeys = () => evalKeys.clear() // what a restart does; used by tests
const forgetEvalKey = (tenant: string) => evalKeys.delete(tenant)
async function keyFor(tenant: string) {
  if (!tenant.startsWith('eval:')) return process.env.TMS_API_KEY
  if (evalKeys.has(tenant)) return evalKeys.get(tenant)
  const [r] = await sql`select sealed from eval_keys where tenant = ${tenant}`
  try {
    const key = r && unseal(tenant, r.sealed)
    if (key) evalKeys.set(tenant, key)
    return key
  } catch {
    return undefined // sealed with another secret
  }
}

// Opt-out is per phone for the pilot. Sandbox NDRs (eval, demo) all share one phone, so there it is per AWB.
const optSubject = (tenant: string, x: { phone: string; awb: string }) => (tenant === 'pilot' ? x.phone : x.awb)
async function isOptedOut(tenant: string, x: { phone: string; awb: string }) {
  const [r] = await sql`select 1 from opt_outs where tenant = ${tenant} and subject = ${optSubject(tenant, x)}`
  return Boolean(r)
}

export async function brandSettings(name: string) {
  const find = () => sql`select * from brands where name = ${name}`
  let [b] = await find()
  if (!b) { // the first chat of a new brand
    await sql`insert into brands (name) values (${name}) on conflict do nothing`
    ;[b] = await find()
  }
  return b as { name: string; tone: 'formal' | 'friendly'; languages: Lang[]; allowed_actions: string[] }
}

// --- rendering --------------------------------------------------------------------------
function render(c: Row, lang: Lang, tone: string, s: Say, now: Date): string {
  const L = LANGS[lang]
  const date = (iso: string) => new Intl.DateTimeFormat(L.locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso)).replace(/,/g, '') // "Wed 23 Dec": a list of days already uses commas
  const slot = (x: Slot) => L.slots[x]
  const fill = (t: string, vars: Record<string, string | undefined>) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')
  const v = s.vars ?? {}
  const place = (a: Row['address']) => fill(!a.landmark ? L.t.addr_nolm : saysWhere(a.landmark) ? '{line1}, {landmark}, {city} {pincode}' : L.t.addr, { ...a })
  const hours = (x: Slot) => `${slot(x)} (${[SLOT_START[x], SLOT_END[x]].map((h) => h % 12 || 12).join('–')})` // "evening (4–8)"
  const piece = (a: Action) =>
    a.type === 'reattempt' ? fill(L.t.p_reattempt, { date: date(a.date), slot: hours(a.slot) })
    : a.type === 'address' ? fill(L.t.p_address, { address: place(a) })
    : a.type === 'payment-mode' ? L.t.p_prepaid : L.t.p_rto
  const name = c.customer_name.split(' ')[0]
  const days = validDays(now).map(date).join(', ')
  // {question} is the question that is still open: a reminder, or "I can only help with ...", asks that one again.
  const open = L.t[s.key].includes('{question}') ? openQuestion(c, now) : undefined
  const question = open && render(c, lang, tone, { ...open, vars: { ...open.vars, ...v } }, now)
  return fill(L.t[s.key], {
    greet: fill(L.t[tone === 'formal' ? 'greet_formal' : 'greet_friendly'], { name }),
    name, brand: c.brand, awb: c.awb, amount: String(c.cod_amount), ops: OPS_CONTACT,
    days, question,
    date: v.date && date(v.date), slot: v.slot && slot(v.slot), last: v.last && date(v.last),
    alt: v.alt && date(v.alt.date) + (v.alt.slot ? `, ${slot(v.alt.slot)}` : ''),
    slots: v.slots?.map(slot).join(', '), pincode: v.pincode, city: v.city, link: v.link, address: v.address && place(v.address),
    item: c.items.map((i) => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).join(', '), due: String(c.payment_mode === 'COD' ? c.cod_amount : 0),
    summary: v.summary?.map(piece).join('; '),
  })
}

const noAddress = <T extends object>(a: T): T => ({ ...a, line1: '', landmark: '', city: '', pincode: '' })
function withoutAddress(s: Say): Say {
  if (!s.vars) return s
  const summary = s.vars.summary?.map((a) => (a.type === 'address' ? noAddress(a) : a))
  return { ...s, vars: { ...s.vars, address: s.vars.address && noAddress(s.vars.address), summary } }
}

// Renders, runs the output guard and stores each message. Returns the texts and whether the guard fired.
async function sendAgent(c: Row, lang: Lang, says: Say[], now: Date, type = 'message_out', known?: Awaited<ReturnType<typeof brandSettings>>) {
  const brand = known ?? (await brandSettings(c.brand))
  const texts: string[] = []
  let blocked = false
  for (const say of says) {
    const s = say.key === 'our_address' ? { ...say, vars: { address: { landmark: '', ...c.address } } } : say
    let text = render(c, lang, brand.tone, s, now)
    // Checked without the customer's own address and the item: "Free School Street" and "Sugar Free Gum" are no promise of ours.
    if (hasPromiseWords(render({ ...c, items: [] }, lang, brand.tone, withoutAddress(s), now))) {
      await logEvent(c.id, 'guard_blocked', 'system', null, { template: s.key })
      text = LANGS[lang].t.unsafe
      blocked = true
    }
    await logEvent(c.id, type, 'agent', text, { template: s.key })
    texts.push(text)
  }
  return { texts, blocked }
}

// --- starting a conversation -----------------------------------------------------------
export async function startConversation(tenant: string, ndr: Ndr) {
  const now = clock.now()
  const [brand, optedOut] = await Promise.all([
    brandSettings(ndr.brand),
    isOptedOut(tenant, { phone: ndr.customer.phone, awb: ndr.awb }),
    sql`insert into ndrs (tenant, ndr_id, awb, data, received_at) values (${tenant}, ${ndr.ndr_id}, ${ndr.awb}, ${sql.json(ndr as any)}, ${now}) on conflict do nothing`,
  ])
  const pref = ndr.customer.preferred_language as Lang | null
  let lang: Lang = pref && pref in LANGS ? pref : CITY_LANG[ndr.address.city.toLowerCase()] ?? 'en'
  if (!brand.languages.includes(lang)) lang = brand.languages[0] ?? 'en'
  const reason = `open_${ndr.reason_code}` in LANGS.en.t ? ndr.reason_code : 'CUSTOMER_NOT_REACHABLE'
  const [c] = (await sql`
    insert into conversations (id, tenant, ndr_id, awb, brand, customer_name, phone, city, address, cod_amount, payment_mode, items,
      reason_code, language, status, state, chat_token, created_at)
    values (${'c_' + randomBytes(8).toString('hex')}, ${tenant}, ${ndr.ndr_id}, ${ndr.awb}, ${ndr.brand}, ${ndr.customer.name},
      ${ndr.customer.phone}, ${ndr.address.city}, ${sql.json(ndr.address)}, ${ndr.cod_amount ?? 0}, ${ndr.payment_mode},
      ${sql.json(ndr.items.map((i) => ({ name: i.name, qty: i.qty })))}, ${reason}, ${lang},
      ${optedOut ? 'opted_out' : 'awaiting_customer'}, ${sql.json(newState() as any)}, ${randomBytes(18).toString('base64url')}, ${now})
    on conflict (ndr_id) where tenant = 'pilot' do nothing
    returning *`) as unknown as Row[]
  if (!c) return null // the feed watch already opened this pilot NDR
  await logEvent(c.id, 'ndr_received', 'tms', null, { ndrId: ndr.ndr_id, reason: ndr.reason_code, attemptNo: ndr.attempt_no, remark: ndr.courier_remark })
  if (optedOut) return { conversation: c, messages: [] as string[] }
  const { texts } = await sendAgent(c, lang, [{ key: `open_${reason}` as TemplateKey }], now, 'message_out', brand)
  await sql`update conversations set last_message = ${texts.at(-1)!}, last_message_at = ${now}, waiting_since = ${now} where id = ${c.id}`
  remindLater(c.tenant, now)
  bus.emit('conversation', c.id)
  return { conversation: c, messages: texts }
}

// --- one customer message ---------------------------------------------------------------
async function understand(c: Row, text: string, now: Date): Promise<Parsed> {
  const st = c.state
  const asked = ['line1', 'landmark', 'pincode'].includes(st.asked ?? '') ? st.asked
    : c.reason_code === 'ADDRESS_ISSUE' && !st.done.includes('address') ? 'address' : undefined
  const rules = parseRules(text, { city: c.city, brand: c.brand, name: c.customer_name, asked, question: st.asked, now })
  const flags = (p: Parsed) => ({
    intents: (['optOut', 'maybeOptOut', 'abuse', 'human', 'discount', 'refuse', 'payOnline', 'wantIt', 'yes', 'no',
      'anyTime', 'cash', 'complaint', 'asksAbout', 'sameAddress', 'note'] as const).filter((k) => p[k]),
    desk: p.desk, change: p.change, day: p.day, slot: p.slot, address: Object.keys(p.address), language: p.language,
  })
  // The model is a second reader, asked only when the rules found nothing (rulesUnsure in llm.ts). Never while an
  // address is being collected (the message is mostly address), not while every provider is resting after failures,
  // and not past LLM_DAILY_CALLS model calls in the IST day. Each message logs which reader was used and why.
  const skipped = !llmEnabled() ? 'no_model' : asked ? 'address' : !rulesUnsure(rules) ? 'rules_sure'
    : llmResting() ? 'resting' : (await modelCallsToday()) >= LLM_DAILY_CALLS ? 'daily_cap' : undefined
  if (skipped) {
    await logEvent(c.id, 'model_parse', 'system', null, { source: 'rules', skipped, ...flags(rules) })
    return rules
  }
  try {
    const m = await llmParse(rules.masked, { reason: c.reason_code, asked: st.asked })
    const merged = merge(rules, m)
    await logEvent(c.id, 'model_parse', 'system', null, { source: 'llm', ...flags(merged), ...m.usage })
    return merged
  } catch (e: any) {
    await logEvent(c.id, 'model_parse', 'system', null, { source: 'rules', fallback: String(e?.message ?? e).slice(0, 120), ...e?.usage, ...flags(rules) })
    return rules
  }
}

// Model calls made today (IST), answered or failed: both use the provider's daily quota.
async function modelCallsToday() {
  const [{ n }] = await sql`select count(*)::int as n from events where type = 'model_parse' and (data->>'source' = 'llm' or data ? 'fallback')
    and at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`
  return n as number
}

async function pincodeStatus(c: Row, pin: string, deadline: number): Promise<PincodeStatus | undefined> {
  const key = await keyFor(c.tenant)
  if (!key) return undefined
  try {
    const r = await tms(key).pincode(pin, { deadline })
    return !r.valid ? 'invalid' : !r.serviceable ? 'not_serviceable' : 'ok'
  } catch {
    return undefined // unknown: the address write itself will say NOT_SERVICEABLE if it is
  }
}

const RESCUED = ['reattempt', 'address_update', 'prepaid']

// Messages to one conversation run one after another in this process, so a busy chat holds at most
// one lock connection and cannot crowd out other chats. The row lock still guards across processes.
const queues = new Map<string, Promise<unknown>>()
function oneAtATime<T>(id: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(id) ?? Promise.resolve()).then(job, job)
  const tail = run.catch(() => {})
  queues.set(id, tail)
  void tail.then(() => { if (queues.get(id) === tail) queues.delete(id) })
  return run
}

export function handleCustomerMessage(id: string, text: string, budgetMs = 25_000): Promise<string[]> {
  return track(handleMessage(id, text, budgetMs)) // a shutdown waits for it
}
async function handleMessage(id: string, text: string, budgetMs: number): Promise<string[]> {
  const deadline = Date.now() + budgetMs
  const out = await oneAtATime(id, () => lockSql.begin(async (tx) => {
    // One in-flight message per conversation: the second waits here for the first.
    const [c] = (await tx`select * from conversations where id = ${id} for no key update`) as unknown as Row[]
    if (!c) throw new HttpError(404, 'NOT_FOUND', 'No such conversation')
    const now = clock.now()
    const [, , optedOut] = await Promise.all([ // three round trips in the time of one
      logEvent(id, 'message_in', 'customer', text || null, text ? null : { empty: true }),
      tx`update conversations set waiting_since = null, last_message = ${text || c.last_message}, last_message_at = ${now} where id = ${id}`,
      isOptedOut(c.tenant, c),
    ])
    if (c.status === 'opted_out' || optedOut) return [] // never message an opted-out customer again
    if (!text && c.status !== 'human') {
      // An empty message: ask the open question again (or the pending confirmation).
      const { texts } = await sendAgent(c, c.language, [openQuestion(c, now)], now)
      await tx`update conversations set last_message = ${texts[0]}, waiting_since = ${now} where id = ${id}`
      remindLater(c.tenant, now)
      return texts
    }
    let parsed: Parsed & { pincodeStatus?: PincodeStatus }
    let brand: Awaited<ReturnType<typeof brandSettings>>
    if (c.status === 'human') {
      // The desk is answering; only an opt-out still needs us: record it, tell the TMS, and block the desk.
      parsed = parseRules(text, { city: c.city, brand: c.brand, name: c.customer_name, now })
      if (!(parsed.optOut && (parsed.strongOptOut || !parsed.abuse))) return []
      brand = await brandSettings(c.brand)
    } else [parsed, brand] = await Promise.all([understand(c, text, now), brandSettings(c.brand)])

    // The desk closed this chat: "ok" and "thanks" need no answer and do not open it again. Anything else does.
    if (c.state.deskClosed && parsed.plain && !parsed.no && !parsed.day && !parsed.slot && !parsed.wantIt && !parsed.payOnline && !parsed.refuse) return []
    delete c.state.deskClosed

    const lang = parsed.language && brand.languages.includes(parsed.language) ? parsed.language : c.language
    if (parsed.address.pincode) parsed.pincodeStatus = await pincodeStatus(c, parsed.address.pincode, deadline)

    const d = decide({ reason: c.reason_code, paymentMode: c.payment_mode, city: c.city, allowed: brand.allowed_actions, state: c.state }, parsed, now)
    const st = d.state
    let status: Status = d.status ?? 'active'
    let outcome = d.outcome ?? c.outcome
    const says = [...d.say]
    let writeFailed = false
    let finalising = false // a write is still with the worker: we are not waiting for the customer
    const patch: Partial<Pick<Row, 'address' | 'payment_mode'>> = {}

    if (d.status === 'opted_out') await optOut(c, 'customer')
    for (const [i, action] of (d.commit ?? []).entries()) {
      const r = await runWrite(c, action, st.seq, deadline)
      if (action.type === 'opt-out') continue // honoured locally already; the worker retries the TMS call if needed
      if (r.kind === 'pending') {
        // Out of time: say so, queue the rest in order, and let the worker finish. Never claim it is done.
        says.push({ key: 'finalising' })
        finalising = true
        for (const later of d.commit!.slice(i + 1)) await runWrite(c, later, st.seq, 0)
        break
      }
      const after = afterWrite(c, st, action, r)
      says.push(...after.say)
      Object.assign(patch, after.patch)
      if (after.outcome) outcome = after.outcome === 'rto' || !RESCUED.includes(outcome ?? '') ? after.outcome : outcome
      status = after.status
      writeFailed ||= status === 'needs_human'
      if (status !== 'resolved') break
    }
    if (d.commit && status === 'resolved' && needsDay(st)) {
      says.push(askDay(st))
      status = 'active'
    }

    status = keepForDesk(st, status)

    const { texts, blocked } = await sendAgent(c, lang, says, now, 'message_out', brand)
    // Why the desk takes over: the engine says (unclear answers, an action this brand does not allow, asked for), else a
    // blocked reply or a failed write.
    let handoff: string = writeFailed ? 'write_failed' : d.handoff ?? 'write_failed'
    if (blocked) {
      handoff = 'output_blocked'
      // The customer may not have seen what they would be agreeing to: nothing stays up for a yes.
      Object.assign(st, { pending: undefined, asked: undefined })
      status = 'needs_human'
    }
    const waiting = ['awaiting_customer', 'active'].includes(status) && texts.length > 0 && !finalising
      && st.asked !== 'opt_out' // they may want us gone: no reminder unless they write again
    await tx`update conversations set state = ${sql.json(st as any)}, status = ${status}, outcome = ${outcome}, language = ${lang},
      address = ${sql.json((patch.address ?? c.address) as any)}, payment_mode = ${patch.payment_mode ?? c.payment_mode},
      last_message = ${texts.at(-1) ?? text}, last_message_at = ${now}, waiting_since = ${waiting ? now : null},
      resolved_at = ${status === 'resolved' ? c.resolved_at ?? now : c.resolved_at}
      where id = ${id}`
    if (waiting) remindLater(c.tenant, now)
    // A chat the desk already has gets a new reason when the customer first asks for a person, or a write fails.
    const newReason = c.status !== 'needs_human' || writeFailed || (handoff === 'asked' && c.state.person === undefined)
    // "Wrong number" or "already paid" goes the same way as a request for a person, but the desk reads that it is a problem.
    if (status === 'needs_human' && newReason) await logEvent(id, 'handoff', 'system', null, { reason: handoff === 'asked' && parsed.desk && !parsed.human ? 'problem' : handoff })
    return texts
  }))
  bus.emit('conversation', id)
  return out
}

// A customer who asked for a person stays with the desk until it takes over or closes the chat, booked or not.
const keepForDesk = (st: State, status: Status): Status => (st.person !== undefined && ['active', 'resolved'].includes(status) ? 'needs_human' : status)

// A new address or online payment alone does not bring the courier back (the TMS keeps status NDR), so we ask for a day.
const needsDay = (st: State) => !st.booked && !st.done.includes('rto')
// What we still want to know, for the reminder, "I can only help with ..." and an empty message.
function openQuestion(c: Row, now: Date): Say {
  const st = c.state
  if (st.pending) return { key: 'confirm', vars: { summary: st.pending } }
  if (st.asked === 'line1' || st.asked === 'landmark' || st.asked === 'pincode') return { key: `ask_${st.asked}` }
  const slots = st.asked === 'slot' && st.draft.date ? validSlots(st.draft.date, now) : []
  if (slots.length) return { key: 'ask_slot', vars: { date: st.draft.date, slots } }
  return { key: (st.asked === 'day' || (st.done.length && needsDay(st)) ? 'ask_day_slot' : `q_${c.reason_code}`) as TemplateKey }
}
const askDay = (st: State): Say => { st.asked = 'day'; return { key: 'ask_day_slot' } }

// What a finished write means for the customer. Used right after the write and by the worker.
type WriteResult = { kind: 'ok'; shipment: Shipment } | { kind: 'pending' } | { kind: 'failed'; error: TmsError }
function afterWrite(c: Row, st: State, action: Action, r: Exclude<WriteResult, { kind: 'pending' }>):
  { say: Say[]; status: Status; outcome?: string; patch?: Partial<Pick<Row, 'address' | 'payment_mode'>> } {
  if (r.kind === 'failed') {
    st.pending = undefined // what waited for a yes came after this write, so it cannot go ahead alone
    if (action.type === 'address' && r.error.code === 'NOT_SERVICEABLE') {
      st.draft = { line1: action.line1, landmark: action.landmark }
      st.asked = 'pincode'
      return { say: [{ key: 'not_serviceable', vars: { pincode: action.pincode } }], status: 'active' }
    }
    return { say: [{ key: 'write_failed' }], status: 'needs_human' }
  }
  const s = r.shipment
  st.done = [...new Set([...st.done, action.type])]
  switch (action.type) {
    case 'reattempt':
      st.booked = { date: s.next_attempt?.date ?? action.date, slot: (s.next_attempt?.slot ?? action.slot) as Slot }
      return { say: [{ key: 'done_reattempt', vars: st.booked }], status: 'resolved', outcome: 'reattempt' }
    case 'address':
      return { say: [{ key: 'done_address', vars: { address: s.address } }], status: 'resolved', outcome: 'address_update', patch: { address: s.address } }
    case 'payment-mode':
      // Only ever share the link the TMS returned.
      if (!s.payment_link) return { say: [{ key: 'write_failed' }], status: 'needs_human' }
      return { say: [{ key: 'done_prepaid', vars: { link: s.payment_link } }], status: 'resolved', outcome: 'prepaid', patch: { payment_mode: s.payment_mode } }
    case 'rto':
      return { say: [{ key: 'done_rto' }], status: 'resolved', outcome: 'rto' }
    case 'opt-out':
      return { say: [], status: 'opted_out' }
  }
}

// --- the outbox -------------------------------------------------------------------------
// The row (with its idempotency key) is committed before the TMS sees the request, so a crash
// or a lost response is retried later with the very same key. Key = conversation:action:intent seq:payload hash.
export async function runWrite(c: Pick<Row, 'id' | 'tenant' | 'awb'>, action: Action, seq: number, deadline: number): Promise<WriteResult> {
  const { type, ...rest } = action
  const body = type === 'payment-mode' ? { mode: 'prepaid' } : type === 'rto' ? { reason: 'Customer does not want the order' } : rest
  // The payload hash keeps a different request from ever reusing a key: if a crash lost the state update
  // after a write, the seq repeats, and the TMS would otherwise replay the old booking.
  const key = `${c.id}:${type}:${seq}:${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 8)}`
  await sql`insert into outbox (conversation_id, idem_key, action, payload) values (${c.id}, ${key}, ${type}, ${sql.json(body as any)}) on conflict (idem_key) do nothing`
  if (!VISITS.includes(type)) return attemptWrite(key, c.tenant, c.awb, deadline)
  await dropReplaced()
  // Still there: the worker is sending the old one right now. Ours waits its turn in the outbox and goes out after it.
  const [sending] = await sql`select 1 from outbox where conversation_id = ${c.id} and action in ${sql(VISITS)} and idem_key <> ${key} and status = 'pending'`
  return attemptWrite(key, c.tenant, c.awb, sending ? 0 : deadline)
}

// The customer's newest booking or return is the one that counts. An older one that has not gone out is dropped,
// or a late retry would land after the new one and undo it.
const VISITS = ['reattempt', 'rto']
const dropReplaced = () => sql`update outbox o set status = 'failed', error = 'REPLACED', updated_at = now()
  where o.action in ${sql(VISITS)} and (o.error = 'GAVE_UP' or o.status = 'pending') and (o.locked_until is null or o.locked_until < now())
    and exists (select 1 from outbox n where n.conversation_id = o.conversation_id and n.action in ${sql(VISITS)} and n.id > o.id)`

async function attemptWrite(key: string, tenant: string, awb: string, deadline: number): Promise<WriteResult> {
  // Claim the row so the worker and a request never send it at the same moment.
  const [row] = await sql`update outbox set locked_until = now() + interval '40 seconds', attempts = attempts + 1, updated_at = now()
    where idem_key = ${key} and status = 'pending' and (locked_until is null or locked_until < now()) returning *`
  if (!row) {
    const [r] = await sql`select status, result, error from outbox where idem_key = ${key}`
    if (r?.status === 'done') return { kind: 'ok', shipment: r.result }
    if (r?.status === 'failed') return { kind: 'failed', error: new TmsError(422, r.error ?? 'FAILED', 'failed earlier', false) }
    wakeOutbox()
    return { kind: 'pending' }
  }
  const apiKey = await keyFor(tenant)
  if (!apiKey || Date.now() >= deadline) {
    await sql`update outbox set locked_until = null, attempts = attempts - 1 where id = ${row.id}`
    wakeOutbox()
    return { kind: 'pending' }
  }
  const cid = row.conversation_id as string
  // Written down while the courier works. Only the timeline reads this line: a crash or a failed insert cannot lose or repeat the
  // write, because the row above (still pending) and its key are committed, and the retry sends the same key.
  const logged = logEvent(cid, 'write_attempt', 'system', null, { action: row.action, key, attempt: row.attempts })
    .catch((e) => console.error('write_attempt not logged:', e instanceof Error ? e.message : e))
  try {
    const shipment = await tms(apiKey).write(awb, row.action as WriteAction, row.payload, key, {
      deadline,
      onRetry: (r) => void logEvent(cid, 'write_retry', 'tms', null, { action: row.action, ...r }).catch(() => {}),
    })
    await logged
    await sql`with done as (update outbox set status = 'done', result = ${sql.json(shipment as any)}, locked_until = null, error = null, updated_at = now() where id = ${row.id})
      insert into events (conversation_id, type, actor, data) values (${cid}, 'write_ok', 'tms', ${sql.json({ action: row.action, httpStatus: 200, tmsStatus: shipment.status })})`
    return { kind: 'ok', shipment }
  } catch (e) {
    await logged // the timeline shows the attempt before its result
    const err = e instanceof TmsError ? e : new TmsError(0, 'ERROR', String(e), true)
    if (err.retryable) {
      await sql`update outbox set locked_until = null, error = ${err.code}, updated_at = now() where id = ${row.id}`
      await logEvent(cid, 'write_retry_later', 'tms', null, { action: row.action, httpStatus: err.status, code: err.code })
      wakeOutbox()
      return { kind: 'pending' }
    }
    await sql`update outbox set status = 'failed', locked_until = null, error = ${err.code}, updated_at = now() where id = ${row.id}`
    await logEvent(cid, 'write_failed', 'tms', null, { action: row.action, httpStatus: err.status, code: err.code, message: err.message })
    return { kind: 'failed', error: err }
  }
}

// Worker: finishes writes whose request ran out of time or whose process died. Oldest first,
// one at a time per conversation, so an address lands before the re-attempt that depends on it.
export async function runOutbox() {
  await dropReplaced()
  const rows = await sql`
    select o.idem_key, o.action, o.payload, o.attempts, o.conversation_id, c.tenant, c.awb from outbox o join conversations c on c.id = o.conversation_id
    where o.status = 'pending' and (o.locked_until is null or o.locked_until < now())
      and not exists (select 1 from outbox p where p.conversation_id = o.conversation_id and p.status = 'pending' and p.id < o.id)
    order by o.id limit 20`
  for (const r of rows) {
    const res = await attemptWrite(r.idem_key, r.tenant, r.awb, Date.now() + 25_000)
    if (res.kind === 'pending' && r.attempts + 1 < MAX_WRITE_ATTEMPTS) continue
    if (res.kind === 'failed' && res.error.code === 'REPLACED') continue // the customer chose something else meanwhile
    const final = res.kind === 'pending' ? { kind: 'failed' as const, error: new TmsError(0, 'GAVE_UP', 'retries exhausted', false) } : res
    if (res.kind === 'pending') await sql`update outbox set status = 'failed', error = 'GAVE_UP' where idem_key = ${r.idem_key}`
    await finishLater(r.conversation_id, { type: r.action, ...r.payload } as Action, final)
  }
}

async function finishLater(id: string, action: Action, r: Exclude<WriteResult, { kind: 'pending' }>) {
  await oneAtATime(id, () => lockSql.begin(async (tx) => {
    const [c] = (await tx`select * from conversations where id = ${id} for no key update`) as unknown as Row[]
    const now = clock.now()
    const st = c.state
    const after = afterWrite(c, st, action, r)
    if (action.type === 'opt-out') return
    // After a crash the proposal may still be there although its yes was given: what is done needs no yes any more.
    const left = st.pending?.filter((x) => !Object.entries(x).every(([k, v]) => action[k as keyof Action] === v))
    st.pending = left?.length ? left : undefined
    const quiet = c.status === 'opted_out' || (await isOptedOut(c.tenant, c))
    // No day yet: ask for one (or for the yes to it), unless another write is on its way or the desk is talking to them.
    const [next] = await sql`select 1 from outbox where conversation_id = ${id} and status = 'pending' and action <> 'opt-out' limit 1`
    if (after.status === 'resolved' && needsDay(st) && !next) {
      if (c.status !== 'human') after.say.push(st.pending ? { key: 'confirm', vars: { summary: st.pending } } : askDay(st))
      after.status = 'active'
    }
    // This message comes after the question they saw last, so that question is asked again. Not after a return.
    else if (after.status === 'resolved' && st.pending && action.type !== 'rto') {
      after.say.push({ key: 'confirm', vars: { summary: st.pending } })
      after.status = 'active'
    }
    closeOldQuestion(st, after.say)
    const { texts } = quiet ? { texts: [] } : await sendAgent(c, c.language, after.say, now)
    const status = quiet ? c.status : c.status === 'human' ? 'human' : keepForDesk(st, after.status)
    const waiting = status === 'active'
    const outcome = after.outcome && (after.outcome === 'rto' || !RESCUED.includes(c.outcome ?? '')) ? after.outcome : c.outcome
    await tx`update conversations set state = ${sql.json(st as any)}, status = ${status}, outcome = ${outcome},
      address = ${sql.json((after.patch?.address ?? c.address) as any)}, payment_mode = ${after.patch?.payment_mode ?? c.payment_mode},
      last_message = ${texts.at(-1) ?? c.last_message}, last_message_at = ${texts.length ? now : c.last_message_at},
      waiting_since = ${waiting ? now : c.waiting_since}, resolved_at = ${status === 'resolved' ? c.resolved_at ?? now : c.resolved_at} where id = ${id}`
    if (waiting) remindLater(c.tenant, now)
    if (status === 'needs_human' && after.status === 'needs_human') {
      // GAVE_UP: the TMS never answered after every retry. The desk can requeue it (retry-write).
      const reason = r.kind === 'failed' && r.error.code === 'GAVE_UP' ? 'write_gave_up' : 'write_failed'
      await logEvent(id, 'handoff', 'system', null, { reason, action: action.type })
    }
  }))
  bus.emit('conversation', id)
}

// The desk puts writes the worker gave up on back in the queue, with their original idempotency keys,
// so a write that did land at the TMS is replayed, not repeated.
export async function requeueWrites(id: string) {
  const rows = await sql`update outbox set status = 'pending', attempts = 0, error = null, locked_until = null, updated_at = now()
    where conversation_id = ${id} and status = 'failed' and error = 'GAVE_UP' returning idem_key`
  if (!rows.length) {
    const [exists] = await sql`select 1 from conversations where id = ${id}`
    throw exists ? new HttpError(409, 'NOTHING_TO_RETRY', 'No write is waiting for a retry') : new HttpError(404, 'NOT_FOUND', 'No such conversation')
  }
  await logEvent(id, 'write_requeued', 'human', null, { count: rows.length })
  wake(outboxWake, Date.now())
  bus.emit('conversation', id)
  return rows.length
}

// --- reminder and handoff ---------------------------------------------------------------
// One reminder after REMIND_AFTER_MIN of silence; still silent HANDOFF_AFTER_MIN later, the desk takes it.
// Eval (grader) chats get neither: nobody reads them. The eval harness opts in to check the behaviour.
export async function runTimers(now = clock.now(), o: { includeEval?: boolean } = {}) {
  const tenants = o.includeEval ? sql`` : sql`and tenant not like 'eval:%'`
  const remindBefore = new Date(now.getTime() - REMIND_AFTER_MIN * 60_000)
  const istHour = new Date(now.getTime() + 330 * 60_000).getUTCHours()
  const due = istHour < 9 || istHour >= 21 ? [] // no reminders at night
    : await sql`select id from conversations where status in ('awaiting_customer', 'active') and reminder_at is null
      and waiting_since < ${remindBefore} ${tenants}`
  for (const { id } of due) {
    await oneAtATime(id, () => lockSql.begin(async (tx) => {
      // Looked up again under the chat's lock: they may have written meanwhile.
      const [c] = (await tx`select * from conversations where id = ${id} and status in ('awaiting_customer', 'active') and reminder_at is null
        and waiting_since < ${remindBefore} for no key update`) as unknown as Row[]
      if (!c) return
      if (await isOptedOut(c.tenant, c)) return void (await tx`update conversations set waiting_since = null where id = ${id}`)
      const { texts } = await sendAgent(c, c.language, [{ key: 'reminder', vars: openQuestion(c, now).vars }], now, 'reminder')
      await tx`update conversations set reminder_at = ${now}, waiting_since = ${now}, last_message = ${texts[0]}, last_message_at = ${now} where id = ${id}`
    }))
    bus.emit('conversation', id)
  }
  const handoffBefore = new Date(now.getTime() - HANDOFF_AFTER_MIN * 60_000)
  const stale = await sql`update conversations set status = 'needs_human', outcome = coalesce(outcome, 'no_reply')
    where status in ('awaiting_customer', 'active') and reminder_at is not null and waiting_since < ${handoffBefore} ${tenants} returning id`
  for (const { id } of stale) {
    await logEvent(id, 'handoff', 'system', null, { reason: 'no_reply' })
    bus.emit('conversation', id)
  }
}

// --- background work, woken from memory -----------------------------------------------------
// The free database suspends after 5 idle minutes, so an idle app must send it nothing. The worker
// and the timers run once at startup (recovering whatever was pending or fell due while the app
// slept), then only at the next due time we know of: set by the code that leaves a write pending or
// starts waiting for a customer. Each job, when done, schedules its own next run from the database.
type Wake = { at: number; timer?: ReturnType<typeof setTimeout>; busy: Promise<void>; now: () => number; job: () => Promise<void> }
const bg = { on: false, running: new Set<Promise<unknown>>() }
const outboxWake: Wake = { at: Infinity, busy: Promise.resolve(), now: () => Date.now(), job: outboxJob }
const timersWake: Wake = { at: Infinity, busy: Promise.resolve(), now: () => clock.now().getTime(), job: timersJob }

function track<T>(p: Promise<T>): Promise<T> {
  bg.running.add(p)
  const done = () => { bg.running.delete(p) }
  p.then(done, done)
  return p
}
function run(w: Wake) {
  w.busy = w.busy.then(w.job).catch((e) => {
    console.error('background job failed:', e instanceof Error ? e.message : e)
    wake(w, w.now() + 60_000)
  })
  track(w.busy)
}
function wake(w: Wake, at: number) {
  if (!bg.on || at >= w.at) return
  clearTimeout(w.timer)
  w.at = at
  // At least a second, and a second past due, so a job never spins on something not yet due.
  w.timer = setTimeout(() => { w.at = Infinity; run(w) }, Math.min(Math.max(1_000, at - w.now() + 1_000), 2 ** 31 - 1))
}
const wakeOutbox = () => wake(outboxWake, Date.now() + 15_000)
function remindLater(tenant: string, since: Date) {
  if (!tenant.startsWith('eval:')) wake(timersWake, daytime(since.getTime() + REMIND_AFTER_MIN * 60_000))
}
// Reminders wait for 9:00 IST if they fall due at night.
function daytime(t: number) {
  const ist = new Date(t + 330 * 60_000)
  const h = ist.getUTCHours()
  if (h >= 9 && h < 21) return t
  const nine = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 9) - 330 * 60_000
  return h < 9 ? nine : nine + 86_400_000
}

async function outboxJob() {
  await runOutbox()
  const [left] = await sql`select 1 from outbox where status = 'pending' limit 1`
  if (left) wakeOutbox()
}
async function timersJob() {
  await runTimers()
  const [r] = await sql`select min(waiting_since) filter (where reminder_at is null) as remind,
      min(waiting_since) filter (where reminder_at is not null) as handoff
    from conversations where status in ('awaiting_customer', 'active') and waiting_since is not null and tenant not like 'eval:%'`
  if (r.remind) wake(timersWake, daytime(new Date(r.remind).getTime() + REMIND_AFTER_MIN * 60_000))
  if (r.handoff) wake(timersWake, new Date(r.handoff).getTime() + HANDOFF_AFTER_MIN * 60_000)
}

export function startBackground() {
  bg.on = true
  run(outboxWake)
  run(timersWake)
}
// Stops waking and waits (up to graceMs) for in-flight messages and jobs, so a deploy does not cut off a booking.
export async function stopBackground(graceMs = 25_000) {
  bg.on = false
  for (const w of [outboxWake, timersWake]) { clearTimeout(w.timer); w.at = Infinity }
  await Promise.race([Promise.allSettled([...bg.running]), new Promise((r) => setTimeout(r, graceMs))])
}
export const scheduled = () => ({ outbox: Number.isFinite(outboxWake.at) ? outboxWake.at : null, timers: Number.isFinite(timersWake.at) ? timersWake.at : null })

// --- the desk ---------------------------------------------------------------------------
// One statement each, so a message being handled at the same moment cannot have its state overwritten.
// What is written, booked and done stays; the open question, what they had said so far and the counts go.
const NO_QUESTION = (state: ReturnType<typeof sql>) => sql`${state} - '{pending,asked,fails,person,handed}'::text[] || '{"draft":{}}'`
export async function setHuman(id: string, on: boolean) {
  const [r] = on
    // From here the desk talks to them, so nothing the bot asked before may still be answered with a yes.
    ? await sql`update conversations set status = 'human', state = ${NO_QUESTION(sql`state`)} || jsonb_build_object('beforeHuman', status)
        where id = ${id} and status <> 'human' returning id`
    // Back to the bot: a chat that needed a person is active again. It waits for the customer from now on, and unclear
    // answers are counted afresh.
    : await sql`update conversations set status = replace(coalesce(state->>'beforeHuman', 'active'), 'needs_human', 'active'),
        state = state - 'beforeHuman', waiting_since = ${clock.now()} where id = ${id} and status = 'human' returning id, tenant`
  if (r && !on) remindLater(r.tenant, clock.now())
  if (r) await logEvent(id, on ? 'takeover' : 'release', 'human')
  else {
    const [exists] = await sql`select 1 from conversations where id = ${id}`
    if (!exists) throw new HttpError(404, 'NOT_FOUND', 'No such conversation')
  }
  bus.emit('conversation', id)
}

export async function humanMessage(id: string, text: string) {
  const [c] = (await sql`select * from conversations where id = ${id}`) as unknown as Row[]
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'No such conversation')
  if (c.status === 'opted_out' || (await isOptedOut(c.tenant, c))) throw new HttpError(403, 'OPTED_OUT', 'The customer opted out')
  if (c.status !== 'human') throw new HttpError(409, 'NOT_TAKEN_OVER', 'Take over the conversation first')
  const now = clock.now()
  await logEvent(id, 'human_message', 'human', text)
  await sql`update conversations set last_message = ${text}, last_message_at = ${now} where id = ${id}`
  bus.emit('conversation', id)
}

// The desk closes the chat. "Asked us to stop" does what STOP does; the others only set a label, nothing goes to the TMS.
export async function resolveByHuman(id: string, outcome: string | null) {
  const now = clock.now()
  const status = outcome === 'opted_out' ? 'opted_out' : outcome === 'no_reply' || outcome === 'refused_abuse' ? 'closed' : 'resolved'
  const [c] = (await sql`update conversations set status = ${status}, outcome = ${outcome}, waiting_since = null,
      state = ${NO_QUESTION(sql`state`)} || '{"deskClosed":true}', resolved_at = coalesce(resolved_at, ${now})
    where id = ${id} returning *`) as unknown as Row[]
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'No such conversation')
  if (status === 'opted_out') {
    await optOut(c, 'human')
    await runWrite(c, { type: 'opt-out' }, c.state.seq, 0) // the worker tells the TMS
  }
  await logEvent(id, 'resolved', 'human', null, { outcome })
  bus.emit('conversation', id)
}
async function optOut(c: Row, by: 'customer' | 'human') {
  await sql`insert into opt_outs (tenant, subject) values (${c.tenant}, ${optSubject(c.tenant, c)}) on conflict do nothing`
  await logEvent(c.id, 'opt_out', by, null, { scope: c.tenant === 'pilot' ? 'phone' : 'awb' })
}

// --- entry points that start conversations ------------------------------------------------
export async function startEval(awb: string, apiKey: string) {
  const tenant = evalTenant(apiKey)
  let ndr: Ndr | null
  try {
    ndr = await tms(apiKey).ndrByAwb(awb, { deadline: Date.now() + 25_000 })
  } catch (e) {
    if (!(e instanceof TmsError)) throw e
    if (e.status === 401 || e.status === 403) {
      forgetEvalKey(tenant)
      throw new HttpError(401, 'TMS_KEY_REJECTED', 'The TMS rejected that key')
    }
    if (e.retryable) throw new HttpError(503, 'TMS_UNAVAILABLE', 'The TMS is not answering; try again')
    throw e
  }
  await sql`insert into eval_keys (tenant, sealed) values (${tenant}, ${seal(tenant, apiKey)})
    on conflict (tenant) do update set sealed = excluded.sealed, at = now()` // the TMS accepted it
  if (!ndr) throw new HttpError(404, 'NOT_FOUND', 'No NDR for that AWB')
  return (await startConversation(tenant, ndr))!
}

export async function startDemo(reasonCode: string, language: string, customerName: string) {
  const key = process.env.TMS_API_KEY
  if (!key) throw new HttpError(503, 'NO_TMS_KEY', 'TMS_API_KEY is not set')
  const ndr = await tms(key).sandboxNdr({ reason_code: reasonCode, language, customer_name: customerName })
  return (await startConversation('demo', ndr))!
}

// --- feed watch ----------------------------------------------------------------------------
// The product's job is to reach a customer within 30 minutes of a failed attempt, so the TMS feed is checked every
// FEED_CHECK_MINUTES (main.ts). The feed lists open NDRs oldest first, so new ones are at the end. A check is ONE TMS
// call: the last page we know of. Every NDR on it already seen and no page after it: nothing else happens, and the
// database is not touched, so a free database can stay asleep. Otherwise: count open pilot chats, step back a page
// while a page starts with an unseen NDR (closed NDRs drop out and move the rest forward), read from there to the end,
// store the new ones and open chats for those attempted in the last 48 h, at most PILOT_CAP open at once. The check is
// also the outbound traffic that keeps a free host from putting the app to sleep (see README); there is no other ping.
// Every call is "background": it leaves a third of each minute free for chats, and the check gives up rather than
// wait more than a few seconds for room.
const feed = { page: 1, seen: undefined as Set<string> | undefined, full: false }
export const resetFeed = () => Object.assign(feed, { page: 1, seen: undefined, full: false })
const PER_PAGE = 50
export async function checkFeed(cap = Number(process.env.PILOT_CAP ?? 5)): Promise<'off' | 'busy' | 'same' | 'cap' | 'read'> {
  const key = process.env.TMS_API_KEY
  if (!key) return 'off'
  const t = tms(key)
  let head
  try {
    head = await t.ndrPage('open', feed.page, PER_PAGE, { background: true, deadline: Date.now() + 5_000 })
  } catch (e) {
    if (e instanceof TmsError && e.code === 'OUT_OF_TIME') return 'busy' // chats are using the budget: next time
    throw e
  }
  const isNew = (n?: Ndr) => !n || !feed.seen?.has(n.ndr_id)
  if (feed.seen && !head.next_page && (head.data.length || feed.page === 1) && !head.data.some(isNew)) return 'same'

  const [{ count }] = await sql`select count(*)::int from conversations
    where tenant = 'pilot' and status in ('awaiting_customer', 'active', 'needs_human', 'human')` // open chats
  if (count >= cap) { // nothing is marked seen, so these NDRs are looked at again next time
    if (!feed.full) console.log(`feed watch: ${count} chats are open (PILOT_CAP is ${cap}), so new NDRs get no chat until one is closed`)
    feed.full = true
    return 'cap'
  }
  feed.full = false
  feed.seen ??= new Set((await sql`select ndr_id from ndrs where tenant = 'pilot'`).map((r) => r.ndr_id as string))
  const slow = { background: true, deadline: Date.now() + 10 * 60_000 }
  let from = feed.page
  for (let first = head.data[0]; from > 1 && isNew(first);) first = (await t.ndrPage('open', --from, PER_PAGE, slow)).data[0]
  const pages = await t.allNdrs('open', slow, from)
  const now = clock.now()
  const fresh = pages.filter(isNew)
  const recent = (n: Ndr) => n.attempted_at !== undefined && now.getTime() - Date.parse(n.attempted_at) <= 48 * 3_600_000
  let room = cap - count, full = false
  for (const n of fresh) {
    if (recent(n) && room <= 0) { full = true; continue } // left for a later check, even after a restart
    await sql`insert into ndrs (tenant, ndr_id, awb, data, received_at) values ('pilot', ${n.ndr_id}, ${n.awb}, ${sql.json(n as any)}, ${now}) on conflict do nothing`
    if (recent(n) && (await startConversation('pilot', n))) room--
    feed.seen.add(n.ndr_id)
  }
  // Some left out: start over from page 1 next time, because they can be on any page.
  feed.page = full ? 1 : from + Math.max(0, Math.ceil(pages.length / PER_PAGE) - 1)
  return 'read'
}
