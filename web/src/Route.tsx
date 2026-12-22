// The rescue route: failed delivery -> chat -> saved in the TMS, as five stops on a line.
// Large at the top of a conversation, small in every list row.
import type { ConversationDetail, ConversationSummary, TimelineEvent } from './api.ts'
import { Icon } from './icons.tsx'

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

const STOP_ICON = { done: 'check', failed: 'x', stalled: 'hand', desk: 'user', ended: 'x', waiting: undefined, todo: undefined } as const

// One sentence for screen readers and tooltips, e.g. "Contacted. Next: Replied, waiting for a reply".
export function describeRoute(stops: Stop[]) {
  const open = stops.find((s) => s.state !== 'done')
  if (!open) return 'Rescued: saved to TMS'
  const last = [...stops].reverse().find((s) => s.state === 'done')
  return `${last?.label ?? 'Started'}. Next: ${open.label}${open.note ? ', ' + open.note.toLowerCase() : ''}`
}

export function Route({ stops, size, formatTime }: { stops: Stop[]; size: 'sm' | 'lg'; formatTime?: (iso: string) => string }) {
  const rescued = stops.every((s) => s.state === 'done')
  const cls = `route route-${size}${rescued ? ' rescued' : ''}`
  if (size === 'sm') {
    return (
      <span className={cls} role="img" aria-label={'Rescue route: ' + describeRoute(stops)} title={describeRoute(stops)}>
        {stops.map((s) => <span key={s.label} className={'stop ' + s.state} />)}
      </span>
    )
  }
  return (
    <ol className={cls} aria-label="Rescue route">
      {stops.map((s) => {
        // The first stop is the failed attempt itself, so it shows a truck, not a tick.
        const icon = s === stops[0] ? 'truck' : STOP_ICON[s.state]
        return (
          <li key={s.label} className={'stop ' + s.state}>
            <span className="dot" aria-hidden="true">{icon && <Icon name={icon} size={14} />}</span>
            <span className="stop-label">{s.label}</span>
            <span className="stop-meta">
              {s.at && s.state === 'done' && formatTime ? formatTime(s.at) : ''}
              {s.note && <span className="stop-note">{s.note}</span>}
              <span className="sr-only">{s.state === 'done' ? ', done' : s.state === 'todo' ? ', not reached' : ''}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
