import postgres from 'postgres'
import { readdir, readFile } from 'node:fs/promises'

const url = process.env.DATABASE_URL ?? 'postgres://ndr:ndr@localhost:5433/ndr'
export const sql = postgres(url, { onnotice: () => {} })
// Only for the transactions that hold a conversation's row lock. Their inner queries use `sql`,
// so a full lock pool can never starve the queries the lock holders are waiting on.
export const lockSql = postgres(url, { max: 8, onnotice: () => {} })

// Plain SQL files in migrations/, applied once each, in name order.
export async function migrate() {
  await sql`create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())`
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
