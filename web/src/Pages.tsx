import { useState } from 'react'
import { api, useFetch, ACTIONS, LANGS, REASONS, type Action, type Brand, type Lang } from './api.ts'
import { Link } from './router.tsx'
import { Icon, type IconName } from './icons.tsx'
import { ConversationView } from './Conversation.tsx'
import { useLive } from './Console.tsx'

// What the bot opens with for each reason (from docs/SPEC.md), so a judge knows what to expect.
const REASON_CARDS: Record<string, { icon: IconName; text: string }> = {
  CUSTOMER_NOT_REACHABLE: { icon: 'phone', text: 'The courier could not reach them. The bot asks for a new day and slot.' },
  ADDRESS_ISSUE: { icon: 'pin', text: 'The address was wrong. The bot asks for house number, landmark and pincode.' },
  FUTURE_DELIVERY_REQUESTED: { icon: 'clock', text: 'They asked for a later date. The bot asks which day and slot.' },
  COD_NOT_READY: { icon: 'box', text: 'Cash was not ready. The bot offers online payment or a new slot.' },
  CUSTOMER_REFUSED: { icon: 'x', text: 'They refused the parcel. The bot asks whether they still want it.' },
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

  if (result) return <DemoRun result={result} onAgain={() => setResult(null)} />

  return (
    <div className="page demo">
      <header className="page-hero">
        <p className="caption">Try it yourself</p>
        <h1>Play the customer in a failed delivery</h1>
        <p>
          This creates a real test NDR in the TMS sandbox and opens its chat. You reply as the customer and watch the bot fix
          it, write to the TMS, and update the console.
        </p>
      </header>

      <form
        className="demo-form"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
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
          <legend><span className="step-no">1</span> Why did the delivery fail?</legend>
          <div className="reason-cards">
            {Object.entries(REASONS).map(([code, label]) => (
              <label key={code} className="reason-card">
                <input type="radio" name="reason" value={code} checked={reasonCode === code} onChange={() => setReason(code)} />
                <Icon name={REASON_CARDS[code].icon} size={20} />
                <b>{label}</b>
                <span>{REASON_CARDS[code].text}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="demo-row">
          <fieldset>
            <legend><span className="step-no">2</span> Customer's language</legend>
            <div className="chips">
              {(Object.keys(LANGS) as Lang[]).map((l) => (
                <label key={l} className="chip">
                  <input type="radio" name="language" value={l} checked={language === l} onChange={() => setLanguage(l)} />
                  <span lang={l === 'hinglish' ? 'en' : l}>{LANGS[l]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="cname"><span className="step-no">3</span> Customer's name</label>
            <input id="cname" required maxLength={60} value={customerName} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        {error && <p className="inline-error" role="alert">Could not create the demo: {error}</p>}
        <button className="btn primary big" disabled={busy || !customerName.trim()}>
          {busy ? 'Creating the NDR in the sandbox…' : 'Create the failed delivery and open the chat'}
        </button>
      </form>
    </div>
  )
}

// After creating: the customer's chat and the desk's view of it, side by side.
function DemoRun({ result, onAgain }: { result: { conversationId: string; chatUrl: string }; onAgain: () => void }) {
  const live = useLive()
  const [copied, setCopied] = useState(false)
  const chatHref = new URL(result.chatUrl, location.origin).href

  return (
    <div className="page demo-run">
      <header className="run-head">
        <div>
          <p className="caption">Your demo is running</p>
          <h1>Reply as the customer on the left. The desk view on the right updates live.</h1>
        </div>
        <div className="run-actions">
          <a className="btn primary" href={chatHref} target="_blank" rel="noreferrer"><Icon name="external" /> Open the chat in a new tab</a>
          <button className="btn" type="button" onClick={() => navigator.clipboard?.writeText(chatHref).then(() => setCopied(true), () => {})}>
            <Icon name="copy" /> {copied ? 'Link copied' : 'Copy the chat link'}
          </button>
          <Link className="btn" href={'/?c=' + encodeURIComponent(result.conversationId)}>Open in the console</Link>
          <button className="btn ghost" type="button" onClick={onAgain}>Start another</button>
        </div>
      </header>

      <div className="run-grid">
        <div className="phone-col">
          <div className="phone-frame">
            <iframe src={chatHref} title="Customer chat" />
          </div>
          <dl className="try">
            <dt className="caption">Things to try</dt>
            {TRY.map(([what, text]) => (
              <dd key={what}><span>{what}</span> <span className="mono">{text}</span></dd>
            ))}
          </dl>
        </div>
        <div className="desk-col">
          <ConversationView id={result.conversationId} version={live.version} onChanged={live.refresh} />
        </div>
      </div>
    </div>
  )
}

export function Settings() {
  const brands = useFetch<Brand[]>('/brands')
  return (
    <div className="page settings">
      <header className="page-head">
        <h1>Brand settings</h1>
        <p className="muted">
          How the bot talks for each brand, and which fixes it may save in the TMS without a person. Changes apply to new
          messages.
        </p>
      </header>
      {brands.error && (
        <p className="inline-error banner" role="alert">
          Brands did not load: {brands.error.message} <button className="link" onClick={brands.reload}>Try again</button>
        </p>
      )}
      {brands.loading && !brands.data && (
        <div className="brand-list" aria-busy="true">
          {[0, 1, 2].map((i) => <span key={i} className="skeleton" style={{ height: 120 }} />)}
        </div>
      )}
      {brands.data?.length === 0 && (
        <div className="empty">
          <h2>No brands yet</h2>
          <p>A brand appears here when its first NDR arrives.</p>
        </div>
      )}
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
  const message = state === 'saved' ? (dirty ? '' : 'Saved') : state === 'idle' || state === 'saving' ? '' : state

  return (
    <form
      className="brand"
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
        <legend className="caption">Tone</legend>
        <div className="segmented">
          {(['friendly', 'formal'] as const).map((t) => (
            <label key={t}>
              <input type="radio" name={id + '-tone'} checked={form.tone === t} onChange={() => setForm({ ...form, tone: t })} />
              <span>{t === 'friendly' ? 'Friendly' : 'Formal'}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="caption">Languages</legend>
        <div className="chips">
          {(Object.keys(LANGS) as Lang[]).map((l) => (
            <label key={l} className="chip">
              <input type="checkbox" checked={form.languages.includes(l)} onChange={() => setForm({ ...form, languages: toggle(form.languages, l) })} />
              <span>{LANGS[l]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="wide">
        <legend className="caption">The bot may</legend>
        <div className="chips">
          {(Object.keys(ACTIONS) as Action[]).map((a) => (
            <label key={a} className="chip">
              <input type="checkbox" checked={form.allowedActions.includes(a)} onChange={() => setForm({ ...form, allowedActions: toggle(form.allowedActions, a) })} />
              <span>{ACTIONS[a]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="brand-save">
        <button className="btn primary" disabled={!dirty || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save changes'}</button>
        <span role="status" className={state === 'saved' ? 'ok' : 'inline-error'}>
          {message && state === 'saved' && <Icon name="check" size={14} />} {message}
        </span>
      </div>
    </form>
  )
}
