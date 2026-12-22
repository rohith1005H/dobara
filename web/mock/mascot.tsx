// Dev only: the tempo in every mood, large and small.
import { createRoot } from 'react-dom/client'
import { Tempo, type TempoMood } from '../src/art/Tempo.tsx'
import '../src/fonts.ts'
import '../src/styles/base.css'

const MOODS: TempoMood[] = ['driving', 'waiting', 'stuck', 'returning', 'delivered', 'asleep']
createRoot(document.getElementById('root')!).render(
  <main style={{ padding: 20, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20, background: '#fff' }}>
    {MOODS.map((m) => (
      <figure key={m} style={{ margin: 0 }}>
        <Tempo mood={m} width={420} />
        <figcaption style={{ display: 'flex', gap: 20, alignItems: 'end' }}><b>{m}</b><Tempo mood={m} width={28} /><Tempo mood={m} width={44} /><Tempo mood={m} width={72} /><Tempo mood={m} width={110} /></figcaption>
      </figure>
    ))}
  </main>,
)
