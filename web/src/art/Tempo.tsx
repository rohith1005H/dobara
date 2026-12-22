// The mascot: a painted three-wheeler goods tempo, seen from the front corner, facing right.
// It has no smile. The headlights are its eyes and their painted visors are its eyelids, so it shows a
// mood the way a real vehicle would: eyelids, where it looks, and how it sits on its springs.
import { useId } from 'react'
import { PAINT, brush, type Paint } from './brush.ts'
import { Leaf, Petal, Rosette, Tassel } from './ornament.tsx'

export type TempoMood = 'driving' | 'waiting' | 'stuck' | 'returning' | 'delivered' | 'asleep'

// lid: how far the visor is down (0 open, 1 shut). tilt: how far the inner ends lift, which looks worried.
// look: where the pupils point. big: pupil size. sit: how the body sits (degrees nose-down, pixels down).
type Mood = { lid: number; tilt: number; look: [number, number]; big: number; sit: [number, number] }
const MOOD: Record<TempoMood, Mood> = {
  driving: { lid: 0.05, tilt: 0, look: [0.24, 0], big: 0.62, sit: [-1.6, 0] },
  waiting: { lid: 0.3, tilt: 0, look: [-0.34, -0.02], big: 0.56, sit: [0, 0] },
  stuck: { lid: 0.13, tilt: 24, look: [-0.1, -0.02], big: 0.7, sit: [4.6, 3] },
  returning: { lid: 0.46, tilt: 15, look: [0.1, 0.42], big: 0.54, sit: [1.4, 3] },
  delivered: { lid: 0, tilt: 0, look: [0.06, -0.14], big: 0.66, sit: [-8, 0] },
  asleep: { lid: 1, tilt: 0, look: [0, 0], big: 0, sit: [0.6, 6] },
}
const { marigold: Y, red: R, blue: B, teal: T, pink: K, cream: C, night: N, green: G } = PAINT

// Below this width the detailed drawing turns to mush, so a separate, plainer drawing is used.
const SMALL = 90

export function Tempo({ mood = 'driving', width = 64, label }: { mood?: TempoMood; width?: number; label?: string }) {
  const small = width < SMALL
  const [w, h] = small ? [66, 51] : [490, 365]
  return (
    <svg
      className={'tempo t-' + mood}
      width={width}
      height={Math.round((width * h) / w)}
      viewBox={small ? '0 -1 66 51' : '-6 -26 490 365'}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {small ? <SmallTempo mood={mood} /> : <BigTempo mood={mood} />}
    </svg>
  )
}

export function BigTempo({ mood }: { mood: TempoMood }) {
  const { sit } = MOOD[mood]
  const flat = mood === 'stuck'
  const hop = mood === 'delivered' // up on its back wheels
  const front = (
    <>
      <path d="M408 238L399 288" stroke={N.light} strokeWidth="9" />
      <Wheel x={398} y={flat ? 294 : 289} rx={27} ry={flat ? 33 : 38} />
    </>
  )
  return (
    <g>
      <ellipse cx={hop ? 130 : 238} cy="328" rx={hop ? 118 : 214} ry="9" fill={N.line} opacity="0.28" />
      {hop && <ellipse cx="400" cy="330" rx="38" ry="5" fill={N.line} opacity="0.16" />}
      {(mood === 'driving' || mood === 'returning') && <Dust />}
      {!hop && front}
      <g transform={`rotate(${sit[0]} 98 280) translate(0 ${sit[1]})`}>
        <g className="t-body">
          {hop && front}
          <Load mood={mood} />
          <CargoBox />
          <Cab mood={mood} />
        </g>
      </g>
      <Wheel x={98} y={282} rx={44} ry={45} near />
      <g transform={`rotate(${sit[0]} 98 280) translate(0 ${sit[1]})`}><g className="t-body"><RearGuard /></g></g>
      {mood === 'delivered' && <Cheer />}
      {mood === 'stuck' && <Steam />}
    </g>
  )
}

function Wheel({ x, y, rx, ry, near = false }: { x: number; y: number; rx: number; ry: number; near?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${rx / 44} ${ry / 44})`}>
      <circle r="44" fill={N.line} />
      <circle r="40" fill="none" stroke={N.light} strokeWidth="1.6" strokeDasharray="6 9" opacity="0.6" />
      <circle r="31" fill={N.shade} />
      <g className="t-wheel">
        <circle r="27" fill={R.line} />
        <circle r="25" fill={R.base} />
        {Array.from({ length: near ? 8 : 6 }, (_, i) => <g key={i} transform={`rotate(${i * (near ? 45 : 60)})`}><Petal length={24} width={near ? 13 : 16} paint={i % 2 ? 'marigold' : 'teal'} seed={i} comb={0} /></g>)}
        <circle r="8" fill={B.line} />
        <circle r="6" fill={C.base} />
        <circle r="2.6" fill={R.base} />
      </g>
    </g>
  )
}

// Parcels tied on top. When the delivery is done the top parcel is gone.
function Load({ mood }: { mood: TempoMood }) {
  return (
    <g strokeWidth="2.4">
      <path d="M44 106V62L100 58 102 106Z" fill="#c98a4b" stroke="#6f3f16" />
      <path d="M44 106V62L62 61V106Z" fill="#a96b30" />
      <path d="M71 60L82 59.4V106H72Z" fill="#f0d3a0" />
      <path d="M86 78L98 77.4V90L86 90.4Z" fill={C.base} stroke="#6f3f16" strokeWidth="1.4" />
      <path d="M100 108C90 70 112 58 132 60 128 48 136 44 143 52 152 44 158 50 152 60 178 60 186 78 178 108Z" fill={K.base} stroke={K.line} />
      <path d="M104 108C100 92 104 82 112 76 110 90 116 100 128 108Z" fill={K.shade} />
      <path d={brush([[136, 66, 1], [126, 78, 5], [122, 94, 1]]) + brush([[150, 65, 1], [162, 76, 6], [168, 92, 1]])} fill={K.light} />
      {[[118, 92], [140, 82], [152, 98], [134, 100], [166, 100]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill={Y.light} />)}
      <path d="M176 108V70L236 66 238 108Z" fill={T.base} stroke={T.line} />
      <path d="M176 108V70L190 69V108Z" fill={T.shade} />
      <path d="M176 84L237 81V88L176 91Z" fill={Y.base} />
      <path d="M210 67.5L218 67 219 108H211Z" fill={Y.base} />
      {mood !== 'delivered' && (
        <g className="t-parcel">
          <path d="M62 62V28L112 24 114 59Z" fill="#dba463" stroke="#6f3f16" />
          <path d="M62 62V28L76 27 77 61Z" fill="#b97a3c" />
          <path d="M84 26.4L93 25.7 95 60.4 86 61Z" fill={R.base} />
          <path d="M62 43L113 39.4V46L62 49.6Z" fill={R.base} />
          <path d="M86 42.4L94 41.8V47L86 47.6Z" fill={R.shade} />
        </g>
      )}
      <path d="M36 104C60 88 90 92 108 74S170 88 200 72 236 84 246 104" fill="none" stroke={C.shade} strokeWidth="3.4" />
      <path d="M36 104C60 88 90 92 108 74S170 88 200 72 236 84 246 104" fill="none" stroke={C.line} strokeWidth="3.4" strokeDasharray="1 7" />
    </g>
  )
}

// The wooden box: two carved rails, painted posts, a flower panel each side of a little landscape.
function CargoBox() {
  return (
    <g strokeWidth="2.6">
      <path d="M18 238H262V262H22Z" fill={N.shade} stroke={N.line} />
      <path d="M14 98L256 96 257 246 17 247Z" fill={R.shade} stroke={R.line} />
      <path d="M20 122L251 121V226L21 227Z" fill={R.line} />
      {/* flower panels */}
      {[[27, 'blue'], [205, 'blue']].map(([x, p]) => (
        <g key={x} transform={`translate(${x} 126)`}>
          <path d="M0 1L40 0 41 97 1 96Z" fill={PAINT[p as Paint].shade} stroke={B.line} />
          <path d="M4 6L36 5V91L5 92Z" fill="none" stroke={Y.base} strokeWidth="1.6" />
          <g transform="translate(20 72)"><Leaf length={34} width={12} bend={-0.3} /></g>
          <g transform="translate(20 74) rotate(28)"><Leaf length={26} width={11} bend={0.2} /></g>
          <g transform="translate(20 74) rotate(-38)"><Leaf length={24} width={10} bend={-0.2} /></g>
          <g transform="translate(19 32)"><Rosette r={16} outer="pink" inner="marigold" eye="red" petals={7} /></g>
          <path d={brush([[9, 86, 1], [20, 78, 4], [31, 86, 1]])} fill={T.base} />
        </g>
      ))}
      <Landscape />
      {/* posts with studs */}
      {[70, 197].map((x) => (
        <g key={x}>
          <path d={`M${x} 121H${x + 7}V227H${x}Z`} fill={Y.base} stroke={Y.line} strokeWidth="1.6" />
          <path d={`M${x + 4.6} 122H${x + 7}V226H${x + 4.6}Z`} fill={Y.shade} />
          {[134, 156, 178, 200, 218].map((y) => <circle key={y} cx={x + 3.2} cy={y} r="1.7" fill={R.shade} />)}
        </g>
      ))}
      {/* top rail: hanging petals; bottom rail: lozenges */}
      <path d="M12 96L257 94 258 122 14 123Z" fill={B.line} stroke={B.line} />
      {Array.from({ length: 16 }, (_, i) => <g key={i} transform={`translate(${22 + i * 15.1} 97.5) rotate(180)`}><Petal length={22} width={17} paint={(['marigold', 'pink', 'teal', 'red'] as Paint[])[i % 4]} seed={i} comb={3} /></g>)}
      <path d="M11 93.4L258 91.4V98.4L11 100.4Z" fill={Y.base} stroke={Y.line} strokeWidth="1.8" />
      <path d="M16 227L257 226 258 247 17 248Z" fill={T.shade} stroke={T.line} />
      {Array.from({ length: 11 }, (_, i) => (
        <g key={i} transform={`translate(${28 + i * 22} 237)`}>
          <path d="M-8 0L0 -6.4 8 0 0 6.4Z" fill={Y.base} />
          <path d="M-8 0L0 6.4 8 0Z" fill={Y.shade} />
          <circle r="2.1" fill={R.base} />
          <circle cx="11" r="1.7" fill={C.base} />
        </g>
      ))}
      {/* tail lamp and a tassel at the back */}
      <path d="M8 206H16V222H8Z" fill={R.base} stroke={R.line} strokeWidth="2" />
      <g transform="translate(10 104)"><Tassel length={58} a="blue" b="pink" /></g>
    </g>
  )
}

// The painted scene on the side: evening sun, hills, a hut, a palm and a river. Every truck has one.
function Landscape() {
  return (
    <g>
      <path d="M81 126L193 125V223L82 224Z" fill="#fbc35a" stroke={R.line} strokeWidth="2.4" />
      <path d="M82 140C110 134 150 146 193 138V160H82Z" fill="#f79a56" />
      <path d="M82 154C120 148 160 160 193 152V180H82Z" fill="#ee7a63" />
      <circle cx="139" cy="158" r="17" fill="#fff0b8" />
      <circle cx="139" cy="158" r="13" fill="#ffd84f" />
      <path d="M82 178L104 152 119 170 133 160 152 182H82Z" fill="#6a4fa3" />
      <path d="M104 152L119 170 112 172 106 164 98 172 92 166Z" fill="#a98fd6" />
      <path d="M130 184L160 156 193 184Z" fill="#4c3b8c" />
      <path d="M160 156L175 170 167 170 160 164 152 170Z" fill="#8f7cc9" />
      <path d="M82 178C110 172 160 184 193 176V223H82Z" fill={G.base} />
      <path d="M82 190C104 184 124 192 146 190 128 200 150 206 132 223H104C120 208 100 200 82 202Z" fill="#7fd0e6" />
      <path d={brush([[92, 196, 0.6], [106, 194, 2], [122, 197, 0.6]]) + brush([[116, 210, 0.6], [126, 208, 1.8], [134, 209, 0.6]])} fill="#fff" />
      <path d="M154 196V212H180V195Z" fill={C.base} stroke={R.line} strokeWidth="1.4" />
      <path d="M148 197L167 182 187 196Z" fill={R.base} stroke={R.line} strokeWidth="1.4" />
      <path d="M163 201H171V212H163Z" fill={B.base} />
      <path d={brush([[98, 222, 4], [95, 200, 3], [99, 182, 2.4]])} fill="#6b3f1c" />
      {[-70, -35, 5, 45, 80].map((a) => <g key={a} transform={`translate(99 182) rotate(${a})`}><Leaf length={17} width={6} bend={a > 0 ? 0.3 : -0.3} /></g>)}
      {[[146, 217], [158, 219], [172, 217], [184, 219], [88, 215]].map(([x, y], i) => <circle key={x} cx={x} cy={y} r="2" fill={i % 2 ? Y.light : K.base} />)}
      <path d="M86 131L188 130V218L87 219Z" fill="none" stroke={C.base} strokeWidth="1.4" />
    </g>
  )
}

function Cab({ mood }: { mood: TempoMood }) {
  const id = useId()
  const m = MOOD[mood]
  return (
    <g strokeWidth="2.6">
      {/* roof crest: a fan of petals over the windscreen */}
      {[-58, -36, -14, 8, 30, 52].map((a, i) => <g key={a} transform={`translate(362 54) rotate(${a}) scale(${1 - Math.abs(a) / 260} 1)`}><Petal length={i % 2 ? 40 : 46} width={24} paint={(['teal', 'red', 'pink', 'teal', 'red', 'pink'] as Paint[])[i]} seed={i + 3} comb={3} /></g>)}
      {/* front face, turned away from us */}
      <path d="M338 64L394 54C412 82 426 112 432 148 442 176 443 208 432 236L372 262 356 160Z" fill={Y.shade} stroke={Y.line} />
      <path d="M368 158L432 148C440 172 441 194 436 212L372 226Z" fill={Y.base} />
      {/* side of the cab */}
      <path d="M260 66L338 62C348 92 360 126 368 158 376 188 378 216 372 240 368 256 362 266 350 268L262 268Z" fill={Y.base} stroke={Y.line} />
      <path d="M262 226C300 222 340 230 375 222 374 246 368 264 350 267L263 267Z" fill={Y.shade} />
      {/* windscreen with its curtain and fringe */}
      <path d="M346 78L389 69C404 94 416 120 422 144L374 152C368 126 358 100 346 78Z" fill="#27406f" stroke={B.line} />
      <path d="M362 78L374 75.6C388 98 396 120 401 147L385 150C382 124 374 100 362 78Z" fill="#5d86bd" />
      <path d="M382 74L387 73C400 96 408 120 412 145L407 146C402 120 394 96 382 74Z" fill="#8fb7e0" />
      {mood === 'asleep' && <path d="M346 78L389 69C404 94 416 120 422 144L374 152C368 126 358 100 346 78ZM366 74C380 100 390 124 398 148M356 76C370 100 380 126 386 150M378 71C392 96 404 120 411 146" fill={K.base} stroke={K.line} strokeWidth="2" />}
      <path d="M340 66L395 55 401 67 347 79Z" fill={R.base} stroke={R.line} />
      {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${346 + i * 11} ${76.6 - i * 2.2}q6.4 9 ${11} ${-2.2}Z`} fill={i % 2 ? C.base : T.base} stroke={R.line} strokeWidth="1.4" />)}
      {[352, 364, 376, 388].map((x, i) => <g key={x} transform={`translate(${x} ${82 - i * 2.3})`}><Tassel length={17 + (i % 2) * 3} a={i % 2 ? 'marigold' : 'pink'} b="red" delay={-i * 0.23} /></g>)}
      <path d="M380 149C388 136 394 122 392 108" fill="none" stroke={N.line} strokeWidth="2.6" />
      {/* side window, curtain tied back */}
      <path d="M274 82L330 79C340 104 349 128 355 152L275 154Z" fill="#27406f" stroke={B.line} />
      <path d="M300 81L314 80 334 153 316 153.4Z" fill="#46699f" />
      <path d="M275 83H304C302 104 292 116 276 122Z" fill={K.base} stroke={K.line} strokeWidth="1.8" />
      <path d="M276 122C284 130 286 142 282 153H275Z" fill={K.shade} stroke={K.line} strokeWidth="1.8" />
      <path d={brush([[296, 84, 2], [290, 102, 3], [279, 116, 1.4]]) + brush([[285, 84, 1.6], [282, 98, 2.6], [277, 108, 1]])} fill={K.light} />
      {/* waist stripes, as on every goods carrier */}
      {([['#fff2d4', 160, 5], [R.base, 165, 7], [T.base, 172, 6], [B.shade, 178, 3]] as [string, number, number][]).map(([fill, y, h]) => (
        <path key={y} d={`M261 ${y}H${368 + (y - 160) * 0.22}L${369.5 + (y - 160) * 0.22} ${y + h}H261Z`} fill={fill} />
      ))}
      {/* door: line, handle, flower */}
      <path d="M270 184C268 208 268 236 270 258H336C346 236 348 208 346 184" fill="none" stroke={Y.line} strokeWidth="2" />
      <path d="M322 196h16" stroke={N.shade} strokeWidth="5" />
      <g transform="translate(302 222)"><Rosette r={27} outer="red" inner="teal" eye="blue" leaves /></g>
      <path d={brush([[350, 250, 1], [357, 226, 6], [352, 198, 1]])} fill={Y.light} />
      <path d="M262 262H354L346 275H262Z" fill={N.shade} stroke={N.line} />
      {/* roof */}
      <path d="M252 66C252 52 262 47 280 46L384 40C394 42 400 48 398 56L340 67 256 71Z" fill={T.base} stroke={T.line} />
      <path d="M254 64L340 60 397 50 398 56 340 67 256 71Z" fill={T.shade} />
      <path d={brush([[268, 53, 1], [310, 49, 3.4], [366, 45, 1]])} fill={T.light} />
      {/* mudguard: the snout over the one front wheel */}
      <path d="M362 244C380 214 432 210 458 250 462 258 460 268 454 270 436 250 402 248 378 268 368 266 362 256 362 244Z" fill={B.shade} stroke={B.line} />
      <path d={brush([[372, 246, 2], [396, 229, 6], [428, 231, 5], [450, 250, 2]])} fill={B.light} />
      <path d={brush([[372, 258, 1], [402, 244, 3.4], [436, 248, 3], [454, 262, 1]])} fill={Y.base} />
      {/* chrome bar between the eyes with a small flower */}
      <path d="M372 208L438 194" stroke={C.shade} strokeWidth="5" />
      <Eye id={id + 'f'} cx={430} cy={184} rx={15} ry={21} m={m} inner={1} />
      <Eye id={id + 'n'} cx={385} cy={192} rx={23} ry={24} m={m} inner={-1} />
      <g transform="translate(411 213)"><Rosette r={11} outer="red" inner="marigold" eye="blue" petals={6} /></g>
      {/* mirror with its long tassel */}
      <path d="M360 146C352 138 350 128 348 120" fill="none" stroke={N.line} strokeWidth="4" />
      <ellipse cx="343" cy="109" rx="12" ry="16" fill={R.base} stroke={R.line} />
      <ellipse cx="342" cy="109" rx="8" ry="12" fill="#cfe6f2" />
      <path d={brush([[338, 115, 1], [341, 107, 3], [346, 101, 1]])} fill="#fff" />
      <g transform="translate(345 125)"><Tassel length={56} a="red" b="marigold" delay={-0.4} /></g>
    </g>
  )
}

function Eye({ id, cx, cy, rx, ry, m, inner }: { id: string; cx: number; cy: number; rx: number; ry: number; m: Mood; inner: 1 | -1 }) {
  const shut = m.lid === 1
  const happy = m === MOOD.delivered
  const lidY = cy - ry + m.lid * 2 * ry
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={rx + 4} ry={ry + 4} fill={C.shade} stroke={Y.line} strokeWidth="2.4" />
      <clipPath id={id}><ellipse cx={cx} cy={cy} rx={rx} ry={ry} /></clipPath>
      <g clipPath={`url(#${id})`}>
        <rect x={cx - rx} y={cy - ry} width={rx * 2} height={ry * 2} fill="#fffaf0" />
        <path d={`M${cx - rx} ${cy + ry * 0.45}Q${cx} ${cy + ry * 0.75} ${cx + rx} ${cy + ry * 0.4}V${cy + ry}H${cx - rx}Z`} fill="#f3dfb4" />
        <g className="t-pupil">
          <ellipse cx={cx + m.look[0] * rx} cy={cy + m.look[1] * ry} rx={rx * m.big} ry={ry * (m.big + 0.04)} fill={N.line} />
          <ellipse cx={cx + m.look[0] * rx - rx * 0.18} cy={cy + m.look[1] * ry - ry * 0.24} rx={rx * 0.22} ry={ry * 0.2} fill="#fff" />
          <ellipse cx={cx + m.look[0] * rx + rx * 0.18} cy={cy + m.look[1] * ry + ry * 0.2} rx={rx * 0.1} ry={ry * 0.1} fill="#fff" />
        </g>
        <g transform={`rotate(${m.tilt * inner} ${cx} ${lidY})`}>
          <rect x={cx - rx * 2} y={lidY - ry * 3} width={rx * 4} height={ry * 3} fill={T.base} />
          <rect x={cx - rx * 2} y={lidY - ry * 3} width={rx * 4} height={ry * 3 - ry * 0.3} fill={T.light} opacity={shut ? 0.35 : 0} />
          <path d={`M${cx - rx * 2} ${lidY}H${cx + rx * 2}`} stroke={T.line} strokeWidth="4.4" />
        </g>
        {/* a smile lifts the lower lid */}
        {happy && <path d={`M${cx - rx * 1.2} ${cy + ry * 1.2}V${cy + ry * 0.75}Q${cx} ${cy + ry * 0.18} ${cx + rx * 1.2} ${cy + ry * 0.75}V${cy + ry * 1.2}Z`} fill={T.base} stroke={T.line} strokeWidth="4" />}
      </g>
      {shut && <path d={`M${cx - rx + 2} ${cy + ry * 0.25}Q${cx} ${cy + ry * 1.02} ${cx + rx - 2} ${cy + ry * 0.2}`} fill="none" stroke={T.line} strokeWidth="3.6" />}
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={N.line} strokeWidth="2.4" />
    </g>
  )
}

function RearGuard() {
  return (
    <g strokeWidth="2.6">
      <path d="M44 262C46 224 74 222 98 222S150 224 154 262L142 264C138 240 120 236 98 236S60 240 56 264Z" fill={B.shade} stroke={B.line} />
      <path d={brush([[55, 246, 1], [74, 230, 4], [104, 227, 3], [130, 232, 1]])} fill={B.light} />
      {/* mud flap */}
      <path d="M20 262L46 261 42 306 24 306Z" fill={N.shade} stroke={N.line} />
      <g transform="translate(33 282)"><Rosette r={10} outer="marigold" inner="red" eye="blue" petals={6} /></g>
    </g>
  )
}

function Dust() {
  return (
    <g className="t-dust" fill="#ecd2a4">
      <path d="M-4 326C-6 316 4 310 11 314 14 304 28 305 29 315 37 314 41 321 37 327Z" />
      <path d={brush([[4, 322, 1], [9, 318, 2.4], [15, 320, 1]]) + brush([[21, 316, 1], [26, 317, 2.2], [27, 322, 1]])} fill="#cfa765" />
    </g>
  )
}
function Steam() {
  return (
    <g className="t-steam" fill={C.base} stroke={C.line} strokeWidth="1.4">
      <path d={brush([[446, 138, 3], [456, 122, 7], [448, 106, 8], [460, 90, 5], [456, 78, 1]])} />
      <path d={brush([[462, 150, 2], [474, 136, 5], [468, 122, 6], [477, 110, 1]])} />
    </g>
  )
}
// Loose petals thrown up around a delivery.
function Cheer() {
  const at: [number, number, number, Paint][] = [[60, 20, -30, 'pink'], [120, 6, 15, 'teal'], [186, 26, -10, 'red'], [246, 6, 40, 'blue'], [300, 20, -45, 'pink'], [438, 40, 30, 'red'], [462, 96, 70, 'teal'], [466, 150, 20, 'pink']]
  return <g className="t-cheer">{at.map(([x, y, a, p], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}><Petal length={19} width={12} paint={p} seed={i} comb={0} /></g>)}</g>
}

// The same tempo for small sizes: a box with one stripe, a cab, a roof, two big eyes and two wheels.
function SmallTempo({ mood }: { mood: TempoMood }) {
  const m = MOOD[mood]
  const shut = mood === 'asleep'
  const eye = (x: number, y: number, rx: number, ry: number, inner: 1 | -1) => (
    <g key={x}>
      <ellipse cx={x} cy={y} rx={rx + 1.1} ry={ry + 1.1} fill={B.line} />
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={shut ? T.base : '#fffaf0'} />
      {shut ? (
        <path d={`M${x - rx} ${y + 1.5}Q${x} ${y + 5} ${x + rx} ${y + 1.5}`} fill="none" stroke={T.line} strokeWidth="1.6" />
      ) : (
        <ellipse cx={x + m.look[0] * rx * 0.8} cy={y + m.look[1] * ry * 0.8} rx={rx * 0.6} ry={ry * 0.6} fill={N.line} />
      )}
      {!shut && m.lid > 0.2 && (
        <path d={`M${x - rx - 0.4} ${y - ry * 0.2 + inner * m.tilt * -0.12}L${x + rx + 0.4} ${y - ry * 0.2 + inner * m.tilt * 0.12}V${y - ry * 0.7}Q${x} ${y - ry * 1.5} ${x - rx - 0.4} ${y - ry * 0.7}Z`} fill={T.base} />
      )}
    </g>
  )
  return (
    <g transform={`rotate(${m.sit[0]} 14 42)`}>
      <g className="t-body">
        <path d="M7 14C7 6 15 3 19 7 24 2 33 5 32 14Z" fill={K.base} />
        <path d="M1.5 13L37 12.4V37H2Z" fill={R.base} />
        <path d="M1.6 21L37 20.4V28.6L1.8 29Z" fill={Y.base} />
        <path d="M37 10L53 8C59 14 62 22 62 30 62 35 60 38 57 38.6L37 39Z" fill={Y.base} />
        <path d="M35 11C35 6.6 37 5.4 40 5L52.6 3.8C55 4 56 6 55.4 8.4L35.4 11.6Z" fill={T.base} />
        <path d="M40.4 13L53.4 11.4 55.4 16H40.6Z" fill={B.shade} />
        {eye(47.6, 25.6, 6.6, 7.4, -1)}
        {eye(58.6, 24.6, 4.2, 6.6, 1)}
      </g>
      {[[14, 41, 7.6], [53.5, 41.6, 7]].map(([x, y, r]) => (
        <g key={x} transform={`translate(${x} ${y})`}><circle r={r} fill={N.line} /><circle r={r * 0.46} fill={R.base} /></g>
      ))}
    </g>
  )
}
