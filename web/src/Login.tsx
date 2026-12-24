import { useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { navigate } from './router.tsx'
import { skip, standing, useSwarm } from './swarm/host.ts'
import { Film } from './swarm/Film.tsx'
import { PHONE } from './swarm/chip.ts'

// What Dobara does, in the language the word behind the form is in.
const LINES = [
  { lang: 'en', text: 'When a delivery fails, Dobara talks to the customer and sends it again.' },
  { lang: 'hi', text: 'डिलीवरी न हो पाए, तो Dobara ग्राहक से बात करके पार्सल फिर भेजता है।' },
  { lang: 'ta', text: 'டெலிவரி நடக்கவில்லை என்றால், Dobara வாடிக்கையாளரிடம் பேசி பார்சலை மீண்டும் அனுப்பும்.' },
  { lang: 'te', text: 'డెలివరీ కాకపోతే, Dobara కస్టమర్‌తో మాట్లాడి పార్సిల్‌ను ఇంకోసారి పంపుతుంది.' },
]

export function Login({ next }: { next: string }) {
  const { mode, playing, word } = useSwarm()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Only follow local paths after login, never another site.
  const target = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  // This form can be there before React is (see door in vite.config.ts): what was typed stays in the field, and what was sent goes out now.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { if (form.current?.dataset.sent) form.current.requestSubmit() }, [])

  return (
    <main className={'login ' + mode + (standing ? ' standing' : '')} onKeyDown={(e) => e.key === 'Escape' && skip()}>
      <title>Dobara</title>
      <h1>Dobara</h1>
      {mode === 'flat' ? <Film /> : <div className="reach" />}
      <form
        ref={form}
        className="paper door"
        method="post" // never in the address, should the browser ever send it by itself
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const password = String(new FormData(e.currentTarget).get('password')).trim()      // a copied one often brings a space along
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
        <p className="pitch" lang={LINES[word].lang}>{LINES[word].text}</p>
        <input name="username" autoComplete="username" value="desk" readOnly hidden />
        <label htmlFor="password">Password</label>
        <div className="door-row">
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus={!matchMedia(PHONE).matches}
            required
            onChange={() => setError(null)}
            aria-invalid={!!error}
            aria-describedby={error ? 'login-error' : undefined}
          />
          <button aria-busy={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
        </div>
        <p id="login-error" className="inline-error" role="alert">{error}</p>
      </form>
      {playing && <button className="skip-show" onClick={skip}>Skip</button>}
    </main>
  )
}
