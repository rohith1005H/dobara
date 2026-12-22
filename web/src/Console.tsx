import { useEffect, useRef, useState } from 'react'
import { api, ago, scriptLang, useFetch, LANGS, REASONS, STATUSES, type Brand, type ConversationSummary } from './api.ts'
import { Link, navigate } from './router.tsx'
import { Icon } from './icons.tsx'
import { MetricsBand, type LiveMode } from './Metrics.tsx'
import { ConversationView, StatusBadge } from './Conversation.tsx'
import { Tempo } from './art/Tempo.tsx'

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
      <title>Dobara console</title>
      <MetricsBand
        range={params.get('range') || 'today'}
        version={live.version}
        mode={live.mode}
        onRange={(r) => set({ range: r === 'today' ? null : r })}
        onNeedsHuman={() => set({ status: 'needs_human', c: null })}
      />
      <div className="panes">
        <ConversationList params={params} version={live.version} set={set} />
        {selected ? (
          <ConversationView key={selected} id={selected} version={live.version} onChanged={live.refresh} onBack={() => set({ c: null }, true)} />
        ) : (
          <section className="pane detail-empty">
            <div className="empty">
              <Tempo mood="waiting" width={300} />
              <h2>Pick a parcel to follow</h2>
              <p>You’ll see the chat, how far the rescue has got, and every change saved in TMS.</p>
              <p className="keys"><kbd>j</kbd> <kbd>k</kbd> move through the list <kbd>/</kbd> search</p>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

// Live updates. The server pushes `event: conversation` on /api/stream whenever one changes;
// we then bump `version`, which makes the list, metrics and open conversation reload.
// If the stream fails we poll every 10 s, and stop polling once it reconnects.
export function useLive() {
  const [version, setVersion] = useState(0)
  const [mode, setMode] = useState<LiveMode>('connecting')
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

// The three views the desk switches between all day; every other status is under "More filters".
const TABS = [[null, 'All'], ['needs_human', 'Needs a person'], ['human', 'Desk has it']] as const
const FILTER_KEYS = ['status', 'reason', 'brand', 'language', 'q'] as const
type Page = { items: ConversationSummary[]; nextCursor: string | null }

function ConversationList({ params, version, set }: { params: URLSearchParams; version: number; set: SetParams }) {
  const query = new URLSearchParams()
  for (const k of FILTER_KEYS) if (params.get(k)) query.set(k, params.get(k)!)
  const path = '/conversations?' + query.toString()
  const list = useFetch<Page>(path, version)
  const brands = useFetch<Brand[]>('/brands')
  const selected = params.get('c')
  const status = params.get('status')

  // Extra pages from "Load more". ponytail: any live update reloads page one and drops
  // these, so a deep scroll resets; fine for a 60-chat pilot, keep cursors per page if it grows.
  const [more, setMore] = useState<{ items: ConversationSummary[]; cursor: string | null; busy?: boolean; error?: string } | null>(null)
  useEffect(() => setMore(null), [path, version])
  const items = [...(list.data?.items ?? []), ...(more?.items ?? [])]
  const cursor = more ? more.cursor : list.data?.nextCursor

  // Rows that were not in the previous load of the same filters slide in, so a new NDR is noticed.
  const seen = useRef<{ path: string; ids: Set<string> } | null>(null)
  const fresh = new Set<string>()
  if (list.data && seen.current?.path === path) for (const c of items) if (!seen.current.ids.has(c.id)) fresh.add(c.id)
  useEffect(() => {
    if (list.data) seen.current = { path, ids: new Set(items.map((c) => c.id)) }
  })

  const loadMore = async () => {
    setMore((m) => ({ items: m?.items ?? [], cursor: cursor ?? null, busy: true }))
    try {
      const page = await api<Page>(path + '&cursor=' + encodeURIComponent(cursor!))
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
  const inTabs = TABS.some(([value]) => value === status)
  const moreSet = ['reason', 'brand', 'language'].filter((k) => params.get(k)).length + (inTabs ? 0 : 1)

  return (
    <section className="pane list-pane" aria-label="Conversations">
      <div className="filters">
        <label className="search">
          <Icon name="search" />
          <span className="sr-only">Search conversations</span>
          <input
            ref={search}
            type="search"
            placeholder="Search name, AWB or city"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
          />
          <kbd aria-hidden="true">/</kbd>
        </label>
        <div className="segmented tabs" role="group" aria-label="Show">
          {TABS.map(([value, label]) => (
            <button key={label} className={value === 'needs_human' ? 'alert' : undefined} aria-pressed={status === value} onClick={() => set({ status: value })}>{label}</button>
          ))}
        </div>
        <details className="more-filters" open={moreSet > 0 || undefined}>
          <summary>More filters{moreSet > 0 && ` (${moreSet} on)`}</summary>
          <div className="select-grid">
            <Select label="Any status" value={params.get('status')} onChange={(v) => set({ status: v })} options={Object.entries(STATUSES)} />
            <Select label="Any reason" value={params.get('reason')} onChange={(v) => set({ reason: v })} options={Object.entries(REASONS)} />
            <Select label="Any brand" value={params.get('brand')} onChange={(v) => set({ brand: v })} options={(brands.data ?? []).map((b) => [b.brand, b.brand])} />
            <Select label="Any language" value={params.get('language')} onChange={(v) => set({ language: v })} options={Object.entries(LANGS)} />
          </div>
        </details>
        <div className="list-meta">
          <span>{list.loading && !list.data ? 'Loading…' : `${items.length.toLocaleString('en-IN')}${cursor ? '+' : ''} ${items.length === 1 ? 'conversation' : 'conversations'}`}</span>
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
        <div className="inline-error banner" role="alert">
          The list didn’t load. {list.error.message} <button className="link" onClick={list.reload}>Try again</button>
        </div>
      )}
      {list.loading && !list.data && !list.error && <ListSkeleton />}
      {!list.loading && !list.error && items.length === 0 && (
        <div className="empty">
          {filtered ? (
            <>
              {status === 'needs_human' && <Tempo mood="asleep" width={210} />}
              <h2>{status === 'needs_human' ? 'All clear. Chai time.' : 'Nothing matches'}</h2>
              <p>{status === 'needs_human' ? 'Nobody needs a person right now. New ones show up here on their own.' : 'No conversation fits this search and these filters.'}</p>
            </>
          ) : (
            <>
              <Tempo mood="asleep" width={210} />
              <h2>No failed deliveries</h2>
              <p>They show up here as soon as TMS reports one. Or make one yourself and see what happens.</p>
              <Link className="btn primary" href="/demo">Start a demo</Link>
            </>
          )}
        </div>
      )}

      <ul className="rows">
        {items.map((c) => (
          <li key={c.id} id={'row-' + c.id} className={fresh.has(c.id) ? 'arrived' : undefined}>
            <Link href={hrefFor(c.id)} className={'row s-' + c.status} aria-current={c.id === selected ? 'true' : undefined}>
              <span className="row-top">
                <span className="name">{c.customerName}</span>
                <StatusBadge status={c.status} />
              </span>
              <span className="row-mid">
                <span className="clip">{REASONS[c.reasonCode] ?? c.reasonCode}, {c.brand}, {c.city}</span>
                <time className="when" dateTime={c.lastMessageAt ?? c.createdAt}>{ago(c.lastMessageAt ?? c.createdAt)}</time>
              </span>
              <span className="row-last">
                <span className="mono">{c.awb}</span>
                {c.lastMessage && <span className="clip" lang={scriptLang(c.lastMessage)}>{c.lastMessage}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {cursor && (
        <div className="load-more">
          {more?.error && <p className="inline-error">{more.error}</p>}
          <button className="btn" onClick={loadMore} disabled={more?.busy}>
            {more?.busy ? 'Loading…' : 'Show more'}
          </button>
        </div>
      )}
    </section>
  )
}

function Select(props: { label: string; value: string | null; onChange: (v: string | null) => void; options: string[][] }) {
  return (
    <label className={'select' + (props.value ? ' set' : '')}>
      <span className="sr-only">{props.label}</span>
      <select value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value || null)}>
        <option value="">{props.label}</option>
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

function ListSkeleton() {
  return (
    <ul className="rows" aria-busy="true" aria-label="Loading conversations">
      {[0, 1, 2, 3, 4].map((i) => (
        <li key={i} className="row skeleton-row">
          <span className="skeleton" style={{ width: '55%', height: 14 }} />
          <span className="skeleton" style={{ width: '80%', height: 11 }} />
          <span className="skeleton" style={{ width: '40%', height: 10 }} />
        </li>
      ))}
    </ul>
  )
}
