import { Component, type ReactNode } from 'react'
import { Tempo, type TempoMood } from './art/Tempo.tsx'

// A page with one drawing, one sentence and one way out: unknown page, dead link, crash.
export function PageMessage({ mood, title, text, children }: { mood: TempoMood; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty page-message" role={mood === 'stuck' ? 'alert' : undefined}>
      <title>{`${title} · Dobara`}</title>
      <Tempo mood={mood} width={340} />
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </div>
  )
}

// Catches a crash while drawing any screen, so nobody is left with a white page.
export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }
  static getDerivedStateFromError() {
    return { crashed: true }
  }
  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <main className="page-message empty">
        <PageMessage mood="stuck" title="This page broke down" text="The parcels are safe; only this screen stopped. Reload to carry on.">
          <button className="btn primary" onClick={() => location.reload()}>Reload</button>
        </PageMessage>
      </main>
    )
  }
}
