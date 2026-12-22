import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from './api.ts'
import { Link, navigate, useUrl } from './router.tsx'
import { Console } from './Console.tsx'
import { Chat } from './Chat.tsx'
import { Login } from './Login.tsx'
import { Demo } from './Demo.tsx'
import { Settings } from './Settings.tsx'
import { CrashGuard, PageMessage } from './PageMessage.tsx'
import { Wordmark } from './art/Wordmark.tsx'
import './fonts.ts'
import './styles/base.css'
import './styles/login.css'
import './styles/route.css'
import './styles/console.css'
import './styles/demo.css'
import './styles/settings.css'
import './styles/chat.css'

function App() {
  const url = useUrl()
  const path = url.pathname
  if (path.startsWith('/chat/')) return <Chat token={decodeURIComponent(path.slice('/chat/'.length))} />
  if (path === '/login') return <Login next={url.searchParams.get('next') || '/'} />
  return <Desk path={path} url={url} />
}

const NAV = [
  ['/', 'Console'],
  ['/demo', 'Start a demo'],
  ['/settings', 'Brands'],
]

const subscribeOnline = (cb: () => void) => {
  addEventListener('online', cb)
  addEventListener('offline', cb)
  return () => {
    removeEventListener('online', cb)
    removeEventListener('offline', cb)
  }
}

// Everything the desk sees. Checks the session once; api() sends a 401 to /login.
function Desk({ path, url }: { path: string; url: URL }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine)
  useEffect(() => {
    api('/me').then(() => setReady(true), (e: { status?: number; message: string }) => e.status !== 401 && setError(e.message))
  }, [])

  return (
    <div className="desk">
      <header className="topbar">
        <a className="skip" href="#main">Skip to content</a>
        <Link className="wordmark" href="/"><Wordmark height={42} /></Link>
        <nav aria-label="Main">
          {NAV.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
        </nav>
        <button className="sign-out" onClick={() => api('/logout', { method: 'POST' }).finally(() => navigate('/login'))}>Sign out</button>
      </header>
      {!online && <p className="offline" role="status">You’re offline. What you see may be old; it catches up when the connection is back.</p>}
      <main id="main" tabIndex={-1}>
        {error ? (
          <PageMessage mood="stuck" title="The desk won’t open" text={error}><button className="btn primary" onClick={() => location.reload()}>Try again</button></PageMessage>
        ) : !ready ? (
          <p className="empty" role="status">Opening the desk…</p>
        ) : path === '/' ? (
          <Console url={url} />
        ) : path === '/demo' ? (
          <Demo />
        ) : path === '/settings' ? (
          <Settings />
        ) : (
          <PageMessage mood="returning" title="Wrong address" text="There’s no page here. Even we can’t redeliver this one."><Link className="btn primary" href="/">Go to the console</Link></PageMessage>
        )}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashGuard>
      <App />
    </CrashGuard>
  </StrictMode>,
)
