// Dev only: renders the tempo in each mood at 32, 96 and 400 px wide, for review screenshots.
import { createRoot } from 'react-dom/client'
import { Tempo, type TempoMood } from '../src/Tempo.tsx'
import '../src/fonts.ts'
import '../src/styles/base.css'
import '../src/styles/route.css'

const MOODS: TempoMood[] = ['driving', 'stuck', 'delivered', 'asleep']

createRoot(document.getElementById('root')!).render(
  <main style={{ padding: 24, display: 'grid', gap: 16, background: '#fff' }}>
    {MOODS.map((m) => (
      <section key={m} style={{ display: 'flex', alignItems: 'end', gap: 40, borderBottom: '2px solid #1b1510', paddingBottom: 16 }}>
        <h2 style={{ width: 110 }}>{m}</h2>
        <Tempo mood={m} width={32} />
        <Tempo mood={m} width={96} />
        <Tempo mood={m} width={400} />
      </section>
    ))}
  </main>,
)
