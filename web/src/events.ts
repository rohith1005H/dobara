// Turns the raw timeline (docs/SPEC.md, "events") into what the desk would say.
import { OUTCOMES, REASONS, type Outcome, type TimelineEvent } from './api.ts'

// ---- Writes to the courier's system (TMS). Event types: write_attempt, write_retry, write_retry_later, write_failed, write_ok.
const httpStatus = (e: TimelineEvent) => Number(e.data?.httpStatus)
export const isWrite = (e: TimelineEvent) => /^write_/.test(e.type) && e.type !== 'write_requeued'
export const isWriteOk = (e: TimelineEvent) => isWrite(e) && (e.type === 'write_ok' || (httpStatus(e) >= 200 && httpStatus(e) < 300))
export const isWriteFail = (e: TimelineEvent) => isWrite(e) && (/failed|later/.test(e.type) || httpStatus(e) >= 400)

const WRITE_TITLES: Record<string, string> = {
  reattempt: 'Book the new slot', address: 'Fix the address', 'payment-mode': 'Switch to online payment', rto: 'Send it back to the seller', 'opt-out': 'Stop all messages',
}
export type Write = { key?: string; title: string; tries: number; state: 'ok' | 'bad' | 'pending'; events: TimelineEvent[] }
export type Item = { kind: 'event'; e: TimelineEvent } | { kind: 'write'; w: Write }

// One write and all its retries become one item. Only the first event is sure to carry the idempotency key,
// so later ones join the newest write with the same action that is not saved yet.
export function groupTimeline(events: TimelineEvent[]): Item[] {
  const items: Item[] = []
  const writes: { action: string; w: Write }[] = []
  for (const e of events) {
    if (!isWrite(e)) {
      items.push({ kind: 'event', e })
      continue
    }
    const action = String(e.data?.action ?? 'write')
    const key = e.data?.key as string | undefined
    let found = writes.findLast((x) => (key && x.w.key ? x.w.key === key : x.action === action && x.w.state !== 'ok'))?.w
    if (!found) {
      found = { key, title: WRITE_TITLES[action] ?? action, tries: 0, state: 'pending', events: [] }
      writes.push({ action, w: found })
      items.push({ kind: 'write', w: found })
    }
    found.key ??= key
    found.events.push(e)
    if (/attempt$|retry$/.test(e.type) || !found.tries) found.tries++
    found.state = isWriteOk(e) ? 'ok' : isWriteFail(e) ? 'bad' : 'pending'
  }
  return items
}

// True when the last hand-off was a write that ran out of tries and nobody has sent it again yet.
// A newer booking or return replaces an older one, so then there is nothing left to send again.
const isVisit = (e: TimelineEvent) => ['reattempt', 'rto'].includes(String(e.data?.action))
export function writeGaveUp(events: TimelineEvent[]) {
  const at = events.findLastIndex((e) => e.type === 'handoff' || e.type === 'write_requeued')
  const last = events[at]
  return last?.type === 'handoff' && last.data?.reason === 'write_gave_up'
    && !(isVisit(last) && events.slice(at).some((e) => isWrite(e) && isVisit(e)))
}

export function describeTry(e: TimelineEvent) {
  if (isWriteOk(e)) return 'Saved'
  const code = httpStatus(e)
  const why = code === 429 ? 'The TMS was busy' : code ? `The TMS answered with error ${code}` : 'No answer from the TMS'
  if (/later/.test(e.type)) return why + '; will try again soon'
  if (/failed/.test(e.type)) return e.data?.message ? `${why}: ${e.data.message}` : why
  if (/retry/.test(e.type)) return code ? why + '; trying again' : 'Trying again'
  return 'Sent to the TMS'
}

// ---- Everything else that happened to the shipment.
// Why a chat needs a person: a few words for the box and the row, a sentence for the timeline.
export const WAITS: Record<string, string> = {
  unclear: 'Not understood', asked: 'Asked for a person', problem: 'Reported a problem', not_allowed: 'Needs your decision', output_blocked: 'Reply held back',
  write_failed: 'TMS didn’t save it', write_gave_up: 'TMS didn’t save it', no_reply: 'No reply',
}
const HANDOFF: Record<string, string> = {
  unclear: 'Couldn’t follow the customer after three tries',
  asked: 'The customer asked for a person',
  problem: 'The customer has a problem that only the desk can solve',
  not_allowed: 'The bot may not do this without a person',
  output_blocked: 'A reply was held back by the safety check',
  write_failed: 'The TMS didn’t save the change',
  write_gave_up: 'The TMS never saved the change. Send it again',
  no_reply: 'No reply after a reminder',
}
const WANTS: Record<string, string> = {
  optOut: 'stop messages', maybeOptOut: 'may want us to stop', abuse: 'abusive message', human: 'wants a person', discount: 'wants a discount', refuse: 'doesn’t want it',
  payOnline: 'pay online', wantIt: 'still wants it', yes: 'yes', no: 'no',
  anyTime: 'any time', cash: 'pays cash', complaint: 'angry about the service', asksAbout: 'asks who we are or what this is', sameAddress: 'about the address we have',
  note: 'a message for the courier', received: 'already received it', exchange: 'wants an exchange', paid: 'already paid', trouble: 'reports a problem',
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayWords(d: unknown): string {
  if (!d) return ''
  const x = d as { kind?: string; days?: number; day?: number; month?: number; date?: number }
  if (x.kind === 'offset') return ['today', 'tomorrow', 'day after tomorrow'][x.days ?? 0] ?? `in ${x.days} days`
  if (x.kind === 'nextWeek') return 'next week'
  if (x.kind === 'weekday') return DAYS[x.day ?? 0]
  return x.date ? `${x.date} ${MONTHS[(x.month ?? 1) - 1]}` : ''
}
function understood(d: Record<string, unknown>) {
  const intents = Array.isArray(d.intents) ? (d.intents as string[]) : []
  const when = [dayWords(d.day), d.slot ? String(d.slot) : ''].filter(Boolean).join(' ')
  const wants = intents.map((i) => WANTS[i] ?? i)
  if (d.desk) wants.push(WANTS[String(d.desk)])
  if (d.change) wants.push(d.change === 'any' ? 'wants a change' : `wants to change the ${d.change}`)
  if (when) wants.push(when)
  if (Array.isArray(d.address) && d.address.length) wants.push('an address')
  return wants.length ? `Understood: ${wants.join(', ')}` : 'Couldn’t tell what they meant'
}

export function describeEvent(e: TimelineEvent): { title: string; text?: string; tone?: 'warn' } {
  const d = e.data ?? {}
  if (e.type.startsWith('ndr')) {
    return { title: `Delivery${d.attemptNo ? ` attempt ${d.attemptNo}` : ''} failed`, text: [REASONS[String(d.reason)], d.remark].filter(Boolean).join('. ') || undefined, tone: 'warn' }
  }
  if (e.type.includes('parse')) return { title: understood(d) }
  if (e.type === 'handoff') return { title: 'Handed to the desk', text: HANDOFF[String(d.reason)] ?? e.text, tone: 'warn' }
  if (e.type === 'write_requeued') return { title: 'The desk sent it to the TMS again' }
  if (e.type === 'takeover') return { title: 'The desk took over' }
  if (e.type === 'release') return { title: 'Handed back to the bot' }
  if (e.type === 'resolved') return { title: 'Closed by the desk', text: OUTCOMES[d.outcome as Outcome] }
  if (e.type === 'opt_out') return { title: 'Customer asked us to stop', tone: 'warn' }
  if (e.type === 'reminder') return { title: 'Reminder sent', text: e.text }
  if (e.type === 'guard_blocked') return { title: 'A risky reply was held back', tone: 'warn' }
  const words = e.type.replace(/[_.]/g, ' ')
  return { title: words[0].toUpperCase() + words.slice(1), text: e.text }
}
