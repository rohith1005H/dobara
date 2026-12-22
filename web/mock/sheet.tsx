// Dev only: every painted part on one page, large, for review.
import { createRoot } from 'react-dom/client'
import { PaintedNumber } from '../src/art/letters.tsx'
import { Wordmark } from '../src/art/Wordmark.tsx'
import { Border, Corner, Frame, Leaf, Petal, Rosette, Tassel } from '../src/art/ornament.tsx'
import { PAINT, type Paint } from '../src/art/brush.ts'
import '../src/fonts.ts'
import '../src/styles/base.css'

const paints: Paint[] = ['marigold', 'red', 'blue', 'teal', 'green', 'pink']
createRoot(document.getElementById('root')!).render(
  <main style={{ background: '#fff', padding: 20, display: 'grid', gap: 18 }}>
    <div style={{ background: PAINT.blue.shade, padding: 20, display: 'flex', gap: 60, alignItems: 'center' }}><Wordmark height={260} hindi /><Wordmark height={44} /></div>
    <div style={{ background: PAINT.marigold.base, display: 'flex', gap: 30, padding: 10 }}>{['38', '100', '7', '94', '256'].map((v) => <PaintedNumber key={v} value={v} unit="%" label={v} height={110} />)}</div>
    <svg viewBox="0 0 1100 220" width="1100">
      {paints.map((p, i) => <g key={p} transform={`translate(${50 + i * 62} 110)`}><Petal length={90} width={52} paint={p} seed={i + 1} comb={5} /></g>)}
      <g transform="translate(410 110)"><Leaf length={90} width={26} /></g>
      <g transform="translate(560 105)"><Rosette r={88} leaves /></g>
      <g transform="translate(760 105)"><Rosette r={88} outer="pink" inner="teal" eye="red" petals={10} /></g>
      <g transform="translate(900 105)"><Rosette r={40} outer="blue" inner="marigold" eye="red" /></g>
      {[0, 1, 2].map((i) => <g key={i} transform={`translate(${970 + i * 45} 20)`}><Tassel length={110} a={paints[i + 1]} b={paints[i + 2]} /></g>)}
    </svg>
    {(['petals', 'lozenge', 'rope', 'chevron'] as const).map((k) => <Border key={k} kind={k} scale={1.6} />)}
    <div style={{ display: 'flex', gap: 30 }}>
      <Frame className="demo"><div style={{ width: 420, height: 180, padding: 60 }}>Frame body</div></Frame>
      <Corner size={240} />
    </div>
  </main>,
)
