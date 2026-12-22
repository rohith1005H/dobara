// The ornament kit. Every decorated thing in Dobara (frames, borders, the tempo, the street) is put together
// from these few pieces, so it all looks like one painter's work.
import { useId, type CSSProperties, type ReactNode } from 'react'
import { PAINT, brush, wobble, type Paint } from './brush.ts'

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

// One painted petal, growing up from (0,0): a dark edge, three flat tones, then light strokes combed out from its root.
export function Petal({ length: l, width: w, paint, seed = 1, comb = 3 }: { length: number; width: number; paint: Paint; seed?: number; comb?: number }) {
  const p = PAINT[paint]
  const shape = (k: number, lift: number) => {
    const [a, b] = [1 + wobble(seed) * 0.08, 1 + wobble(seed + 9) * 0.08]
    const [x, y, y0] = [w * k * 0.68, -l * (lift + (1 - lift) * k), -l * lift]
    return `M0 ${y0}C${-x * 1.1 * a} ${y0 + (y - y0) * 0.3} ${-x * a} ${y} 0 ${y}C${x * b} ${y} ${x * 1.1 * b} ${y0 + (y - y0) * 0.3} 0 ${y0}Z`
  }
  return (
    <g>
      <path d={shape(1, 0)} fill={p.shade} stroke={p.line} strokeWidth={Math.max(0.8, w * 0.07)} strokeLinejoin="round" />
      <path d={shape(0.78, 0.1)} fill={p.base} />
      <path d={shape(0.42, 0.42)} fill={p.light} />
      {comb > 0 && (
        <g fill={PAINT.cream.base}>
          {range(comb).map((i) => {
            const side = (i - (comb - 1) / 2) / Math.max(1, (comb - 1) / 2) // -1 to 1 across the petal
            const tip = [side * w * 0.3, -l * (0.62 - 0.1 * Math.abs(side) + wobble(seed + i) * 0.05)]
            return <path key={i} d={brush([[side * w * 0.05, -l * 0.12, w * 0.02], [side * w * 0.2, -l * 0.36, w * 0.055], [tip[0], tip[1], w * 0.02]])} />
          })}
        </g>
      )}
    </g>
  )
}

// A leaf in one brush press: dark body, light vein.
export function Leaf({ length: l, width: w, paint = 'green', bend = 0.2 }: { length: number; width: number; paint?: Paint; bend?: number }) {
  const p = PAINT[paint]
  const b = l * bend
  return (
    <g>
      <path d={brush([[0, 0, w * 0.25], [b * 0.6, -l * 0.35, w * 1.1], [b, -l * 0.7, w * 0.8], [b * 0.7, -l, w * 0.08]])} fill={p.line} />
      <path d={brush([[1, -l * 0.08, w * 0.12], [b * 0.6, -l * 0.36, w * 0.8], [b, -l * 0.68, w * 0.52], [b * 0.75, -l * 0.92, w * 0.06]])} fill={p.base} />
      <path d={brush([[0, -l * 0.12, w * 0.06], [b * 0.42, -l * 0.38, w * 0.22], [b * 0.78, -l * 0.7, w * 0.06]])} fill={p.light} />
    </g>
  )
}

// The round flower of truck panels: a big ring of petals, a small ring between them, a beaded centre.
export function Rosette({ r, outer = 'red', inner = 'marigold', eye = 'blue', petals = 8, leaves = false }: { r: number; outer?: Paint; inner?: Paint; eye?: Paint; petals?: number; leaves?: boolean }) {
  const turn = 360 / petals
  return (
    <g>
      {leaves && range(petals).map((i) => <g key={i} transform={`rotate(${turn * (i + 0.5)}) translate(0 ${-r * 0.55})`}><Leaf length={r * 0.62} width={r * 0.24} bend={i % 2 ? 0.12 : -0.12} /></g>)}
      {range(petals).map((i) => <g key={i} transform={`rotate(${turn * i + wobble(i) * 3})`}><Petal length={r} width={r * (5.6 / petals)} paint={outer} seed={i + 1} /></g>)}
      {range(petals).map((i) => <g key={i} transform={`rotate(${turn * (i + 0.5) + wobble(i + 5) * 3})`}><Petal length={r * 0.6} width={r * (3.2 / petals)} paint={inner} seed={i + 20} comb={0} /></g>)}
      <circle r={r * 0.24} fill={PAINT[eye].line} />
      <circle r={r * 0.19} fill={PAINT[eye].base} />
      <circle r={r * 0.09} cx={-r * 0.03} cy={-r * 0.03} fill={PAINT[eye].light} />
      {range(petals).map((i) => <circle key={i} r={r * 0.028} fill={PAINT.cream.base} cx={r * 0.215 * Math.cos((i * 2 * Math.PI) / petals)} cy={r * 0.215 * Math.sin((i * 2 * Math.PI) / petals)} />)}
    </g>
  )
}

// ---- Borders -------------------------------------------------------------------------------------------------
// Four borders of different rhythm. Each is one tile that repeats along x, painted on its own ground.
const FAN: Paint[] = ['red', 'marigold', 'teal', 'pink']
const TILES: Record<string, { w: number; h: number; art: ReactNode }> = {
  // Overlapping petals hanging in two rows, like the crown board over a truck's windscreen.
  petals: {
    w: 96, h: 30,
    art: (
      <>
        <rect width="96" height="30" fill={PAINT.blue.line} />
        {range(5).map((i) => <g key={'b' + i} transform={`translate(${i * 24 - 0} -7) rotate(180)`}><Petal length={36} width={29} paint={FAN[(i + 2) % 4]} seed={(i % 4) + 3} comb={5} /></g>)}
        {range(4).map((i) => <g key={'f' + i} transform={`translate(${i * 24 + 12} -9) rotate(180)`}><Petal length={27} width={26} paint={FAN[i % 4]} seed={i + 30} comb={5} /></g>)}
        <rect width="96" height="4" fill={PAINT.red.shade} />
        <rect y="3.4" width="96" height="1.6" fill={PAINT.marigold.base} />
      </>
    ),
  },
  // Lozenges and beads on a dark rail.
  lozenge: {
    w: 40, h: 14,
    art: (
      <>
        <rect width="40" height="14" fill={PAINT.red.line} />
        <path d="M20 1.4L30.2 7.1 20 12.8 9.6 6.9Z" fill={PAINT.marigold.shade} />
        <path d="M20 1.4L30.2 7.1 9.6 6.9Z" fill={PAINT.marigold.base} />
        <path d="M20 4.2L25 7 20 9.8 15 7Z" fill={PAINT.teal.base} />
        <path d="M20 4.2L25 7H15Z" fill={PAINT.teal.light} />
        {[0, 40].map((x) => <g key={x}><circle cx={x} cy="7" r="3.1" fill={PAINT.cream.shade} /><circle cx={x - 0.5} cy="6.4" r="2.2" fill={PAINT.cream.base} /></g>)}
      </>
    ),
  },
  // Slanting one-press dashes, two colours in turn.
  rope: {
    w: 22, h: 8,
    art: (
      <>
        <rect width="22" height="8" fill={PAINT.marigold.base} />
        <path d={brush([[1, 7.4, 1], [4, 4.2, 4.4], [8.6, 0.8, 1.4]])} fill={PAINT.red.base} />
        <path d={brush([[12, 7.2, 1], [15.2, 4.2, 4.2], [19.6, 0.9, 1.2]])} fill={PAINT.blue.shade} />
      </>
    ),
  },
  // Nested chevrons, driving to the right.
  chevron: {
    w: 48, h: 16,
    art: (
      <>
        <rect width="48" height="16" fill={PAINT.cream.base} />
        {(['red', 'marigold', 'teal', 'blue'] as Paint[]).map((c, i) => (
          <g key={c}>
            <path d={`M${i * 12 - 4} -1L${i * 12 + 5.2 + wobble(i) * 0.6} 8 ${i * 12 - 4} 17H${i * 12 + 4}L${i * 12 + 13.4} 8 ${i * 12 + 4} -1Z`} fill={PAINT[c].base} />
            <path d={`M${i * 12 + 5.2} 8L${i * 12 - 4} 17H${i * 12 + 4}L${i * 12 + 13.4} 8Z`} fill={PAINT[c].shade} />
          </g>
        ))}
        <path d="M-4 -1L5.2 8 -4 17H-9V-1Z" fill={PAINT.blue.base} />
      </>
    ),
  },
}
export type BorderKind = 'petals' | 'lozenge' | 'rope' | 'chevron'

export function Border({ kind, scale = 1, side, className, style }: { kind: BorderKind; scale?: number; side?: 'top' | 'bottom' | 'left' | 'right'; className?: string; style?: CSSProperties }) {
  const id = useId()
  const { w, h, art } = TILES[kind]
  const upright = side === 'left' || side === 'right'
  const size = upright ? { width: h * scale, height: '100%' } : { width: '100%', height: h * scale }
  const turn = side === 'bottom' ? `translate(0 ${h}) scale(1 -1)` : side === 'left' ? `translate(0 0) rotate(-90) scale(-1 1)` : side === 'right' ? `translate(${h} 0) rotate(90)` : ''
  return (
    <svg {...size} className={'border ' + (side ? 'border-' + side : '') + ' ' + (className ?? '')} style={style} aria-hidden="true">
      <defs>
        <pattern id={id} width={w} height={h} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale}) ${turn}`}>{art}</pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}

// A fan of petals opening from a corner over a dark scalloped ground. Drawn for the top-left corner.
export function Corner({ size }: { size: number }) {
  const paints: Paint[] = ['teal', 'pink', 'marigold', 'red', 'marigold', 'pink', 'teal']
  return (
    <svg className="corner" viewBox="0 0 80 80" width={size} height={size} aria-hidden="true">
      <path d="M0 0H78Q80 9 71 14 76 24 66 30 68 40 57 44 56 54 46 57 42 67 31 66 26 76 14 71 9 80 0 78Z" fill={PAINT.blue.line} />
      <path d="M0 0H73Q73 8 66 12 70 21 61 27 62 36 53 40 51 50 42 52 38 61 29 61 23 70 13 66 8 73 0 73Z" fill="none" stroke={PAINT.marigold.base} strokeWidth="1.3" />
      {paints.map((p, i) => <g key={i} transform={`translate(-2 -2) rotate(${90 + i * 15})`}><Petal length={i % 2 ? 55 : 62} width={19} paint={p} seed={i + 2} comb={3} /></g>)}
      <circle r="21" fill={PAINT.red.line} />
      <circle r="18.4" fill={PAINT.red.base} />
      <circle r="10" fill={PAINT.marigold.shade} />
      <circle r="8" fill={PAINT.marigold.base} />
      {[12, 34, 56, 78].map((a) => <circle key={a} cx={14.2 * Math.cos((a * Math.PI) / 180)} cy={14.2 * Math.sin((a * Math.PI) / 180)} r="1.7" fill={PAINT.cream.base} />)}
    </svg>
  )
}

// A painted panel frame around any HTML content: an outer border, a thin rope inside it, and four corners.
export function Frame({ outer = 'lozenge', scale = 1, corner = 64, className = '', children }: { outer?: BorderKind; scale?: number; corner?: number; className?: string; children: ReactNode }) {
  const edge = TILES[outer].h * scale
  return (
    <div className={'frame ' + className} style={{ '--edge': edge + 'px', '--corner': corner + 'px' } as CSSProperties}>
      <div className="frame-paint" aria-hidden="true">
        {(['top', 'bottom', 'left', 'right'] as const).map((s) => <Border key={s} kind={outer} scale={scale} side={s} />)}
        <span className="frame-line" />
        {[0, 1, 2, 3].map((i) => <span key={i} className={'frame-corner c' + i}><Corner size={corner} /></span>)}
      </div>
      <div className="frame-body">{children}</div>
    </div>
  )
}

// A hanging tassel (parandi): cord, two pompoms, then a skirt of threads. Hangs from (0,0); `.swing` lets CSS sway it.
export function Tassel({ length: l = 40, a = 'red', b = 'marigold', delay = 0 }: { length?: number; a?: Paint; b?: Paint; delay?: number }) {
  const u = l / 40
  const pom = (y: number, r: number, c: Paint) => (
    <g transform={`translate(0 ${y})`}>
      <circle r={r} fill={PAINT[c].line} />
      <circle r={r * 0.84} fill={PAINT[c].base} />
      {range(5).map((i) => <path key={i} d={brush([[0, 0, r * 0.12], [r * 0.7 * Math.cos(i * 1.25 + 3.4), r * 0.7 * Math.sin(i * 1.25 + 3.4), r * 0.2]])} fill={PAINT[c].light} />)}
    </g>
  )
  return (
    <g className="swing" style={{ animationDelay: `${delay}s` }}>
      <path d={`M0 0V${12 * u}`} stroke={PAINT[a].line} strokeWidth={1.8 * u} />
      {range(5).map((i) => (
        <path key={i} d={brush([[(i - 2) * 0.8 * u, 19 * u, 3.4 * u], [(i - 2) * 2.2 * u, 30 * u, 3.6 * u], [(i - 2) * 2.7 * u, (39 + wobble(i) * 2) * u, 1.6 * u]])} fill={i % 2 ? PAINT[a].base : PAINT[a].shade} />
      ))}
      {pom(17.5 * u, 4.6 * u, a)}
      {pom(9.5 * u, 4 * u, b)}
    </g>
  )
}
