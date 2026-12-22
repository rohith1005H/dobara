// The road in the console: a painted strip of country that ends at the customer's home. It stretches with the
// pane, so the hills are one stretched drawing and the trees, stall and house are placed on top at their true shape.
import type { StopState } from '../Route.tsx'
import { PAINT, brush, wobble } from './brush.ts'
import { ChaiStall, Home, Palm, Tree } from './street.tsx'

const { marigold: Y, red: R, blue: B, green: G, cream: C, night: N } = PAINT

export function Roadside({ home }: { home: boolean }) {
  return (
    <>
      <svg className="terrain" viewBox="0 0 1000 150" preserveAspectRatio="none">
        <path d="M0 0H1000V150H0Z" fill="#d8efe6" />
        <path d="M0 30Q250 18 500 34T1000 24V150H0Z" fill="#fdeec0" />
        <path d="M0 62C60 40 110 34 170 56 230 28 300 26 370 58 430 40 500 36 560 62 640 34 700 30 780 58 850 38 930 40 1000 56V150H0Z" fill="#9fd3c0" />
        <path d="M170 56C230 28 300 26 370 58 330 50 290 48 262 62 230 50 200 50 170 56ZM560 62C640 34 700 30 780 58 730 48 690 50 660 64 620 54 590 56 560 62Z" fill="#c4e6d2" />
        <path d="M0 82C120 62 220 74 330 84S560 66 680 82 880 70 1000 82V150H0Z" fill="#8cc06a" />
        <path d="M0 90C140 78 260 92 400 90S700 84 1000 94V150H0Z" fill="#6cab56" />
        {[60, 190, 330, 470, 640, 760, 880].map((x, i) => <path key={x} d={brush([[x, 92 + wobble(i) * 3, 0.5], [x + 24, 91 + wobble(i) * 3, 2.4], [x + 52, 93 + wobble(i) * 3, 0.5]])} fill="#a5d477" />)}
        <path d="M0 103Q250 97 500 102T1000 101V150H0Z" fill="#c9885c" />
        <path d="M0 107Q250 101 500 106T1000 105V150H0Z" fill="#433a68" />
        <path d="M0 143Q250 139 500 142T1000 141V150H0Z" fill="#332a55" />
      </svg>
      <span className="lane" />
      <svg className="prop palm" viewBox="-60 -190 120 192"><Palm s={0.52} /></svg>
      <svg className="prop stall" viewBox="-14 -220 212 236"><ChaiStall /></svg>
      <svg className="prop tree" viewBox="-110 -290 220 296"><Tree /></svg>
      <svg className={'prop casa home' + (home ? ' lit open' : '')} viewBox="-44 -452 352 456"><Home /></svg>
    </>
  )
}

// A highway milestone: yellow top, white body, a number. The top takes the colour of what happened there.
const TOPS: Record<StopState, [string, string]> = {
  done: [G.base, G.shade], waiting: [Y.base, Y.shade], stalled: [R.base, R.shade], failed: [R.base, R.shade], desk: [B.base, B.shade], ended: ['#8f89a6', '#6f688a'], todo: [C.shade, '#d9bd86'],
}
export function Milestone({ n, state }: { n: number; state: StopState }) {
  const [top, shade] = TOPS[state]
  const off = state === 'todo'
  return (
    <svg viewBox="0 0 40 50" width="36" height="45">
      <path d="M3 49C2 34 2 22 4 15 7 4 14 1.6 20.4 1.8 28 2 34 6 36 16 37.6 25 37 38 37 49Z" fill={off ? '#f3ead7' : '#fffaf0'} stroke={off ? '#a99a7d' : N.shade} strokeWidth="1.8" />
      <path d="M3.4 23C4 9 11 2.6 20.4 2.8 30 3 36 10 36.6 23Z" fill={top} />
      <path d="M27 4.6C33 8 36 14 36.6 23H30C30.4 16 29.6 9.6 27 4.6Z" fill={shade} />
      <path d={brush([[9, 17, 0.8], [12, 9, 2.4], [18, 5.6, 0.8]])} fill="#fff" opacity="0.7" />
      <text x="20" y="42" textAnchor="middle" fontSize="19" className="sign-text" fill={off ? '#75684f' : N.shade}>{n}</text>
    </svg>
  )
}
