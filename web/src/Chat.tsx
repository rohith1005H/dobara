import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { api, fmtTime, scriptLang, CHAT_UI, type ApiError, type Chat as ChatData, type Lang } from './api.ts'
import { Icon } from './icons.tsx'

// Each brand gets a steady colour from its name, so a customer sees the same header every time.
const BRAND_COLOURS = ['#a3442a', '#245c7a', '#8a5a00', '#b0386a', '#4a5568', '#6b4f2a']
const brandColour = (brand: string) => BRAND_COLOURS[[...brand].reduce((n, ch) => n + ch.charCodeAt(0), 0) % BRAND_COLOURS.length]

// The chat's language, read from the bot's first message: its script, or Hinglish words in Roman script.
function chatLang(text: string): Lang {
  const script = scriptLang(text)
  if (script === 'hi' || script === 'ta') return script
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
  // The message being sent right now. ponytail: one at a time, the server handles
  // one message per conversation anyway; queue them here if customers type in bursts.
  const [sending, setSending] = useState<{ text: string; failed?: string } | null>(null)
  const [askStop, setAskStop] = useState(false)
  const log = useRef<HTMLOListElement>(null)

  const ended = chat?.status === 'resolved' || chat?.status === 'closed' || chat?.status === 'opted_out'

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
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
  }, [count, ended])

  const send = async (text: string) => {
    setAskStop(false)
    setSending({ text })
    try {
      setChat(await api<ChatData>(path + '/messages', { method: 'POST', body: { text } }))
      setSending(null)
    } catch (e) {
      setSending({ text, failed: (e as Error).message })
    }
  }

  if (!chat) {
    return (
      <div className="chat">
        <div className="chat-state" role={loadError ? 'alert' : 'status'}>
          {!loadError ? (
            <>
              <span className="skeleton" style={{ width: 220, height: 18 }} />
              <span className="skeleton" style={{ width: 160, height: 18 }} />
            </>
          ) : loadError.status === 404 ? (
            <>
              <Icon name="chat" size={28} />
              <p>This chat link is not valid. Please use the latest link we sent you.</p>
            </>
          ) : (
            <>
              <p>Could not load the chat. Check your connection and try again.</p>
              <button className="btn" onClick={() => location.reload()}>Try again</button>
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

  // Quick replies only when it is the customer's turn. Slots only when the bot just asked about a time.
  const last = chat.messages[chat.messages.length - 1]
  const theirTurn = !ended && !sending && last && last.from !== 'customer'
  const askedSlot = theirTurn && /morning|evening|slot|subah|shaam|सुबह|शाम|காலை|மாலை/i.test(last.text)
  const quick = theirTurn ? [...(askedSlot ? ui.slots : []), ...ui.answers] : []

  return (
    <div className="chat" lang={lang === 'hinglish' ? 'en' : lang} style={{ '--brand-hue': brandColour(chat.brand) } as CSSProperties}>
      <header className="chat-head">
        <span className="avatar" aria-hidden="true">{chat.brand.slice(0, 1).toUpperCase()}</span>
        <div>
          <h1>{chat.brand}</h1>
          <p>{ui.sub} · {chat.customerFirstName}</p>
        </div>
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
              {sending.failed ? (
                <button className="retry" onClick={() => send(sending.text)} title={sending.failed}>
                  {ui.notSent}
                </button>
              ) : (
                <time><Icon name="clock" size={11} /></time>
              )}
            </div>
          </li>
        )}
        {sending && !sending.failed && (
          <li className="chat-item">
            <div className="bubble theirs typing" role="status" aria-label={ui.typing}>
              <span /><span /><span />
            </div>
          </li>
        )}
        {ended && (
          <li className={'chat-ended' + (chat.status === 'opted_out' ? ' opted-out' : '')} role="status">
            <span className="ended-icon"><Icon name={chat.status === 'opted_out' ? 'bellOff' : 'check'} size={22} /></span>
            <b>{chat.status === 'opted_out' ? ui.optedOut : ui.ended}</b>
            <span>{chat.status === 'opted_out' ? ui.optedOutSub : ui.endedSub}</span>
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
            quick.length > 0 && (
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
              if (!text || (sending && !sending.failed)) return
              setDraft('')
              send(text)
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
            <button className="send" disabled={!draft.trim() || (!!sending && !sending.failed)} aria-label={ui.send}>
              <Icon name="send" size={20} />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
