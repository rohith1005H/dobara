// The rescue route: failed delivery -> chat -> saved in the TMS, drawn as a road with five stops
// and the tempo driving along it. Large at the top of a conversation, small in every list row.
import type { ConversationDetail, ConversationSummary, TimelineEvent } from './api.ts'
import type { CSSProperties } from 'react'
import { Tempo, type TempoMood } from './Tempo.tsx'

// done: passed. waiting: the bot is waiting here. stalled: a person is needed here.
// desk: a person has taken over here. failed: the TMS write failed. ended: stopped here
// without a rescue (opt-out, return, no reply). todo: not reached.
export type StopState = 'done' | 'waiting' | 'stalled' | 'desk' | 'failed' | 'ended' | 'todo'
export type Stop = { label: string; state: StopState; at?: string; note?: string }

export const STOP_LABELS = ['Attempt failed', 'Contacted', 'Replied', 'Confirmed', 'Saved to TMS']
const RESCUED = ['reattempt', 'address_update', 'prepaid']
const ENDED_NOTE: Record<string, string> = {
  rto: 'Return to origin', opted_out: 'Opted out', no_reply: 'No reply', refused_abuse: 'Closed: abuse',
}
const WAITING_NOTE = ['', '', 'Waiting for a reply', 'Waiting for a yes', 'Saving']

// TMS write events. The backend names them write_attempt / write_failed / write_retry / write_succeeded;
// a 2xx or 4xx/5xx `status` in the event data also counts.
export const isWrite = (e: TimelineEvent) => e.actor === 'tms' && /write/i.test(e.type)
const httpStatus = (e: TimelineEvent) => Number(e.data?.status ?? e.data?.httpStatus)
export const isWriteOk = (e: TimelineEvent) => isWrite(e) && (/succe|confirm/i.test(e.type) || (httpStatus(e) >= 200 && httpStatus(e) < 300))
export const isWriteFail = (e: TimelineEvent) => isWrite(e) && (/fail|error/i.test(e.type) || httpStatus(e) >= 400)
// Opt-out and return-to-origin writes are saved too, but they are not rescues.
const isRescueWrite = (e: TimelineEvent) => !/rto|opt/i.test(String(e.data?.action ?? e.type))

// From the list summary we only know status and outcome, so this is how far the bot got.
// ponytail: for needs_human / taken over we cannot tell if the customer replied; the
// summary would need a `stage` field to be exact. The detail view uses the timeline instead.
export function routeFromSummary(c: Pick<ConversationSummary, 'status' | 'outcome'>): Stop[] {
  let reached = 1
  let next: StopState = 'waiting'
  let note: string | undefined
  if (c.status === 'awaiting_customer') reached = 2
  else if (c.status === 'active') reached = 3
  else if (c.status === 'needs_human') [reached, next, note] = [2, 'stalled', 'Needs a person']
  else if (c.status === 'human') [reached, next, note] = [2, 'desk', 'Desk has it']
  else if (c.status === 'opted_out') [reached, next, note] = [3, 'ended', 'Opted out']
  else if (c.outcome && RESCUED.includes(c.outcome)) reached = 5
  else [reached, next, note] = [c.outcome === 'rto' ? 4 : c.outcome === 'no_reply' ? 2 : 3, 'ended', ENDED_NOTE[c.outcome ?? ''] ?? 'Closed']

  return STOP_LABELS.map((label, i) => ({
    label,
    state: i < reached ? 'done' : i === reached ? next : 'todo',
    note: i === reached ? (note ?? WAITING_NOTE[i]) : undefined,
  }))
}

// The detail view adds what the timeline proves: when each stop was reached, and failed writes.
export function routeFromDetail(c: ConversationDetail): Stop[] {
  const t = c.timeline
  const writes = t.filter((e) => isWrite(e) && isRescueWrite(e))
  const saved = writes.find(isWriteOk)
  const times = [
    t.find((e) => /ndr/i.test(e.type))?.at ?? c.createdAt,
    t.find((e) => e.actor === 'agent' && e.text)?.at,
    t.find((e) => e.actor === 'customer' && e.text)?.at,
    writes[0]?.at, // a write only starts after the customer said yes
    saved?.at,
  ]
  const base = routeFromSummary(c)
  const fromSummary = base.findIndex((s) => s.state !== 'done')
  const fromTimeline = times.findLastIndex(Boolean) + 1
  const reached = fromSummary === -1 ? 5 : Math.max(fromSummary, fromTimeline)
  const next = fromSummary === -1 ? base[4] : base[fromSummary]
  const writeFailed = writes.length > 0 && !saved && isWriteFail(writes[writes.length - 1])

  return STOP_LABELS.map((label, i) => {
    const stop: Stop = { label, at: times[i], state: 'todo' }
    if (i < reached) stop.state = 'done'
    else if (i === reached && i === 4 && writeFailed) [stop.state, stop.note] = ['failed', 'Write failed, retrying']
    else if (i === reached) [stop.state, stop.note] = [next.state, next.note ?? WAITING_NOTE[i]]
    if (i === 4 && stop.state === 'done' && times[0] && times[4]) stop.note = took(times[0], times[4])
    return stop
  })
}

function took(from: string, to: string) {
  const m = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000))
  return (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`) + ' after the failure'
}

// One sentence for screen readers and tooltips, e.g. "Contacted. Next: Replied, waiting for a reply".
export function describeRoute(stops: Stop[]) {
  const open = stops.find((s) => s.state !== 'done')
  if (!open) return 'Rescued: saved to TMS'
  const last = [...stops].reverse().find((s) => s.state === 'done')
  return `${last?.label ?? 'Started'}. Next: ${open.label}${open.note ? ', ' + open.note.toLowerCase() : ''}`
}

// Where the tempo is on the road (0 = first stop, 4 = the house) and how it feels.
// Between two stops while the bot waits; stuck before a barrier when a person is needed or a write
// failed; asleep where the chat ended; heading back for a return; parked at the house when rescued.
type Ride = { at: number; mood: TempoMood; back?: boolean; barrier?: number; still?: boolean }
function ride(stops: Stop[]): Ride {
  const open = stops.findIndex((s) => s.state !== 'done')
  if (open === -1) return { at: 3.55, mood: 'delivered' }
  const { state, note } = stops[open]
  if (state === 'stalled' || state === 'failed') return { at: open - 0.75, mood: 'stuck', barrier: open }
  if (state === 'ended') return note === ENDED_NOTE.rto ? { at: 0.5, mood: 'driving', back: true } : { at: open - 0.5, mood: 'asleep' }
  return { at: open - 0.5, mood: 'driving', still: state === 'desk' }
}

export function Route({ stops, size, formatTime }: { stops: Stop[]; size: 'sm' | 'lg'; formatTime?: (iso: string) => string }) {
  const r = ride(stops)
  const rescued = r.mood === 'delivered'
  const road = (
    <span className={'road' + (r.still ? ' still' : '')} aria-hidden="true">
      <span className="tarmac" />
      {size === 'lg' && stops.slice(0, 4).map((s, i) => (
        <span key={s.label} className={'milestone ' + s.state} style={{ '--i': i } as CSSProperties}>{i + 1}</span>
      ))}
      <House done={rescued} />
      {r.barrier != null && <span className="barrier" style={{ '--i': r.barrier } as CSSProperties} />}
      <span className={'road-tempo' + (r.back ? ' back' : '')} style={{ '--at': r.at } as CSSProperties}>
        <Tempo mood={r.mood} width={size === 'lg' ? 96 : 38} />
      </span>
    </span>
  )
  if (size === 'sm') {
    return (
      <span className={'route route-sm' + (rescued ? ' rescued' : '')} role="img" aria-label={'Rescue route: ' + describeRoute(stops)} title={describeRoute(stops)}>
        {road}
      </span>
    )
  }
  return (
    <div className={'route route-lg' + (rescued ? ' rescued' : '')}>
      {road}
      <ol className="stops" aria-label="Rescue route">
        {stops.map((s) => (
          <li key={s.label} className={'stop ' + s.state}>
            <span className="stop-label">{s.label}</span>
            {s.at && s.state === 'done' && formatTime && <time className="stop-time">{formatTime(s.at)}</time>}
            {s.note && <span className="stop-note">{s.note}</span>}
            <span className="sr-only">{s.state === 'done' ? ', done' : s.state === 'todo' ? ', not reached' : ''}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// The last stop is the customer's house. Its roof turns green once the re-attempt is saved.
function House({ done }: { done: boolean }) {
  return (
    <svg className="house" viewBox="0 0 40 40" strokeLinejoin="round">
      <path d="M6 18L20 6L34 18V36H6Z" fill="#fff" stroke="currentColor" strokeWidth="3" />
      <path d="M2 20L20 4L38 20" fill="none" style={{ stroke: done ? 'var(--green)' : 'var(--vermilion)' }} strokeWidth="5" strokeLinecap="round" />
      <rect x="16" y="24" width="8" height="12" style={{ fill: 'var(--blue)' }} stroke="currentColor" strokeWidth="2.5" />
    </svg>
  )
}
