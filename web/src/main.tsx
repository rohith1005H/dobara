import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from './api.ts'
import { Link, navigate, useUrl } from './router.tsx'
import { Icon, type IconName } from './icons.tsx'
import { Console } from './Console.tsx'
import { Chat } from './Chat.tsx'
import { Login } from './Login.tsx'
import { Demo, Settings } from './Pages.tsx'
import { Tempo } from './Tempo.tsx'
import './fonts.ts'
import './styles/base.css'
import './styles/route.css'
import './styles/console.css'
import './styles/pages.css'
import './styles/chat.css'

function App() {
  const url = useUrl()
  const path = url.pathname
  if (path.startsWith('/chat/')) return <Chat token={decodeURIComponent(path.slice('/chat/'.length))} />
  if (path === '/login') return <Login next={url.searchParams.get('next') || '/'} />
  return <Desk path={path} url={url} />
}

const NAV: [string, string, IconName][] = [
  ['/', 'Console', 'truck'],
  ['/demo', 'Start a demo', 'phone'],
  ['/settings', 'Brands', 'box'],
]

// Everything the desk sees. Checks the session once; api() sends a 401 to /login.
function Desk({ path, url }: { path: string; url: URL }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    api('/me').then(() => setReady(true), () => {})
  }, [])

  return (
    <div className="desk">
      <header className="topbar">
        <a className="skip" href="#main">Skip to content</a>
        <Link className="wordmark" href="/">
          <Tempo width={44} />
          <span className="wordmark-name">Dobara</span>
          <span className="wordmark-sub">NDR rescue for Dellivery</span>
        </Link>
        <nav aria-label="Main">
          {NAV.map(([href, label, icon]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
              <Icon name={icon} /> <span>{label}</span>
            </Link>
          ))}
        </nav>
        <button className="btn small" onClick={() => api('/logout', { method: 'POST' }).finally(() => navigate('/login'))}>
          Sign out
        </button>
      </header>
      <div className="band" />
      <main id="main" tabIndex={-1}>
        {!ready ? (
          <p className="empty">Checking your session…</p>
        ) : path === '/' ? (
          <Console url={url} />
        ) : path === '/demo' ? (
          <Demo />
        ) : path === '/settings' ? (
          <Settings />
        ) : (
          <div className="empty">
            <h1>No page here</h1>
            <Link className="btn" href="/">Go to the console</Link>
          </div>
        )}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
