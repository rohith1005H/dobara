import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from './api.ts'
import { Link, navigate, useUrl } from './router.tsx'
import { Console } from './Console.tsx'
import { Chat } from './Chat.tsx'
import { Login, Demo, Settings } from './Pages.tsx'
import './styles.css'

function App() {
  const url = useUrl()
  const path = url.pathname
  if (path.startsWith('/chat/')) return <Chat token={decodeURIComponent(path.slice('/chat/'.length))} />
  if (path === '/login') return <Login next={url.searchParams.get('next') || '/'} />
  return <Desk path={path} url={url} />
}

// Everything the desk sees. Checks the session once; api() sends a 401 to /login.
function Desk({ path, url }: { path: string; url: URL }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    api('/me').then(() => setReady(true), () => {})
  }, [])

  const nav = [
    ['/', 'Console'],
    ['/demo', 'Start a demo'],
    ['/settings', 'Brand settings'],
  ]
  return (
    <div className="desk">
      <header className="topbar">
        <a className="skip" href="#main">Skip to content</a>
        <span className="wordmark">NDR Rescue</span>
        <nav aria-label="Main">
          {nav.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <button
          className="btn quiet"
          onClick={() => api('/logout', { method: 'POST' }).finally(() => navigate('/login'))}
        >
          Sign out
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        {!ready ? (
          <p className="state">Checking your session…</p>
        ) : path === '/' ? (
          <Console url={url} />
        ) : path === '/demo' ? (
          <Demo />
        ) : path === '/settings' ? (
          <Settings />
        ) : (
          <div className="state">
            <h1>Page not found</h1>
            <Link href="/">Go to the console</Link>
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
