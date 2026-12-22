// Dobara's own lettering, drawn as brush strokes on a 100-high grid (0 = top, 100 = baseline).
// Used for the wordmark and for the big painted numbers. Ordinary text uses the web fonts.
import { useId, type ReactNode } from 'react'
import { PAINT, brush, highlight, type Paint, type Point } from './brush.ts'

type Stroke = Point[] | { ring: Point[] }
type Glyph = { width: number; strokes: Stroke[] }

const stem = (x: number): Point[] => [[x, 0, 30], [x + 0.5, 30, 25], [x - 0.5, 70, 25], [x, 101, 31]]

const GLYPHS: Record<string, Glyph> = {
  D: { width: 88, strokes: [stem(17), [[14, 9.5, 19], [32, 9.5, 20], [59, 19, 26], [72, 50, 31], [58, 82, 27], [32, 91, 20], [14, 91.5, 19]]] },
  O: { width: 88, strokes: [{ ring: [[43, 9, 20], [65, 21, 26], [73, 50, 31], [64, 80, 27], [42, 91, 20], [21, 79, 27], [13, 50, 31], [21, 21, 27]] }] },
  B: {
    width: 80,
    strokes: [stem(17), [[14, 9, 18], [34, 9, 19], [54, 16, 24], [55, 34, 23], [36, 46, 17], [14, 47, 15]], [[14, 47, 14], [40, 48, 18], [62, 59, 27], [60, 82, 27], [36, 91.5, 19], [14, 92, 18]]],
  },
  A: { width: 88, strokes: [[[38, 14, 15], [27, 52, 18], [11, 101, 27]], [[39, -2, 34], [55, 50, 28], [75, 101, 34]], [[22, 70, 15], [40, 69, 13], [60, 70, 15]]] },
  R: {
    width: 86,
    strokes: [stem(17), [[14, 9, 18], [36, 9, 19], [58, 18, 26], [58, 39, 25], [36, 52, 18], [14, 53, 16]], [[32, 50, 20], [46, 68, 27], [73, 103, 33]]],
  },
  0: { width: 78, strokes: [{ ring: [[38, 9, 20], [57, 21, 26], [64, 50, 29], [56, 80, 26], [38, 91, 20], [19, 79, 27], [13, 50, 29], [20, 21, 26]] }] },
  1: { width: 52, strokes: [[[29, -2, 31], [30, 40, 27], [29, 102, 31]], [[5, 24, 16], [18, 17, 19], [30, 6, 22]]] },
  2: { width: 76, strokes: [[[12, 32, 27], [20, 14, 23], [40, 8, 21], [58, 24, 28], [47, 50, 25], [27, 72, 20], [14, 89, 18]], [[5, 90, 24], [36, 89, 22], [69, 91, 27]]] },
  3: { width: 74, strokes: [[[9, 22, 26], [22, 10, 21], [42, 8, 21], [55, 23, 27], [44, 43, 19], [26, 48, 15]], [[26, 48, 15], [48, 53, 20], [59, 71, 29], [44, 90, 22], [22, 91, 21], [7, 76, 27]]] },
  4: { width: 78, strokes: [[[48, -1, 20], [28, 34, 18], [8, 68, 20]], [[3, 70, 20], [38, 69, 19], [72, 70, 22]], [[53, 26, 25], [53, 60, 26], [53, 102, 31]]] },
  5: { width: 74, strokes: [[[10, 9, 21], [34, 10, 20], [63, 8, 25]], [[17, 6, 22], [16, 26, 20], [15, 48, 17]], [[14, 47, 16], [34, 39, 20], [56, 48, 28], [57, 74, 29], [38, 91, 21], [18, 90, 21], [6, 77, 26]]] },
  6: { width: 76, strokes: [[[58, 8, 26], [36, 14, 22], [18, 36, 28], [13, 62, 29]], { ring: [[38, 41, 19], [56, 51, 25], [60, 67, 27], [53, 84, 24], [37, 92, 19], [19, 83, 25], [14, 66, 28], [21, 49, 24]] }] },
  7: { width: 68, strokes: [[[4, 11, 26], [30, 10, 21], [59, 10, 23]], [[56, 10, 22], [40, 48, 26], [28, 102, 33]]] },
  8: { width: 76, strokes: [{ ring: [[37, 8, 18], [52, 16, 22], [54, 29, 23], [38, 45, 17], [21, 30, 23], [22, 16, 22]] }, { ring: [[37, 46, 16], [55, 56, 24], [60, 71, 27], [52, 86, 24], [37, 92, 19], [21, 86, 24], [14, 71, 27], [19, 56, 24]] }] },
  9: { width: 76, strokes: [[[17, 93, 26], [39, 87, 22], [56, 64, 28], [61, 38, 29]], { ring: [[37, 8, 19], [54, 17, 25], [60, 34, 28], [53, 51, 24], [37, 59, 19], [18, 49, 25], [14, 33, 27], [21, 16, 24]] }] },
  '%': { width: 92, strokes: [{ ring: [[22, 6, 14], [35, 24, 19], [22, 44, 14], [9, 24, 19]] }, [[74, -2, 17], [45, 50, 15], [17, 102, 19]], { ring: [[70, 57, 14], [83, 76, 19], [70, 95, 14], [57, 76, 19]] }] },
  '–': { width: 60, strokes: [[[6, 54, 24], [28, 52, 20], [52, 53, 25]]] },
}

export type Placed = { char: string; x: number; y: number; scale: number }

// Lays out a word on a straight line. `x` positions come back in the same units as the strokes.
export function setLine(text: string, gap = 6): { letters: Placed[]; width: number } {
  let x = 0
  const letters = [...text].filter((c) => GLYPHS[c]).map((char) => {
    const at = { char, x, y: 0, scale: 1 }
    x += GLYPHS[char].width + gap
    return at
  })
  return { letters, width: x - gap }
}

const ringed = (s: Stroke) => !Array.isArray(s)
const pts = (s: Stroke) => (Array.isArray(s) ? s : s.ring)
const move = (l: Placed) => `translate(${l.x} ${l.y}) scale(${l.scale})`

// Paints letters the way a sign painter does: the block sides first (light side, dark underside),
// then a cream edge, the face in two flat tones, and last the thin highlight.
export function Lettering(props: { letters: Placed[]; face: Paint; side: Paint; edge?: string; depth?: number; split?: number; extra?: Stroke[]; children?: ReactNode }) {
  const { letters, face, side, depth = 9, split = 56, extra = [] } = props
  const id = useId()
  const faces = letters.flatMap((l) => GLYPHS[l.char].strokes.map((s) => ({ s, t: move(l) as string | undefined })))
  const strokes = [...faces, ...extra.map((s) => ({ s, t: undefined }))]
  const steps = Array.from({ length: Math.ceil(depth / 1.5) }, (_, i) => Math.min(depth, (i + 1) * 1.5))
  const f = PAINT[face]
  return (
    <g>
      <defs>
        <g id={id + 'l'}>{strokes.map(({ s, t }, i) => <path key={i} d={brush(pts(s), ringed(s))} transform={t} />)}</g>
        <clipPath id={id + 'c'}>{faces.map(({ s, t }, i) => <path key={i} d={brush(pts(s), ringed(s))} transform={t} clipRule="evenodd" />)}</clipPath>
      </defs>
      <g fill={PAINT[side].shade} stroke={PAINT[side].shade} strokeWidth="7" strokeLinejoin="round">
        {steps.map((d) => <use key={d} href={`#${id}l`} x={d * 0.8} y={d} />)}
      </g>
      <g fill={PAINT[side].line} stroke={PAINT[side].line} strokeWidth="7" strokeLinejoin="round">
        {steps.map((d) => <use key={d} href={`#${id}l`} y={d} />)}
      </g>
      <use href={`#${id}l`} fill={props.edge ?? PAINT.cream.base} stroke={props.edge ?? PAINT.cream.base} strokeWidth="7" strokeLinejoin="round" />
      <use href={`#${id}l`} fill={f.base} />
      <g clipPath={`url(#${id}c)`}>
        {letters.map((l, i) => (
          <path key={i} transform={move(l)} fill={f.shade} d={`M-3 ${split + 3}Q18 ${split - 4} 44 ${split + 1}T${GLYPHS[l.char].width + 3} ${split + 2}V110H-3Z`} />
        ))}
      </g>
      <g fill={f.light}>{strokes.map(({ s, t }, i) => <path key={i} d={highlight(pts(s), ringed(s))} transform={t} />)}</g>
      {props.children}
    </g>
  )
}

// A painted number such as 38%. Live values, so it is laid out at run time. Read out by `label`.
export function PaintedNumber({ value, unit, label, height }: { value: string; unit?: string; label: string; height: number }) {
  const { letters, width } = setLine(value, 4)
  const u = unit ? setLine(unit, 4) : null
  const small = 0.6
  const all = [...letters, ...(u ? u.letters.map((l) => ({ ...l, x: width + 5 + l.x * small, y: 100 - 100 * small, scale: small })) : [])]
  const w = width + (u ? 5 + u.width * small : 0) + 16
  return (
    <svg className="painted-number" viewBox={`-8 -8 ${w + 10} 128`} height={height} width={(height * (w + 10)) / 128} role="img" aria-label={label}>
      <Lettering letters={all} face="red" side="blue" depth={10} />
    </svg>
  )
}

// दोबारा, drawn stroke by stroke under one headline. Grid: 0 = headline, 80 = foot.
// The upright bars end in the slanted cut that a flat brush leaves.
const bar = (x: number) => `M${x - 8} -4L${x + 7.4} -3 ${x + 8} 82 ${x - 7.4} 75Z`
const DEVANAGARI: string[] = [
  'M-8 -6L253 -8 255 6.4 -6 7.6Z', // the headline (shirorekha)
  'M33 -2H48.6L48 19.6 33 20.4Z', // द: the short drop
  brush([[47, 15.6, 9.5], [32, 15.4, 11], [16, 22, 14], [8.5, 38, 17], [15, 55, 15], [31, 61, 11.5], [44, 55, 13], [45, 45, 13], [38, 42, 11]]), // द: bowl and curl
  brush([[37, 55, 9], [46, 67, 13], [55, 81, 9], [58, 85, 4]]), // द: the tail
  bar(80), // ो: the bar
  brush([[84, 0, 11], [76, -15, 14], [62, -23, 13], [47, -21, 7], [43, -19, 3]]), // ो: the stroke over the headline
  bar(140), // ब: the bar
  brush([[138, 26, 9], [122, 17, 13], [106, 26, 15], [101, 42, 16], [112, 57, 14], [128, 55, 11], [138, 46, 9]]), // ब: the loop
  brush([[107, 26, 6], [121, 38, 7], [135, 50, 6]]), // ब: the slash across it
  bar(170), // ा
  brush([[213, -2, 14], [219, 12, 14], [219, 27, 16], [210, 40, 14], [197, 41, 14], [194, 32, 11]]), // र: the hook
  brush([[199, 42, 10], [208, 57, 14], [221, 71, 13], [231, 79, 5]]), // र: the tail
  bar(244), // ा
]
export function Devanagari({ fill, side }: { fill: string; side?: string }) {
  const word = DEVANAGARI.map((d, i) => <path key={i} d={d} />)
  return (
    <>
      {side && [2, 4, 6].map((d) => <g key={d} fill={side} transform={`translate(${d * 0.6} ${d})`}>{word}</g>)}
      <g fill={fill}>{word}</g>
    </>
  )
}
