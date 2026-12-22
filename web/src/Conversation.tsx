// One conversation: the rescue route, the chat, the waybill and the shipment timeline.
import { Fragment, useEffect, useRef, useState } from 'react'
import {
  api, fmtTime, scriptLang, useFetch, LANGS, OUTCOMES, REASONS, STATUSES,
  type ConversationDetail, type ConversationSummary, type Outcome, type TimelineEvent,
} from './api.ts'
import { Icon, type IconName } from './icons.tsx'
import { Route, routeFromDetail, isWrite, isWriteFail, isWriteOk } from './Route.tsx'

const STATUS_ICON: Record<ConversationSummary['status'], IconName> = {
  needs_human: 'hand', human: 'user', active: 'chat', awaiting_customer: 'clock', resolved: 'check', closed: 'x', opted_out: 'bellOff',
}
export function StatusBadge({ status }: { status: ConversationSummary['status'] }) {
  return (
    <span className={'status s-' + status}>
      <Icon name={STATUS_ICON[status] ?? 'clock'} size={15} />
      {STATUSES[status] ?? status}
    </span>
  )
}

const DONE = ['resolved', 'closed', 'opted_out']
const WHO: Record<TimelineEvent['actor'], string> = { system: 'System', agent: 'Bot', customer: 'Customer', human: 'Desk', tms: 'TMS' }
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
            <h2>{error.status === 404 ? 'No conversation with this link' : 'The conversation did not load'}</h2>
            <p>{error.status === 404 ? 'It may belong to another environment. Pick one from the list.' : error.message}</p>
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
      <header className="detail-head">
        {back}
        <div className="who">
          <h2>{c.customerName}</h2>
          <StatusBadge status={c.status} />
          {c.outcome && <span className="outcome">{OUTCOMES[c.outcome] ?? c.outcome}</span>}
        </div>
        <p className="facts-line">
          {REASONS[c.reasonCode] ?? c.reasonCode} · {c.brand} · {LANGS[c.language] ?? c.language} · {c.city}
        </p>
        <div className="actions">
          {!done && !isHuman && (
            <button className={'btn' + (c.status === 'needs_human' ? ' danger' : ' primary')} disabled={!!busy} onClick={() => act('takeover', 'takeover')}>
              <Icon name="user" /> {busy === 'takeover' ? 'Taking over…' : 'Take over'}
            </button>
          )}
          {isHuman && (
            <button className="btn" disabled={!!busy} onClick={() => act('release', 'release')}>
              {busy === 'release' ? 'Handing back…' : 'Hand back to bot'}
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
                  <option value="">Choose an outcome…</option>
                  {(Object.keys(OUTCOMES) as Outcome[]).map((o) => (
                    <option key={o} value={o}>{OUTCOMES[o]}</option>
                  ))}
                </select>
              </label>
              <button className="btn" disabled={!!busy || !outcome}>{busy === 'resolve' ? 'Resolving…' : 'Resolve'}</button>
            </form>
          )}
        </div>
        {actionError && <p className="inline-error" role="alert">{actionError}</p>}
      </header>

      <div className="route-band">
        <Route stops={routeFromDetail(c)} size="lg" formatTime={fmtTime} />
      </div>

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
            <p className="composer-note"><Icon name="bellOff" /> The customer opted out. No more messages can be sent.</p>
          ) : done ? (
            <p className="composer-note"><Icon name="check" /> This conversation is finished.</p>
          ) : !isHuman ? (
            <p className="composer-note"><Icon name="chat" /> The bot is handling this chat. Take over to reply yourself.</p>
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
                placeholder="Write to the customer. Enter sends, Shift+Enter adds a line."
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

// The shipment as a paper waybill: AWB on top, a perforation, then who and where.
function Waybill({ c, chatHref }: { c: ConversationDetail; chatHref: string }) {
  const stamp = c.paymentMode === 'COD' ? `COD ₹${c.codAmount}` : c.paymentMode.replace(/_/g, ' ')
  return (
    <section className="waybill" aria-label="Waybill">
      <div className="waybill-top">
        <span className="caption">Waybill · {c.brand}</span>
        <span className="awb">{c.awb}</span>
        <span className="stamp">{stamp}</span>
      </div>
      <div className="waybill-body">
        <span className="caption">Deliver to</span>
        <p className="to-name">{c.customerName} <span className="mono">{c.customerPhoneMasked}</span></p>
        <address>
          {c.address.line1}
          {c.address.landmark && <><br />Near {c.address.landmark}</>}
          <br />{c.address.city} <span className="pincode">{c.address.pincode}</span>
        </address>
        <dl className="waybill-meta">
          <div><dt className="caption">Contents</dt><dd>{c.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</dd></div>
          <div><dt className="caption">Payment</dt><dd>{c.paymentMode.replace(/_/g, ' ')}</dd></div>
        </dl>
        <a className="btn small" href={chatHref} target="_blank" rel="noreferrer">
          <Icon name="external" /> Open the customer's view
        </a>
      </div>
    </section>
  )
}

// Timeline items: a TMS write and all its retries become one item, keyed by idempotency key.
type Item = { kind: 'event'; e: TimelineEvent } | { kind: 'write'; key: string; events: TimelineEvent[] }
function group(events: TimelineEvent[]) {
  const items: Item[] = []
  const writes = new Map<string, Item & { kind: 'write' }>()
  for (const e of events) {
    if (!isWrite(e)) {
      items.push({ kind: 'event', e })
      continue
    }
    const key = String(e.data?.idempotencyKey ?? e.data?.key ?? e.id)
    let g = writes.get(key)
    if (!g) {
      g = { kind: 'write', key, events: [] }
      writes.set(key, g)
      items.push(g)
    }
    g.events.push(e)
  }
  return items
}

const EVENT_ICON: Record<string, IconName> = { ndr: 'truck', parse: 'spark', takeover: 'user', release: 'chat', reminder: 'clock', opt: 'bellOff', resolv: 'check', handoff: 'hand' }
const iconFor = (type: string) => Object.entries(EVENT_ICON).find(([k]) => type.includes(k))?.[1] ?? 'chat'
const words = (type: string) => type.replace(/[_.]/g, ' ').replace(/^./, (s) => s.toUpperCase())
const show = (v: unknown) => (typeof v === 'object' ? JSON.stringify(v) : String(v))

function Timeline({ events }: { events: TimelineEvent[] }) {
  const items = group(events)
  return (
    <section className="timeline-card" aria-label="Shipment timeline">
      <h3 className="caption">Shipment timeline <span>{events.length} events</span></h3>
      <ol className="timeline">
        {items.map((it, i) => {
          const at = it.kind === 'event' ? it.e.at : it.events[0].at
          const prev = i > 0 ? items[i - 1] : null
          const prevAt = prev ? (prev.kind === 'event' ? prev.e.at : prev.events[0].at) : null
          const sep = !prevAt || day(prevAt) !== day(at) ? <li className="day-sep" aria-hidden="true">{day(at)}</li> : null
          return (
            <Fragment key={it.kind === 'event' ? it.e.id : it.key}>
              {sep}
              {it.kind === 'write' ? <WriteItem events={it.events} idemKey={it.key} /> : <EventItem e={it.e} />}
            </Fragment>
          )
        })}
      </ol>
    </section>
  )
}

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
  const data = Object.entries(e.data ?? {})
  return (
    <li className={'ev a-' + e.actor + (/fail|error/i.test(e.type) ? ' bad' : /handoff|reminder|opt/i.test(e.type) ? ' warn' : '')}>
      <time dateTime={e.at}>{fmtTime(e.at)}</time>
      <div>
        <p className="ev-title"><Icon name={iconFor(e.type)} size={14} /> {e.type.includes('parse') ? 'Understood the reply' : words(e.type)} <span className="who">{WHO[e.actor]}</span></p>
        {e.text && <p className="ev-text" lang={scriptLang(e.text)}>{e.text}</p>}
        {data.length > 0 && (
          <dl className="chips-data">
            {data.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{show(v)}</dd></div>)}
          </dl>
        )}
      </div>
    </li>
  )
}

// One TMS write with every try under it. The shared idempotency key is why a retry
// can never book the same re-attempt twice.
function WriteItem({ events, idemKey }: { events: TimelineEvent[]; idemKey: string }) {
  const ok = events.some(isWriteOk)
  const failedLast = isWriteFail(events[events.length - 1])
  const action = String(events[0].data?.action ?? 'write')
  const tries = events.filter((e) => /attempt|retry/i.test(e.type)).length || events.length
  const state = ok ? 'ok' : failedLast ? 'bad' : 'pending'
  return (
    <li className={'write ' + state}>
      <div className="write-head">
        <Icon name="db" />
        <span className="write-title">TMS write: {action}</span>
        <span className={'pill ' + state}>
          <Icon name={ok ? 'check' : failedLast ? 'x' : 'retry'} size={12} />
          {ok ? 'Saved' : failedLast ? 'Failed' : 'In progress'}
          {tries > 1 ? ` after ${tries} tries` : ''}
        </span>
      </div>
      <ol className="tries">
        {events.map((e) => {
          // The key and action are shown once for the whole write, not on every try.
          const rest = Object.entries(e.data ?? {}).filter(([k]) => !['idempotencyKey', 'key', 'action'].includes(k))
          return (
            <li key={e.id} className={isWriteFail(e) ? 'bad' : isWriteOk(e) ? 'ok' : ''}>
              <time dateTime={e.at}>{fmtTime(e.at)}</time>
              <span>{words(e.type.replace(/^write_?/, '') || e.type)}</span>
              <span className="mono try-data">{rest.map(([k, v]) => `${k} ${show(v)}`).join(' · ')}</span>
            </li>
          )
        })}
      </ol>
      <p className="write-key">
        Same idempotency key on every try: <span className="mono">{idemKey}</span>
      </p>
    </li>
  )
}

function DetailSkeleton() {
  return (
    <div className="detail-skeleton" aria-busy="true" aria-label="Loading conversation">
      <span className="skeleton" style={{ width: '40%', height: 24 }} />
      <span className="skeleton" style={{ width: '60%', height: 14 }} />
      <span className="skeleton" style={{ width: '100%', height: 64 }} />
      <div className="skeleton-cols">
        <span className="skeleton" style={{ height: 260 }} />
        <span className="skeleton" style={{ height: 260 }} />
      </div>
    </div>
  )
}
