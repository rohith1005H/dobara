import { useEffect, useRef, useState } from 'react'
import { api, fmtTime, scriptLang, CHAT_UI, type ApiError, type Chat as ChatData } from './api.ts'

// The customer's chat at /chat/:token. No login: the random token is the key.
export function Chat({ token }: { token: string }) {
  const path = '/chat/' + encodeURIComponent(token)
  const [chat, setChat] = useState<ChatData | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [draft, setDraft] = useState('')
  // The message being sent right now. ponytail: one at a time, the server handles
  // one message per conversation anyway; queue them here if customers type in bursts.
  const [sending, setSending] = useState<{ text: string; failed?: string } | null>(null)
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
  }, [count])

  const send = async (text: string) => {
    setSending({ text })
    try {
      setChat(await api<ChatData>(path + '/messages', { method: 'POST', body: { text } }))
      setSending(null)
    } catch (e) {
      setSending({ text, failed: (e as Error).message })
    }
  }

  // Screen words follow the script the bot writes in; Hinglish and English use the English set.
  const firstAgent = chat?.messages.find((m) => m.from === 'agent')?.text ?? ''
  const lang = scriptLang(firstAgent)
  const ui = lang === 'hi' || lang === 'ta' ? CHAT_UI[lang] : CHAT_UI.en

  if (!chat) {
    return (
      <div className="chat">
        <div className="chat-state" role={loadError ? 'alert' : 'status'}>
          {!loadError
            ? 'Loading…'
            : loadError.status === 404
              ? 'This chat link is not valid. Please use the latest link we sent you.'
              : 'Could not load the chat. Check your connection and try again.'}
          {loadError && loadError.status !== 404 && (
            <button className="btn" onClick={() => location.reload()}>Try again</button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="chat" lang={lang ?? 'en'}>
      <header className="chat-head">
        <span className="avatar" aria-hidden="true">{chat.brand.slice(0, 1).toUpperCase()}</span>
        <div>
          <h1>{chat.brand}</h1>
          <p>{ui.sub}</p>
        </div>
      </header>

      <ol className="chat-log" ref={log} aria-live="polite" aria-label="Messages">
        <li className="chat-note">{ui.intro}</li>
        {chat.messages.map((m) => (
          <li key={m.id} className={'bubble ' + (m.from === 'customer' ? 'mine' : 'theirs')}>
            {m.from === 'human' && <span className="bubble-who">{ui.team}</span>}
            <p lang={scriptLang(m.text)}>{m.text}</p>
            <time dateTime={m.at}>{fmtTime(m.at)}</time>
          </li>
        ))}
        {sending && (
          <li className={'bubble mine' + (sending.failed ? ' failed' : ' pending')}>
            <p lang={scriptLang(sending.text)}>{sending.text}</p>
            {sending.failed ? (
              <button className="retry" onClick={() => send(sending.text)} title={sending.failed}>
                {ui.notSent}
              </button>
            ) : (
              <time>…</time>
            )}
          </li>
        )}
        {sending && !sending.failed && (
          <li className="bubble theirs typing" aria-label={ui.typing}>
            <span /><span /><span />
          </li>
        )}
      </ol>

      {ended ? (
        <p className={'chat-ended' + (chat.status === 'opted_out' ? ' opted-out' : '')} role="status">
          {chat.status === 'opted_out' ? ui.optedOut : ui.ended}
        </p>
      ) : (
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
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M4 12l16-8-6 16-2.5-6.5z" fill="currentColor" />
            </svg>
          </button>
        </form>
      )}
    </div>
  )
}
