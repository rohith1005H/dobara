// The Dobara wordmark: a big D, the other letters climbing over an arch, and a flourish that leaves the
// last A's foot and runs back under the word, because "dobara" means "again".
import { Devanagari, Lettering, type Placed } from './letters.tsx'
import { PAINT, brush, type Point } from './brush.ts'

const LETTERS: Placed[] = [
  { char: 'D', x: 0, y: -14, scale: 1.24 },
  { char: 'O', x: 112, y: 5, scale: 1 },
  { char: 'B', x: 202, y: -2, scale: 1 },
  { char: 'A', x: 283, y: -4, scale: 1 },
  { char: 'R', x: 377, y: -2, scale: 1 },
  { char: 'A', x: 461, y: 4, scale: 1.05 },
]
const FLOURISH: Point[] = [[546, 114, 30], [530, 134, 23], [470, 142, 15], [380, 131, 12], [270, 128, 15], [170, 141, 13], [122, 146, 5]]

export function Wordmark({ height, hindi = false }: { height: number; hindi?: boolean }) {
  const h = hindi ? 268 : 184
  return (
    <svg className="wordmark-art" viewBox={`-12 -26 594 ${h}`} height={height} width={(height * 594) / h} role="img" aria-label="Dobara">
      <Lettering letters={LETTERS} extra={[FLOURISH]} face="marigold" side="red" depth={11}>
        <path d={brush([[556, 124, 4], [530, 141, 8], [470, 147, 5], [380, 135, 4], [270, 132, 5], [176, 145, 3]])} fill={PAINT.marigold.shade} />
        <path d={brush([[470, 139, 2], [380, 128, 3.4], [270, 125, 4], [176, 137, 2]])} fill={PAINT.marigold.light} />
      </Lettering>
      {hindi && <g transform="translate(206 186) scale(0.78)"><Devanagari fill={PAINT.cream.base} side={PAINT.red.line} /></g>}
    </svg>
  )
}
