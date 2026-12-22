// The painted street behind the sign-in: sky, city, shops, chai stall, trees and Asha's home.
// Each piece is drawn around its own ground point (0,0 = where it stands), so the wide and the phone
// scenes can be put together differently from the same pieces.
import type { ReactNode } from 'react'
import { PAINT, brush, wobble, type Paint } from './brush.ts'
import { Leaf, Petal, Rosette } from './ornament.tsx'

const { marigold: Y, red: R, blue: B, teal: T, pink: K, cream: C, night: N, green: G } = PAINT
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const at = (x: number, y: number, s = 1) => `translate(${x} ${y}) scale(${s})`

// Dusk as truck panels paint it: deep blue-green down to yellow, then coral at the rooftops. Each band ends in
// long dry-brush strokes of the next colour. `h` is where the city starts.
const DUSK = ['#0c3352', '#0f5270', '#167a8c', '#4aa79c', '#a5cd9a', '#ffe192', '#ffb75a', '#f6804f']
export function Sky({ w, h }: { w: number; h: number }) {
  const band = (i: number) => {
    const y = h * [0, 0.15, 0.3, 0.44, 0.56, 0.67, 0.79, 0.9][i]
    const step = w / 5
    let d = `M0 ${y}`
    for (let k = 0; k < 5; k++) d += `Q${step * (k + 0.5)} ${y + (k % 2 ? -1 : 1) * h * 0.022 + wobble(i * 7 + k) * 6} ${step * (k + 1)} ${y + wobble(i * 3 + k) * 5}`
    return i === 0 ? `M0 0H${w}V${h + 300}H0Z` : d + `V${h + 300}H0Z`
  }
  return (
    <g>
      {DUSK.map((c, i) => (
        <g key={c} fill={c}>
          {i > 0 && range(Math.round(w / 100)).map((k) => {
            const [x, y, l] = [(k + 0.5 + wobble(i * 13 + k) * 0.5) * 100, h * [0, 0.15, 0.3, 0.44, 0.56, 0.67, 0.79, 0.9][i] - 13 - (k % 3) * 9, 60 + wobble(k + i) * 34]
            return <path key={k} d={brush([[x - l, y + 2, 0.8], [x, y, 5.5], [x + l, y + 1, 0.8]])} />
          })}
          <path d={band(i)} />
        </g>
      ))}
      {range(22).map((i) => {
        const [x, y] = [w * (0.5 + wobble(i) * 0.49), h * 0.2 * (1 + wobble(i + 50))]
        return <path key={i} d={`M${x} ${y - 3.4}L${x + 1} ${y - 1} ${x + 3.4} ${y} ${x + 1} ${y + 1} ${x} ${y + 3.4} ${x - 1} ${y + 1} ${x - 3.4} ${y} ${x - 1} ${y - 1}Z`} fill={Y.light} opacity={0.5 + wobble(i + 9) * 0.4} />
      })}
    </g>
  )
}

// The evening sun, painted as a flower: two rings of long petals around a plain disc.
export function Sun({ r }: { r: number }) {
  return (
    <g>
      {range(20).map((i) => <g key={i} transform={`rotate(${i * 18})`}><path d={`M${-r * 0.17} ${-r * 0.9}Q0 ${-r * (i % 2 ? 1.62 : 1.42)} ${r * 0.17} ${-r * 0.9}Z`} fill={i % 2 ? '#ffb44e' : '#ff9a4e'} /></g>)}
      <circle r={r * 1.04} fill="#f98a45" />
      <circle r={r * 0.98} fill="#ffd45e" />
      <circle r={r * 0.8} fill="#ffe58d" />
      <circle r={r * 0.56} fill="#fff3bd" />
    </g>
  )
}

// A cloud as truck painters do it: a scalloped edge, two tones inside it, and curls along the scallops.
export function Cloud({ tint = '#fff2d4', mid = '#f9b8a6', edge = '#e0697a' }: { tint?: string; mid?: string; edge?: string }) {
  const puffs = [[8, 0, 17], [36, -13, 22], [72, -24, 27], [112, -18, 25], [146, -7, 21], [174, 2, 14]]
  const blob = (k: number, dy: number) => puffs.map(([x, y, r]) => `M${x - r * k} ${y + dy}A${r * k} ${r * k} 0 1 1 ${x + r * k} ${y + dy}A${r * k} ${r * k} 0 1 1 ${x - r * k} ${y + dy}Z`).join('')
  return (
    <g>
      <clipPath id="cloud-foot"><path d="M-20 -80H210V8Q160 14 96 9T-20 10Z" /></clipPath>
      <g clipPath="url(#cloud-foot)">
        <path d={blob(1.1, 0)} fill={edge} />
        <path d={blob(0.98, 0)} fill={mid} />
        <path d={blob(0.74, -4)} fill={tint} />
        {puffs.map(([x, y, r]) => <path key={x} d={brush([[x - r * 0.5, y + r * 0.3, 0.8], [x - r * 0.2, y - r * 0.42, 2.6], [x + r * 0.42, y - r * 0.2, 2.4], [x + r * 0.2, y + r * 0.24, 1.6], [x - r * 0.06, y + r * 0.02, 0.8]])} fill={edge} />)}
      </g>
    </g>
  )
}

// The far city: flat blocks, water tanks, a mobile tower and a crane. `far` is the paler row behind.
// The roofs dip around `sun`, so it stays in view.
export function Skyline({ w, sun, far = false }: { w: number; sun: number; far?: boolean }) {
  const fill = far ? '#cf5a62' : '#6b2f5f'
  const lit = far ? '#ffc07a' : '#ffcf6b'
  const seed = far ? 40 : 0
  const blocks = []
  let x = -10
  for (let i = 0; x < w; i++) {
    const bw = 44 + (wobble(i + seed) + 1) * 26
    const dip = Math.abs(x + bw / 2 - sun) < 150 ? 0.42 : 1
    blocks.push({ x, w: bw, h: ((far ? 120 : 66) + (wobble(i + seed + 20) + 1) * (far ? 44 : 34)) * dip, i })
    x += bw + (wobble(i + seed + 70) > 0.4 ? 16 : -2)
  }
  return (
    <g fill={fill}>
      {blocks.map((b) => (
        <g key={b.i}>
          <path d={`M${b.x} 150V${-b.h}L${b.x + b.w} ${-b.h + wobble(b.i) * 2}V150Z`} />
          {b.i % 3 === 0 && b.h > 60 && <path d={`M${b.x + 8} ${-b.h}v-12h4v-7h16v7h4v12Z`} />}
          {b.i % 4 === 1 && <path d={`M${b.x + b.w / 2} ${-b.h}v-26M${b.x + b.w / 2 - 9} ${-b.h - 22}h18M${b.x + b.w / 2 - 6} ${-b.h - 16}h12`} stroke={fill} strokeWidth="2" />}
          {range(6).map((k) => wobble(b.i * 9 + k + seed) > 0.05 && (
            <rect key={k} x={b.x + 8 + (k % 3) * (b.w / 3.4)} y={-b.h + 12 + Math.floor(k / 3) * 19} width="6" height="8" fill={lit} opacity={k % 2 ? 0.95 : 0.5} />
          ))}
        </g>
      ))}
      {!far && (
        <g transform={`translate(${w * 0.24} -128)`} stroke={fill} strokeWidth="2.4" fill="none">
          <path d="M-13 130L-3 -70H3L13 130M-11 90L9 50-7 10 5 -30M11 90L-9 50 7 10-5 -30" />
          <circle cy="-74" r="3.6" fill={R.base} stroke="none" />
        </g>
      )}
    </g>
  )
}

// A leafy tree in tonal clumps, or a palm.
export function Tree({ s = 1 }: { s?: number }) {
  const clump = (x: number, y: number, r: number, i: number) => (
    <g key={i} transform={at(x, y)}>
      <path d={`M${-r} 4C${-r * 1.25} ${-r * 0.7} ${-r * 0.4} ${-r * 1.15} 0 ${-r}C${r * 0.7} ${-r * 1.2} ${r * 1.25} ${-r * 0.4} ${r} 6C${r * 0.6} ${r * 0.7} ${-r * 0.6} ${r * 0.7} ${-r} 4Z`} fill={G.shade} />
      <path d={`M${-r * 0.8} -4C${-r * 0.9} ${-r * 0.7} ${-r * 0.3} ${-r * 0.95} 0 ${-r * 0.82}C${r * 0.5} ${-r} ${r * 0.9} ${-r * 0.4} ${r * 0.7} -6C${r * 0.3} ${r * 0.16} ${-r * 0.4} ${r * 0.2} ${-r * 0.8} -4Z`} fill={G.base} />
      {range(5).map((k) => {
        const [lx, ly] = [(-0.55 + k * 0.26) * r, (-0.42 - Math.sin(k * 0.8) * 0.24) * r]
        return <path key={k} d={brush([[lx - 4, ly + 5, 0.6], [lx, ly, r * 0.1], [lx + 6, ly - 5, 0.6]])} fill={G.light} />
      })}
    </g>
  )
  return (
    <g transform={`scale(${s})`}>
      <path d={brush([[0, 6, 34], [-2, -70, 21], [6, -150, 15]]) + brush([[0, -96, 13], [-30, -140, 9], [-52, -168, 5]]) + brush([[2, -110, 12], [34, -150, 9], [58, -180, 5]])} fill="#5b3015" />
      <path d={brush([[-8, 0, 3], [-9, -60, 5], [-1, -130, 2]])} fill="#9c6030" />
      {([[-62, -178, 44], [60, -188, 46], [0, -168, 48], [-28, -226, 50], [36, -238, 46], [4, -200, 38]] as const).map(([x, y, r], i) => clump(x, y, r, i))}
    </g>
  )
}
// One palm frond: a drooping spine with leaflets combed off both sides.
function Frond({ angle, length, paint }: { angle: number; length: number; paint: Paint }) {
  const dir = Math.cos((angle * Math.PI) / 180) < 0 ? -1 : 1
  const [cx, cy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
  const spine = (t: number) => [cx * length * t, cy * length * t + length * 0.5 * t * t]
  const leaflets = (side: number) => range(13).map((i) => {
    const t = 0.1 + i * 0.07
    const [x, y] = spine(t)
    const l = length * 0.3 * Math.sin(Math.PI * (0.22 + t * 0.72))
    const [ex, ey] = side > 0 ? [x + dir * l * 0.35, y + l] : [x + dir * l * 0.85, y - l * 0.42]
    return brush([[x, y, 3], [(x + ex) / 2 + dir * 3, (y + ey) / 2, 6.4], [ex, ey, 0.6]])
  }).join('')
  const p = PAINT[paint]
  return (
    <g>
      <path d={leaflets(1)} fill={p.shade} />
      <path d={leaflets(-1)} fill={p.base} />
      <path d={brush([0, 0.35, 0.7, 1].map((t) => [...spine(t), 4 - t * 3] as [number, number, number]))} fill={p.light} />
    </g>
  )
}
export function Palm({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <path d={brush([[0, 6, 26], [10, -90, 17], [2, -180, 13], [14, -262, 12]])} fill="#7a3f1d" />
      {range(15).map((i) => <path key={i} d={brush([[-4 + Math.sin(i / 3) * 4, -14 - i * 16, 1], [6 + Math.sin(i / 3) * 4, -10 - i * 16, 2.6], [13 + Math.sin(i / 3) * 2, -15 - i * 16, 0.8]])} fill="#c98a4b" />)}
      <g transform="translate(14 -262)">
        {[-100, -138, -48, -166, -16, -76, -118].map((a, i) => <Frond key={a} angle={a} length={122 - (i % 3) * 14} paint={i % 3 === 1 ? 'teal' : 'green'} />)}
        {[[-9, 8], [7, 10], [-1, 18]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="8" fill={Y.shade} stroke={Y.line} strokeWidth="1.6" /><circle cx={x - 2} cy={y - 3} r="2.6" fill={Y.light} /></g>)}
      </g>
    </g>
  )
}

// A low wall with a hand-painted advert, bushes in front of it. Fills the ground between things.
export function Wall({ w, ad }: { w: number; ad?: { x: number; text: string; lang?: string } }) {
  return (
    <g>
      <path d={`M0 0V-88H${w}V0Z`} fill="#e9c27c" />
      <path d={`M0 -88H${w}V-79H0Z`} fill="#c98a52" />
      <path d={`M0 -20H${w}V0H0Z`} fill="#c9654e" />
      {range(Math.floor(w / 60)).map((i) => <path key={i} d={brush([[i * 60 + 8 + wobble(i) * 14, -60 + wobble(i + 3) * 14, 0.6], [i * 60 + 24, -61 + wobble(i + 3) * 14, 3], [i * 60 + 44, -59 + wobble(i + 3) * 14, 0.6]])} fill="#d9a95f" />)}
      {ad && <g className="sign-text"><text x={ad.x} y="-38" fontSize="34" lang={ad.lang} fill={B.shade}>{ad.text}</text></g>}
    </g>
  )
}

// A striped cloth awning with a scalloped edge.
function Awning({ w, a, b }: { w: number; a: Paint; b: Paint }) {
  const n = Math.round(w / 17)
  const s = w / n
  return (
    <g>
      {range(n).map((i) => {
        const p = PAINT[i % 2 ? b : a]
        return (
          <g key={i}>
            <path d={`M${7 + i * ((w - 14) / n)} 0H${7 + (i + 1) * ((w - 14) / n)}L${(i + 1) * s} 30H${i * s}Z`} fill={p.base} />
            <path d={`M${i * s} 30H${(i + 1) * s}V37Q${(i + 0.5) * s} ${47 + wobble(i)} ${i * s} 37Z`} fill={p.shade} />
          </g>
        )
      })}
    </g>
  )
}

export type SignFace = { text: string; lang?: string; ground: Paint; ink: Paint; size: number }
// A shop: wall, painted sign with a block-shaded name, awning, dark inside with goods on shelves.
export function Shop({ w, h, wall, sign, awning, goods, children }: { w: number; h: number; wall: string; sign: SignFace; awning: [Paint, Paint]; goods: ReactNode; children?: ReactNode }) {
  const g = PAINT[sign.ground]
  const ink = PAINT[sign.ink]
  const top = -h
  const text = (dx: number, dy: number, fill: string) => (
    <text x={w / 2 + dx} y={top + 32 + sign.size * 0.36 + dy} fill={fill} fontSize={sign.size} textAnchor="middle" lang={sign.lang}>{sign.text}</text>
  )
  return (
    <g>
      <path d={`M0 0V${top - 14}L${w} ${top - 12}V0Z`} fill={wall} />
      <path d={`M${-5} ${top - 14}L${w + 5} ${top - 13}V${top - 5}H-5Z`} fill={N.line} opacity="0.35" />
      <path d={`M4 ${top}L${w - 4} ${top + 1}V${top + 63}L5 ${top + 62}Z`} fill={g.shade} stroke={g.line} strokeWidth="3" />
      <path d={`M10 ${top + 6}L${w - 10} ${top + 7}V${top + 57}L10 ${top + 56}Z`} fill={g.base} />
      <path d={`M14 ${top + 10}L${w - 14} ${top + 10.5}V${top + 53}L14 ${top + 52}Z`} fill="none" stroke={C.base} strokeWidth="1.4" />
      <g className="sign-text">{text(2.6, 2.6, ink.line)}{text(1.4, 1.4, ink.line)}{text(0, 0, ink.base)}</g>
      <path d={`M12 0V${top + 78}H${w - 12}V0Z`} fill="#2a1638" />
      <path d={`M12 0V${top + 78}H${w - 12}V0Z`} fill="#ffb54a" opacity="0.28" />
      {goods}
      <g transform={`translate(-4 ${top + 64})`}><Awning w={w + 8} a={awning[0]} b={awning[1]} /></g>
      {children}
    </g>
  )
}

// Shelves of tins and jars, and sacks on the floor.
export function Groceries({ w, h }: { w: number; h: number }) {
  const paints: Paint[] = ['red', 'teal', 'marigold', 'pink', 'blue', 'green']
  const n = Math.floor((w - 40) / 17)
  return (
    <g>
      {[0, 1].map((row) => (
        <g key={row} transform={`translate(20 ${-h + 150 + row * 36})`}>
          <path d={`M-4 0H${w - 36}V4H-4Z`} fill="#8a5227" />
          {range(n).map((i) => {
            const p = PAINT[paints[(i * 5 + row * 2) % 6]]
            const jh = 16 + ((i * 7 + row) % 3) * 4
            return <g key={i} transform={`translate(${i * 17} 0)`}><path d={`M0 0V${-jh}H12V0Z`} fill={p.base} /><path d={`M8 0V${-jh}H12V0Z`} fill={p.shade} /><path d={`M1.4 ${-jh - 3}H10.6V${-jh}H1.4Z`} fill={C.shade} /><path d="M0 -11H12V-6H0Z" fill={C.base} /></g>
          })}
        </g>
      ))}
      {[24, 62, 100].map((x, i) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path d="M0 0C-5 -18 -2 -30 4 -34H28C34 -30 37 -18 32 0Z" fill="#c99a5b" />
          <path d="M20 0C27 -14 28 -26 26 -34H28C34 -30 37 -18 32 0Z" fill="#a37237" />
          <path d="M3 -34C8 -44 24 -44 29 -34Z" fill={[Y.base, R.base, G.base][i]} />
        </g>
      ))}
    </g>
  )
}
// Bolts of cloth and a shirt on a hanger.
export function Cloth({ w, h }: { w: number; h: number }) {
  return (
    <g>
      {range(Math.floor((w - 44) / 15)).map((i) => {
        const p = PAINT[(['pink', 'teal', 'marigold', 'red', 'blue'] as Paint[])[i % 5]]
        return <g key={i} transform={`translate(${20 + i * 15} ${-h + 128})`}><path d="M0 0H12V46H0Z" fill={p.base} /><path d="M9 0H12V46H9Z" fill={p.shade} /><path d="M3 4V42" stroke={p.light} strokeWidth="1.6" /></g>
      })}
      <path d={`M16 ${-h + 176}H${w - 16}V${-h + 181}H16Z`} fill="#8a5227" />
      <g transform={`translate(${w / 2} ${-54})`}>
        <path d="M-10 -8L-27 4-20 15-14 11V50H14V11L20 15 27 4 10 -8C5 -2 -5 -2 -10 -8Z" fill={T.base} />
        <path d="M4 -4C8 10 8 30 6 50H14V11L20 15 27 4 10 -8Z" fill={T.shade} />
        <path d="M0 0V50" stroke={C.base} strokeWidth="2" strokeDasharray="2 7" />
      </g>
    </g>
  )
}

// The chai cart: canopy, kettle on a stove, glasses in a row, a kulhad stack and a bench. Steam is animated in CSS.
export function ChaiStall() {
  return (
    <g>
      <path d="M8 0L14 -176M176 0L170 -176" stroke="#5b3015" strokeWidth="7" />
      <path d="M18 -168H166V-64H18Z" fill="#2a1638" opacity="0.5" />
      <path d="M0 -76L184 -74 178 -10 6 -10Z" fill={B.shade} stroke={B.line} strokeWidth="3" />
      <path d="M8 -68L176 -66 171 -18 13 -18Z" fill={B.base} />
      <g className="sign-text"><text x="93" y="-29" fontSize="37" textAnchor="middle" lang="hi" fill={R.line}>चाय</text><text x="91" y="-31" fontSize="37" textAnchor="middle" lang="hi" fill={Y.base}>चाय</text></g>
      <g transform="translate(36 -42)"><Rosette r={16} outer="pink" inner="marigold" eye="red" petals={7} /></g>
      <g transform="translate(148 -42)"><Rosette r={16} outer="pink" inner="marigold" eye="red" petals={7} /></g>
      <path d="M-6 -86L190 -84V-74L-6 -76Z" fill={Y.base} stroke={Y.line} strokeWidth="2.4" />
      {/* stove and kettle */}
      <path d="M26 -86H70V-100H26Z" fill={N.line} />
      <path d="M30 -87C36 -92 40 -98 48 -98S62 -92 66 -87Z" fill="#ff9d3b" />
      <path d="M26 -100C22 -120 30 -132 48 -132S74 -120 70 -100Z" fill="#c8ccd6" stroke="#4d5263" strokeWidth="2.4" />
      <path d="M60 -130C70 -122 72 -110 70 -100H56C60 -110 62 -122 60 -130Z" fill="#8f95a6" />
      <path d="M69 -114L86 -126 88 -121 71 -104Z" fill="#c8ccd6" stroke="#4d5263" strokeWidth="2" />
      <path d="M30 -128C28 -152 68 -152 66 -128" fill="none" stroke="#4d5263" strokeWidth="4" />
      <circle cx="48" cy="-134" r="4" fill={R.base} />
      <g className="chai-steam" fill={C.base} opacity="0.75">
        <path d={brush([[88, -130, 1], [94, -144, 5], [87, -158, 6], [95, -174, 1]])} />
        <path d={brush([[98, -134, 1], [103, -146, 4], [98, -158, 4], [104, -168, 1]])} />
      </g>
      {/* glasses of chai */}
      {[92, 108, 124].map((x) => <g key={x}><path d={`M${x} -104H${x + 11}L${x + 9.4} -86H${x + 1.6}Z`} fill="#c9743a" /><path d={`M${x} -104H${x + 11}L${x + 10.6} -99H${x + 0.4}Z`} fill="#f3d7b0" /><path d={`M${x + 2.4} -101L${x + 3} -89`} stroke="#fff" strokeWidth="1.4" /></g>)}
      {[0, 1, 2].map((i) => <path key={i} d={`M144 ${-86 - i * 9}H160L157 ${-95 - i * 9}H147Z`} fill={i % 2 ? '#b5622f' : '#cf7a3f'} />)}
      <circle cx="28" cy="0" r="15" fill={N.line} /><circle cx="28" cy="0" r="8" fill={R.base} />
      <circle cx="156" cy="0" r="15" fill={N.line} /><circle cx="156" cy="0" r="8" fill={R.base} />
      <g transform="translate(-6 -204)"><Awning w={196} a="red" b="cream" /></g>
      <path d="M0 -204L184 -204 180 -212 5 -211Z" fill={R.shade} />
      {/* hanging lamp */}
      <path d="M118 -158V-146" stroke={N.line} strokeWidth="2" /><circle cx="118" cy="-140" r="7" fill="#ffe79a" />
    </g>
  )
}

// Asha's home. The door, the light and the window are separate groups so the story can open and light them.
export function Home() {
  return (
    <g>
      <path d="M0 0V-392L292 -390V0Z" fill="#2f8f9c" />
      <path d="M0 0V-392H20V0Z" fill="#23707f" />
      <path d="M20 0V-44L292 -43V0Z" fill="#1f5f74" />
      <path d="M20 -48L292 -47V-43L20 -44Z" fill={Y.base} />
      {range(16).map((i) => <path key={i} d={brush([[60 + ((i * 67) % 200), -60 - ((i * 97) % 320), 0.6], [78 + ((i * 67) % 200), -62 - ((i * 97) % 320), 4], [100 + ((i * 67) % 200), -59 - ((i * 97) % 320), 0.6]])} fill={i % 2 ? '#48a6ae' : '#28828f'} />)}
      <path d="M272 -196V-10M272 -386V-206" stroke="#1f5f74" strokeWidth="5" />
      <path d="M-12 -404L304 -402 300 -384 -8 -386Z" fill={C.shade} />
      <path d="M-12 -404L304 -402V-396L-12 -397Z" fill={C.base} />
      {/* parapet pattern and water tank */}
      <g transform="translate(200 -404)"><path d="M0 0V-44C0 -52 62 -52 62 -44V0Z" fill={N.shade} /><path d="M6 -4V-42C10 -46 20 -46 24 -46V-4Z" fill={N.light} /></g>
      {range(9).map((i) => <g key={i} transform={`translate(${18 + i * 20} -404)`}><path d="M0 0V-22H4V0M10 0V-22H14V0" fill={C.shade} /><path d="M-4 -26H18V-21H-4Z" fill={C.base} /></g>)}
      <path d="M0 -206L292 -204V-192L0 -194Z" fill="#23707f" />
      {/* upstairs window with shutters */}
      <g transform="translate(150 -358)">
        <path d="M-6 -8H110V116H-6Z" fill={C.base} />
        <path d="M4 2H100V106H4Z" fill="#1d2b52" />
        <g className="home-lit">
          <path d="M4 2H100V106H4Z" fill="#ffc655" />
          <path d="M4 2H100V34C70 26 36 26 4 36Z" fill="#ffe08f" />
          <path d="M4 2H26C28 40 20 76 4 90ZM100 2H78C76 40 84 76 100 90Z" fill={K.base} />
        </g>
        <path d="M52 2V106M4 54H100" stroke={C.base} strokeWidth="5" />
        <path d="M-8 -8H-40V116H-8ZM112 -8H140V116H112Z" fill={R.base} />
        <path d="M-34 4H-14M-34 18H-14M-34 32H-14M-34 46H-14M-34 60H-14M-34 74H-14M-34 88H-14M-34 102H-14M118 4H134M118 18H134M118 32H134M118 46H134M118 60H134M118 74H134M118 88H134M118 102H134" stroke={R.shade} strokeWidth="5" />
        <path d="M-14 116H118V124H-14Z" fill={C.shade} />
        {range(5).map((i) => <g key={i} transform={`translate(${4 + i * 23} 116)`}><g transform="rotate(-12)"><Leaf length={18} width={9} /></g><circle cx={2} cy={-17} r="6" fill={i % 2 ? K.base : R.base} /><circle cx={1} cy={-19} r="2.4" fill={K.light} /></g>)}
      </g>
      {/* bougainvillea down the corner */}
      <path d={brush([[34, 0, 7], [28, -110, 6], [44, -220, 6], [30, -330, 4], [52, -396, 2]])} fill="#5b3015" />
      {range(26).map((i) => <g key={i} transform={`translate(${36 + wobble(i) * 34} ${-120 - i * 11}) rotate(${wobble(i + 30) * 180})`}><Petal length={21} width={17} paint={i % 4 === 0 ? 'green' : 'pink'} seed={i} comb={0} /></g>)}
      {/* door */}
      <g transform="translate(112 0)">
        <path d="M-14 0V-162C-14 -170 104 -170 104 -162V0Z" fill={C.base} />
        <path d="M-14 0V-162H-8V0Z" fill={C.shade} />
        <path d="M0 0V-150H90V0Z" fill="#1d2b52" />
        <g className="home-door-light"><path d="M0 0V-150H90V0Z" fill="#ffc655" /><path d="M0 -150H90V-104C60 -112 30 -112 0 -102Z" fill="#ffe08f" /><path d="M0 -14H90V0H0Z" fill="#e08a35" /></g>
        <g className="asha" transform="translate(47 0)">
          <Asha />
          <g className="home-parcel"><path d="M-26 -36V-64H12V-36Z" fill="#dba463" stroke="#6f3f16" strokeWidth="2" /><path d="M-11 -64H-3V-36H-11ZM-26 -53H12V-47H-26Z" fill={R.base} /></g>
        </g>
        <g className="door-leaf"><path d="M0 0V-150H90V0Z" fill={Y.shade} stroke={Y.line} strokeWidth="3" /><path d="M9 -140H41V-82H9ZM49 -140H81V-82H49ZM9 -72H41V-10H9ZM49 -72H81V-10H49Z" fill={Y.base} stroke={Y.line} strokeWidth="2" /><g transform="translate(45 -78)"><Rosette r={17} outer="red" inner="teal" eye="blue" petals={7} /></g><circle cx="78" cy="-78" r="4" fill={N.line} /></g>
        {/* a string of marigolds and leaves over the door */}
        {range(7).map((i) => <g key={i} transform={`translate(${-6 + i * 17} ${-152 + Math.sin((i / 6) * Math.PI) * 9})`}><g transform="rotate(180)"><Leaf length={20} width={9} bend={0} /></g><circle r="6.4" fill={Y.shade} /><circle r="4.4" fill={Y.base} /></g>)}
        <path d="M-26 0H116V8H-26Z" fill={C.shade} />
      </g>
      {/* number plate and lamp */}
      <path d="M222 -138H262V-110H222Z" fill={B.shade} stroke={C.base} strokeWidth="2.4" />
      <g className="sign-text"><text x="242" y="-117" fontSize="20" textAnchor="middle" fill={C.base}>108</text></g>
      <path d="M88 -176V-168" stroke={N.line} strokeWidth="3" />
      <g transform="translate(252 0)"><path d="M-14 0L-18 -30H18L14 0Z" fill={R.shade} /><path d="M-18 -30H18V-24H-18Z" fill={R.base} />{[-40, -14, 12, 38].map((a) => <g key={a} transform={`translate(0 -28) rotate(${a})`}><Leaf length={42} width={14} bend={a / 160} /></g>)}</g>
    </g>
  )
}

// Asha at her door: kurta, dupatta, a plait. Plain flat shapes, no caricature.
function Asha() {
  return (
    <g>
      <path d="M-13 0L-10 -34H12L15 0Z" fill={B.shade} />
      <path d="M-19 -14C-19 -50 -16 -70 -12 -82H14C18 -68 21 -46 21 -14Z" fill={R.base} />
      <path d="M8 -14C12 -40 12 -64 9 -82H14C18 -68 21 -46 21 -14Z" fill={R.shade} />
      <path d="M-19 -20H21V-14H-19Z" fill={Y.base} />
      <path d={brush([[-12, -80, 8], [-22, -62, 8], [-26, -44, 6]])} fill={R.base} />
      <path d={brush([[-26, -44, 6], [-32, -52, 6], [-38, -62, 5]])} fill="#a8653a" />
      <path d={brush([[13, -80, 8], [20, -62, 8], [14, -46, 6]])} fill={R.shade} />
      <path d={brush([[-14, -82, 5], [0, -70, 8], [15, -83, 5]]) + brush([[13, -84, 7], [17, -60, 8], [16, -34, 5]])} fill={Y.light} />
      <path d="M-4 -88H6V-78H-4Z" fill="#935430" />
      <ellipse cx="1" cy="-98" rx="11" ry="13" fill="#b06d40" />
      <path d="M-12 -96C-14 -114 -4 -117 3 -116 14 -115 16 -104 13 -94 11 -102 6 -107 -2 -107 -8 -106 -11 -102 -12 -96Z" fill="#2a1330" />
      <path d={brush([[12, -100, 8], [16, -86, 7], [13, -70, 5], [15, -58, 2]])} fill="#2a1330" />
      <path d="M-6 -97q2.4 -2 4.6 0M3 -97q2.4 -2 4.6 0M-3 -90q3.6 3 7 0" fill="none" stroke="#2a1330" strokeWidth="1.5" strokeLinecap="round" />
    </g>
  )
}

export function Pole({ h }: { h: number }) {
  return (
    <g>
      <path d={`M-5 0L-4 ${-h}H4L5 0Z`} fill={N.shade} />
      <path d={`M-30 ${-h + 16}H30V${-h + 21}H-30ZM-22 ${-h + 36}H22V${-h + 40}H-22Z`} fill={N.shade} />
      {[-26, -12, 12, 26].map((x) => <path key={x} d={`M${x - 3} ${-h + 16}V${-h + 8}H${x + 3}V${-h + 16}Z`} fill={T.light} />)}
      <path d="M-9 -110H11V-78H-9Z" fill={B.shade} />
    </g>
  )
}
// Three sagging wires between two points.
export function Wires({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return <path d={range(3).map((i) => `M${x1} ${y1 + i * 9}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + 40 + i * 15} ${x2} ${y2 + i * 9}`).join('')} fill="none" stroke={N.line} strokeWidth="1.8" />
}

// Pavement with a painted kerb, then the road.
export function Road({ w, kerb, h }: { w: number; kerb: number; h: number }) {
  return (
    <g>
      <path d={`M0 0H${w}V${kerb}H0Z`} fill="#b06a63" />
      <path d={`M0 0H${w}V7H0Z`} fill="#d08a72" />
      {range(Math.ceil(w / 92)).map((i) => <path key={i} d={`M${i * 92 + 30} 7L${i * 92 + 22} ${kerb}`} stroke="#94524f" strokeWidth="2" />)}
      {range(Math.ceil(w / 34)).map((i) => <path key={i} d={`M${i * 34} ${kerb}H${i * 34 + 34}V${kerb + 14}H${i * 34}Z`} fill={i % 2 ? Y.base : N.line} />)}
      <path d={`M0 ${kerb + 14}H${w}V${h}H0Z`} fill="#332a55" />
      <path d={`M0 ${kerb + 14}H${w}V${kerb + 22}H0Z`} fill="#251d45" />
      {range(Math.ceil(w / 40)).map((i) => <path key={i} d={brush([[i * 40 + wobble(i) * 14, kerb + 46 + wobble(i + 5) * 16, 0.6], [i * 40 + 12, kerb + 47 + wobble(i + 5) * 16, 2], [i * 40 + 26, kerb + 46 + wobble(i + 5) * 16, 0.6]])} fill="#4b3f78" />)}
    </g>
  )
}
