// The state machine: (conversation state, parsed message, now) -> what to say and what to write.
// Pure: no I/O, so every rule here is unit-testable. The model never decides; this file does.
import { isDeepStrictEqual } from 'node:util'
import { resolveDay, correctLine1, checkSlot, nearestValid, validSlots, validDays, istToday, SLOTS, type Parsed } from './understand.ts'
import { CITY_PIN, type Slot, type TemplateKey } from './lang.ts'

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
    address?: Address; link?: string; slots?: Slot[]; city?: string; summary?: Action[] }
}
// choice_*: after two unclear answers we offer numbered options (see simpler()).
export type Asked = 'day' | 'slot' | 'line1' | 'landmark' | 'pincode' | 'confirm' | 'change' | 'opt_out' | 'choice_slot' | 'choice_cod' | 'choice_cr'
export type State = {
  asked?: Asked
  otherPin?: string // a pincode of another city: asked about once, the second time the desk gets it
  fails?: number // unclear answers in a row to the same question; 2 = offer simple choices, 3 = hand to the desk
  draft: { date?: string; slot?: Slot; line1?: string; landmark?: string; pincode?: string; prepaid?: boolean }
  pending?: Action[] // proposal waiting for the customer's yes
  seq: number // bumped on every confirmed proposal; part of the idempotency key
  // Set while a request for a person waits for the desk: what the customer had asked for when we last passed it on.
  // Until the desk takes over or closes the chat it stays needs_human, even after a booking.
  person?: string
  handed?: Action[] // the proposal they kept repeating without a yes, now with the desk: not asked about again
  booked?: { date: string; slot: Slot }
  done: Action['type'][]
}
export type Status = 'awaiting_customer' | 'active' | 'needs_human' | 'human' | 'resolved' | 'closed' | 'opted_out'
export type Conv = { reason: string; paymentMode: string; city: string; allowed: string[]; state: State }
// handoff: why the desk takes over when status is needs_human (logged with the handoff event).
export type Decision = { say: Say[]; state: State; commit?: Action[]; status?: Status; outcome?: string; handoff?: 'unclear' | 'not_allowed' | 'asked' }
export type PincodeStatus = 'ok' | 'invalid' | 'not_serviceable'

export const newState = (): State => ({ draft: {}, seq: 0, done: [] })

// A yes may only answer the question the customer saw last. Whatever else we say after it closes that question.
export function closeOldQuestion(st: State, say: Say[]) {
  const last = say.at(-1)?.key
  if (last && last !== 'confirm' && last !== 'confirm_simple') {
    st.pending = undefined
    if (st.asked === 'confirm') st.asked = undefined
  }
  if (last && last !== 'ask_opt_out' && st.asked === 'opt_out') st.asked = undefined
}

export function decide(c: Conv, m: Parsed & { pincodeStatus?: PincodeStatus }, now: Date): Decision {
  const st: State = structuredClone(c.state)
  const d = st.draft
  let fails = st.fails ?? 0
  st.fails = 0 // any answer that moves things on resets the count; stuck() raises it
  const reply = (say: Say[], extra: Partial<Decision> = {}): Decision => {
    closeOldQuestion(st, say)
    return { say, state: st, ...(st.person !== undefined && { status: 'needs_human' as const, handoff: 'asked' as const }), ...extra }
  }

  // Opt-out beats everything except abuse that never asked us to stop messaging ("stop wasting my time").
  // It is written at once, so an unclear one ("mat bhejo") or one only the model read is asked about first (ask_opt_out).
  const stopAnswer = st.asked === 'opt_out' && (m.yes || m.maybeOptOut) && !m.day && !m.slot && !m.wantIt && !m.abuse
  const stopYes = stopAnswer && !m.guessed && (m.plainYes || m.maybeOptOut)
  if (stopYes || (m.optOut && (m.strongOptOut || !m.abuse))) {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([{ key: 'done_optout' }], { commit: [{ type: 'opt-out' }], status: 'opted_out', outcome: 'opted_out' })
  }
  // An insult next to something we can do ("idiots, come tomorrow evening", "idiots, nobody came"): do that.
  if (m.abuse && !(m.day || m.slot || m.address.line1 || m.address.pincode || m.payOnline || m.wantIt)) {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([{ key: 'abuse' }], { status: 'closed', outcome: 'refused_abuse' })
  }

  let moved = false // they named a day or slot we cannot do, so what we propose is not what they said
  // Said first, before the question or the confirmation.
  const say: Say[] = []
  if (m.discount) say.push({ key: 'no_promise' })
  if (m.complaint || m.desk === 'trouble') say.push({ key: 'sorry' })
  if (m.asksAbout || (m.desk === 'paid' && c.paymentMode === 'COD')) say.push({ key: 'about' })
  if (m.desk === 'paid' && c.paymentMode !== 'COD') say.push({ key: 'already_prepaid' })
  if (m.sameAddress && !st.pending) say.push({ key: 'our_address' })
  if (m.note) say.push({ key: 'no_note' })
  // "Wrong number", "the courier was rude", "I already paid" while our record says cash: like a request for a person.
  const human = m.human || m.desk === 'trouble' || (m.desk === 'paid' && c.paymentMode === 'COD')
  // "Don't send" to a proposal is a no to it.
  const dont = Boolean(m.maybeOptOut && m.dontSend && st.pending)
  if (!human && ((m.maybeOptOut && !dont) || stopAnswer)) return ask('opt_out', { key: 'ask_opt_out' })
  // It was already delivered, or they want an exchange: nothing we can write, the desk takes it.
  if (m.desk === 'received') { st.person ??= m.desk; return handOver() }
  if (m.desk === 'exchange') return notAllowed()
  // "kal nahi", "I'm not at home" or "wait" while a proposal waits is a no.
  const no = m.no || dont || Boolean((m.negatedTime || m.missed || m.hold) && st.pending)
  let wantIt = m.wantIt || (m.sameAddress && !st.pending), refuse = m.refuse

  // An answer to numbered options ("2") becomes what that option stands for.
  if (m.choice && st.asked === 'choice_slot' && m.choice <= 3) d.slot = SLOTS[m.choice - 1]
  if (m.choice && st.asked === 'choice_cod') { if (m.choice === 1) d.prepaid = true; else if (m.choice === 2) wantIt = true }
  if (m.choice && st.asked === 'choice_cr') { if (m.choice === 1) wantIt = true; else if (m.choice === 2) refuse = true }

  // Gather what this message adds. A bare "today" in a question ("cricket score today?") is not a booking.
  let news = Boolean(m.choice && st.asked === 'choice_slot' && m.choice <= 3) || Boolean(m.choice && st.asked === 'choice_cod' && m.choice === 1)
  const dayCounts = m.day && (m.slot || wantIt || m.plain || st.asked === 'day' || st.asked === 'slot' || st.asked === 'confirm' || st.asked === 'choice_slot'
    || !(m.day.kind === 'offset' && m.day.days === 0))
  if (dayCounts) { d.date = resolveDay(m.day!, now); news = true }
  if (m.slot) { d.slot = m.slot; news = true }
  // "Anytime", "asap": the first slot that is free, on the day or at the time they named before.
  if (m.anyTime && !human && (!st.booked || st.asked)) {
    const first = validDays(now).filter((x) => !d.date || x === d.date).flatMap((date) => validSlots(date, now).map((slot) => ({ date, slot }))).find((x) => !d.slot || x.slot === d.slot)
    if (first) { Object.assign(d, first); news = true }
  }
  const a = m.address
  if (a.line1) { d.line1 = correctLine1(d.line1, a.line1); news = true }
  if (st.asked === 'landmark' && no && !human && !a.line1 && !a.pincode) { d.landmark = ''; news = true } // "no landmark"
  else if (a.landmark) { d.landmark = a.landmark; news = true }
  if (a.pincode) { d.pincode = a.pincode; news = true }
  if (a.badPincode) { delete d.pincode; news = true }
  if (m.payOnline) { d.prepaid = true; news = true }
  // A yes that comes too late: the slot has started or the day is over. The draft still has it, so it is checked again below.
  if (m.plainYes && st.pending?.some((x) => x.type === 'reattempt' && checkSlot(x.date, x.slot, now) !== 'ok')) news = true

  // The customer does not want the order: confirm once, then return it. No arguing.
  // Judged on this message alone, so "cancel it" also works while another proposal waits.
  // In a refused chat a "no" with nothing else in it, or a reason ("it was damaged", "already bought it"), means a return
  // too. "No, I want it" and "no one called me" do not.
  const refuses = (refuse || (((m.plainNo && !wantIt) || m.refuseReason) && !human && !st.pending && st.asked !== 'opt_out' && c.reason === 'CUSTOMER_REFUSED' && !st.done.length))
    && !dayCounts && !m.slot && !a.line1 && !a.pincode && !a.badPincode && !m.payOnline
  // They ask for a person: the desk gets the chat and we say so. What else the message carries (a day, an address, a
  // return) is still read and confirmed below. A yes next to it ("haan, aur kisi se baat karao") is asked for once more
  // instead of booking. Nothing new since the last time: hand over without going round again.
  if (human) {
    const wish = [d.date, d.slot, d.line1, d.landmark, d.pincode, d.prepaid, refuses].join('|')
    const again = st.person === wish, agrees = m.yes && st.pending && !news && !refuses
    st.person = wish
    if (again || !(news || refuses || agrees)) return handOver()
    say.push({ key: 'human' })
    if (agrees) return reply([...say, { key: 'confirm', vars: { summary: st.pending } }])
  }
  if (refuses) {
    if (st.done.includes('rto')) return reply([...say, { key: 'rto_already' }])
    if (!c.allowed.includes('rto')) return notAllowed()
    st.draft = {}
    return propose([{ type: 'rto' }])
  }
  // "I'll take it" while a return waits for a yes, or "cash is ready" while online payment does: a change of mind, never a yes.
  if (wantIt && st.pending?.some((x) => x.type === 'rto' || (x.type === 'payment-mode' && m.cash)) && !news) {
    Object.assign(st, { pending: undefined, asked: 'day', draft: {} })
    return reply([...say, { key: 'ask_day_slot' }])
  }

  if (!news) {
    if (st.pending && m.plainYes) {
      const commit = st.pending
      Object.assign(st, { pending: undefined, asked: undefined, draft: {}, seq: st.seq + 1 })
      return reply(say, { commit })
    }
    const settled: Partial<Decision> = st.person === undefined ? { status: 'resolved' } : {}
    if (st.done.includes('rto')) return reply([...say, { key: 'rto_already' }], settled)
    // They want something changed and do not say to what: ask for exactly that and keep the rest.
    if (m.change === 'address') {
      if (!c.allowed.includes('address_update')) return notAllowed()
      delete d.line1; delete d.landmark; delete d.pincode
      return ask('line1', { key: 'ask_line1' })
    }
    if (m.change === 'time') {
      delete d.slot
      const date = d.date ?? st.booked?.date, slots = date ? validSlots(date, now) : []
      if (slots.length) { d.date = date; return ask('slot', { key: 'ask_slot', vars: { date, slots } }) }
    }
    if (m.change === 'day' || m.change === 'time') { delete d.date; return ask('day', { key: 'ask_day_slot' }) }
    // "No" keeps what we know, so "no, 11 am" or a following "11 am is better" keeps the day.
    if (st.pending && (no || m.change)) {
      Object.assign(st, { pending: undefined, asked: 'change' })
      return reply([...say, { key: 'ask_change' }])
    }
    // A yes with something else in it ("yes but ..."), or one only the model read, writes nothing: ask for a plain one.
    if (st.pending) return stuck({ key: m.yes ? 'confirm_simple' : 'confirm', vars: { summary: st.pending } })
    const idle = !st.asked || st.asked === 'change'
    // The day we booked is over and they write again: it did not come. A "thanks" needs no answer.
    if (idle && st.booked && checkSlot(st.booked.date, undefined, now) === 'past_day') {
      if (m.plain && !wantIt && !no) return reply(say, settled)
      delete st.booked
      if (!say.length) say.push({ key: 'sorry' })
      wantIt = true
    }
    // "Thanks", "ok" or "when will it come?" after a write: say what is done. There is nothing left to ask.
    if (st.booked && idle && !m.missed && !m.negatedTime && !m.cash && !no && !m.change) return reply([...say, { key: 'already_booked', vars: st.booked }], settled)
    if (st.booked && idle && (no || m.change)) { st.asked = 'change'; return reply([...say, { key: 'ask_change' }], settled) }
    if (wantIt || m.negatedTime || (m.yes && c.reason === 'CUSTOMER_REFUSED' && !st.done.length)) {
      if (st.asked === 'day' || st.asked === 'slot' || st.asked === 'choice_slot') return stuck(question()) // "anytime" again
      st.asked = 'day'
      return reply([...say, { key: 'ask_day_slot' }])
    }
    if (m.discount) return reply(say)
    // A bare yes/no with nothing pending writes nothing: ask the open question again.
    return stuck(m.yes || no || say.length ? question() : { key: 'off_topic' })
  }

  if (st.done.includes('rto')) return reply([...say, { key: 'rto_already' }], st.person === undefined ? { status: 'resolved' } : {})

  // Address: validated locally, then by the TMS pincode endpoint (pincodeStatus, filled in by the caller).
  const wantsAddress = d.line1 !== undefined || d.landmark !== undefined || d.pincode !== undefined || a.badPincode
  if (wantsAddress) {
    if (!c.allowed.includes('address_update')) return notAllowed()
    // We save the order's own city, so an address in another one goes to the desk. One wrong digit is enough for a pincode
    // of another city, so that is asked about first.
    const pin = (city: string) => CITY_PIN[city.trim().toLowerCase()]
    const here = pin(c.city)
    if (here && d.line1?.split(',').some((part) => (pin(part) ?? here) !== here)) return notAllowed()
    if (here && d.pincode && !d.pincode.startsWith(here)) {
      if (st.otherPin === d.pincode) return notAllowed()
      const pincode = st.otherPin = d.pincode
      delete d.pincode
      return ask('pincode', { key: 'other_city', vars: { pincode, city: c.city } })
    }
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
    if (!d.date) return ask('day', { key: 'ask_day' })
    const check = checkSlot(d.date, d.slot, now)
    if (check !== 'ok') {
      const alt = nearestValid(d.date, d.slot ?? 'evening', now)
      const key: TemplateKey = check === 'slot_passed' ? 'slot_passed' : check
      say.push({ key, vars: { date: d.date, slot: d.slot, last: alt.date, alt: { date: alt.date, slot: d.slot ? alt.slot : undefined } } })
      moved = true
      d.date = alt.date
      if (d.slot) d.slot = alt.slot
    }
    if (!d.slot) return ask('slot', { key: 'ask_slot', vars: { date: d.date, slots: validSlots(d.date, now) } })
    if (st.booked?.date === d.date && st.booked.slot === d.slot && !wantsAddress && !d.prepaid) {
      Object.assign(st, { asked: undefined, draft: {} })
      return reply([...say, { key: 'already_booked', vars: st.booked }], st.person === undefined ? { status: 'resolved' } : {})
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
    // The same proposal again. With a clear yes ("yes return it", "haan wapas kar do") it is agreed. Without one it is
    // not, however often it is said: we ask for a plain YES or NO, then the desk takes over. Only online payment asked
    // for twice is agreed: nothing is paid until they use the link. The stored proposal is what we commit, so the
    // payload hash in the idempotency key is the same as for a plain "yes" (jsonb changes the order of its keys).
    if (st.asked === 'confirm' && !moved && isDeepStrictEqual(st.pending, actions)) {
      if (!human && (m.plainYes || (!m.yes && !no && !m.guessed && actions.every((x) => x.type === 'payment-mode')))) {
        const commit = st.pending
        Object.assign(st, { pending: undefined, asked: undefined, draft: {}, seq: st.seq + 1 })
        return reply(say, { commit })
      }
      if (!human) {
        fails = Math.max(fails, 1) // the full question was asked already
        if (fails >= 2) st.handed = actions
        return stuck({ key: 'confirm', vars: { summary: actions } })
      }
    }
    if (!m.yes && !human && isDeepStrictEqual(st.handed, actions)) { st.fails = fails; return reply(say, { status: 'needs_human', handoff: 'unclear' }) }
    delete st.handed
    st.pending = actions
    st.asked = 'confirm'
    return reply([...say, { key: 'confirm', vars: { summary: actions } }])
  }
  // The proposal is dropped, so an "ok" to "our team will reply" books nothing; the draft stays for a later "evening".
  // Told once; quiet after that until the chat moves on (fails counts as in stuck).
  function handOver() {
    Object.assign(st, { pending: undefined, asked: undefined, fails: 3 })
    return reply(fails >= 3 && c.state.person !== undefined ? [] : [...say, { key: 'human' }])
  }
  function ask(what: Asked, s: Say) {
    if (what === c.state.asked) return stuck(s, what) // the same question again, e.g. a second bad pincode
    st.asked = what
    st.pending = undefined
    return reply([...say, s])
  }
  // An answer that did not move things on. The first time we ask again; the second time we offer
  // simple choices; the third time the desk takes over. We never send the same question a third time.
  function stuck(s: Say, what?: Asked): Decision {
    st.fails = fails + 1
    if (what) { st.asked = what; st.pending = undefined }
    // Handed to the desk: say so once, then stay quiet on further unclear messages until the desk answers.
    if (st.fails >= 3) {
      Object.assign(st, { pending: undefined, asked: undefined })
      return reply(fails >= 3 ? say : [...say, { key: 'handoff' }], { status: 'needs_human', handoff: 'unclear' })
    }
    return reply([...say, st.fails === 2 ? simpler(s) : s])
  }
  function simpler(s: Say): Say {
    if (st.asked === 'opt_out') return s
    if (st.pending) return { key: 'confirm_simple', vars: { summary: st.pending } }
    if (st.asked === 'line1' || st.asked === 'landmark' || st.asked === 'pincode') return { key: `hint_${st.asked}` }
    const open = !st.done.length
    if (open && c.reason === 'COD_NOT_READY' && st.asked !== 'day' && st.asked !== 'slot') { st.asked = 'choice_cod'; return { key: 'choice_cod' } }
    if (open && c.reason === 'CUSTOMER_REFUSED' && st.asked !== 'day' && st.asked !== 'slot') { st.asked = 'choice_cr'; return { key: 'choice_cr' } }
    if (c.reason === 'ADDRESS_ISSUE' && !st.done.includes('address')) return s
    // Day and slot: offer the three slots of the next bookable day after today; a slot word or a digit answers it.
    const next = validDays(now).find((x) => x !== istToday(now)) ?? validDays(now)[0]
    if (!next) return s
    st.asked = 'choice_slot'
    d.date = next
    return { key: 'choice_slot', vars: { date: next } }
  }
  function notAllowed() {
    Object.assign(st, { pending: undefined, asked: undefined, draft: {} })
    return reply([...say.filter((s) => s.key !== 'human'), { key: 'not_allowed' }], { status: 'needs_human', handoff: 'not_allowed' })
  }
  function question(): Say {
    if (st.asked === 'slot' && d.date) return { key: 'ask_slot', vars: { date: d.date, slots: validSlots(d.date, now) } }
    if (st.asked === 'day' || st.asked === 'choice_slot') { st.asked = 'day'; return { key: 'ask_day_slot' } }
    // An address we could not parse is asked for one part at a time; once it is saved, we ask for a slot.
    if (c.reason === 'ADDRESS_ISSUE' && !st.done.includes('address')) {
      const part = !d.line1 ? 'line1' : d.landmark === undefined ? 'landmark' : !d.pincode ? 'pincode' : 'line1'
      st.asked = part
      return { key: `ask_${part}` }
    }
    if (c.reason === 'ADDRESS_ISSUE' || st.done.includes('address')) { st.asked = 'day'; return { key: 'ask_day_slot' } }
    return { key: `q_${c.reason}` as TemplateKey }
  }
}
