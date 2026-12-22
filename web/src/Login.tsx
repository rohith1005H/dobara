import { useEffect, useState } from 'react'
import { api } from './api.ts'
import { navigate } from './router.tsx'
import { Route, STOP_LABELS, type Stop } from './Route.tsx'
import { Tempo } from './Tempo.tsx'

// A made-up rescue that the tempo drives through under the sign-in board.
const EXAMPLE = [
  { at: '10:41', text: 'The courier could not reach Asha. Cash on delivery, ₹749.' },
  { at: '10:43', text: 'The bot writes in Hinglish: “Aapka order aaj deliver nahi ho paya. Kab theek rahega?”' },
  { at: '10:51', text: 'Asha replies: “kal shaam theek hai”.' },
  { at: '10:51', text: 'The bot restates “tomorrow, evening” and Asha says “haan”.' },
  { at: '10:52', text: 'Re-attempt saved in the TMS. The parcel gets another go tomorrow evening.' },
]

function useExampleStep() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const [step, setStep] = useState(still ? EXAMPLE.length : 1)
  useEffect(() => {
    if (still) return
    // One stop every 2 s; hold the rescued state a little longer, then start again.
    const t = setTimeout(() => setStep((s) => (s >= EXAMPLE.length ? 1 : s + 1)), step >= EXAMPLE.length ? 4500 : 2000)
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
      <div className="band" />
      <div className="scene">
        <Flower className="phool phool-left" />
        <Flower className="phool phool-right" />
        <form
          className="signboard"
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
          <h1 className="login-title">
            <Tempo width={70} /> Dobara
          </h1>
          <p className="login-sub">NDR rescue for Dellivery</p>
          <p className="login-line">When a delivery fails, Dobara chats with the customer in their own language and books another try.</p>
          <label htmlFor="password">Desk password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? 'login-error' : 'login-hint'}
          />
          {error && <p id="login-error" className="inline-error" role="alert">{error}</p>}
          <button className="btn primary wide" disabled={busy || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p id="login-hint" className="muted">The shared demo password is in the project README.</p>
        </form>

        <figure className="example">
          <figcaption aria-live="off">
            <b>Example rescue, {EXAMPLE[step - 1].at}:</b> {EXAMPLE[step - 1].text}
          </figcaption>
          <Route stops={stops} size="lg" formatTime={(t) => t} />
        </figure>
      </div>
      <div className="band" />
    </main>
  )
}

// The flower painted on truck panels: six round petals around a centre. Decoration only.
function Flower({ className }: { className: string }) {
  const petals = ['#d9381e', '#1f4fb5', '#2f9e44', '#d9381e', '#1f4fb5', '#2f9e44']
  return (
    <svg className={className} viewBox="-50 -50 100 100" aria-hidden="true">
      {petals.map((fill, i) => {
        const a = (i * Math.PI) / 3
        return <circle key={i} cx={27 * Math.cos(a)} cy={27 * Math.sin(a)} r="17" fill={fill} stroke="#1b1510" strokeWidth="4" />
      })}
      <circle r="15" fill="#fff" stroke="#1b1510" strokeWidth="4" />
      <circle r="6" fill="#1b1510" />
    </svg>
  )
}
