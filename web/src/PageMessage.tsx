import { Component, type ReactNode } from 'react'

// A page with one sentence and one way out: unknown page, dead link, crash. `mood` is kept for callers; it only marks a crash as an alert.
export function PageMessage({ mood, title, text, children }: { mood?: string; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty page-message" role={mood === 'stuck' ? 'alert' : undefined}>
      <title>{`${title} · Dobara`}</title>
      <div className="paper page-label">
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        {children}
      </div>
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
        <PageMessage mood="stuck" title="Something broke" text="">
          <button className="btn" onClick={() => location.reload()}>Reload</button>
        </PageMessage>
      </main>
    )
  }
}
