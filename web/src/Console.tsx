import { useEffect, useRef, useState } from 'react'
import {
  api, ago, fmtDateTime, fmtTime, scriptLang, useFetch,
  LANGS, OUTCOMES, REASONS, STATUSES,
  type Brand, type ConversationDetail, type ConversationSummary, type Metrics, type Outcome, type TimelineEvent,
} from './api.ts'
import { Link, navigate } from './router.tsx'

type SetParams = (changes: Record<string, string | null>, push?: boolean) => void

// The ops console. All of its state that matters (filters, selected conversation,
// metrics range) lives in the URL, so a link to it shows the same screen.
export function Console({ url }: { url: URL }) {
  const params = url.searchParams
  const selected = params.get('c')
  const live = useLive()

  // Reads the live URL, not `params`, so a delayed call (the search box) never undoes a newer change.
  const set: SetParams = (changes, push = false) => {
    const next = new URLSearchParams(location.search)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    const qs = next.toString()
    navigate('/' + (qs ? '?' + qs : ''), !push)
  }

  return (
    <div className={'console' + (selected ? ' has-selection' : '')}>
      <MetricsStrip range={params.get('range') || 'today'} live={live} set={set} />
      <div className="panes">
        <ConversationList params={params} version={live.version} set={set} />
        {selected ? (
          <ConversationView key={selected} id={selected} version={live.version} onChanged={live.refresh} onBack={() => set({ c: null }, true)} />
        ) : (
          <section className="pane detail-empty">
            <p>Pick a conversation to see the chat and the shipment timeline.</p>
            <p className="hint">
              Keys: <kbd>j</kbd> / <kbd>k</kbd> next and previous, <kbd>/</kbd> search.
            </p>
          </section>
        )}
      </div>
    </div>
  )
}

// Live updates. The server pushes `event: conversation` on /api/stream whenever one changes;
// we then bump `version`, which makes the list, metrics and open conversation reload.
// If the stream fails we poll every 10 s, and stop polling once it reconnects.
function useLive() {
  const [version, setVersion] = useState(0)
  const [mode, setMode] = useState<'connecting' | 'live' | 'polling'>('connecting')
  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    const bump = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => setVersion((v) => v + 1), 400)
    }
    const startPolling = () => {
      setMode('polling')
      poll ??= setInterval(() => setVersion((v) => v + 1), 10_000)
    }
    const es = new EventSource('/api/stream')
    es.addEventListener('conversation', bump)
    es.onopen = () => {
      setMode('live')
      if (poll) {
        clearInterval(poll)
        poll = undefined
        bump() // catch up on anything missed while the stream was down
      }
    }
    es.onerror = startPolling
    return () => {
      es.close()
      clearTimeout(debounce)
      clearInterval(poll)
    }
  }, [])
  return { version, mode, refresh: () => setVersion((v) => v + 1) }
}

const RANGES = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['all', 'All time'],
]

function MetricsStrip({ range, live, set }: { range: string; live: ReturnType<typeof useLive>; set: SetParams }) {
  const { data: m, error } = useFetch<Metrics>('/metrics?range=' + range, live.version)
  const dash = '—'
  const minutes = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${Math.round(n % 60)} min`)

  return (
    <section className="metrics" aria-label="Pilot metrics">
      <div className="metrics-bar">
        <div className="segmented" role="group" aria-label="Metrics range">
          {RANGES.map(([value, label]) => (
            <button key={value} aria-pressed={range === value} onClick={() => set({ range: value === 'today' ? null : value })}>
              {label}
            </button>
          ))}
        </div>
        <span className={'live ' + live.mode} role="status">
          {live.mode === 'live' ? 'Live' : live.mode === 'polling' ? 'Live updates down, refreshing every 10 s' : 'Connecting…'}
        </span>
        {error && <span className="inline-error">Metrics did not load: {error.message}</span>}
      </div>
      <div className="tiles">
        <button className={'tile human' + (m?.needsHuman ? ' alert' : '')} onClick={() => set({ status: 'needs_human', c: null })}>
          <span className="label">Needs human</span>
          <span className="value">{m ? m.needsHuman : dash}</span>
          <span className="sub">Show these conversations</span>
        </button>
        <div className="tile">
          <span className="label">Contacted</span>
          <span className="value">{m ? m.contacted : dash}</span>
          <span className="sub">{m ? `of ${m.ndrs} NDRs · ${m.replied} replied` : ' '}</span>
        </div>
        <div className="tile">
          <span className="label">Resolved</span>
          <span className="value">{m ? m.resolved : dash}</span>
          <span className="sub">{m ? `${m.optedOut} opted out` : ' '}</span>
        </div>
        <div className="tile">
          <span className="label">Rescued</span>
          <span className="value">{m ? `${Math.round(m.rescuedPct)}%` : dash}</span>
          <span className="sub">{m ? `${m.rescued} shipments kept from RTO` : ' '}</span>
        </div>
        <div className={'tile' + (m?.medianResolveMinutes != null ? (m.medianResolveMinutes <= 120 ? ' good' : ' over') : '')}>
          <span className="label">Median time to resolve</span>
          <span className="value">{m?.medianResolveMinutes != null ? minutes(m.medianResolveMinutes) : dash}</span>
          <span className="sub">Target: under 2 h</span>
        </div>
        <div className={'tile' + (m?.costPerRescueInr != null ? (m.costPerRescueInr <= 10 ? ' good' : ' over') : '')}>
          <span className="label">Cost per rescue</span>
          <span className="value">{m?.costPerRescueInr != null ? `₹${m.costPerRescueInr.toFixed(2)}` : dash}</span>
          <span className="sub">{m ? `Target ₹10 · model spend ₹${m.llmCostInr.toFixed(2)}` : 'Target ₹10'}</span>
        </div>
      </div>
    </section>
  )
}

const STATUS_FILTERS = ['needs_human', 'human', 'active', 'awaiting_customer', 'resolved', 'closed', 'opted_out'] as const
const FILTER_KEYS = ['status', 'reason', 'brand', 'language', 'q'] as const

function ConversationList({ params, version, set }: { params: URLSearchParams; version: number; set: SetParams }) {
  const query = new URLSearchParams()
  for (const k of FILTER_KEYS) if (params.get(k)) query.set(k, params.get(k)!)
  const path = '/conversations?' + query.toString()
  const list = useFetch<{ items: ConversationSummary[]; nextCursor: string | null }>(path, version)
  const brands = useFetch<Brand[]>('/brands')
  const selected = params.get('c')

  // Extra pages from "Load more". ponytail: any live update reloads page one and drops
  // these, so a deep scroll resets; fine for a 60-chat pilot, keep cursors per page if it grows.
  const [more, setMore] = useState<{ items: ConversationSummary[]; cursor: string | null; busy?: boolean; error?: string } | null>(null)
  useEffect(() => setMore(null), [path, version])
  const items = [...(list.data?.items ?? []), ...(more?.items ?? [])]
  const cursor = more ? more.cursor : list.data?.nextCursor

  const loadMore = async () => {
    setMore((m) => ({ items: m?.items ?? [], cursor: cursor ?? null, busy: true }))
    try {
      const page = await api<{ items: ConversationSummary[]; nextCursor: string | null }>(path + '&cursor=' + encodeURIComponent(cursor!))
      setMore((m) => ({ items: [...(m?.items ?? []), ...page.items], cursor: page.nextCursor }))
    } catch (e) {
      setMore((m) => ({ items: m?.items ?? [], cursor: cursor ?? null, error: (e as Error).message }))
    }
  }

  // Search box: typed text updates the URL after a short pause.
  const [q, setQ] = useState(params.get('q') ?? '')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim() !== (new URLSearchParams(location.search).get('q') ?? '')) set({ q: q.trim() || null })
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  // Keyboard: j / k move through the list, / jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === '/') {
        e.preventDefault()
        search.current?.focus()
      }
      if (e.key === 'j' || e.key === 'k') {
        const i = items.findIndex((c) => c.id === selected)
        const next = items[e.key === 'j' ? i + 1 : Math.max(0, i - 1)]
        if (next) {
          set({ c: next.id })
          document.getElementById('row-' + next.id)?.scrollIntoView({ block: 'nearest' })
        }
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const hrefFor = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('c', id)
    return '/?' + next.toString()
  }
  const filtered = FILTER_KEYS.some((k) => params.get(k))

  return (
    <section className="pane list-pane" aria-label="Conversations">
      <div className="filters">
        <input
          ref={search}
          type="search"
          placeholder="Search name, AWB or city"
          aria-label="Search conversations"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
        />
        <div className="filter-row">
          <Select label="Status" value={params.get('status')} onChange={(v) => set({ status: v })} options={STATUS_FILTERS.map((s) => [s, STATUSES[s]])} />
          <Select label="Reason" value={params.get('reason')} onChange={(v) => set({ reason: v })} options={Object.entries(REASONS)} />
          <Select label="Brand" value={params.get('brand')} onChange={(v) => set({ brand: v })} options={(brands.data ?? []).map((b) => [b.brand, b.brand])} />
          <Select label="Language" value={params.get('language')} onChange={(v) => set({ language: v })} options={Object.entries(LANGS)} />
        </div>
        <div className="list-meta">
          <span>
            {list.loading && !list.data ? 'Loading…' : `${items.length}${cursor ? '+' : ''} conversations`}
          </span>
          {filtered && (
            <button
              className="link"
              onClick={() => {
                setQ('')
                set({ status: null, reason: null, brand: null, language: null, q: null })
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {list.error && (
        <div className="inline-error" role="alert">
          Conversations did not load: {list.error.message} <button className="link" onClick={list.reload}>Try again</button>
        </div>
      )}
      {!list.loading && !list.error && items.length === 0 && (
        <div className="state">
          {filtered ? (
            <p>No conversations match these filters.</p>
          ) : (
            <p>
              No conversations yet. They appear here as NDRs arrive, or <Link href="/demo">start a demo</Link> to create one.
            </p>
          )}
        </div>
      )}

      <ul className="rows">
        {items.map((c) => (
          <li key={c.id} id={'row-' + c.id}>
            <Link href={hrefFor(c.id)} replace className={'row s-' + c.status} aria-current={c.id === selected ? 'true' : undefined}>
              <span className="row-top">
                <span className="name">{c.customerName}</span>
                <span className="muted">{c.city}</span>
                <time className="when" dateTime={c.lastMessageAt ?? c.createdAt}>{ago(c.lastMessageAt ?? c.createdAt)}</time>
              </span>
              <span className="row-mid">
                <span className="mono">{c.awb}</span>
                <span>{REASONS[c.reasonCode] ?? c.reasonCode}</span>
                <span>{c.brand}</span>
                <StatusBadge status={c.status} />
              </span>
              {c.lastMessage && (
                <span className="row-last" lang={scriptLang(c.lastMessage)}>
                  {c.lastMessage}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {cursor && (
        <div className="load-more">
          {more?.error && <p className="inline-error">{more.error}</p>}
          <button className="btn" onClick={loadMore} disabled={more?.busy}>
            {more?.busy ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </section>
  )
}

function Select(props: { label: string; value: string | null; onChange: (v: string | null) => void; options: string[][] }) {
  return (
    <label className="select">
      <span className="sr-only">{props.label}</span>
      <select value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value || null)}>
        <option value="">{'Any ' + props.label.toLowerCase()}</option>
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function StatusBadge({ status }: { status: ConversationSummary['status'] }) {
  return <span className={'badge s-' + status}>{STATUSES[status] ?? status}</span>
}

const DONE = ['resolved', 'closed', 'opted_out']
const ACTOR_LABEL: Record<TimelineEvent['actor'], string> = { system: 'System', agent: 'Bot', customer: 'Customer', human: 'Desk', tms: 'TMS' }

function ConversationView({ id, version, onChanged, onBack }: { id: string; version: number; onChanged: () => void; onBack: () => void }) {
  const { data: c, error, loading, reload } = useFetch<ConversationDetail>('/conversations/' + encodeURIComponent(id), version)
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

  if (!c) {
    return (
      <section className="pane detail">
        <button className="btn quiet back" onClick={onBack}>← All conversations</button>
        {error ? (
          <div className="state" role="alert">
            <p>{error.status === 404 ? 'This conversation does not exist.' : 'The conversation did not load: ' + error.message}</p>
            {error.status !== 404 && <button className="btn" onClick={reload}>Try again</button>}
          </div>
        ) : (
          <p className="state">{loading ? 'Loading conversation…' : ''}</p>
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
        <button className="btn quiet back" onClick={onBack}>← All conversations</button>
        <div className="who">
          <h2>{c.customerName}</h2>
          <StatusBadge status={c.status} />
          {c.outcome && <span className="badge outcome">{OUTCOMES[c.outcome] ?? c.outcome}</span>}
        </div>
        <p className="facts-line">
          <span className="mono">{c.awb}</span> · {c.brand} · {REASONS[c.reasonCode] ?? c.reasonCode} · {LANGS[c.language] ?? c.language} · {c.city} · opened {fmtDateTime(c.createdAt)}
        </p>
        <div className="actions">
          {!done && !isHuman && (
            <button className={'btn' + (c.status === 'needs_human' ? ' primary' : '')} disabled={!!busy} onClick={() => act('takeover', 'takeover')}>
              {busy === 'takeover' ? 'Taking over…' : 'Take over'}
            </button>
          )}
          {isHuman && (
            <button className="btn" disabled={!!busy} onClick={() => act('release', 'release')}>
              {busy === 'release' ? 'Releasing…' : 'Release to bot'}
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
                  <option value="">Choose outcome…</option>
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

      <div className="detail-body">
        <div className="thread-col">
          <ol className="thread" ref={thread} aria-label="Messages" tabIndex={0}>
            {messages.length === 0 && <li className="state">No messages yet.</li>}
            {messages.map((m) => (
              <li key={m.id} className={'msg from-' + m.actor}>
                <span className="msg-who">{ACTOR_LABEL[m.actor]}</span>
                <p lang={scriptLang(m.text!)}>{m.text}</p>
                <time dateTime={m.at}>{fmtTime(m.at)}</time>
              </li>
            ))}
          </ol>
          {c.status === 'opted_out' ? (
            <p className="composer-note">The customer opted out. No more messages can be sent.</p>
          ) : done ? (
            <p className="composer-note">This conversation is finished.</p>
          ) : !isHuman ? (
            <p className="composer-note">The bot is handling this chat. Take over to reply yourself.</p>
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
              <button className="btn primary" disabled={!!busy || !reply.trim()}>{busy === 'send' ? 'Sending…' : 'Send'}</button>
            </form>
          )}
        </div>

        <aside className="side">
          <section className="card" aria-label="Shipment">
            <h3>Shipment</h3>
            <dl className="kv-grid">
              <dt>Phone</dt><dd className="mono">{c.customerPhoneMasked}</dd>
              <dt>Address</dt>
              <dd>
                {c.address.line1}
                {c.address.landmark && <><br />Near {c.address.landmark}</>}
                <br />{c.address.city} <span className="mono">{c.address.pincode}</span>
              </dd>
              <dt>Payment</dt><dd>{c.paymentMode} · ₹{c.codAmount}</dd>
              <dt>Items</dt><dd>{c.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</dd>
              <dt>Chat</dt><dd><a href={chatHref} target="_blank" rel="noreferrer">Open customer view ↗</a></dd>
            </dl>
          </section>
          <section className="card" aria-label="Timeline">
            <h3>Timeline <span className="muted">{c.timeline.length} events</span></h3>
            <ol className="timeline">
              {c.timeline.map((e) => (
                <TimelineRow key={e.id} e={e} />
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </section>
  )
}

// One line of the shipment timeline. TMS writes, retries and failures stand out,
// and the event's raw data (idempotency key, HTTP status, attempt) is shown as-is.
function TimelineRow({ e }: { e: TimelineEvent }) {
  const http = Number(e.data?.status ?? e.data?.httpStatus)
  const tone = /fail|error/i.test(e.type) || http >= 400 ? 'bad' : /retry|reminder|takeover|opt/i.test(e.type) ? 'warn' : ''
  return (
    <li className={'ev a-' + e.actor + (tone ? ' ' + tone : '')}>
      <time dateTime={e.at}>{fmtDateTime(e.at)}</time>
      <div>
        <span className="ev-type">
          <span className="actor">{ACTOR_LABEL[e.actor] ?? e.actor}</span> {e.type.replace(/[_.]/g, ' ')}
        </span>
        {e.text && <p lang={scriptLang(e.text)}>{e.text}</p>}
        {e.data && Object.keys(e.data).length > 0 && (
          <dl className="ev-data">
            {Object.entries(e.data).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  )
}
