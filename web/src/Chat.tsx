import { useEffect, useRef, useState } from 'react'
import { api, fmtTime, scriptLang, CHAT_UI, type ApiError, type Chat as ChatData, type Lang } from './api.ts'
import { Icon } from './icons.tsx'

// The chat's language, read from the bot's first message: its script, or Hinglish words in Roman script.
function chatLang(text: string): Lang {
  const script = scriptLang(text)
  if (script) return script
  return /\b(aap|aapka|hai|nahi|kya|theek|kal)\b/i.test(text) ? 'hinglish' : 'en'
}

const IST = 'Asia/Kolkata'
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: IST })

// The customer's chat at /chat/:token. No login: the random token is the key.
export function Chat({ token }: { token: string }) {
  const path = '/chat/' + encodeURIComponent(token)
  const [chat, setChat] = useState<ChatData | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [draft, setDraft] = useState('')
  // The message being sent right now. Known limit: one at a time, the server handles
  // one message per conversation anyway; queue them here if customers type in bursts.
  // Offline, the message waits here (and in localStorage, so a reload keeps it) and goes out when the phone is back online.
  const queueKey = 'dobara-queue:' + token
  const [sending, setSending] = useState<{ text: string; failed?: string; queued?: boolean } | null>(() => {
    try {
      const text = localStorage.getItem(queueKey)
      return text ? { text, queued: true } : null
    } catch {
      return null
    }
  })
  const [askStop, setAskStop] = useState(false)
  const log = useRef<HTMLOListElement>(null)

  // Only STOP ends a chat. After "Done" (resolved) or abuse (closed) the server still answers, so the customer can still write.
  const ended = chat?.status === 'opted_out'

  // Load now, then every 5 s while the chat is open, so replies from the desk show up.
  useEffect(() => {
    let live = true
    const load = () =>
      api<ChatData>(path).then(
        (c) => live && (setChat(c), setLoadError(null)),
        (e: ApiError) => live && setLoadError(e),
      )
    load()
    const timer = ended ? undefined : setInterval(() => document.visibilityState === 'visible' && load(), 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [path, ended])

  const count = (chat?.messages.length ?? 0) + (sending ? 1 : 0)
  // Down to the last message, and again when a font arrives after it: the lines then take another height.
  useEffect(() => {
    const end = () => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
    end()
    document.fonts.addEventListener('loadingdone', end)
    return () => document.fonts.removeEventListener('loadingdone', end)
  }, [count, ended])

  const remember = (text: string | null) => {
    try {
      if (text) localStorage.setItem(queueKey, text)
      else localStorage.removeItem(queueKey)
    } catch { /* private mode: the queue lives only in memory */ }
  }
  const send = async (text: string) => {
    setAskStop(false)
    if (!navigator.onLine) {
      remember(text)
      setSending({ text, queued: true })
      return
    }
    setSending({ text })
    try {
      setChat(await api<ChatData>(path + '/messages', { method: 'POST', body: { text } }))
      setSending(null)
      remember(null)
    } catch (e) {
      if (!navigator.onLine) {
        remember(text)
        setSending({ text, queued: true })
      } else setSending({ text, failed: (e as Error).message })
    }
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
  const queued = sending?.queued ? sending.text : null
  useEffect(() => {
    if (!queued) return
    const go = () => sendRef.current(queued)
    if (navigator.onLine && chat) go()
    addEventListener('online', go)
    return () => removeEventListener('online', go)
  }, [queued, !!chat])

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

  const lang = chatLang(chat.messages.find((m) => m.from === 'agent')?.text ?? '')
  const ui = CHAT_UI[lang]
  const today = dayKey(new Date().toISOString())
  const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString())
  const dayLabel = (iso: string) =>
    dayKey(iso) === today ? ui.today : dayKey(iso) === yesterday ? ui.yesterday
      : new Date(iso).toLocaleDateString(ui.locale, { timeZone: IST, day: 'numeric', month: 'long' })

  // Quick replies only when it is the customer's turn. Slots when the bot just asked about a time. Yes and No when it asks for
  // the word itself ("Reply YES") or whether they still want the order, not under open questions such as "Which day?".
  const last = chat.messages[chat.messages.length - 1]
  const theirTurn = !ended && !sending && last && last.from !== 'customer'
  const asking = theirTurn && chat.status !== 'resolved' && chat.status !== 'closed'
  const askedSlot = asking && /morning|evening|slot|subah|shaam|सुबह|शाम|காலை|மாலை|ఉదయం|సాయంత్రం/i.test(last.text)
  // The bot follows the customer's language, so its "Reply YES" may be in another one than the first message.
  const says = asking && last.text.toLowerCase().split(' ')
  const answers = says && Object.values(CHAT_UI).find((u) => says.includes(u.answers[0].toLowerCase()))?.answers
  const stillWant = asking && (/still want (it|this order)\?|abhi bhi chahiye\?|अब भी चाहिए\?|இன்னும் வேண்டுமா\?|ఇంకా కావాలా\?/i.test(last.text))
  const quick = [...(askedSlot ? ui.slots : []), ...(answers || (stillWant ? ui.answers : []))]

  return (
    <div className="chat" lang={lang === 'hinglish' ? 'en' : lang}>
      <title>{chat.brand}</title>
      <header className="chat-head">
        <h1>{chat.brand}</h1>
        <p>{ui.sub}</p>
      </header>

      <ol className="chat-log" ref={log} aria-live="polite" aria-label="Messages">
        <li className="chat-note">{ui.intro}</li>
        {chat.messages.map((m, i) => (
          <li key={m.id} className="chat-item">
            {(i === 0 || dayKey(chat.messages[i - 1].at) !== dayKey(m.at)) && <span className="chat-day">{dayLabel(m.at)}</span>}
            <div className={'bubble ' + (m.from === 'customer' ? 'mine' : 'theirs')}>
              {m.from === 'human' && <span className="bubble-who">{ui.team}</span>}
              <p lang={scriptLang(m.text)}>{m.text}</p>
              <time dateTime={m.at}>{fmtTime(m.at)}</time>
            </div>
          </li>
        ))}
        {sending && (
          <li className="chat-item">
            <div className={'bubble mine' + (sending.failed ? ' failed' : ' pending')}>
              <p lang={scriptLang(sending.text)}>{sending.text}</p>
              {sending.queued ? (
                <span className="bubble-note" role="status">{ui.offline}</span>
              ) : sending.failed ? (
                <button className="retry" onClick={() => send(sending.text)} title={sending.failed}>
                  {ui.notSent}
                </button>
              ) : (
                <time>…</time>
              )}
            </div>
          </li>
        )}
        {sending && !sending.failed && !sending.queued && (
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
          {askStop ? (
            <div className="stop-ask" role="group" aria-label={ui.stopAsk}>
              <span>{ui.stopAsk}</span>
              <button className="quick danger" onClick={() => send('STOP')}>{ui.stopYes}</button>
              <button className="quick" onClick={() => setAskStop(false)}>{ui.cancel}</button>
            </div>
          ) : (
            theirTurn && (
              <div className="quick-row">
                {quick.map((q) => (
                  <button key={q} className="quick" onClick={() => send(q)}>{q}</button>
                ))}
                <button className="stop-link" onClick={() => setAskStop(true)}>{ui.stop}</button>
              </div>
            )
          )}
          <form
            className="chat-compose"
            onSubmit={(e) => {
              e.preventDefault()
              const text = draft.trim()
              if (!text || (sending && !sending.failed && !sending.queued)) return
              setDraft('')
              send(sending?.queued ? sending.text + '\n' + text : text)
            }}
          >
            <textarea
              rows={1}
              value={draft}
              maxLength={1000}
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
            <button className="send" disabled={!draft.trim() || (!!sending && !sending.failed && !sending.queued)} aria-label={ui.send}>
              <Icon name="send" size={20} />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
