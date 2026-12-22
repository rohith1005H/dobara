// One process: API, outbox worker, reminder timer, and (optional) NDR poller.
import { serve } from '@hono/node-server'
import { app } from './server.ts'
import { migrate } from './db.ts'
import { pollOnce, startBackground, stopBackground } from './conversation.ts'

// Secrets that must survive restarts in production: a new SESSION_SECRET logs the desk out, a new
// EVAL_KEY_SECRET makes stored eval keys unreadable. Neither may change while the app is live.
const required = ['ADMIN_PASSWORD', ...(process.env.NODE_ENV === 'production' ? ['SESSION_SECRET', 'EVAL_KEY_SECRET'] : [])]
const missing = required.filter((k) => !process.env[k])
if (missing.length) {
  console.error(`Refusing to start: set ${missing.join(', ')}.`)
  process.exit(1)
}
await migrate() // retries while a suspended database wakes
startBackground() // finishes pending writes and due reminders, then sleeps until something is due

// The poller is off by default: it reads the TMS feed and keeps the database awake.
let polling: Promise<unknown> = Promise.resolve()
const poller = process.env.POLLER === '1'
  ? setInterval(() => {
    polling = polling.then(() => pollOnce()).catch((e) => console.error('poller failed:', e instanceof Error ? e.message : e))
  }, Number(process.env.POLL_MINUTES ?? 10) * 60_000)
  : undefined

const port = Number(process.env.PORT ?? 3000)
const server = serve({ fetch: app.fetch, port }, () => console.log(`listening on :${port}`))

// On a deploy or a sleep: stop taking work, let in-flight messages and writes finish (up to 25 s), exit.
async function shutdown() {
  clearInterval(poller)
  server.close()
  await Promise.race([stopBackground(25_000), polling])
  console.log('stopped')
  process.exit(0)
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
