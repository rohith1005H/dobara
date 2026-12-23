import postgres from 'postgres'
import { readdir, readFile } from 'node:fs/promises'

const url = process.env.DATABASE_URL ?? 'postgres://ndr:ndr@localhost:5433/ndr'
// Both pools together stay within DB_MAX_CONNECTIONS (the free host allows 20). Idle connections stay open for ten
// minutes: a new one costs a handshake and prepares every statement again, which made the first message after a minute
// of silence about 0.3 s slower (measured with an 18 ms round trip). They send nothing while idle.
const total = Number(process.env.DB_MAX_CONNECTIONS ?? 12)
const lockMax = Math.max(2, Math.floor(total / 3))
export const dbStats = { queries: 0 } // the idle test checks that an idle app sends none
const opts = { onnotice: () => {}, idle_timeout: 600, connect_timeout: 10, debug: () => { dbStats.queries++ } }
export const sql = postgres(url, { ...opts, max: total - lockMax })
// Only for the transactions that hold a conversation's row lock. Their inner queries use `sql`,
// so a full lock pool can never starve the queries the lock holders are waiting on.
export const lockSql = postgres(url, { ...opts, max: lockMax })

// Plain SQL files in migrations/, applied once each, in name order. The first query is retried for
// a few seconds, because a suspended free database takes a moment to wake.
export async function migrate() {
  for (let attempt = 1; ; attempt++) {
    try {
      await sql`create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())`
      break
    } catch (e) {
      if (attempt >= 10) throw e
      console.error('database not ready, trying again:', e instanceof Error ? e.message : e)
      await new Promise((r) => setTimeout(r, 1_000))
    }
  }
  const dir = new URL('../migrations/', import.meta.url)
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const [done] = await sql`select 1 from schema_migrations where name = ${name}`
    if (done) continue
    await sql.begin(async (tx) => {
      await tx.unsafe(await readFile(new URL(name, dir), 'utf8'))
      await tx`insert into schema_migrations (name) values (${name})`
    })
  }
}

// Append-only event log. Uses its own statement (not the caller's transaction), so a write
// attempt stays recorded even if the request that made it fails later.
export async function logEvent(conversationId: string | null, type: string, actor: string, text: string | null = null, data: object | null = null) {
  await sql`insert into events (conversation_id, type, actor, text, data) values (${conversationId}, ${type}, ${actor}, ${text}, ${data ? sql.json(data as any) : null})`
}
