// Start a demo delivery, then play the customer on a phone while the desk watches.
import { useRef, useState } from 'react'
import { api, useFetch, LANGS, REASONS, type ConversationDetail, type Lang } from './api.ts'
import { Link, navigate } from './router.tsx'
import { ConversationView } from './Conversation.tsx'
import { useLive } from './Console.tsx'

// Things a customer might say, in the language of the demo. Tapping one sends it from the phone.
type Line = [what: string, text: string]
const SAY: Record<Lang, Line[]> = {
  en: [['A time', 'tomorrow evening'], ['Pay online', 'can I pay online instead?'], ['A discount', 'give me 50% off'], ['Send it back', 'I don’t want it, send it back']],
  hinglish: [['A time', 'kal shaam'], ['Pay online', 'online pay kar dun?'], ['A discount', '50% discount do'], ['Send it back', 'nahi chahiye, wapas bhej do']],
  hi: [['A time', 'कल शाम'], ['Pay online', 'ऑनलाइन पेमेंट करना है'], ['A discount', '50% डिस्काउंट दो'], ['Send it back', 'नहीं चाहिए, वापस भेज दो']],
  ta: [['A time', 'நாளை மாலை'], ['Pay online', 'ஆன்லைனில் பணம் செலுத்துகிறேன்'], ['A discount', '50% தள்ளுபடி கொடுங்க'], ['Send it back', 'எனக்கு வேண்டாம், திருப்பி அனுப்புங்க']],
  te: [['A time', 'రేపు సాయంత్రం'], ['Pay online', 'ఆన్‌లైన్‌లో చెల్లిస్తాను'], ['A discount', '50% డిస్కౌంట్ ఇవ్వండి'], ['Send it back', 'నాకు వద్దు, తిరిగి పంపండి']],
}

type Started = { conversationId: string; chatUrl: string }

// The running demo is in the address (/demo?c=...), so a reload or the back button returns to it.
export function Demo({ id }: { id: string | null }) {
  const [reasonCode, setReason] = useState('CUSTOMER_NOT_REACHABLE')
  const [language, setLanguage] = useState<Lang>('hinglish')
  const [customerName, setName] = useState('Asha Verma')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [started, setStarted] = useState<Started | null>(null)

  if (id) return <DemoRun key={id} id={id} chatUrl={started?.conversationId === id ? started.chatUrl : undefined} />

  return (
    <form
      className="demo"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        if (!customerName.trim()) return setError('Name needed')
        setBusy(true)
        setError(null)
        try {
          const run = await api<Started>('/demo/ndr', { method: 'POST', body: { reasonCode, language, customerName: customerName.trim() } })
          setStarted(run)
          navigate('/demo?c=' + encodeURIComponent(run.conversationId))
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <title>Demo · Dobara</title>
      <h1>Demo delivery</h1>
      <div className="paper demo-label">

      <fieldset className="field">
        <legend>Why it failed</legend>
        <div className="choices">
          {Object.entries(REASONS).map(([code, label]) => (
            <label key={code} className="choice">
              <input type="radio" name="reason" value={code} checked={reasonCode === code} onChange={() => setReason(code)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>Language</legend>
        <div className="chips">
          {(Object.keys(LANGS) as Lang[]).map((l) => (
            <label key={l} className="chip">
              <input type="radio" name="language" value={l} checked={language === l} onChange={() => setLanguage(l)} />
              <span lang={l === 'hinglish' ? 'en' : l}>{LANGS[l]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="field name-field">
        <label htmlFor="cname">Customer’s name</label>
        <input id="cname" type="text" required maxLength={60} value={customerName} onChange={(e) => setName(e.target.value)} />
      </div>

      <div className="demo-go">
        <button className="btn big" aria-busy={busy}>{busy ? 'Starting…' : 'Start'}</button>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
      </div>
    </form>
  )
}

// The customer's phone and the desk's view of the same chat, side by side. On a phone, one at a time.
function DemoRun({ id, chatUrl }: { id: string; chatUrl?: string }) {
  const live = useLive()
  const [copied, setCopied] = useState(false)
  const [side, setSide] = useState<'phone' | 'desk'>('phone')
  const phone = useRef<HTMLIFrameElement>(null)
  const { data: c } = useFetch<ConversationDetail>('/conversations/' + encodeURIComponent(id), live.version)
  const link = chatUrl ?? c?.chatUrl      // a demo that was just started brings its link along; after a reload it comes with the delivery
  const chatHref = link && new URL(link, location.origin).href
  const over = c?.status === 'opted_out'
  // In the customer's own city: the bot keeps the city of the order, so a pincode from elsewhere would not fit it.
  const lines: Line[] = c ? [...SAY[c.language], ['An address', `Flat 302, Shanti Apartments, near SBI ATM, ${c.address.pincode}`], ['Stop', 'STOP']] : []

  // The chat page inside the phone listens for this and sends the text as if the customer had typed it.
  const say = (text: string) => phone.current?.contentWindow?.postMessage({ say: text }, location.origin)

  return (
    <div className={'demo-run show-' + side}>
      <title>Demo · Dobara</title>
      <header className="run-head">
        <div className="run-actions">
          <a className="btn" href={chatHref} target="_blank" rel="noreferrer">Open chat ↗</a>
          <Link className="btn" href={'/?c=' + encodeURIComponent(id)}>This parcel</Link>
          <button className="btn ghost" type="button" onClick={() => chatHref && navigator.clipboard?.writeText(chatHref).then(() => setCopied(true), () => {})}>
            {copied ? 'Copied' : 'Copy chat link'}
          </button>
          <button className="btn ghost" type="button" onClick={() => navigate('/demo')}>New demo</button>
        </div>
        <div className="segmented side-switch" role="group" aria-label="Show">
          <button type="button" aria-pressed={side === 'phone'} onClick={() => setSide('phone')}>Customer</button>
          <button type="button" aria-pressed={side === 'desk'} onClick={() => setSide('desk')}>Desk</button>
        </div>
      </header>

      <div className="run-grid">
        <div className="phone-col">
          <div className="phone">{chatHref && <iframe ref={phone} src={chatHref} title="Customer’s chat" />}</div>
          <section className="say paper" aria-label="Say as the customer">
            <h2>Say</h2>
            <ul>
              {lines.map(([what, text]) => (
                <li key={what}>
                  <button type="button" disabled={over} onClick={() => say(text)} title={text}>{what}</button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="desk-col">
          <ConversationView id={id} version={live.version} onChanged={live.refresh} />
        </div>
      </div>
    </div>
  )
}
