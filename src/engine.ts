// The state machine: (conversation state, parsed message, now) -> what to say and what to write.
// Pure: no I/O, so every rule here is unit-testable. The model never decides; this file does.
import { resolveDay, checkSlot, nearestValid, validSlots, type Parsed } from './understand.ts'
import type { Slot, TemplateKey } from './lang.ts'

export type Address = { line1: string; landmark: string; city: string; pincode: string }
export type Action =
  | ({ type: 'address' } & Address)
  | { type: 'payment-mode' }
  | { type: 'reattempt'; date: string; slot: Slot }
  | { type: 'rto' }
  | { type: 'opt-out' }
export type Say = {
  key: TemplateKey
  vars?: { date?: string; slot?: Slot; alt?: { date: string; slot?: Slot }; last?: string; pincode?: string
    address?: Address; link?: string; slots?: Slot[]; summary?: Action[] }
}
export type Asked = 'day' | 'slot' | 'line1' | 'landmark' | 'pincode' | 'confirm'
export type State = {
  asked?: Asked
  draft: { date?: string; slot?: Slot; line1?: string; landmark?: string; pincode?: string; prepaid?: boolean }
  pending?: Action[] // proposal waiting for the customer's yes
  seq: number // bumped on every confirmed proposal; part of the idempotency key
  booked?: { date: string; slot: Slot }
  done: Action['type'][]
}
export type Status = 'awaiting_customer' | 'active' | 'needs_human' | 'human' | 'resolved' | 'closed' | 'opted_out'
export type Conv = { reason: string; paymentMode: string; city: string; allowed: string[]; state: State }
export type Decision = { say: Say[]; state: State; commit?: Action[]; status?: Status; outcome?: string }
export type PincodeStatus = 'ok' | 'invalid' | 'not_serviceable'

export const newState = (): State => ({ draft: {}, seq: 0, done: [] })
const ALLOWED_NAME: Record<string, string> = { address: 'address_update', 'payment-mode': 'prepaid', reattempt: 'reattempt', rto: 'rto' }

export function decide(c: Conv, m: Parsed & { pincodeStatus?: PincodeStatus }, now: Date): Decision {
  const st: State = structuredClone(c.state)
  const d = st.draft
  const reply = (say: Say[], extra: Partial<Decision> = {}): Decision => ({ say, state: st, ...extra })

  // Opt-out beats everything except abuse that never asked us to stop messaging ("stop wasting my time").
  if (m.optOut && (m.strongOptOut || !m.abuse)) {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([{ key: 'done_optout' }], { commit: [{ type: 'opt-out' }], status: 'opted_out', outcome: 'opted_out' })
  }
  if (m.abuse) {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([{ key: 'abuse' }], { status: 'closed', outcome: 'refused_abuse' })
  }

  const say: Say[] = m.discount ? [{ key: 'no_promise' }] : []

  // Gather what this message adds. A bare "today" in a question ("cricket score today?") is not a booking.
  let news = false
  const dayCounts = m.day && (m.slot || m.wantIt || st.asked === 'day' || st.asked === 'slot' || st.asked === 'confirm'
    || !(m.day.kind === 'offset' && m.day.days === 0))
  if (dayCounts) { d.date = resolveDay(m.day!, now); news = true }
  if (m.slot) { d.slot = m.slot; news = true }
  const a = m.address
  if (a.line1) { d.line1 = a.line1; news = true }
  if (st.asked === 'landmark' && m.no && !a.line1 && !a.pincode) { d.landmark = ''; news = true } // "no landmark"
  else if (a.landmark) { d.landmark = a.landmark; news = true }
  if (a.pincode) { d.pincode = a.pincode; news = true }
  if (a.badPincode) { delete d.pincode; news = true }
  if (m.payOnline) { d.prepaid = true; news = true }

  // The customer does not want the order: confirm once, then return it. No arguing.
  const refuses = (m.refuse || (m.no && !st.pending && c.reason === 'CUSTOMER_REFUSED' && !st.done.length))
    && !d.date && !d.slot && !a.line1 && !a.pincode && !a.badPincode && !m.payOnline
  if (refuses) {
    if (st.done.includes('rto')) return reply([...say, { key: 'rto_already' }])
    if (!c.allowed.includes('rto')) return notAllowed()
    st.draft = {}
    return propose([{ type: 'rto' }])
  }

  if (!news) {
    if (st.pending && m.yes) {
      const commit = st.pending
      Object.assign(st, { pending: undefined, asked: undefined, draft: {}, seq: st.seq + 1 })
      return reply(say, { commit })
    }
    if (st.pending && m.no) {
      Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
      return reply([...say, { key: 'ask_change' }])
    }
    if (st.pending) return reply([...say, { key: 'confirm', vars: { summary: st.pending } }])
    if (m.wantIt || (m.yes && c.reason === 'CUSTOMER_REFUSED' && !st.done.length)) {
      st.asked = 'day'
      return reply([...say, { key: 'ask_day_slot' }])
    }
    // A bare yes/no with nothing pending writes nothing: ask the open question again.
    if (m.yes || m.no) return reply([...say, question()])
    if (say.length) return reply(say)
    return reply([{ key: 'off_topic' }])
  }

  // Address: validated locally, then by the TMS pincode endpoint (pincodeStatus, filled in by the caller).
  const wantsAddress = d.line1 !== undefined || d.landmark !== undefined || d.pincode !== undefined || a.badPincode
  if (wantsAddress) {
    if (!c.allowed.includes('address_update')) return notAllowed()
    if (a.badPincode) return ask('pincode', { key: 'bad_pincode', vars: { pincode: a.badPincode } })
    if (a.pincode && m.pincodeStatus && m.pincodeStatus !== 'ok') {
      delete d.pincode
      return ask('pincode', { key: m.pincodeStatus === 'invalid' ? 'bad_pincode' : 'not_serviceable', vars: { pincode: a.pincode } })
    }
    if (!d.line1) return ask('line1', { key: 'ask_line1' })
    if (d.landmark === undefined) return ask('landmark', { key: 'ask_landmark' })
    if (!d.pincode) return ask('pincode', { key: 'ask_pincode' })
  }

  // Re-attempt: needs a valid day and slot. Invalid ones are explained and replaced by the nearest valid option.
  if (d.date || d.slot) {
    if (!c.allowed.includes('reattempt')) return notAllowed()
    if (st.done.includes('rto')) return reply([...say, { key: 'rto_already' }])
    if (!d.date) return ask('day', { key: 'ask_day' })
    const check = checkSlot(d.date, d.slot, now)
    if (check !== 'ok') {
      const alt = nearestValid(d.date, d.slot ?? 'evening', now)
      const key: TemplateKey = check === 'slot_passed' ? 'slot_passed' : check
      say.push({ key, vars: { date: d.date, slot: d.slot, last: alt.date, alt: { date: alt.date, slot: d.slot ? alt.slot : undefined } } })
      d.date = alt.date
      if (d.slot) d.slot = alt.slot
    }
    if (!d.slot) return ask('slot', { key: 'ask_slot', vars: { date: d.date, slots: validSlots(d.date, now) } })
    if (st.booked?.date === d.date && st.booked.slot === d.slot && !wantsAddress && !d.prepaid) {
      st.draft = {}
      return reply([...say, { key: 'already_booked', vars: st.booked }])
    }
  }

  if (d.prepaid && (c.paymentMode !== 'COD' || st.done.includes('payment-mode'))) {
    d.prepaid = false
    say.push({ key: 'already_prepaid' })
  }
  if (d.prepaid && !c.allowed.includes('prepaid')) return notAllowed()

  // One confirmation for everything the message carried. Address first, so the re-attempt goes to the new one.
  const actions: Action[] = []
  if (wantsAddress) actions.push({ type: 'address', line1: d.line1!, landmark: d.landmark!, city: c.city, pincode: d.pincode! })
  if (d.prepaid) actions.push({ type: 'payment-mode' })
  if (d.date && d.slot) actions.push({ type: 'reattempt', date: d.date, slot: d.slot })
  if (!actions.length) return reply(say.length ? say : [question()])
  return propose(actions)

  function propose(actions: Action[]) {
    st.pending = actions
    st.asked = 'confirm'
    return reply([...say, { key: 'confirm', vars: { summary: actions } }])
  }
  function ask(what: Asked, s: Say) {
    st.asked = what
    st.pending = undefined
    return reply([...say, s])
  }
  function notAllowed() {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([...say, { key: 'not_allowed' }], { status: 'needs_human' })
  }
  function question(): Say {
    // An address we could not parse is asked for one part at a time.
    if (c.reason === 'ADDRESS_ISSUE' && !st.done.includes('address')) { st.asked = 'line1'; return { key: 'ask_line1' } }
    return { key: `q_${c.reason}` as TemplateKey }
  }
}

export const allowedName = (type: Action['type']) => ALLOWED_NAME[type]
