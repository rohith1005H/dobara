import { useEffect, useRef, useState } from 'react'
import { api, ago, useFetch, LANGS, REASONS, STATUSES, type Brand, type ConversationSummary } from './api.ts'
import { Link, navigate } from './router.tsx'
import { Icon } from './icons.tsx'
import { Numbers, type LiveMode } from './Metrics.tsx'
import { ConversationView, StatusBadge } from './Conversation.tsx'
import { WAITS } from './events.ts'
import { onFrame, showPeople, skip, useSwarm } from './swarm/host.ts'
import { onto } from './swarm/onto.ts'

type SetParams = (changes: Record<string, string | null>, push?: boolean) => void

// The ops console. All of its state that matters (filters, selected conversation,
// metrics range) lives in the URL, so a link to it shows the same screen.
// The boxes behind it are drawn by swarm/; everything that can be read or pressed is here.
export function Console({ url }: { url: URL }) {
  const params = url.searchParams
  const selected = params.get('c')
  const live = useLive()
  const { mode, playing } = useSwarm()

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
  const hrefFor = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('c', id)
    return '/?' + next.toString()
  }

  // Escape: the shortest way out of whatever is in front.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector(':popover-open')) return
      if (playing) skip()
      else if ((e.target as HTMLElement).closest('input, textarea, select')) (e.target as HTMLElement).blur()
      else if (selected) set({ c: null }, true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  // The keyboard and the screen reader follow into an opened conversation and return to where it was opened. Only j and k stay in the list.
  const reader = useRef<HTMLDivElement>(null)
  const openedFrom = useRef<HTMLElement | null>(null)
  const stepping = useRef(false)
  useEffect(() => {
    if (selected && !stepping.current) {
      openedFrom.current = document.activeElement as HTMLElement
      reader.current?.focus({ preventScroll: true })
    } else if (!selected) openedFrom.current?.focus({ preventScroll: true })
    stepping.current = false
  }, [selected])

  return (
    <div className={'console ' + mode + (playing ? ' arriving' : '')}>
      <title>Dobara console</title>
      <Numbers range={params.get('range') || 'all'} version={live.version} live={live.mode} onRange={(r) => set({ range: r === 'all' ? null : r })} />
      <People version={live.version} hrefFor={hrefFor} onMore={(status) => set({ status, c: null }, true)} />
      <ConversationList params={params} version={live.version} set={set} hrefFor={hrefFor} onStep={(id) => { stepping.current = true; set({ c: id }) }} />
      {selected && (
        <div className="reader" ref={reader} tabIndex={-1} key={selected}>
          <ConversationView id={selected} version={live.version} onChanged={live.refresh} onBack={() => set({ c: null }, true)} />
          <button className="reader-close" onClick={() => set({ c: null }, true)}><Icon name="x" size={26} label="Close this sheet" /></button>
        </div>
      )}
      {playing && <button className="skip-show" onClick={skip}>Skip</button>}
    </div>
  )
}

// What a waiting person is waiting for and since when: that is what the desk chooses by.
const waitsFor = (c: ConversationSummary) =>
  c.status === 'human' ? STATUSES.human : [WAITS[c.waitingWhy ?? ''] ?? STATUSES.needs_human, ago(c.waitingSince ?? null)].filter(Boolean).join(', ')

// Who needs a person, then who the desk already has. The first five stand at the front as white boxes with their names printed on them; the links here lie
// exactly on those labels. Without 3D the same links are plain white cards.
function People({ version, hrefFor, onMore }: { version: number; hrefFor: (id: string) => string; onMore: (status: string) => void }) {
  const waiting = useFetch<Page>('/conversations?status=needs_human', version)
  const taken = useFetch<Page>('/conversations?status=human', version)
  const all = [...(waiting.data?.items ?? []), ...(taken.data?.items ?? [])]
  const front = all.slice(0, 5).map((c) => ({ id: c.id, name: c.customerName, why: waitsFor(c) }))
  // One page holds 50. If there are more, the count is a round "50+".
  const open = waiting.data?.nextCursor || taken.data?.nextCursor ? '+' : ''
  const total = open ? all.length - (all.length % 50) : all.length, more = total - front.length
  const loaded = !!waiting.data && !!taken.data

  const key = JSON.stringify(front)
  useEffect(() => { if (loaded) showPeople(front) }, [key, loaded])
  const boxes = useRef<HTMLElement>(null)
  useEffect(() => onFrame((where) => {
    const down = document.querySelector('.room')?.scrollTop ?? 0
    boxes.current?.querySelectorAll<HTMLElement>('.front-box').forEach((a) => {
      const c = where(a.dataset.id!)
      a.style.visibility = c ? 'visible' : 'hidden'
      if (c) a.style.transform = onto(460, 342, c.map(([x, y]) => [x, y + down]))
    })
  }), [])

  if (!all.length) return null
  return (
    <section className="people" aria-labelledby="people-title" ref={boxes}>
      <h2 id="people-title" style={{ '--chars': `${total}${open}`.length } as React.CSSProperties}><b>{total}{open}</b> <span>for the <br />desk</span></h2>
      {(more > 0 || open) && <button className="link people-more" onClick={() => onMore((waiting.data?.items.length ?? 0) > 5 || !taken.data?.items.length ? 'needs_human' : 'human')}>{more}{open} more</button>}
      {front.map((p) => (
        <Link key={p.id} href={hrefFor(p.id)} className="front-box" data-id={p.id}>
          <b>{p.name}</b> <span>{p.why}</span>
        </Link>
      ))}
    </section>
  )
}

// Live updates. The server pushes `event: conversation` on /api/stream whenever one changes;
// we then bump `version`, which makes the list, metrics and open conversation reload.
// If the stream fails we poll every 10 s, and stop polling once it reconnects.
// A burst of changes is one reload: the first change waits 0.4 s for company, and reloads are at least 2 s apart.
// A tab nobody looks at reloads nothing and catches up once when it is shown again.
export function useLive() {
  const [version, setVersion] = useState(0)
  const [mode, setMode] = useState<LiveMode>('connecting')
  const refresh = () => setVersion((v) => v + 1)
  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    let last = 0, missed = false
    const load = () => {
      clearTimeout(soon)
      soon = undefined
      missed = document.hidden
      if (missed) return
      last = Date.now()
      refresh()
    }
    const changed = () => { soon ??= setTimeout(load, Math.max(400, last + 2_000 - Date.now())) }
    const shown = () => { if (missed && !document.hidden) load() }
    const startPolling = () => {
      setMode('polling')
      poll ??= setInterval(changed, 10_000)
    }
    const es = new EventSource('/api/stream')
    es.addEventListener('conversation', changed)
    document.addEventListener('visibilitychange', shown)
    es.onopen = () => {
      setMode('live')
      if (poll) {
        clearInterval(poll)
        poll = undefined
        changed() // catch up on anything missed while the stream was down
      }
    }
    es.onerror = startPolling
    return () => {
      es.close()
      document.removeEventListener('visibilitychange', shown)
      clearTimeout(soon)
      clearInterval(poll)
    }
  }, [])
  return { version, mode, refresh }
}

// The three views the desk switches between all day; every other status is under "More filters".
const TABS = [[null, 'All'], ['needs_human', 'Needs a person'], ['human', 'Desk has it']] as const
const FILTER_KEYS = ['status', 'reason', 'brand', 'language', 'q'] as const
type Page = { items: ConversationSummary[]; nextCursor: string | null }

function ConversationList({ params, version, set, hrefFor, onStep }: { params: URLSearchParams; version: number; set: SetParams; hrefFor: (id: string) => string; onStep: (id: string) => void }) {
  const query = new URLSearchParams()
  for (const k of FILTER_KEYS) if (params.get(k)) query.set(k, params.get(k)!)
  const path = '/conversations?' + query.toString()
  const list = useFetch<Page>(path, version)
  const brands = useFetch<Brand[]>('/brands')
  const selected = params.get('c')
  const status = params.get('status')

  // Extra pages from "Show more". When a live update brings a new first page, as many rows as were open behind it are loaded again.
  // The old rows stay until then, so the list does not jump under the reader.
  const [more, setMore] = useState<{ items: ConversationSummary[]; cursor: string | null; busy?: boolean; error?: string } | null>(null)
  useEffect(() => setMore(null), [path])
  useEffect(() => {
    if (!more || more.busy || !list.data) return
    const again = async (cursor: string | null) => {
      const rows: ConversationSummary[] = []
      while (cursor && rows.length < more.items.length) {
        const page: Page = await api(path + '&cursor=' + encodeURIComponent(cursor))
        rows.push(...page.items)
        cursor = page.nextCursor
      }
      setMore((now) => (now === more ? { items: rows, cursor } : now))      // unless something else was loaded meanwhile
    }
    again(list.data.nextCursor).catch(() => {})
  }, [list.data])
  const first = new Set(list.data?.items.map((c) => c.id))
  const items = [...(list.data?.items ?? []), ...(more?.items ?? []).filter((c) => !first.has(c.id))]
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

  // Search box: typed text updates the URL after a short pause. A new search looks everywhere, not only in the open tab;
  // a tab or filter pressed afterwards narrows it.
  const [q, setQ] = useState(params.get('q') ?? '')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = setTimeout(() => {
      const now = new URLSearchParams(location.search).get('q') ?? ''
      if (q.trim() !== now) set({ ...(!now && { status: null, reason: null, brand: null, language: null }), q: q.trim() || null })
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
          onStep(next.id)
          document.getElementById('row-' + next.id)?.scrollIntoView({ block: 'nearest' })
        }
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const filtered = FILTER_KEYS.some((k) => params.get(k))
  const inTabs = TABS.some(([value]) => value === status)
  const moreSet = ['reason', 'brand', 'language'].filter((k) => params.get(k)).length + (inTabs ? 0 : 1)
  const [moreOpen, setMoreOpen] = useState(moreSet > 0)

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
        <div className="filter-row" role="group" aria-label="Show">
          {TABS.map(([value, label]) => <button key={label} aria-pressed={status === value} onClick={() => set({ status: value })}>{label}</button>)}
          <button aria-expanded={moreOpen} aria-controls="more-filters" onClick={() => setMoreOpen(!moreOpen)}>Filters{moreSet > 0 && ` (${moreSet})`}</button>
        </div>
        {moreOpen && (
          <div className="select-grid" id="more-filters">
            <Select label="Any status" value={params.get('status')} onChange={(v) => set({ status: v })} options={Object.entries(STATUSES)} />
            <Select label="Any reason" value={params.get('reason')} onChange={(v) => set({ reason: v })} options={Object.entries(REASONS)} />
            <Select label="Any brand" value={params.get('brand')} onChange={(v) => set({ brand: v })} options={(brands.data ?? []).map((b) => [b.brand, b.brand])} />
            <Select label="Any language" value={params.get('language')} onChange={(v) => set({ language: v })} options={Object.entries(LANGS)} />
          </div>
        )}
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

      <div className="list-scroll">
      {list.error && (
        <div className="inline-error banner" role="alert">
          The list didn’t load. {list.error.message} <button className="link" onClick={list.reload}>Try again</button>
        </div>
      )}
      {list.loading && !list.data && !list.error && <ListSkeleton />}
      {!list.loading && !list.error && items.length === 0 && (
        <div className="empty">
          <p>{filtered ? 'Nothing matches.' : 'No failed deliveries yet.'}</p>
          {!filtered && <Link className="btn" href="/demo">Start a demo</Link>}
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
                <span className="clip">{WAITS[c.waitingWhy ?? ''] ?? REASONS[c.reasonCode] ?? c.reasonCode}, {c.brand}, {c.city}</span>
                <time className="when" dateTime={c.waitingSince ?? c.lastMessageAt ?? c.createdAt}>{ago(c.waitingSince ?? c.lastMessageAt ?? c.createdAt)}</time>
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
      </div>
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
        </li>
      ))}
    </ul>
  )
}
