// The street behind the sign-in, and the little story told in it. Two compositions from the same pieces:
// wide for desks, tall for phones. The story is a list of phases; React moves to the next one on a timer
// and CSS transitions do the driving, so there is no animation loop to run.
import { useEffect, useRef, useState } from 'react'
import { BigTempo, type TempoMood } from './Tempo.tsx'
import { ChaiStall, Cloth, Cloud, Groceries, Home, Palm, Pole, Road, Shop, Sky, Skyline, Sun, Tree, Wall, Wires } from './street.tsx'

// Four beats, painted along the road.
const BEATS = ['Nobody home.', 'Dobara asks when.', 'They reply.', 'It goes again.']
type Phase = { to: 'start' | 'home' | 'stall' | 'away'; mood: TempoMood; beat: number; ms: number; drive?: number; say?: 'home' | 'ask' | 'reply' | 'thanks' }
const PHASES: Phase[] = [
  { to: 'start', mood: 'driving', beat: 0, ms: 80 },
  { to: 'home', mood: 'driving', beat: 0, ms: 2000, drive: 2000 },
  { to: 'home', mood: 'stuck', beat: 0, ms: 2300, say: 'home' },
  { to: 'stall', mood: 'returning', beat: 1, ms: 1700, drive: 1700 },
  { to: 'stall', mood: 'waiting', beat: 1, ms: 3000, say: 'ask' },
  { to: 'stall', mood: 'waiting', beat: 2, ms: 2600, say: 'reply' },
  { to: 'home', mood: 'driving', beat: 3, ms: 1500, drive: 1500 },
  { to: 'home', mood: 'delivered', beat: 3, ms: 4000, say: 'thanks' },
  { to: 'away', mood: 'driving', beat: 3, ms: 1500, drive: 1500 },
]
const DELIVERED = 7
// The chat changes language every time round. Widths are set by hand because SVG text does not wrap.
const TALK = [
  { lang: 'en', home: 'Koi ghar pe nahi…', ask: ['Namaste Asha ji! Parcel', 'dobara kab laayein?'], reply: 'Kal shaam theek hai', thanks: 'Mil gaya, shukriya!' },
  { lang: 'ta', home: 'வீட்டில் யாரும் இல்லை…', ask: ['வணக்கம் ஆஷா! பார்சலை', 'எப்போது கொண்டு வரட்டும்?'], reply: 'நாளை மாலை சரி', thanks: 'கிடைத்தது, நன்றி!' },
  { lang: 'hi', home: 'घर पर कोई नहीं…', ask: ['नमस्ते आशा जी! पार्सल', 'दोबारा कब लाएँ?'], reply: 'कल शाम ठीक है', thanks: 'मिल गया, शुक्रिया!' },
  { lang: 'en', home: 'Nobody home…', ask: ['Hello Asha! When should', 'we try again?'], reply: 'Tomorrow evening works', thanks: 'Got it, thank you!' },
]

function useStory() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const [step, setStep] = useState(still ? DELIVERED : 0)
  useEffect(() => {
    if (still) return
    let timer: ReturnType<typeof setTimeout>
    const run = () => {
      clearTimeout(timer)
      if (!document.hidden) timer = setTimeout(() => setStep((s) => s + 1), PHASES[step % PHASES.length].ms)
    }
    run()
    document.addEventListener('visibilitychange', run) // stop in a background tab, carry on when it is back
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [step, still])
  return { phase: PHASES[step % PHASES.length], talk: TALK[Math.floor(step / PHASES.length) % TALK.length] }
}

const g = (x: number, y: number, s = 1) => `translate(${x} ${y}) scale(${s})`

// A speech board with a tail. (x, y) is the tip of the tail; the board sits above it.
function Say({ x, y, w, lines, lang, from, size, lean = 0 }: { x: number; y: number; w: number; lines: string[]; lang: string; from: 'dobara' | 'asha'; size: number; lean?: number }) {
  const h = lines.length * size * 1.45 + size * 0.9
  const [l, t] = [-w / 2 + lean, -h - size * 0.8]
  return (
    <g transform={g(x, y)}>
      <g className={'say say-' + from} lang={lang}>
        <path d={`M${l + 12} ${t}H${l + w - 12}Q${l + w} ${t} ${l + w} ${t + 12}V${t + h - 12}Q${l + w} ${t + h} ${l + w - 12} ${t + h}H${size * 0.6}L0 0L${-size * 0.7} ${t + h}H${l + 12}Q${l} ${t + h} ${l} ${t + h - 12}V${t + 12}Q${l} ${t} ${l + 12} ${t}Z`} />
        {lines.map((line, i) => <text key={i} x={l + w / 2} y={t + size * 1.55 + i * size * 1.45} fontSize={size} textAnchor="middle">{line}</text>)}
      </g>
    </g>
  )
}

export function Scene({ wide }: { wide: boolean }) {
  const { phase, talk } = useStory()
  const tempo = useRef<SVGGElement>(null)
  const stops = wide ? { start: -420, home: 838, stall: 634, away: 1520 } : { start: -230, home: 74, stall: 6, away: 420 }
  const [scale, ground] = wide ? [0.72, 622] : [0.43, 667]
  const x = stops[phase.to]
  const cls = 'home' + (phase.say === 'reply' || phase.to === 'home' && phase.beat === 3 || phase.to === 'away' ? ' lit' : '') + (phase.mood === 'delivered' || phase.to === 'away' ? ' open' : '')
  const driver = (
    <g ref={tempo} className="story-tempo" style={{ transform: `translate(${x}px, ${ground}px)`, transitionDuration: `${phase.drive ?? 0}ms` }}>
      <g transform={`scale(${scale})`} className={'tempo t-' + phase.mood + (phase.drive ? ' moving' : '')}><BigTempo mood={phase.mood} /></g>
    </g>
  )
  const nose = x + 390 * scale
  const size = wide ? 21 : 15
  const say = phase.say && (
    phase.say === 'reply' ? <Say x={wide ? 1236 : 300} y={wide ? 470 : 566} w={wide ? 268 : 190} lean={wide ? -110 : -64} lines={[talk.reply]} lang={talk.lang} from="asha" size={size} />
      : phase.say === 'thanks' ? <Say x={wide ? 1262 : 314} y={wide ? 616 : 670} w={wide ? 250 : 178} lean={wide ? 0 : -40} lines={[talk.thanks]} lang={talk.lang} from="asha" size={size} />
        : <Say x={nose - (wide ? 40 : 26)} y={ground + (wide ? 4 : 0)} w={wide ? (phase.say === 'ask' ? 318 : 270) : phase.say === 'ask' ? 232 : 190} lean={wide ? 10 : 6} lines={phase.say === 'ask' ? talk.ask : [talk.home]} lang={talk.lang} from="dobara" size={size} />
  )

  if (!wide) {
    return (
      <svg className="scene" viewBox="0 0 390 844" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <Sky w={390} h={650} />
        <g transform={g(150, 578)}><Sun r={52} /></g>
        <g transform={g(0, 660, 0.7)}><Skyline w={560} sun={214} far /></g>
        <g transform={g(0, 676, 0.7)}><Skyline w={560} sun={214} /></g>
        <g transform={g(0, 746, 0.62)}><Wall w={640} /></g>
        <g transform={g(26, 746, 0.62)}><Palm /></g>
        <g transform={g(224, 746, 0.57)} className={cls}><Home /></g>
        <g transform={g(0, 744)}><Road w={390} kerb={12} h={110} /></g>
        {driver}
        {say}
        <text className="beat on" x="195" y="832" textAnchor="middle" fontSize="18">{BEATS[phase.beat]}</text>
      </svg>
    )
  }
  return (
    <svg className="scene" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <Sky w={1440} h={600} />
      <g transform={g(706, 446)}><Sun r={88} /></g>
      <g transform={g(566, 178, 1.05)}><Cloud /></g>
      <g transform={g(890, 118, 0.8)}><Cloud tint="#bfe3d0" mid="#6fbcb2" edge="#1d7f90" /></g>
      <g transform={g(1210, 230, 0.95)}><Cloud /></g>
      <g transform={g(0, 590)}><Skyline w={1440} sun={706} far /></g>
      <g transform={g(0, 616)}><Skyline w={1440} sun={706} /></g>
      <g transform={g(0, 738)}><Wall w={1100} /></g>
      <g transform={g(30, 738)}><Palm s={1.3} /></g>
      <g transform={g(1060, 742)}><Tree s={1.02} /></g>
      <g transform={g(604, 738)}>
        <Shop w={206} h={236} wall="#e98f6a" sign={{ text: 'गुप्ता किराना', lang: 'hi', ground: 'red', ink: 'marigold', size: 31 }} awning={['teal', 'cream']} goods={<Groceries w={206} h={236} />} />
      </g>
      <g transform={g(822, 738)}>
        <Shop w={200} h={204} wall="#7e5bb0" sign={{ text: 'Lucky Tailors', ground: 'marigold', ink: 'red', size: 28 }} awning={['pink', 'cream']} goods={<Cloth w={200} h={204} />} />
      </g>
      <g transform={g(1110, 742)} className={cls}><Home /></g>
      <g transform={g(1046, 744)}><Pole h={430} /></g>
      <Wires x1={1046} y1={332} x2={1500} y2={300} />
      <Wires x1={480} y1={300} x2={1046} y2={332} />
      <g transform={g(0, 738)}><Road w={1440} kerb={26} h={170} /></g>
      <g transform={g(516, 756, 0.94)}><ChaiStall /></g>
      {driver}
      {say}
      {BEATS.map((b, i) => <text key={b} className={'beat' + (i === phase.beat ? ' on' : '')} x={612 + i * 236} y={888} textAnchor="middle" fontSize="23">{b}</text>)}
    </svg>
  )
}
