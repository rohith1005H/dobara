// One process: API, outbox worker, reminder timer, NDR poller.
import { serve } from '@hono/node-server'
import { app } from './server.ts'
import { migrate } from './db.ts'
import { pollOnce, runOutbox, runTimers } from './conversation.ts'

if (!process.env.ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set; refusing to start without a desk password.')
  process.exit(1)
}
await migrate()

// Runs `job` every `ms`, never two at once, and keeps going after an error.
function every(ms: number, name: string, job: () => Promise<unknown>) {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try { await job() } catch (e) { console.error(`${name} failed:`, e instanceof Error ? e.message : e) } finally { busy = false }
  }
  setInterval(tick, ms)
  void tick()
}
every(15_000, 'outbox', runOutbox)
every(60_000, 'timers', () => runTimers())
if (process.env.POLLER === '1') every(Number(process.env.POLL_MINUTES ?? 10) * 60_000, 'poller', () => pollOnce())

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: app.fetch, port }, () => console.log(`listening on :${port}`))
