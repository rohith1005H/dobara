// The band at the top of the console. Rescued % is painted big, like the numbers on a bus; the rest is
// plain type. The red plate is the one thing the desk must never miss.
import { useState } from 'react'
import { rupees, useFetch, REASONS, type Metrics } from './api.ts'
import { Icon } from './icons.tsx'
import { Border } from './art/ornament.tsx'
import { PaintedNumber } from './art/letters.tsx'

const RANGES = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['all', 'All time'],
]
const RANGE_WORDS: Record<string, string> = { today: 'today', '7d': 'in the last 7 days', all: 'since the pilot began' }
export type LiveMode = 'connecting' | 'live' | 'polling'

export function MetricsBand(props: { range: string; version: number; mode: LiveMode; onRange: (r: string) => void; onNeedsHuman: () => void }) {
  const { data: m, error, reload } = useFetch<Metrics>('/metrics?range=' + props.range, props.version)
  // On a phone only the big number and "need a person" show at first, so the list is one scroll away.
  const [more, setMore] = useState(() => !matchMedia('(max-width: 860px)').matches)
  const waiting = m?.needsHuman ?? 0
  const pct = Math.round(m?.rescuedPct ?? 0)

  return (
    <section className="metrics" aria-label="How the pilot is doing">
      <div className="hero-metric">
        <Border kind="petals" className="hero-crown" />
        {m ? <PaintedNumber value={String(pct)} unit="%" label={`${pct}% rescued`} height={112} /> : <span className="skeleton hero-skeleton" />}
        <p className="hero-sub">
          <b>rescued {RANGE_WORDS[props.range] ?? ''}</b>
          {m && <span>{m.rescued === 0 ? 'No parcels moving again yet' : `${m.rescued.toLocaleString('en-IN')} ${m.rescued === 1 ? 'parcel is' : 'parcels are'} moving again`}</span>}
        </p>
      </div>

      <div className="metrics-mid">
        <div className="metrics-bar">
          <button className={'btn needs-btn' + (waiting ? ' danger' : '')} onClick={props.onNeedsHuman}>
            <Icon name="hand" size={20} />
            {!m ? 'Counting…' : waiting ? `${waiting.toLocaleString('en-IN')} ${waiting === 1 ? 'needs' : 'need'} a person` : 'Nobody needs a person'}
          </button>
          <div className="segmented" role="group" aria-label="Period">
            {RANGES.map(([value, label]) => (
              <button key={value} aria-pressed={props.range === value} onClick={() => props.onRange(value)}>{label}</button>
            ))}
          </div>
          <span className={'live ' + props.mode} role="status">
            {props.mode === 'live' ? 'Live' : props.mode === 'polling' ? 'Refreshing every 10 s' : 'Connecting…'}
          </span>
        </div>
        {error && <p className="inline-error" role="alert">The numbers didn’t load. <button className="link" onClick={reload}>Try again</button></p>}
        <dl className="facts" id="more-metrics" hidden={!more}>
          <Fact label="Messaged" value={m && m.contacted.toLocaleString('en-IN')} note={m && `of ${m.ndrs.toLocaleString('en-IN')} failed`} />
          <Fact label="Replied" value={m && m.replied.toLocaleString('en-IN')} note={m && `${m.optedOut.toLocaleString('en-IN')} asked us to stop`} />
          <Fact label="Usual time to sort" value={m && (m.medianResolveMinutes == null ? '–' : minutes(m.medianResolveMinutes))} {...goal(m?.medianResolveMinutes, 120, '2 h')} />
          <Fact label="Cost per rescue" value={m && (m.costPerRescueInr == null ? '–' : rupees(m.costPerRescueInr, true))} {...goal(m?.costPerRescueInr, 10, '₹10')} />
        </dl>
        <button className="link more-toggle" aria-expanded={more} aria-controls="more-metrics" onClick={() => setMore(!more)}>
          {more ? 'Hide the other numbers' : 'Show all numbers'}
        </button>
      </div>

      {more && <ReasonChart rows={m?.byReason} />}
    </section>
  )
}

const minutes = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${Math.round(n % 60)} min`)
const goal = (v: number | null | undefined, target: number, text: string) =>
  v == null ? { note: `goal: under ${text}` } : v > target ? { note: `over the ${text} goal`, tone: 'over' } : { note: `under the ${text} goal`, tone: 'under' }

function Fact({ label, value, note, tone = '' }: { label: string; value?: string | null; note?: string | null; tone?: string }) {
  return (
    <div className={'fact ' + tone}>
      <dt>{label}</dt>
      <dd>{value ?? <span className="skeleton" style={{ width: 54, height: 22 }} />}</dd>
      <dd className="fact-note">{note ?? ' '}</dd>
    </div>
  )
}

// Rescue rate by failure reason, from byReason. A real table, so screen readers get the numbers; the bars are
// drawn in CSS on a 0 to 100% scale. Fixed reason order, so a row never jumps when the data changes.
function ReasonChart({ rows }: { rows?: Metrics['byReason'] }) {
  const byCode = new Map((rows ?? []).map((r) => [r.reason, r]))
  return (
    <figure className="reasons">
      <figcaption>Rescued, by why it failed</figcaption>
      <table>
        <thead className="sr-only">
          <tr><th>Why it failed</th><th>Share rescued</th><th>Rescued of messaged</th></tr>
        </thead>
        <tbody>
          {Object.entries(REASONS).map(([code, label]) => {
            const r = byCode.get(code)
            const pct = r?.contacted ? Math.round((r.rescued / r.contacted) * 100) : null
            return (
              <tr key={code}>
                <th scope="row">{label}</th>
                <td className="bar-cell" aria-hidden="true">
                  {rows ? <span className="bar" style={{ width: `${pct ?? 0}%` }} /> : <span className="skeleton bar-skeleton" />}
                </td>
                <td className="pct">{pct == null ? '–' : pct + '%'}</td>
                <td className="of">{r?.contacted ? `${r.rescued} of ${r.contacted}` : rows ? 'none yet' : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </figure>
  )
}
