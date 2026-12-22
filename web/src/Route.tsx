// The rescue route as a road: attempt failed, asked, replied, confirmed, saved. This file works out how far
// a rescue has got; src/art/road.tsx draws the scenery.
import type { CSSProperties } from 'react'
import type { ConversationDetail, ConversationSummary } from './api.ts'
import { isRescueWrite, isWriteFail, isWriteOk } from './events.ts'
import { Tempo, type TempoMood } from './art/Tempo.tsx'
import { Milestone, Roadside } from './art/road.tsx'

// done: passed. waiting: the bot is waiting here. stalled: a person is needed here.
// desk: a person has taken over here. failed: the TMS write failed. ended: stopped here
// without a rescue (opt-out, return, no reply). todo: not reached.
export type StopState = 'done' | 'waiting' | 'stalled' | 'desk' | 'failed' | 'ended' | 'todo'
export type Stop = { label: string; state: StopState; at?: string; note?: string }

export const STOP_LABELS = ['Attempt failed', 'Message sent', 'Customer replied', 'They said yes', 'Saved in TMS']
const RESCUED = ['reattempt', 'address_update', 'prepaid']
const ENDED_NOTE: Record<string, string> = { rto: 'Going back', opted_out: 'Asked us to stop', no_reply: 'No reply', refused_abuse: 'Closed' }
const WAITING_NOTE = ['', '', 'Waiting for a reply', 'Waiting for a yes', 'Saving…']

// From the list summary we only know status and outcome, so this is how far the bot got at least.
// The timeline then fills in the rest.
function routeFromSummary(c: Pick<ConversationSummary, 'status' | 'outcome'>): Stop[] {
  let reached = 1
  let next: StopState = 'waiting'
  let note: string | undefined
  if (c.status === 'awaiting_customer') reached = 2
  else if (c.status === 'active') reached = 3
  else if (c.status === 'needs_human') [reached, next, note] = [2, 'stalled', 'Needs a person']
  else if (c.status === 'human') [reached, next, note] = [2, 'desk', 'Desk has it']
  else if (c.status === 'opted_out') [reached, next, note] = [3, 'ended', ENDED_NOTE.opted_out]
  else if (c.outcome && RESCUED.includes(c.outcome)) reached = 5
  else [reached, next, note] = [c.outcome === 'rto' ? 4 : c.outcome === 'no_reply' ? 2 : 3, 'ended', ENDED_NOTE[c.outcome ?? ''] ?? 'Closed']

  return STOP_LABELS.map((label, i) => ({
    label,
    state: i < reached ? 'done' : i === reached ? next : 'todo',
    note: i === reached ? (note ?? WAITING_NOTE[i]) : undefined,
  }))
}

export function routeFromDetail(c: ConversationDetail): Stop[] {
  const t = c.timeline
  const writes = t.filter(isRescueWrite)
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
    else if (i === reached && i === 4 && writeFailed) [stop.state, stop.note] = ['failed', 'TMS didn’t save it']
    else if (i === reached) [stop.state, stop.note] = [next.state, next.note ?? WAITING_NOTE[i]]
    if (i === 4 && stop.state === 'done' && times[0] && times[4]) stop.note = took(times[0], times[4])
    return stop
  })
}

function took(from: string, to: string) {
  const m = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000))
  return m < 1 ? 'Under a minute, start to end' : (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`) + ', start to end'
}

// Where the tempo is on the road (0 = first stop, 4 = the house) and how it feels. It stands short of the
// stop it is trying to reach, so it never hides the house or a barrier.
type Ride = { at: number; mood: TempoMood; back?: boolean; barrier?: number }
function ride(stops: Stop[]): Ride {
  const open = stops.findIndex((s) => s.state !== 'done')
  if (open === -1) return { at: 3.42, mood: 'delivered' }
  const { state, note } = stops[open]
  if (state === 'stalled' || state === 'failed') return { at: open - 0.74, mood: 'stuck', barrier: open - 0.2 }
  if (state === 'ended') return note === ENDED_NOTE.rto ? { at: 0.55, mood: 'returning', back: true } : { at: open - 0.52, mood: 'asleep' }
  return { at: open - 0.52, mood: 'waiting' }
}

export function Route({ stops, formatTime }: { stops: Stop[]; formatTime: (iso: string) => string }) {
  const r = ride(stops)
  const place = (at: number) => ({ '--at': at }) as CSSProperties
  return (
    <div className="route">
      <div className="road" aria-hidden="true">
        <Roadside home={r.mood === 'delivered'} />
        {stops.slice(0, 4).map((s, i) => (
          <span key={s.label} className={'milestone ' + s.state} style={{ ...place(i), animationDelay: `${150 + i * 160}ms` }}><Milestone n={i + 1} state={s.state} /></span>
        ))}
        {r.barrier != null && <span className="barrier" style={place(r.barrier)} />}
        <span className={'road-tempo' + (r.back ? ' back' : '')} style={place(r.at)}><Tempo mood={r.mood} width={122} /></span>
      </div>
      <ol className="stops" aria-label="How far this rescue has got">
        {stops.map((s) => (
          <li key={s.label} className={'stop ' + s.state}>
            <span className="stop-label">{s.label}</span>
            {s.note ? <span className="stop-note">{s.note}</span> : s.at && s.state === 'done' && <time className="stop-time">{formatTime(s.at)}</time>}
            <span className="sr-only">{s.state === 'done' ? ', done' : s.state === 'todo' ? ', not reached' : ''}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
