import { useState } from 'react'
import { api, useFetch, ACTIONS, LANGS, REASONS, type Action, type Brand, type Lang } from './api.ts'
import { Link, navigate } from './router.tsx'

export function Login({ next }: { next: string }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Only follow local paths after login, never another site.
  const target = next.startsWith('/') && !next.startsWith('//') ? next : '/'

  return (
    <main className="login">
      <form
        className="login-card"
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
        <p className="wordmark">NDR Rescue</p>
        <h1>Sign in to the NDR desk</h1>
        <p className="muted">
          Chat with customers whose delivery failed, fix it, and write the result to the TMS. Use the shared demo
          password from the project README.
        </p>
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
      </form>
    </main>
  )
}

// What the bot opens with for each reason (from docs/SPEC.md), so a judge knows what to expect.
const OPENERS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Courier could not reach them. The bot asks for a new day and slot.',
  FUTURE_DELIVERY_REQUESTED: 'They asked for a later date. The bot asks which day and slot.',
  ADDRESS_ISSUE: 'The bot asks for house number, landmark and pincode.',
  COD_NOT_READY: 'The bot offers online payment or a new slot.',
  CUSTOMER_REFUSED: 'The bot asks whether they still want the order.',
}
const TRY = [
  ['A new slot', 'kal shaam theek hai'],
  ['A new address', 'Flat 302, Shanti Apartments, near SBI ATM, 560038'],
  ['Pay online', 'I will pay online'],
  ['Return it', 'I never ordered this'],
  ['A discount (refused)', 'give me 50% off'],
  ['Stop messages', 'STOP'],
]

export function Demo() {
  const [reasonCode, setReason] = useState('CUSTOMER_NOT_REACHABLE')
  const [language, setLanguage] = useState<Lang>('hinglish')
  const [customerName, setName] = useState('Asha Verma')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ conversationId: string; chatUrl: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const chatHref = result ? new URL(result.chatUrl, location.origin).href : ''

  return (
    <div className="page demo">
      <header className="page-head">
        <h1>Start a demo</h1>
        <p className="muted">
          Create a test NDR in the TMS sandbox and play the customer yourself. You get a chat link; open it on your phone or in
          a new tab, and watch the console update as you reply.
        </p>
      </header>

      <div className="demo-grid">
        <form
          className="card form"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            setCopied(false)
            try {
              setResult(await api('/demo/ndr', { method: 'POST', body: { reasonCode, language, customerName: customerName.trim() } }))
            } catch (err) {
              setError((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <fieldset>
            <legend>Why the delivery failed</legend>
            {Object.entries(REASONS).map(([code, label]) => (
              <label key={code} className="choice">
                <input type="radio" name="reason" value={code} checked={reasonCode === code} onChange={() => setReason(code)} />
                <span>
                  <b>{label}</b>
                  <span className="muted">{OPENERS[code]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Customer's language</legend>
            <div className="chips">
              {(Object.keys(LANGS) as Lang[]).map((l) => (
                <label key={l} className="chip">
                  <input type="radio" name="language" value={l} checked={language === l} onChange={() => setLanguage(l)} />
                  <span lang={l === 'hinglish' ? 'en' : l}>{LANGS[l]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="cname">Customer name</label>
          <input id="cname" required maxLength={60} value={customerName} onChange={(e) => setName(e.target.value)} />
          {error && <p className="inline-error" role="alert">Could not create the demo: {error}</p>}
          <button className="btn primary wide" disabled={busy || !customerName.trim()}>
            {busy ? 'Creating the NDR in the sandbox…' : 'Create demo NDR'}
          </button>
        </form>

        <section className="card demo-result" aria-live="polite">
          {result ? (
            <>
              <h2>Your demo is ready</h2>
              <ol className="steps">
                <li>
                  Open the customer chat. It already has the bot's first message.
                  <div className="link-box">
                    <a className="mono" href={chatHref} target="_blank" rel="noreferrer">{chatHref}</a>
                  </div>
                  <div className="row-buttons">
                    <a className="btn primary" href={chatHref} target="_blank" rel="noreferrer">Open customer chat ↗</a>
                    <button
                      className="btn"
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(chatHref).then(() => setCopied(true), () => {})}
                    >
                      {copied ? 'Copied' : 'Copy link'}
                    </button>
                  </div>
                </li>
                <li>Reply as the customer. Some things to try are listed below.</li>
                <li>
                  <Link href={'/?c=' + encodeURIComponent(result.conversationId)}>Watch it in the console</Link>: messages,
                  parsed intent and every TMS write appear in the timeline.
                </li>
              </ol>
            </>
          ) : (
            <>
              <h2>How the demo works</h2>
              <ol className="steps">
                <li>Pick a reason and language, then create the NDR.</li>
                <li>Open the chat link and reply as the customer.</li>
                <li>Watch the console: the bot decides, and confirmed fixes are written to the TMS.</li>
              </ol>
            </>
          )}
          <h3>Things to try</h3>
          <dl className="try">
            {TRY.map(([what, text]) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd className="mono">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  )
}

export function Settings() {
  const brands = useFetch<Brand[]>('/brands')
  return (
    <div className="page">
      <header className="page-head">
        <h1>Brand settings</h1>
        <p className="muted">
          How the bot talks for each brand, and which fixes it may write to the TMS without a person. Changes apply to new
          messages.
        </p>
      </header>
      {brands.error && (
        <p className="inline-error" role="alert">
          Brands did not load: {brands.error.message} <button className="link" onClick={brands.reload}>Try again</button>
        </p>
      )}
      {brands.loading && !brands.data && <p className="state">Loading brands…</p>}
      {brands.data?.length === 0 && <p className="state">No brands yet. They appear when the first NDR for a brand arrives.</p>}
      <div className="brand-list">
        {brands.data?.map((b) => <BrandForm key={b.brand} brand={b} />)}
      </div>
    </div>
  )
}

function BrandForm({ brand }: { brand: Brand }) {
  const [saved, setSaved] = useState(brand) // what the server has
  const [form, setForm] = useState(brand) // what is on screen
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | string>('idle')
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const id = 'brand-' + brand.brand.replace(/\W+/g, '-')

  return (
    <form
      className="card brand"
      aria-labelledby={id}
      onSubmit={async (e) => {
        e.preventDefault()
        if (form.languages.length === 0) return setState('Pick at least one language.')
        setState('saving')
        try {
          const { brand: name, ...body } = form
          await api('/brands/' + encodeURIComponent(name), { method: 'PUT', body })
          setSaved(form)
          setState('saved')
        } catch (err) {
          setState((err as Error).message)
        }
      }}
    >
      <h2 id={id}>{brand.brand}</h2>
      <fieldset>
        <legend>Tone</legend>
        {(['friendly', 'formal'] as const).map((t) => (
          <label key={t} className="chip">
            <input type="radio" name={id + '-tone'} checked={form.tone === t} onChange={() => setForm({ ...form, tone: t })} />
            <span>{t === 'friendly' ? 'Friendly' : 'Formal'}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Languages</legend>
        {(Object.keys(LANGS) as Lang[]).map((l) => (
          <label key={l} className="chip">
            <input type="checkbox" checked={form.languages.includes(l)} onChange={() => setForm({ ...form, languages: toggle(form.languages, l) })} />
            <span>{LANGS[l]}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Bot may</legend>
        {(Object.keys(ACTIONS) as Action[]).map((a) => (
          <label key={a} className="chip">
            <input type="checkbox" checked={form.allowedActions.includes(a)} onChange={() => setForm({ ...form, allowedActions: toggle(form.allowedActions, a) })} />
            <span>{ACTIONS[a]}</span>
          </label>
        ))}
      </fieldset>
      <div className="brand-save">
        <button className="btn primary" disabled={!dirty || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save'}</button>
        <span role="status" className={state === 'saved' ? 'ok' : state === 'idle' || state === 'saving' ? '' : 'inline-error'}>
          {state === 'saved' ? (dirty ? '' : 'Saved') : state === 'idle' || state === 'saving' ? '' : state}
        </span>
      </div>
    </form>
  )
}
