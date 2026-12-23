// One process: API, outbox worker, reminder timer, and the TMS feed watch.
import { serve } from '@hono/node-server'
import { app } from './server.ts'
import { migrate } from './db.ts'
import { checkFeed, startBackground, stopBackground } from './conversation.ts'
import { parseRules } from './understand.ts'

// Secrets that must survive restarts in production: a new SESSION_SECRET logs the desk out, a new
// EVAL_KEY_SECRET makes stored eval keys unreadable. Neither may change while the app is live.
const required = ['ADMIN_PASSWORD', ...(process.env.NODE_ENV === 'production' ? ['SESSION_SECRET', 'EVAL_KEY_SECRET'] : [])]
const missing = required.filter((k) => !process.env[k])
if (missing.length) {
  console.error(`Refusing to start: set ${missing.join(', ')}.`)
  process.exit(1)
}
// In the container this is process 1, which ignores a signal it has no handler for. Until the app runs there is nothing to finish.
let stop: () => unknown = () => process.exit(0)
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => stop())

await migrate() // retries while a suspended database wakes
startBackground() // finishes pending writes and due reminders, then sleeps until something is due

// Feed watch (conversation.ts checkFeed): one TMS call every FEED_CHECK_MINUTES, on whenever TMS_API_KEY is set.
// It finds new failed deliveries in time, and its outbound call keeps a free host from sleeping. FEED_WATCH=0 turns it off.
let polling: Promise<unknown> = Promise.resolve()
const watch = () => { polling = polling.then(() => checkFeed()).catch((e) => console.error('feed check failed:', e instanceof Error ? e.message : e)) }
const watching = Boolean(process.env.TMS_API_KEY) && process.env.FEED_WATCH !== '0'
if (watching) watch() // the first check after a start reads the feed (cap and 48-hour rule apply)
const feedTimer = watching ? setInterval(watch, Number(process.env.FEED_CHECK_MINUTES ?? 4) * 60_000) : undefined

// The word patterns are compiled on first use (once per kind of script), so a customer's first message need not wait for it.
for (const text of ['kal', 'kal', 'நாளை', 'நாளை']) parseRules(text, { city: '', brand: '', name: '', now: new Date() })

const port = Number(process.env.PORT ?? 3000)
const server = serve({ fetch: app.fetch, port }, () => console.log(`listening on :${port}`))

// On a deploy or a sleep: stop taking work, let in-flight messages and writes finish (up to 25 s), exit.
stop = async () => {
  stop = () => {} // a second signal must not cut short what is still finishing
  clearInterval(feedTimer)
  server.close()
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
  // Both, not whichever ends first; then a moment for the last replies to leave.
  await Promise.race([Promise.all([stopBackground(25_000), polling]).then(() => pause(300)), pause(25_000)])
  console.log('stopped')
  process.exit(0)
}
