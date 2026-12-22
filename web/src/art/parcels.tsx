// Five parcels on the depot shelf, one for each way a delivery fails. The parcel itself tells the reason.
import type { ReactNode } from 'react'
import { PAINT, brush, type Paint } from './brush.ts'
import { Petal } from './ornament.tsx'

const { marigold: Y, red: R, blue: B, teal: T, cream: C, pink: K, night: N } = PAINT
const EDGE = '#6f3f16'

// A cardboard box seen a little from above, with a strip of tape and its label. `w` and `h` are the front face.
function Box({ w, h, tape, children }: { w: number; h: number; tape: Paint; children: ReactNode }) {
  const [l, t] = [-w / 2, -h]
  const p = PAINT[tape]
  return (
    <g strokeLinejoin="round" strokeWidth="2.2">
      <path d={`M${l} ${t}L${l + 17} ${t - 23}H${l + w + 16}L${l + w} ${t}Z`} fill="#eac18a" stroke={EDGE} />
      <path d={`M${l + w} ${t}L${l + w + 16} ${t - 23}V-18L${l + w} 0Z`} fill="#a96b30" stroke={EDGE} />
      <path d={`M${l} ${t}H${l + w}V0L${l} -1Z`} fill="#d39a58" stroke={EDGE} />
      <path d={`M${l + 2} -26H${l + w - 1}V-1H${l + 2}Z`} fill="#c0843f" />
      <path d={`M${l + w * 0.42} ${t}L${l + w * 0.42 + 17} ${t - 23}h${w * 0.17}L${l + w * 0.59} ${t}V${t + 27}l-4 -5 -4 5 -4 -5 -4 5Z`} fill={p.base} />
      <path d={`M${l + w * 0.42} ${t}H${l + w * 0.59}V${t + 27}l-4 -5 -4 5 -4 -5 -4 5Z`} fill={p.shade} />
      {[0, 1, 2].map((i) => <path key={i} d={brush([[l + 10 + i * w * 0.3, t + 14 + i * 13, 0.5], [l + 22 + i * w * 0.3, t + 13 + i * 13, 1.8], [l + 34 + i * w * 0.27, t + 14 + i * 13, 0.5]])} fill="#e6b777" />)}
      {children}
    </g>
  )
}
// The paper label with the customer's name in the painter's own hand.
function Label({ x, y, name, w = 84 }: { x: number; y: number; name?: string; w?: number }) {
  const short = name && name.length > 11 ? name.slice(0, 10) + '…' : name
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M0 0L${w} -1 ${w + 1} 41 1 42Z`} fill="#fffaf0" stroke={C.line} strokeWidth="1.4" />
      {short ? <text x={w / 2} y="18" textAnchor="middle" fontSize="14" className="sign-text" fill={B.shade}>{short}</text> : <path d={`M8 13H${w - 16}`} stroke={B.shade} strokeWidth="3.4" />}
      <path d={`M8 25H${w - 10}M8 33H${w - 30}`} stroke="#b9aecb" strokeWidth="2.4" />
    </g>
  )
}

export const PARCELS: Record<string, (p: { name?: string }) => ReactNode> = {
  // A tall box with a "we rang" door slip and a ringing phone on it.
  CUSTOMER_NOT_REACHABLE: ({ name }) => (
    <Box w={116} h={150} tape="teal">
      <Label x={-48} y={-58} name={name} />
      <g transform="translate(20 -104) rotate(9)">
        <path d="M-20 -22H20V24H-20Z" fill={Y.light} stroke={Y.line} strokeWidth="1.6" />
        <path d="M-8 -14C-12 -4 0 14 11 12L13 5 6 1 2 4C-1 2 -4 -3 -3 -6L1 -8 0 -15Z" fill={R.base} stroke={R.line} strokeWidth="1.6" />
        <path d="M6 -15C10 -13 13 -9 13 -4M5 -9C7 -8 8 -6 8 -4" fill="none" stroke={R.line} strokeWidth="2" strokeLinecap="round" />
      </g>
    </Box>
  ),
  // A padded packet whose address has run in the rain.
  ADDRESS_ISSUE: ({ name }) => (
    <g strokeLinejoin="round" strokeWidth="2.2">
      <path d="M-74 -104C-40 -110 40 -108 76 -103 80 -70 79 -30 75 -1 40 3 -40 3 -76 -1 -80 -30 -79 -70 -74 -104Z" fill={B.base} stroke={B.line} />
      <path d="M-74 -104C-40 -110 40 -108 76 -103 78 -90 78 -82 78 -76 40 -71 -40 -71 -77 -76Z" fill={B.shade} stroke={B.line} />
      <path d={brush([[-60, -90, 1], [-20, -94, 4], [40, -92, 1]])} fill={B.light} />
      <Label x={-56} y={-62} name={name} w={112} />
      <path d="M-2 -40C6 -46 18 -42 26 -45 36 -48 40 -36 48 -36 56 -34 52 -26 44 -26 34 -24 30 -28 20 -26 8 -24 -10 -30 -2 -40Z" fill="#7f8fd0" />
      <path d="M12 -27C12 -16 15 -10 12 -4 8 -10 8 -18 8 -27ZM36 -27C37 -20 39 -17 36 -12 32 -17 33 -22 32 -27Z" fill="#7f8fd0" />
      <path d="M50 -96a13 13 0 0 1 13 13c0 9 -13 20 -13 20S37 -74 37 -83a13 13 0 0 1 13 -13Z" fill={R.base} stroke={R.line} />
      <text x="50" y="-77" textAnchor="middle" fontSize="17" className="sign-text" fill="#fffaf0">?</text>
    </g>
  ),
  // A box with a tear-off calendar page stuck on.
  FUTURE_DELIVERY_REQUESTED: ({ name }) => (
    <Box w={136} h={118} tape="pink">
      <Label x={-60} y={-54} name={name} w={78} />
      <g transform="translate(38 -72) rotate(-7)">
        <path d="M-23 -28H23V30H-23Z" fill="#fffaf0" stroke={R.line} strokeWidth="1.8" />
        <path d="M-23 -28H23V-14H-23Z" fill={R.base} stroke={R.line} strokeWidth="1.8" />
        <path d="M-12 -33V-23M12 -33V-23" stroke={N.shade} strokeWidth="3" strokeLinecap="round" />
        <text x="0" y="18" textAnchor="middle" fontSize="30" className="sign-text" fill={B.shade}>25</text>
      </g>
    </Box>
  ),
  // A gift-wrapped box with a cash tag hanging off the bow.
  COD_NOT_READY: ({ name }) => (
    <g>
      <Box w={126} h={128} tape="red"><Label x={-54} y={-52} name={name} /></Box>
      {[-62, -28, 28, 62].map((a, i) => <g key={a} transform={`translate(6 -138) rotate(${a})`}><Petal length={30} width={20} paint="red" seed={i} comb={2} /></g>)}
      <circle cx="6" cy="-139" r="7" fill={Y.base} stroke={Y.line} strokeWidth="1.6" />
      <path d="M10 -136C26 -128 34 -120 38 -108" fill="none" stroke={C.shade} strokeWidth="2.4" />
      <g transform="translate(40 -84) rotate(10)">
        <path d="M-24 -14L-14 -26H14L24 -14V24H-24Z" fill={Y.base} stroke={Y.line} strokeWidth="2" />
        <circle cy="-17" r="3.4" fill="#d39a58" stroke={Y.line} strokeWidth="1.6" />
        <text y="17" textAnchor="middle" fontSize="31" className="sign-text" fill={R.shade}>₹</text>
      </g>
    </g>
  ),
  // A squashed box with a hand held up on it.
  CUSTOMER_REFUSED: ({ name }) => (
    <Box w={128} h={104} tape="blue">
      <Label x={-58} y={-51} name={name} w={76} />
      <g transform="translate(36 -52) rotate(8)">
        <circle r="26" fill={R.base} stroke={R.line} strokeWidth="2.2" />
        <circle r="21.5" fill="none" stroke={K.light} strokeWidth="1.4" />
        <path d="M-9 14C-13 6 -15 0 -13 -2 -11 -4 -8 -1 -7 1L-7.4 -11C-7.4 -14 -3.6 -14 -3.4 -11L-3 -3 -2.6 -14C-2.4 -17 1.6 -17 1.6 -14L1.8 -3 3 -12.4C3.4 -15 7 -14.6 6.8 -11.6L6.4 -1 8.4 -8C9.2 -10.4 12.4 -9.6 12 -7L9.6 8C8.6 13 6 16 1 16 -3.6 16 -7 16.6 -9 14Z" fill="#fffaf0" />
      </g>
    </Box>
  ),
}

// The painted plank the parcels stand on.
export function Shelf() {
  return (
    <svg className="shelf" viewBox="0 0 1000 34" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 0H1000V11H0Z" fill="#b9753a" />
      <path d="M0 11H1000V30Q500 34 0 30Z" fill="#8a5227" />
      <path d="M0 14H1000V17H0Z" fill={T.base} />
      <path d="M0 21H1000V24H0Z" fill={Y.base} />
    </svg>
  )
}
