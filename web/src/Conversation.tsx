// One conversation on a paper label: who, what, the talk so far, and what the desk can do.
import { Fragment, useRef, useState } from 'react'
import {
  api, fmtTime, rupees, scriptLang, useDraft, useFetch, useStayAtEnd, LANGS, OUTCOMES, REASONS, STATUSES,
  type ConversationDetail, type ConversationSummary, type Outcome, type TimelineEvent,
} from './api.ts'
import { describeEvent, describeTry, groupTimeline, isWriteFail, isWriteOk, writeGaveUp, type Write } from './events.ts'
import './styles/conversation.css'

export function StatusBadge({ status }: { status: ConversationSummary['status'] }) {
  return <span className={'status s-' + status}>{STATUSES[status] ?? status}</span>
}

const SPOKEN = ['agent', 'customer', 'human']
const isMessage = (e: TimelineEvent) => !!e.text && SPOKEN.includes(e.actor) && (/message/.test(e.type) || !e.type.includes('_') || e.type === 'reminder')
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })
const PAYMENT: Record<string, string> = { COD: 'on delivery', PREPAID: 'paid', PREPAID_PENDING: 'to pay online' }

export function ConversationView({ id, version, onChanged, onBack }: { id: string; version: number; onChanged: () => void; onBack?: () => void }) {
  const { data: c, error, reload } = useFetch<ConversationDetail>('/conversations/' + encodeURIComponent(id), version)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [reply, setReply] = useDraft('desk:' + id)
  const [outcome, setOutcome] = useState('')
  const talk = useRef<HTMLOListElement>(null)
  const jumpToEnd = useStayAtEnd(talk, c?.timeline.length ?? 0)
  const justTaken = useRef(false)      // the reply box that appears then gets the cursor

  const act = async (label: string, path: string, body?: unknown) => {
    setBusy(label)
    setActionError(null)
    try {
      await api(`/conversations/${encodeURIComponent(id)}/${path}`, { method: 'POST', body })
      onChanged()
      return true
    } catch (e) {
      setActionError((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const back = onBack && <button className="link back" onClick={onBack}>All deliveries</button>

  if (!c) {
    return (
      <section className="pane detail convo paper">
        {back}
        {error ? (
          <div className="convo-state" role="alert">
            <h2>{error.status === 404 ? 'Not found' : 'Didn’t load'}</h2>
            <p>{error.status === 404 ? 'There is no delivery at this address. The link may be wrong.' : error.message}</p>
            {error.status !== 404 ? <button className="btn" onClick={reload}>Try again</button> : onBack && <button className="btn" onClick={onBack}>All deliveries</button>}
          </div>
        ) : (
          <div className="convo-state" aria-busy="true" aria-label="Loading">
            <span className="skeleton" style={{ width: '50%', height: 40 }} />
            <span className="skeleton" style={{ width: '80%', height: 18 }} />
            <span className="skeleton" style={{ width: '90%', height: 90, marginTop: 24 }} />
          </div>
        )}
      </section>
    )
  }

  const finished = c.status === 'resolved' || c.status === 'closed'      // the desk can still take it over, to put something right
  const isHuman = c.status === 'human'
  const first = c.customerName.split(' ')[0]
  const items = groupTimeline(c.timeline)
  const lastCustomer = c.timeline.findLast((e) => e.actor === 'customer' && isMessage(e))?.id
  const tooLong = reply.trim().length > 1000
  // What came out of it. A booked visit says when, also after a new address or online payment.
  const visit = c.booked && c.outcome !== 'rto' && `New slot: ${day(c.booked.date)}, ${c.booked.slot}`
  const result = [c.outcome && c.outcome !== c.status && !(visit && c.outcome === 'reattempt') && (OUTCOMES[c.outcome] ?? c.outcome), visit].filter(Boolean)
  const item = c.items.map((i) => (i.qty > 1 ? `${i.name} × ${i.qty}` : i.name)).join(', ')

  return (
    <section className="pane detail convo paper" aria-label={c.customerName}>
      <title>{`${c.customerName} · Dobara`}</title>
      <header className="convo-head">
        {back}
        <h2>{c.customerName}</h2>
        <p>
          {item && <>{item} from {c.brand}, </>}{rupees(c.codAmount)} {PAYMENT[c.paymentMode] ?? c.paymentMode.toLowerCase().replace(/_/g, ' ')}
        </p>
        <p className="convo-facts">
          <StatusBadge status={c.status} /> · Failed because: {REASONS[c.reasonCode] ?? c.reasonCode} · <span lang={c.language === 'hinglish' ? 'en' : c.language}>{LANGS[c.language] ?? c.language}</span>
          {result.map((r) => <Fragment key={String(r)}> · {r}</Fragment>)}
        </p>
        <p className="convo-facts">
          {c.address.line1}{c.address.landmark && ` (landmark: ${c.address.landmark})`}, {c.address.city} {c.address.pincode} · <span className="mono">{c.awb}</span> · Phone <span className="mono">{c.customerPhoneMasked}</span> (in full in the TMS) · <a href={new URL(c.chatUrl, location.origin).href} target="_blank" rel="noreferrer">Customer’s chat</a>
        </p>
      </header>

      {writeGaveUp(c.timeline) && (
        <div className="convo-stuck" role="alert">
          <p>The TMS never saved this change.</p>
          <button className="btn" disabled={!!busy} onClick={() => act('retry', 'retry-write')}>{busy === 'retry' ? 'Sending…' : 'Send again'}</button>
        </div>
      )}

      <ol className="convo-talk" ref={talk} aria-label="Conversation" tabIndex={0}>
        {items.length === 0 && <li className="ev">Nothing yet.</li>}
        {items.map((it, i) => {
          const at = (x: typeof it) => (x.kind === 'event' ? x.e.at : x.w.events[0].at)
          const newDay = i > 0 && day(at(items[i - 1])) !== day(at(it))
          return (
            <Fragment key={it.kind === 'event' ? it.e.id : it.w.events[0].id}>
              {newDay && <li className="ev day">{day(at(it))}</li>}
              {it.kind === 'write' ? <WriteLine w={it.w} /> : isMessage(it.e) ? <Said e={it.e} first={first} latest={it.e.id === lastCustomer} /> : <EventLine e={it.e} />}
            </Fragment>
          )
        })}
      </ol>

      {actionError && <p className="inline-error" role="alert">{actionError}</p>}

      {isHuman && tooLong && <p className="inline-error" role="alert">Too long. 1,000 characters at most.</p>}
      {isHuman && (
        <form
          className="convo-reply"
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy || tooLong || !reply.trim()) return
            jumpToEnd()
            if (await act('send', 'messages', { text: reply.trim() })) setReply('')
          }}
        >
          <label className="sr-only" htmlFor="reply">Reply to {first}</label>
          <textarea
            id="reply"
            ref={(box) => { if (box && justTaken.current) { justTaken.current = false; box.focus() } }}
            rows={2}
            value={reply}
            placeholder={`Reply to ${first}`}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <button className="btn" disabled={!!busy || tooLong || !reply.trim()}>{busy === 'send' ? 'Sending…' : 'Send'}</button>
        </form>
      )}
      {c.status === 'opted_out' && <p className="convo-note">Asked us to stop. No more messages.</p>}

      {c.status !== 'opted_out' && (
        <div className="convo-actions">
          {!isHuman && (
            <button className="btn" disabled={!!busy} onClick={async () => { justTaken.current = await act('takeover', 'takeover') }}>{busy === 'takeover' ? 'Taking over…' : 'Take over'}</button>
          )}
          {isHuman && (
            <button className="btn ghost" disabled={!!busy} onClick={() => act('release', 'release')}>{busy === 'release' ? 'Handing back…' : 'Hand back'}</button>
          )}
          {!finished && <form
            className="convo-close"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await act('resolve', 'resolve', { outcome })) setOutcome('')
            }}
          >
            <label className="select">
              <span className="sr-only">Outcome</span>
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)} required>
                <option value="">Close as…</option>
                {(Object.keys(OUTCOMES) as Outcome[]).map((o) => <option key={o} value={o}>{OUTCOMES[o]}</option>)}
              </select>
            </label>
            <button className="btn ghost" disabled={!!busy || !outcome}>{busy === 'resolve' ? 'Closing…' : 'Close'}</button>
          </form>}
        </div>
      )}
    </section>
  )
}

const WHO: Record<TimelineEvent['actor'], string> = { system: 'Dobara', agent: 'Dobara', customer: '', human: 'Desk', tms: 'TMS' }
function Said({ e, first, latest }: { e: TimelineEvent; first: string; latest: boolean }) {
  return (
    <li className={'said from-' + e.actor + (latest ? ' latest' : '')}>
      <strong>{e.actor === 'customer' ? first : WHO[e.actor]} <time dateTime={e.at}>{fmtTime(e.at)}</time></strong>
      <p lang={scriptLang(e.text!)}>{e.text}</p>
    </li>
  )
}

function EventLine({ e }: { e: TimelineEvent }) {
  const { title, text, tone } = describeEvent(e)
  return (
    <li className={'ev ' + (tone ?? '')}>
      <time dateTime={e.at}>{fmtTime(e.at)}</time> {title}{text && <>. <span lang={scriptLang(text)}>{text}</span></>}
    </li>
  )
}

// One change in the TMS with every try under it. Every try carries the same key, so the TMS can never apply it twice.
function WriteLine({ w }: { w: Write }) {
  const word = w.state === 'ok' ? 'saved' : w.state === 'bad' ? 'not saved' : 'saving…'
  return (
    <li className={'ev write ' + w.state}>
      <time dateTime={w.events[0].at}>{fmtTime(w.events[0].at)}</time> {w.title}: <b>{word}</b>{w.tries > 1 ? `, ${w.tries} tries` : ''}
      <details>
        <summary>Tries</summary>
        <ol>
          {w.events.map((e) => (
            <li key={e.id} className={isWriteFail(e) ? 'bad' : isWriteOk(e) ? 'ok' : ''}><time dateTime={e.at}>{fmtTime(e.at)}</time> {describeTry(e)}</li>
          ))}
        </ol>
        {w.key && <p>Key <span className="mono">{w.key}</span></p>}
      </details>
    </li>
  )
}
