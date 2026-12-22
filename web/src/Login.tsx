import { useEffect, useState } from 'react'
import { api } from './api.ts'
import { Icon } from './icons.tsx'
import { navigate } from './router.tsx'
import { Route, STOP_LABELS, type Stop } from './Route.tsx'

// A made-up rescue that plays through the route beside the login form.
const EXAMPLE = [
  { at: '10:41', text: 'The courier could not reach Asha. Cash on delivery, ₹749.' },
  { at: '10:43', text: 'The bot writes in Hinglish: “Aapka order aaj deliver nahi ho paya. Kab theek rahega?”' },
  { at: '10:51', text: 'Asha replies: “kal shaam theek hai”.' },
  { at: '10:51', text: 'The bot restates “tomorrow, evening” and Asha says “haan”.' },
  { at: '10:52', text: 'Re-attempt saved in the TMS. The courier sees it on the next run.' },
]

function useExampleStep() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const [step, setStep] = useState(still ? EXAMPLE.length : 1)
  useEffect(() => {
    if (still) return
    // One stop every 1.6 s; hold the rescued state a little longer, then start again.
    const t = setTimeout(() => setStep((s) => (s >= EXAMPLE.length ? 1 : s + 1)), step >= EXAMPLE.length ? 4000 : 1600)
    return () => clearTimeout(t)
  }, [step, still])
  return step
}

export function Login({ next }: { next: string }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const step = useExampleStep()
  // Only follow local paths after login, never another site.
  const target = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  const stops: Stop[] = STOP_LABELS.map((label, i) => ({
    label,
    at: EXAMPLE[i].at,
    state: i < step ? 'done' : i === step ? 'waiting' : 'todo',
  }))

  return (
    <main className="login">
      <section className="login-story">
        <p className="wordmark">NDR Rescue</p>
        <h1>Save failed deliveries by chat, before they go back.</h1>
        <p className="lede">
          When a courier cannot deliver, the customer gets a chat in their own language. What they confirm is saved in the
          TMS for the next delivery run.
        </p>
        <figure className="example">
          <figcaption className="eyebrow">Example rescue</figcaption>
          <Route stops={stops} size="lg" formatTime={(t) => t} />
          <ol className="example-log" aria-live="off">
            {EXAMPLE.slice(0, step).map((e, i) => (
              <li key={i} className={i === step - 1 ? 'current' : ''}>
                <time>{e.at}</time> {e.text}
              </li>
            ))}
          </ol>
        </figure>
      </section>

      <form
        className="login-form"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await api('/login', { method: 'POST', body: { password } })
            navigate(target, true)
          } catch (err) {
            const status = (err as { status?: number }).status
            setError(status === 401 || status === 403 ? 'That password is not right. Check it and try again.' : (err as Error).message)
            setBusy(false)
          }
        }}
      >
        <h2>Sign in to the NDR desk</h2>
        <p className="muted">Use the shared demo password from the project README.</p>
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'login-error' : undefined}
        />
        {error && <p id="login-error" className="inline-error" role="alert">{error}</p>}
        <button className="btn primary wide" disabled={busy || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <ul className="login-points">
          <li><Icon name="truck" /> See every failed delivery and its chat as it happens.</li>
          <li><Icon name="user" /> Take over any conversation and reply yourself.</li>
          <li><Icon name="phone" /> Start a demo and play the customer on your phone.</li>
        </ul>
      </form>
    </main>
  )
}
