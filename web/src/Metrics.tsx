// The metrics band at the top of the console. Rescued % is painted big, like the lettering on the back\n// of a truck; the other numbers are one plain row of facts.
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
  // On a phone only the big number and "need a person" show at first, so the list is one scroll away.
  const [more, setMore] = useState(() => !matchMedia('(max-width: 860px)').matches)
  const waiting = m?.needsHuman ?? 0

  return (
    <section className="metrics" aria-label="Pilot metrics">
      <div className="hero-metric">
        {m ? (
          <span className="hero-number">
            {Math.round(m.rescuedPct)}
            <small>%</small>
          </span>
        ) : (
          <span className="skeleton hero-skeleton" />
        )}
        <span className="hero-sub">
          <b>rescued {RANGE_WORDS[props.range] ?? ''}</b>
          <br />
          {m ? `${m.rescued} ${m.rescued === 1 ? 'parcel gets' : 'parcels get'} another go` : ' '}
        </span>
      </div>

      <div className="metrics-mid">
        <button className={'needs-btn' + (waiting ? '' : ' calm')} onClick={props.onNeedsHuman}>
          <Icon name="hand" size={20} />
          {!m ? 'Counting…' : waiting ? `${waiting} ${waiting === 1 ? 'needs' : 'need'} a person` : 'Nobody needs a person'}
          {waiting > 0 && <Icon name="arrowRight" size={20} />}
        </button>
        <div className="metrics-bar">
          <div className="segmented" role="group" aria-label="Metrics range">
            {RANGES.map(([value, label]) => (
              <button key={value} aria-pressed={props.range === value} onClick={() => props.onRange(value)}>
                {label}
              </button>
            ))}
          </div>
          <span className={'live ' + props.mode} role="status">
            {props.mode === 'live' ? 'Live' : props.mode === 'polling' ? 'Live updates down, refreshing every 10 s' : 'Connecting…'}
          </span>
        </div>
        {error && <p className="inline-error">Metrics did not load: {error.message}</p>}


        <ul className="facts" id="more-metrics" hidden={!more}>
          <li><b>{m ? m.contacted : '–'}</b> contacted of {m ? m.ndrs : '–'} failed deliveries</li>
          <li><b>{m ? m.resolved : '–'}</b> resolved ({m ? `${m.replied} replied, ${m.optedOut} opted out` : '–'})</li>
          <Target label="median to resolve" value={m?.medianResolveMinutes} target={120} format={minutes} targetText="2 h" />
          <Target label="per rescue" value={m?.costPerRescueInr} target={10} format={(n) => '₹' + n.toFixed(2)} targetText="₹10" />
        </ul>
        <button className="link more-toggle" aria-expanded={more} aria-controls="more-metrics" onClick={() => setMore(!more)}>
          {more ? 'Hide the other numbers' : 'Show all numbers'}
        </button>
      </div>

      {more && <ReasonChart rows={m?.byReason} />}
    </section>
  )
}

const minutes = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${Math.round(n % 60)} m`)

// A value said against its target, in words: "47 min median to resolve, under the 2 h target".
function Target(props: { label: string; value: number | null | undefined; target: number; format: (n: number) => string; targetText: string }) {
  const v = props.value
  if (v == null) return <li><b>–</b> {props.label} (target {props.targetText})</li>
  const over = v > props.target
  return (
    <li className={over ? 'over' : 'under'}>
      <b>{props.format(v)}</b> {props.label},{' '}
      <span className="target"><Icon name={over ? 'x' : 'check'} size={14} />{over ? 'over' : 'under'} the {props.targetText} target</span>
    </li>
  )
}

// Rescue rate by failure reason, from byReason. A table, so screen readers get the numbers;
// the bar is drawn in CSS. Fixed reason order, so a row never jumps when the data changes.
function ReasonChart({ rows }: { rows?: Metrics['byReason'] }) {
  const byCode = new Map((rows ?? []).map((r) => [r.reason, r]))
  return (
    <figure className="reasons">
      <figcaption className="caption">Rescue rate by failure reason</figcaption>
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
                  {rows ? <span className="bar" style={{ width: `${pct ?? 0}%` }} /> : <span className="skeleton bar-skeleton" />}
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
