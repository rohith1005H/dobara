// The metrics band at the top of the console. Rescued % leads; everything else supports it.
import { useState } from 'react'
import { useFetch, REASONS, type Metrics } from './api.ts'
import { Icon } from './icons.tsx'

const RANGES = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['all', 'All time'],
]
const RANGE_WORDS: Record<string, string> = { today: 'today', '7d': 'in the last 7 days', all: 'since the pilot began' }
export type LiveMode = 'connecting' | 'live' | 'polling'

export function MetricsBand(props: { range: string; version: number; mode: LiveMode; onRange: (r: string) => void; onNeedsHuman: () => void }) {
  const { data: m, error } = useFetch<Metrics>('/metrics?range=' + props.range, props.version)
  // On a phone only the hero and "needs a person" show at first, so the list is one scroll away.
  const [more, setMore] = useState(() => !matchMedia('(max-width: 860px)').matches)

  return (
    <section className="metrics" aria-label="Pilot metrics">
      <div className="metrics-bar">
        <div className="segmented on-dark" role="group" aria-label="Metrics range">
          {RANGES.map(([value, label]) => (
            <button key={value} aria-pressed={props.range === value} onClick={() => props.onRange(value)}>
              {label}
            </button>
          ))}
        </div>
        <span className={'live ' + props.mode} role="status">
          {props.mode === 'live' ? 'Live' : props.mode === 'polling' ? 'Live updates down, refreshing every 10 s' : 'Connecting…'}
        </span>
        {error && <span className="metrics-error">Metrics did not load: {error.message}</span>}
      </div>

      <div className="metrics-grid" aria-busy={!m}>
        <div className="hero-metric">
          <span className="eyebrow">Rescued {RANGE_WORDS[props.range] ?? ''}</span>
          {m ? (
            <span className="hero-number">
              {Math.round(m.rescuedPct)}
              <small>%</small>
            </span>
          ) : (
            <span className="skeleton dark hero-skeleton" />
          )}
          <span className="hero-sub">{m ? `${m.rescued} shipments saved from return to origin` : ' '}</span>
        </div>

        <button className={'needs-tile' + (m?.needsHuman ? ' alert' : '')} onClick={props.onNeedsHuman}>
          <span className="eyebrow"><Icon name="hand" size={14} /> Needs a person</span>
          <span className="needs-number">{m ? m.needsHuman : '–'}</span>
          <span className="needs-link">{m?.needsHuman ? 'Show them' : 'None waiting'}</span>
        </button>

        <button className="btn on-dark more-toggle" aria-expanded={more} aria-controls="more-metrics" onClick={() => setMore(!more)}>
          {more ? 'Hide other numbers' : 'Show all numbers'}
        </button>

        <dl className="support" id="more-metrics" hidden={!more}>
          <div>
            <dt>Contacted</dt>
            <dd className="num">{m ? m.contacted : '–'}</dd>
            <dd className="sub">{m ? `of ${m.ndrs} failed deliveries` : ''}</dd>
          </div>
          <div>
            <dt>Resolved</dt>
            <dd className="num">{m ? m.resolved : '–'}</dd>
            <dd className="sub">{m ? `${m.replied} replied · ${m.optedOut} opted out` : ''}</dd>
          </div>
          <Target label="Median time to resolve" value={m?.medianResolveMinutes} target={120} format={minutes} targetText="2 h" />
          <Target label="Cost per rescue" value={m?.costPerRescueInr} target={10} format={(n) => '₹' + n.toFixed(2)} targetText="₹10" />
        </dl>

        {more && <ReasonChart rows={m?.byReason} />}
      </div>
    </section>
  )
}

const minutes = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${Math.round(n % 60)} m`)

// A value against its target: the number, a thin bar, and a tick where the target sits.
function Target(props: { label: string; value: number | null | undefined; target: number; format: (n: number) => string; targetText: string }) {
  const v = props.value
  const known = v != null
  const max = Math.max(props.target * 1.5, v ?? 0)
  const over = known && v > props.target
  return (
    <div className={known ? (over ? 'over' : 'under') : ''}>
      <dt>{props.label}</dt>
      <dd className="num">{known ? props.format(v) : '–'}</dd>
      <dd className="sub target-line">
        <span className="bullet" aria-hidden="true">
          {known && <span className="bullet-bar" style={{ width: `${(v / max) * 100}%` }} />}
          <span className="bullet-target" style={{ left: `${(props.target / max) * 100}%` }} />
        </span>
        {known ? (over ? `Over ${props.targetText} target` : `Under ${props.targetText} target`) : `Target ${props.targetText}`}
      </dd>
    </div>
  )
}

// Rescue rate by failure reason, from byReason. A table, so screen readers get the numbers;
// the bar is drawn in CSS. Fixed reason order, so a row never jumps when the data changes.
function ReasonChart({ rows }: { rows?: Metrics['byReason'] }) {
  const byCode = new Map((rows ?? []).map((r) => [r.reason, r]))
  return (
    <figure className="reasons">
      <figcaption className="eyebrow">Rescue rate by failure reason</figcaption>
      <table>
        <thead className="sr-only">
          <tr><th>Reason</th><th>Rescue rate</th><th>Rescued</th><th>Contacted</th></tr>
        </thead>
        <tbody>
          {Object.entries(REASONS).map(([code, label]) => {
            const r = byCode.get(code)
            const pct = r && r.contacted ? Math.round((r.rescued / r.contacted) * 100) : null
            const tip = r ? `${label}: ${r.rescued} rescued of ${r.contacted} contacted` : `${label}: none contacted`
            return (
              <tr key={code} tabIndex={0}>
                <th scope="row">{label}</th>
                <td className="bar-cell" aria-hidden="true">
                  {rows ? <span className="bar" style={{ width: `${pct ?? 0}%` }} /> : <span className="skeleton dark bar-skeleton" />}
                  <span className="tip">{tip}</span>
                </td>
                <td className="pct">{pct == null ? '–' : pct + '%'}</td>
                <td className="sr-only">{r?.rescued ?? 0}</td>
                <td className="sr-only">{r?.contacted ?? 0}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </figure>
  )
}
