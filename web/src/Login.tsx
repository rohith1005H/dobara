import { useSyncExternalStore, useState } from 'react'
import { api } from './api.ts'
import { navigate } from './router.tsx'
import { Scene } from './art/Scene.tsx'
import { PAINT, type Paint } from './art/brush.ts'
import { Petal } from './art/ornament.tsx'
import { Wordmark } from './art/Wordmark.tsx'

const wideQuery = matchMedia('(min-width: 861px)')
const useWide = () => useSyncExternalStore((cb) => (wideQuery.addEventListener('change', cb), () => wideQuery.removeEventListener('change', cb)), () => wideQuery.matches)

export function Login({ next }: { next: string }) {
  const wide = useWide()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Only follow local paths after login, never another site.
  const target = next.startsWith('/') && !next.startsWith('//') ? next : '/'

  return (
    <main className="login">
      <title>Sign in to Dobara</title>
      <div className="street"><Scene wide={wide} /></div>
      <p className="sr-only">
        The painted street shows what Dobara does: a delivery finds nobody home, Dobara messages the customer in their language, they
        pick a time, and the parcel goes again.
      </p>
      <div className="hoarding">
        <span className="legs" aria-hidden="true"><i /><i /></span>
        <Crown />
        <form
          className="sign-form"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            if (!password) return setError('Type the desk password first.')
            setBusy(true)
            setError(null)
            try {
              await api('/login', { method: 'POST', body: { password } })
              navigate(target, true)
            } catch (err) {
              const status = (err as { status?: number }).status
              setError(status === 401 || status === 403 ? 'That’s not the desk password. Check it and try again.' : (err as Error).message)
              setBusy(false)
            }
          }}
        >
          <p className="pitch">When a delivery fails, Dobara messages the customer in their own language and gets the parcel moving&nbsp;again.</p>
          <label htmlFor="password">Desk password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            autoFocus={wide}
            required
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setError(null)
            }}
            aria-invalid={!!error}
            aria-describedby={error ? 'login-error' : 'login-hint'}
          />
          {error && <p id="login-error" className="inline-error" role="alert">{error}</p>}
          <button className="btn primary wide" aria-busy={busy}>{busy ? 'Opening the desk…' : 'Sign in'}</button>
          <p id="login-hint" className="hint">Judging? The demo password is in the&nbsp;README.</p>
        </form>
      </div>
    </main>
  )
}

// The arched board on top of the hoarding, like the crown over a truck's cab, with petals hanging under it.
function Crown() {
  const paints: Paint[] = ['red', 'marigold', 'teal', 'pink']
  const row = (n: number, y: number, length: number, shift: number) =>
    Array.from({ length: n }, (_, i) => <g key={i + '-' + y} transform={`translate(${16 + (i + shift) * (428 / (n - 1 + shift * 2))} ${y}) rotate(180)`}><Petal length={length} width={34} paint={paints[(i + (shift ? 2 : 0)) % 4]} seed={i + y} comb={5} /></g>)
  return (
    <svg className="crown" viewBox="0 0 460 214">
      <h1 className="sr-only">Dobara</h1>
      {row(16, 152, 46, 0)}
      {row(15, 146, 36, 0.5)}
      <path d="M2 158V66Q230 -58 458 66V158Z" fill={PAINT.red.shade} stroke={PAINT.red.line} strokeWidth="2.5" />
      <path d="M9 151V70Q230 -46 451 70V151Z" fill={PAINT.marigold.base} />
      <path d="M14 146V74Q230 -38 446 74V146Z" fill={PAINT.blue.shade} />
      <path d="M20 140V78Q230 -30 440 78V140Z" fill="none" stroke={PAINT.blue.light} strokeWidth="1.2" />
      <g transform="translate(58 34)"><Wordmark height={108} /></g>
    </svg>
  )
}
