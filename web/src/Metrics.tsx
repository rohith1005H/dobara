// The numbers of the console. How many are rescued is the giant number made of boxes behind the page (see swarm/); here is its caption,
// the share of those who replied, how many were messaged, the period, and a small sheet with everything else.
import { useEffect, useRef } from 'react'
import { rupees, useFetch, REASONS, type Metrics } from './api.ts'
import { showNumber, useSwarm } from './swarm/host.ts'

const RANGES = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['all', 'All time'],
]
const PERIOD: Record<string, string> = { today: ' today', '7d': ' in 7 days' }
export type LiveMode = 'connecting' | 'live' | 'polling'

const count = (n: number) => n.toLocaleString('en-IN')
const minutes = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${Math.round(n % 60)} min`)
/** Whole percent. A share that is not nothing never reads as 0%. */
const percent = (p: number) => (p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`)

export function Numbers({ range, version, live, onRange }: { range: string; version: number; live: LiveMode; onRange: (r: string) => void }) {
  const { data: m, error, reload } = useFetch<Metrics>('/metrics?range=' + range, version)
  const { mode } = useSwarm()

  // Only a number that went up while we were looking makes a box walk over. The first load and another period just show it.
  const last = useRef<{ range: string; n: number } | null>(null)
  useEffect(() => {
    if (!m) return
    const joins = last.current?.range === range && m.rescued > last.current.n
    last.current = { range, n: m.rescued }
    showNumber(m.rescued, joins)
  }, [m, range])

  // Out of those who replied: nobody can rescue a delivery whose customer never answers. How many were messaged stands beside it.
  const caption = m && (m.replied ? `Rescued ${count(m.rescued)} of ${count(m.replied)} who replied${PERIOD[range] ?? ''}` : `No replies${PERIOD[range] ?? ' yet'}`)
  const messaged = m && `${count(m.contacted)} messaged`
  return (
    <section className="numbers" aria-label="Rescued deliveries">
      <div className="numbers-row">
        <b className="rate">{!m ? '' : m.replied ? percent((100 * m.rescued) / m.replied) : '–'}</b>
        <div className="periods" role="group" aria-label="Period">
          {RANGES.map(([value, label]) => <button key={value} aria-pressed={range === value} onClick={() => onRange(value)}>{label}</button>)}
        </div>
        <button className="link" popoverTarget="all-numbers">More numbers</button>
        {live === 'polling' && <span role="status">Refreshing every 10 s</span>}
      </div>
      <h1 className="caption-line" style={{ '--chars': (caption?.length ?? 30) + (messaged?.length ?? 0) * 0.6 + 1 } as React.CSSProperties} aria-live="polite">
        {caption}{messaged && <><span className="sr-only">, </span><small>{messaged}</small></>}
      </h1>
      {error && <p className="inline-error banner" role="alert">The numbers didn’t load. <button className="link" onClick={reload}>Try again</button></p>}
      {m && mode !== 'boxes' && <p className="figure" aria-hidden="true" style={{ '--digits': Math.max(3, String(m.rescued).length) } as React.CSSProperties}>{m.rescued}</p>}

      <div id="all-numbers" popover="auto" className="paper sheet">
        {m && (
          <>
            <dl>
              <Fact label="Failed deliveries" value={count(m.ndrs)} />
              <Fact label="Messaged" value={count(m.contacted)} />
              <Fact label="Replied" value={count(m.replied)} />
              <Fact label="Asked us to stop" value={count(m.optedOut)} />
              <Fact label="Usual time to sort" value={m.medianResolveMinutes == null ? '–' : minutes(m.medianResolveMinutes)} />
              <Fact label="Cost per rescue" value={m.costPerRescueInr == null ? '–' : rupees(m.costPerRescueInr, true)} />
            </dl>
            <table>
              <caption>Rescued out of messaged, by reason</caption>
              <tbody>
                {Object.entries(REASONS).map(([code, label]) => {
                  const r = m.byReason.find((x) => x.reason === code)
                  return <tr key={code}><th scope="row">{label}</th><td>{r?.contacted ? `${count(r.rescued)} of ${count(r.contacted)}` : '–'}</td></tr>
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => <div><dt>{label}</dt><dd>{value}</dd></div>
