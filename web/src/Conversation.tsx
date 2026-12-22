// One conversation: the rescue route, the chat, the waybill and the shipment timeline.
import { Fragment, useEffect, useRef, useState } from 'react'
import {
  api, fmtTime, rupees, scriptLang, useFetch, LANGS, OUTCOMES, REASONS, STATUSES,
  type ConversationDetail, type ConversationSummary, type Outcome, type TimelineEvent,
} from './api.ts'
import { Icon, type IconName } from './icons.tsx'
import { Route, routeFromDetail } from './Route.tsx'
import { describeEvent, describeTry, groupTimeline, isWriteFail, isWriteOk, writeGaveUp, type Write } from './events.ts'

const STATUS_ICON: Record<ConversationSummary['status'], IconName> = {
  needs_human: 'hand', human: 'user', active: 'chat', awaiting_customer: 'clock', resolved: 'check', closed: 'x', opted_out: 'bellOff',
}
export function StatusBadge({ status }: { status: ConversationSummary['status'] }) {
  return (
    <span className={'status s-' + status}>
      <Icon name={STATUS_ICON[status] ?? 'clock'} size={16} />
      {STATUSES[status] ?? status}
    </span>
  )
}

const DONE = ['resolved', 'closed', 'opted_out']
const WHO: Record<TimelineEvent['actor'], string> = { system: 'Dobara', agent: 'Bot', customer: 'Customer', human: 'Desk', tms: 'TMS' }
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })

export function ConversationView({ id, version, onChanged, onBack }: { id: string; version: number; onChanged: () => void; onBack?: () => void }) {
  const { data: c, error, reload } = useFetch<ConversationDetail>('/conversations/' + encodeURIComponent(id), version)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [outcome, setOutcome] = useState('')
  const thread = useRef<HTMLOListElement>(null)

  // Messages are the timeline events that carry text from a person or the bot.
  const messages = (c?.timeline ?? []).filter((e) => e.text && (e.actor === 'agent' || e.actor === 'customer' || e.actor === 'human'))
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight })
  }, [messages.length])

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

  const back = onBack && (
    <button className="btn ghost back" onClick={onBack}>
      <Icon name="arrowLeft" /> All conversations
    </button>
  )

  if (!c) {
    return (
      <section className="pane detail">
        {back}
        {error ? (
          <div className="empty" role="alert">
            <h2>{error.status === 404 ? 'No such conversation' : 'This one didn’t load'}</h2>
            <p>{error.status === 404 ? 'The link may be old. Pick a conversation from the list.' : error.message}</p>
            {error.status !== 404 && <button className="btn" onClick={reload}>Try again</button>}
          </div>
        ) : (
          <DetailSkeleton />
        )}
      </section>
    )
  }

  const done = DONE.includes(c.status)
  const isHuman = c.status === 'human'
  const chatHref = new URL(c.chatUrl, location.origin).href

  return (
    <section className="pane detail" aria-label={'Conversation with ' + c.customerName}>
      <title>{`${c.customerName} · Dobara console`}</title>
      <header className="detail-head">
        {back}
        <div className="who">
          <h2>{c.customerName}</h2>
          <StatusBadge status={c.status} />
          <p className="facts-line">
            {REASONS[c.reasonCode] ?? c.reasonCode} · {c.brand} · <span lang={c.language === 'hinglish' ? 'en' : c.language}>{LANGS[c.language] ?? c.language}</span> · {c.city}
            {c.outcome && c.outcome !== c.status && <> · {OUTCOMES[c.outcome] ?? c.outcome}</>}
          </p>
        </div>
        <div className="actions">
          {!done && !isHuman && (
            <button className={'btn' + (c.status === 'needs_human' ? ' danger' : ' primary')} disabled={!!busy} onClick={() => act('takeover', 'takeover')}>
              <Icon name="user" /> {busy === 'takeover' ? 'Taking over…' : 'Take over'}
            </button>
          )}
          {isHuman && (
            <button className="btn" disabled={!!busy} onClick={() => act('release', 'release')}>
              {busy === 'release' ? 'Handing back…' : 'Hand back to the bot'}
            </button>
          )}
          {!done && (
            <form
              className="resolve"
              onSubmit={async (e) => {
                e.preventDefault()
                if (await act('resolve', 'resolve', { outcome })) setOutcome('')
              }}
            >
              <label className="select">
                <span className="sr-only">Outcome</span>
                <select value={outcome} onChange={(e) => setOutcome(e.target.value)} required>
                  <option value="">Close it as…</option>
                  {(Object.keys(OUTCOMES) as Outcome[]).map((o) => (
                    <option key={o} value={o}>{OUTCOMES[o]}</option>
                  ))}
                </select>
              </label>
              <button className="btn" disabled={!!busy || !outcome}>{busy === 'resolve' ? 'Closing…' : 'Close'}</button>
            </form>
          )}
        </div>
        {actionError && <p className="inline-error" role="alert">{actionError}</p>}
      </header>

      {writeGaveUp(c.timeline) && (
        <div className="stuck-write" role="alert">
          <p><b>TMS never saved this.</b> The customer said yes, but the change isn’t in the courier’s system.</p>
          <button className="btn" disabled={!!busy} onClick={() => act('retry', 'retry-write')}>
            <Icon name="retry" /> {busy === 'retry' ? 'Sending…' : 'Send again'}
          </button>
        </div>
      )}

      <Route stops={routeFromDetail(c)} formatTime={fmtTime} />

      <div className="detail-body">
        <div className="thread-col">
          <ol className="thread" ref={thread} aria-label="Messages" tabIndex={0}>
            {messages.length === 0 && <li className="empty small">No messages yet. The bot writes first.</li>}
            {messages.map((m, i) => (
              <li key={m.id} className="msg-wrap">
                {(i === 0 || day(messages[i - 1].at) !== day(m.at)) && <span className="day-sep">{day(m.at)}</span>}
                <div className={'msg from-' + m.actor}>
                  <span className="msg-who">{WHO[m.actor]}</span>
                  <p lang={scriptLang(m.text!)}>{m.text}</p>
                  <time dateTime={m.at}>{fmtTime(m.at)}</time>
                </div>
              </li>
            ))}
          </ol>
          {c.status === 'opted_out' ? (
            <p className="composer-note"><Icon name="bellOff" /> The customer asked us to stop, so no more messages can go out.</p>
          ) : done ? (
            <p className="composer-note"><Icon name="check" /> This one is finished.</p>
          ) : !isHuman ? (
            <p className="composer-note"><Icon name="chat" /> {c.status === 'needs_human' ? 'The bot has stepped back. Take over to reply.' : 'The bot has this chat. Take over to reply yourself.'}</p>
          ) : (
            <form
              className="composer"
              onSubmit={async (e) => {
                e.preventDefault()
                if (reply.trim() && (await act('send', 'messages', { text: reply.trim() }))) setReply('')
              }}
            >
              <label className="sr-only" htmlFor="reply">Reply to customer</label>
              <textarea
                id="reply"
                rows={2}
                value={reply}
                placeholder={`Write to ${c.customerName.split(' ')[0]}. Enter sends, Shift + Enter adds a line.`}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
              />
              <button className="btn primary" disabled={!!busy || !reply.trim()}>
                <Icon name="send" /> {busy === 'send' ? 'Sending…' : 'Send'}
              </button>
            </form>
          )}
        </div>

        <aside className="side">
          <Waybill c={c} chatHref={chatHref} />
          <Timeline events={c.timeline} />
        </aside>
      </div>
    </section>
  )
}

// The shipment as a paper waybill: number on top, a perforation, then who and where.
const PAYMENT: Record<string, string> = { COD: 'Cash on delivery', PREPAID: 'Paid online', PREPAID_PENDING: 'Online payment, not paid yet' }
function Waybill({ c, chatHref }: { c: ConversationDetail; chatHref: string }) {
  return (
    <section className="waybill" aria-label="Waybill">
      <div className="waybill-top">
        <span className="caption">Waybill, {c.brand}</span>
        <span className="awb">{c.awb}</span>
        <span className="stamp">{c.paymentMode === 'COD' ? `COD ${rupees(c.codAmount)}` : c.paymentMode === 'PREPAID' ? 'Paid' : 'To pay online'}</span>
      </div>
      <div className="waybill-body">
        <address>
          <b>{c.customerName}</b> <span className="phone">{c.customerPhoneMasked}</span>
          <br />{c.address.line1}
          {c.address.landmark && <><br />Near {c.address.landmark}</>}
          <br />{c.address.city} <b className="pincode">{c.address.pincode}</b>
        </address>
        <dl className="waybill-meta">
          <div><dt className="caption">Inside</dt><dd>{c.items.map((i) => `${i.name} × ${i.qty}`).join(', ') || '–'}</dd></div>
          <div><dt className="caption">Payment</dt><dd>{PAYMENT[c.paymentMode] ?? c.paymentMode.replace(/_/g, ' ')}</dd></div>
        </dl>
        <a className="btn small" href={chatHref} target="_blank" rel="noreferrer">
          <Icon name="external" /> See what the customer sees
        </a>
      </div>
    </section>
  )
}

function Timeline({ events }: { events: TimelineEvent[] }) {
  const items = groupTimeline(events)
  return (
    <section className="timeline-card" aria-label="What happened">
      <h3>What happened</h3>
      <ol className="timeline">
        {items.map((it, i) => {
          const at = (x: typeof it) => (x.kind === 'event' ? x.e.at : x.w.events[0].at)
          const newDay = i === 0 || day(at(items[i - 1])) !== day(at(it))
          return (
            <Fragment key={it.kind === 'event' ? it.e.id : it.w.events[0].id}>
              {newDay && <li className="day-sep">{day(at(it))}</li>}
              {it.kind === 'write' ? <WriteItem w={it.w} /> : <EventItem e={it.e} />}
            </Fragment>
          )
        })}
      </ol>
    </section>
  )
}

const show = (v: unknown) => (typeof v === 'object' ? JSON.stringify(v) : String(v))

function EventItem({ e }: { e: TimelineEvent }) {
  // Chat messages are already in the thread, so here they stay quiet: one line.
  if (e.text && (e.actor === 'agent' || e.actor === 'customer' || e.actor === 'human') && /message/.test(e.type)) {
    return (
      <li className="ev quiet">
        <time dateTime={e.at}>{fmtTime(e.at)}</time>
        <p><b>{WHO[e.actor]}</b> <span lang={scriptLang(e.text)}>{e.text}</span></p>
      </li>
    )
  }
  const { title, text, tone } = describeEvent(e)
  const data = Object.entries(e.data ?? {}).filter(([, v]) => v != null && v !== '')
  return (
    <li className={'ev ' + (tone ?? '')}>
      <time dateTime={e.at}>{fmtTime(e.at)}</time>
      <div>
        <p className="ev-title">{title}</p>
        {text && <p className="ev-text" lang={scriptLang(text)}>{text}</p>}
        {data.length > 0 && (
          <details className="raw">
            <summary>Raw details</summary>
            <dl>{data.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{show(v)}</dd></div>)}</dl>
          </details>
        )}
      </div>
    </li>
  )
}

// One change in TMS with every try under it. Every try carries the same key, so TMS can never apply it twice.
function WriteItem({ w }: { w: Write }) {
  const word = w.state === 'ok' ? 'Saved' : w.state === 'bad' ? 'Not saved' : 'Saving…'
  return (
    <li className={'write ' + w.state}>
      <p className="write-head">
        <b>{w.title}</b>
        <span className="write-state">
          <Icon name={w.state === 'ok' ? 'check' : w.state === 'bad' ? 'x' : 'clock'} size={15} /> {word}{w.tries > 1 ? `, ${w.tries} tries` : ''}
        </span>
      </p>
      <ol className="tries">
        {w.events.map((e) => (
          <li key={e.id} className={isWriteFail(e) ? 'bad' : isWriteOk(e) ? 'ok' : ''}><time dateTime={e.at}>{fmtTime(e.at)}</time> {describeTry(e)}</li>
        ))}
      </ol>
      {w.key && <p className="write-key">Every try uses the same key, so TMS can’t apply it twice: <span className="mono">{w.key}</span></p>}
    </li>
  )
}

function DetailSkeleton() {
  return (
    <div className="detail-skeleton" aria-busy="true" aria-label="Loading conversation">
      <span className="skeleton" style={{ width: '36%', height: 26 }} />
      <span className="skeleton" style={{ width: '52%', height: 14 }} />
      <span className="skeleton" style={{ width: '100%', height: 150 }} />
      <div className="skeleton-cols">
        <span className="skeleton" style={{ height: 260 }} />
        <span className="skeleton" style={{ height: 260 }} />
      </div>
    </div>
  )
}
