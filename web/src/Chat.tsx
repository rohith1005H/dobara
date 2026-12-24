import { useEffect, useRef, useState } from 'react'
import { api, fmtTime, scriptLang, useDraft, useStayAtEnd, CHAT_UI, type ApiError, type Chat as ChatData } from './api.ts'
import { Icon } from './icons.tsx'

const IST = 'Asia/Kolkata'
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: IST })

/** The text with its web addresses as links. */
const withLinks = (text: string) =>
  text.split(/(https?:\/\/[^\s]*[^\s.,;:!?)।])/).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : part))

/** Buttons that answer what the bot has just asked. No question, or one that needs their own words: none. */
function quickReplies({ asks }: ChatData, ui: (typeof CHAT_UI)[keyof typeof CHAT_UI]): string[] {
  if (!asks) return []
  const day = asks.day && (asks.day === dayKey(new Date(Date.now() + 864e5).toISOString()) ? ui.tomorrow
    : new Date(asks.day).toLocaleDateString(ui.locale, { timeZone: 'UTC', weekday: 'long' }))
  const times = day ? [`${day} ${ui.slots.morning.toLowerCase()}`, `${day} ${ui.slots.evening.toLowerCase()}`] : []
  switch (asks.what) {
    case 'day': return times
    case 'pay_or_day': return [ui.payOnline, ...times]
    case 'slot': return (asks.slots ?? []).map((s) => ui.slots[s])
    case 'confirm': case 'still_want': return ui.answers
    case 'change': return ui.change
    case 'opt_out': return ['STOP', ui.answers[1]]
    case 'choice_slot': return ['1', '2', '3']
    case 'choice_cod': case 'choice_cr': return ['1', '2']
    default: return []
  }
}

// The customer's chat at /chat/:token. No login: the random token is the key.
export function Chat({ token }: { token: string }) {
  const path = '/chat/' + encodeURIComponent(token)
  const [chat, setChat] = useState<ChatData | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [draft, setDraft] = useDraft('chat:' + token)
  // What the server does not have yet, oldest first. It goes out one message at a time, in this order. Offline or after an error the rest
  // waits here (and in localStorage, so a reload keeps it) for the internet, or for a tap.
  const unsentKey = 'dobara-unsent:' + token
  const [unsent, setUnsent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(unsentKey) ?? '[]') } catch { return [] }
  })
  const queue = useRef(unsent)
  const busy = useRef(false)
  const [state, setState] = useState<'sending' | 'offline' | 'failed'>('offline')
  const [askStop, setAskStop] = useState(false)
  const log = useRef<HTMLOListElement>(null)

  // Only STOP ends a chat. After "Done" (resolved) or abuse (closed) the server still answers, so the customer can still write.
  const ended = chat?.status === 'opted_out'
  // An answer that was on its way while something newer came is older than what is shown: messages are only ever added.
  const show = (next: ChatData) => setChat((now) => (now && next.messages.length < now.messages.length ? now : next))

  // Load now, then every 5 s while the chat is open, so replies from the desk show up.
  useEffect(() => {
    let live = true
    const load = () =>
      api<ChatData>(path).then(
        (c) => live && !busy.current && (show(c), setLoadError(null)),
        (e: ApiError) => live && setLoadError(e),
      )
    load()
    const timer = ended ? undefined : setInterval(() => document.visibilityState === 'visible' && load(), 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [path, ended])

  const jumpToEnd = useStayAtEnd(log, chat ? chat.messages.length + unsent.length + Number(ended) : 0)

  const remember = (list: string[]) => {
    try {
      if (list.length) localStorage.setItem(unsentKey, JSON.stringify(list))
      else localStorage.removeItem(unsentKey)
    } catch { /* private mode: the list lives only in memory */ }
  }
  const flush = async () => {
    if (busy.current) return
    busy.current = true
    while (queue.current.length && navigator.onLine) {
      setState('sending')
      remember(queue.current.slice(1)) // the first one is as good as sent: after a reload it must not go out twice
      try {
        show(await api<ChatData>(path + '/messages', { method: 'POST', body: { text: queue.current[0] } }))
        queue.current = queue.current.slice(1)
        setUnsent(queue.current)
      } catch {
        if (navigator.onLine) { setState('failed'); break }
      }
    }
    if (!navigator.onLine) setState('offline')
    remember(queue.current)
    busy.current = false
  }
  const send = (text: string) => {
    setAskStop(false)
    jumpToEnd()
    queue.current = [...queue.current, text]
    setUnsent(queue.current)
    void flush()
  }
  const sendRef = useRef(send)
  sendRef.current = send
  // The demo page holds this chat in a frame and can type for the customer. Only our own page, only its parent.
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === parent && typeof e.data?.say === 'string') sendRef.current(e.data.say.slice(0, 1000))
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [])
  useEffect(() => {
    if (chat) void flush()
    const go = () => void flush()
    addEventListener('online', go)
    return () => removeEventListener('online', go)
  }, [!!chat])

  if (!chat) {
    return (
      <div className="chat">
        <div className="chat-state" role={loadError ? 'alert' : 'status'}>
          {!loadError ? (
            <>
              <span className="skeleton" style={{ width: 220, height: 18 }} />
              <span className="skeleton" style={{ width: 160, height: 18 }} />
            </>
          ) : loadError.status === 404 || loadError.status === 410 ? (
            <>
              <h1>{CHAT_UI.en.badLink}</h1>
              <p>{CHAT_UI.en.badLinkSub}</p>
            </>
          ) : (
            <>
              <h1>{CHAT_UI.en.notLoaded}</h1>
              <p>{CHAT_UI.en.notLoadedSub}</p>
              <button className="chat-btn" onClick={() => location.reload()}>{CHAT_UI.en.again}</button>
            </>
          )}
        </div>
      </div>
    )
  }

  const lang = chat.language
  const ui = CHAT_UI[lang]
  const today = dayKey(new Date().toISOString())
  const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString())
  const dayLabel = (iso: string) =>
    dayKey(iso) === today ? ui.today : dayKey(iso) === yesterday ? ui.yesterday
      : new Date(iso).toLocaleDateString(ui.locale, { timeZone: IST, day: 'numeric', month: 'long' })

  // Quick replies only when it is the customer's turn.
  const quick = ended || unsent.length ? [] : quickReplies(chat, ui)
  const tooLong = draft.trim().length > 1000

  return (
    <div className="chat" lang={lang === 'hinglish' ? 'en' : lang}>
      <title>{chat.brand}</title>
      <header className="chat-head">
        <h1>{chat.brand}</h1>
        <p>{ui.sub}</p>
      </header>

      <ol className="chat-log" ref={log} aria-live="polite" aria-label="Messages">
        {chat.messages.map((m, i) => (
          <li key={m.id} className="chat-item">
            {(i === 0 || dayKey(chat.messages[i - 1].at) !== dayKey(m.at)) && <span className="chat-day">{dayLabel(m.at)}</span>}
            <div className={'bubble ' + (m.from === 'customer' ? 'mine' : 'theirs')}>
              {m.from === 'human' && <span className="bubble-who">{ui.team}</span>}
              <p lang={scriptLang(m.text)}>{m.from === 'customer' ? m.text : withLinks(m.text)}</p>
              <time dateTime={m.at}>{fmtTime(m.at)}</time>
            </div>
          </li>
        ))}
        {unsent.map((text, i) => (
          <li key={'unsent' + i} className="chat-item">
            <div className={'bubble mine' + (state === 'failed' ? ' failed' : ' pending')}>
              <p lang={scriptLang(text)}>{text}</p>
              {state === 'sending' ? (
                <time>…</time>
              ) : i < unsent.length - 1 ? null : state === 'offline' ? (
                <span className="bubble-note" role="status">{ui.offline}</span>
              ) : (
                <button className="retry" onClick={flush}>{ui.notSent}</button>
              )}
            </div>
          </li>
        ))}
        {unsent.length > 0 && state === 'sending' && (
          <li className="chat-item">
            <div className="bubble theirs typing" role="status" aria-label={ui.typing}>
              <span /><span /><span />
            </div>
          </li>
        )}
        {ended && (
          <li className="chat-ended" role="status">
            <b>{ui.optedOut}</b>
            <span>{ui.optedOutSub}</span>
          </li>
        )}
      </ol>

      {!ended && (
        <div className="chat-bottom">
          {chat.waitsForTeam && <p className="chat-note" role="status">{ui.waiting}</p>}
          {askStop ? (
            <div className="stop-ask" role="group" aria-label={ui.stopAsk}>
              <span>{ui.stopAsk}</span>
              <button className="quick danger" onClick={() => send('STOP')}>{ui.stopYes}</button>
              <button className="quick" onClick={() => setAskStop(false)}>{ui.cancel}</button>
            </div>
          ) : (
            <div className="quick-row">
              {quick.map((q) => (
                <button key={q} className="quick" onClick={() => send(q)}>{q}</button>
              ))}
              <button className="stop-link" onClick={() => setAskStop(true)}>{ui.stop}</button>
            </div>
          )}
          {tooLong && <p className="chat-note alarm" role="alert">{ui.tooLong}</p>}
          <form
            className="chat-compose"
            onSubmit={(e) => {
              e.preventDefault()
              const text = draft.trim()
              if (!text || tooLong) return
              setDraft('')
              send(text)
            }}
          >
            <textarea
              rows={1}
              value={draft}
              placeholder={ui.placeholder}
              aria-label={ui.placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends on a keyboard; never while an Indic keyboard is still composing a word.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }
              }}
            />
            <button className="send" disabled={!draft.trim() || tooLong} aria-label={ui.send}>
              <Icon name="send" size={20} />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
