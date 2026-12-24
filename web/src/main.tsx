import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { api, forgetDrafts, signIn } from './api.ts'
import { Link, navigate, useUrl } from './router.tsx'
import { Console } from './Console.tsx'
import { Chat } from './Chat.tsx'
import { Login } from './Login.tsx'
import { Demo } from './Demo.tsx'
import { Settings } from './Settings.tsx'
import { scrolled, useRoom, useSwarm } from './swarm/host.ts'
import { CrashGuard, PageMessage } from './PageMessage.tsx'
import './fonts.css'
import './styles/base.css'
import './styles/login.css'
import './styles/console.css'
import './styles/demo.css'
import './styles/settings.css'
import './styles/chat.css'

function App() {
  const url = useUrl()
  const path = url.pathname
  useRoom(path === '/login' ? 'door' : path === '/' ? 'desk' : null)
  if (path.startsWith('/chat/')) return <Chat token={path.slice('/chat/'.length)} />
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
  const { playing } = useSwarm()
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine)
  useEffect(() => {
    api('/me').then(() => setReady(true), (e: { status?: number; message: string }) => e.status !== 401 && setError(e.message))
  }, [])

  return (
    <div className={path === '/' ? 'desk room' : 'desk'} onScroll={(e) => path === '/' && e.target === e.currentTarget && scrolled(e.currentTarget.scrollTop)}>
      <header className="topbar">
        <a className="skip" href="#main">Skip to content</a>
        <Link className="wordmark" href="/">Dobara</Link>
        <nav aria-label="Main">
          {NAV.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
        </nav>
        <button className="sign-out" onClick={() => { forgetDrafts(); api('/logout', { method: 'POST' }).finally(() => navigate('/login')) }}>Sign out</button>
      </header>
      {!online && <p className="offline" role="status">You’re offline. What you see may be old.</p>}
      {!ready && !error && !playing && <p className="empty" role="status">Loading</p>}
      {/* The page behind it already asks for its data while we wait to hear who this is; it only shows afterwards. */}
      <main id="main" tabIndex={-1} hidden={!ready && !error}>
        {error ? (
          <PageMessage mood="stuck" title="Didn’t load" text={error}><button className="btn primary" onClick={() => location.reload()}>Try again</button></PageMessage>
        ) : path === '/' ? (
          <Console url={url} />
        ) : path === '/demo' ? (
          <Demo id={url.searchParams.get('c')} />
        ) : path === '/settings' ? (
          <Settings />
        ) : (
          <PageMessage title="Page not found" text=""><Link className="btn" href="/">Console</Link></PageMessage>
        )}
      </main>
    </div>
  )
}

const root = document.getElementById('root')!
const app = (
  <StrictMode>
    <CrashGuard>
      <App />
    </CrashGuard>
  </StrictMode>
)
// The page may be one that this browser kept from an earlier visit (see src/server.ts). It is there at once, and only now we ask for the newest.
// If that names other files, there has been an update: start over with it, or, if somebody is busy with this one already, keep the new one for the next visit.
// kept() is in index.html. Of a kept page Chrome and Firefox say that 0 bytes came over the line, Safari 0 or 300. A page just loaded again never counts as
// kept, so this cannot go round in circles.
declare const kept: () => boolean
if (kept())
  fetch(location.href, { cache: 'no-store', priority: 'low' }).then(async (r) => {
    const files = (r.ok && (await r.text()).match(/\/assets\/index-[\w-]+\.\w+/g)) || []
    if (files.every((f) => document.head.innerHTML.includes(f))) return
    if (navigator.userActivation?.hasBeenActive) void fetch(location.href, { cache: 'reload' })
    else location.reload()
  }, () => {})
// Whoever is signed out gets the page with the sign-in form already in it (see door in vite.config.ts), whatever the address was. React takes it over as it stands.
if (root.firstElementChild) {
  if (location.pathname !== '/login') signIn()
  hydrateRoot(root, app)
} else createRoot(root).render(app)
