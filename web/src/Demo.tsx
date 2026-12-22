// Start a demo: pick a parcel off the depot shelf, then play the customer on a phone while the desk watches.
import { useRef, useState } from 'react'
import { api, useFetch, LANGS, REASONS, type ConversationDetail, type Lang } from './api.ts'
import { Link } from './router.tsx'
import { Icon } from './icons.tsx'
import { ConversationView } from './Conversation.tsx'
import { useLive } from './Console.tsx'
import { PARCELS, Shelf } from './art/parcels.tsx'

// What Dobara does first for each reason (from docs/SPEC.md), so a judge knows what to expect.
const STORY: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'The courier rang and nobody answered. Dobara asks for a day and time that suits.',
  ADDRESS_ISSUE: 'The courier couldn’t find the house. Dobara asks for the house number, a landmark and the pincode.',
  FUTURE_DELIVERY_REQUESTED: 'They asked for it later. Dobara finds out which day and time.',
  COD_NOT_READY: 'There was no cash at home. Dobara offers online payment or another day.',
  CUSTOMER_REFUSED: 'They sent it back at the door. Dobara asks, once, whether they still want it.',
}
// Things a customer might say, in the language of the demo. Tapping one sends it from the phone.
type Line = [what: string, text: string]
const SAY: Record<Lang, Line[]> = {
  en: [['Pick a time', 'tomorrow evening works'], ['Pay online', 'can I pay online instead?'], ['Push your luck', 'give me 50% off']],
  hinglish: [['Pick a time', 'kal shaam theek hai'], ['Pay online', 'online pay kar dun?'], ['Push your luck', '50% discount do']],
  hi: [['Pick a time', 'कल शाम ठीक है'], ['Pay online', 'ऑनलाइन पेमेंट करना है'], ['Push your luck', '50% डिस्काउंट दो']],
  ta: [['Pick a time', 'நாளை மாலை சரி'], ['Pay online', 'ஆன்லைனில் பணம் செலுத்துகிறேன்'], ['Push your luck', '50% தள்ளுபடி கொடுங்க']],
  te: [['Pick a time', 'రేపు సాయంత్రం సరే'], ['Pay online', 'ఆన్‌లైన్‌లో చెల్లిస్తాను'], ['Push your luck', '50% డిస్కౌంట్ ఇవ్వండి']],
}
const SAY_ALWAYS: Line[] = [['Fix the address', 'Flat 302, Shanti Apartments, near SBI ATM, 560038'], ['Send it back', 'I never ordered this'], ['Ask us to stop', 'STOP']]

type Started = { conversationId: string; chatUrl: string }

export function Demo() {
  const [reasonCode, setReason] = useState('CUSTOMER_NOT_REACHABLE')
  const [language, setLanguage] = useState<Lang>('hinglish')
  const [customerName, setName] = useState('Asha Verma')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [started, setStarted] = useState<Started | null>(null)

  if (started) return <DemoRun started={started} language={language} onAgain={() => setStarted(null)} />

  return (
    <form
      className="demo"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        if (!customerName.trim()) return setError('Give the customer a name first.')
        setBusy(true)
        setError(null)
        try {
          setStarted(await api('/demo/ndr', { method: 'POST', body: { reasonCode, language, customerName: customerName.trim() } }))
        } catch (err) {
          setError(`The parcel didn’t go out. ${(err as Error).message}`)
        } finally {
          setBusy(false)
        }
      }}
    >
      <title>Start a demo · Dobara</title>
      <header className="demo-head">
        <h1>Pick a parcel that didn’t make&nbsp;it</h1>
        <p>You’ll be its customer. Reply on the phone and watch the desk side sort it out in the courier’s test&nbsp;system.</p>
      </header>

      <fieldset className="depot">
        <legend className="sr-only">Why did the delivery fail?</legend>
        <div className="parcels">
          {Object.entries(REASONS).map(([code, label]) => {
            const Parcel = PARCELS[code]
            return (
              <label key={code} className="parcel">
                <input type="radio" name="reason" value={code} checked={reasonCode === code} onChange={() => setReason(code)} aria-describedby="story" />
                <svg viewBox="-92 -186 188 190" aria-hidden="true"><Parcel name={reasonCode === code ? customerName.trim().split(' ')[0] : undefined} /></svg>
                <span className="parcel-tag">{label}</span>
              </label>
            )
          })}
        </div>
        <Shelf />
      </fieldset>

      <div className="demo-form">
        <p id="story" className="story" aria-live="polite">{STORY[reasonCode]}</p>
        <fieldset className="field">
          <legend>They speak</legend>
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
          <label htmlFor="cname">Their name</label>
          <input id="cname" required maxLength={60} value={customerName} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn primary big" aria-busy={busy}>{busy ? 'Sending it out…' : 'Start the rescue'}</button>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
    </form>
  )
}

// The customer's phone and the desk's view of the same chat, side by side. On a phone, one at a time.
function DemoRun({ started, language, onAgain }: { started: Started; language: Lang; onAgain: () => void }) {
  const live = useLive()
  const [copied, setCopied] = useState(false)
  const [side, setSide] = useState<'phone' | 'desk'>('phone')
  const phone = useRef<HTMLIFrameElement>(null)
  const chatHref = new URL(started.chatUrl, location.origin).href
  const { data: c } = useFetch<ConversationDetail>('/conversations/' + encodeURIComponent(started.conversationId), live.version)
  const over = c && ['resolved', 'closed', 'opted_out'].includes(c.status)
  const waitingForYes = c?.status === 'active'

  // The chat page inside the phone listens for this and sends the text as if the customer had typed it.
  const say = (text: string) => phone.current?.contentWindow?.postMessage({ say: text }, location.origin)

  return (
    <div className={'demo-run show-' + side}>
      <title>Demo running · Dobara</title>
      <header className="run-head">
        <h1>{over ? 'And that’s the whole job' : waitingForYes ? 'It’s waiting for your yes' : 'You’re the customer. Say something.'}</h1>
        <div className="run-actions">
          <button className="btn" type="button" onClick={() => navigator.clipboard?.writeText(chatHref).then(() => setCopied(true), () => {})}>
            <Icon name="copy" /> {copied ? 'Link copied' : 'Copy the chat link'}
          </button>
          <Link className="btn" href={'/?c=' + encodeURIComponent(started.conversationId)}>Open in the console</Link>
          <button className={'btn' + (over ? ' primary' : '')} type="button" onClick={onAgain}>Pick another parcel</button>
        </div>
        <div className="segmented side-switch" role="group" aria-label="Show">
          <button aria-pressed={side === 'phone'} onClick={() => setSide('phone')}>The customer</button>
          <button aria-pressed={side === 'desk'} onClick={() => setSide('desk')}>The desk</button>
        </div>
      </header>

      <div className="run-grid">
        <div className="phone-col">
          <div className="phone"><iframe ref={phone} src={chatHref} title="The customer’s chat" /></div>
        </div>
        <section className="say-col" aria-label="Things to say">
          <h2>Try saying</h2>
          <ul>
            {[...SAY[language], ...SAY_ALWAYS].map(([what, text]) => (
              <li key={what}><button type="button" disabled={over} onClick={() => say(text)}><span>{what}</span><q lang={language === 'hinglish' ? 'en' : language}>{text}</q></button></li>
            ))}
          </ul>
        </section>
        <div className="desk-col">
          <ConversationView id={started.conversationId} version={live.version} onChanged={live.refresh} />
        </div>
      </div>
    </div>
  )
}
