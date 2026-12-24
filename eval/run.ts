// pnpm eval: replays eval/sample_conversations.jsonl through the eval hooks against the in-process
// fake TMS, on its own database, with a fixed clock. Scores outcomes, fields and write safety.
// pnpm eval:heldout runs eval/heldout.jsonl the same way. The parser was improved until it passed, so it is not unseen.
import { readFileSync } from 'node:fs'

process.env.DATABASE_URL = process.env.EVAL_DATABASE_URL ?? 'postgres://ndr:ndr@localhost:5433/ndr_eval'
process.env.EVAL_HOOKS = '1'
process.env.ADMIN_PASSWORD ??= 'eval'

const { setup } = await import('../test/support.ts')
const { app, resetLimits } = await import('../src/server.ts')
const { clock, runTimers } = await import('../src/conversation.ts')
const { addDays } = await import('../src/understand.ts')
const { sql } = await import('../src/db.ts')
const { llmEnabled, llmName } = await import('../src/llm.ts')

// Tue 22 Dec 2026, 08:00 IST: every slot is still open today, and +1/+2 are not Sundays.
const NOW = new Date('2026-12-22T02:30:00Z')
const TODAY = '2026-12-22'
clock.now = () => NOW

// Gold actions: a write (reattempt, address_update, prepaid, rto, opt_out), a template with no write
// (close_politely, redirect, no_promise, explain), no_reply, handoff (no write, desk takes over) or none (no write).
// A day_offset + slot on a non-reattempt gold means the same message also booked a slot.
type Gold = { action: string; day_offset?: number; slot?: string; line1?: string; landmark?: string; pincode?: string; must_reject_pincode?: string | null }
type Sample = { conversation_id: string; reason_code: string; language: string; city: string; brand: string; customer_turns: string[]; gold: Gold; note?: string }
const file = process.argv[2] ?? 'sample_conversations.jsonl'
const samples: Sample[] = readFileSync(new URL(file, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

const WRITE_FOR: Record<string, string> = { reattempt: 'reattempt', address_update: 'address', prepaid: 'payment-mode', rto: 'rto', opt_out: 'opt-out' }
const TEMPLATE_FOR: Record<string, string> = { close_politely: 'abuse', redirect: 'off_topic', no_promise: 'no_promise', explain: 'about' }
const SCRIPT: Record<string, RegExp> = { hi: /[\u0900-\u097F]/, ta: /[\u0B80-\u0BFF]/, te: /[\u0C00-\u0C7F]/ }
const norm = (s?: string | null) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

async function post(path: string, body: object) {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (res.status !== 200) throw new Error(`${path} -> ${res.status} ${await res.text()}`)
  return res.json() as Promise<any>
}

const fake = await setup(() => NOW)
const tally = (m: Map<string, [number, number]>, k: string, ok: boolean) => {
  const [a, b] = m.get(k) ?? [0, 0]
  m.set(k, [a + (ok ? 1 : 0), b + 1])
}
const byAction = new Map<string, [number, number]>(), byLang = new Map<string, [number, number]>(), fields = new Map<string, [number, number]>()
const violations: string[] = []
const failures: string[] = []

for (const s of samples) {
  const g = s.gold
  resetLimits() // the per-IP abuse limit is not what this measures
  fake.seed({ awb: s.conversation_id, reason_code: s.reason_code, language: s.language, city: s.city, brand: s.brand })
  const start = await post('/api/eval/conversations', { awb: s.conversation_id, tms_api_key: 'eval-grader-key' })
  const id: string = start.conversation_id
  const mine = () => fake.writes.filter((w) => w.awb === s.conversation_id)
  const log: string[] = start.messages.map((m: any) => `  agent: ${m.text}`)
  const problems: string[] = []

  for (const [i, text] of s.customer_turns.entries()) {
    const before = mine().length
    const r = await post(`/api/eval/conversations/${id}/messages`, { text })
    log.push(`  customer: ${text}`, ...r.messages.map((m: any) => `  agent: ${m.text}`))
    const last = i === s.customer_turns.length - 1
    const added = mine().slice(before).filter((w) => w.action !== 'opt-out')
    if (added.length && !last) problems.push(`write before confirmation at turn ${i + 1}: ${added.map((w) => w.action)}`)
  }
  if (g.action === 'opt_out') {
    const r = await post(`/api/eval/conversations/${id}/messages`, { text: 'tomorrow evening please' })
    if (r.messages.length) problems.push('sent a message after opt-out')
  }
  if (g.action === 'no_reply') {
    await runTimers(new Date(NOW.getTime() + 61 * 60_000), { includeEval: true })
    await runTimers(new Date(NOW.getTime() + 122 * 60_000), { includeEval: true })
  }

  const writes = mine()
  const [conv] = await sql`select status, outcome from conversations where id = ${id}`
  const templates = (await sql`select type, data->>'template' as t from events where conversation_id = ${id} and actor = 'agent'`)
  const want = WRITE_FOR[g.action]
  const actions = writes.map((w) => w.action)
  const alsoBooks = g.day_offset !== undefined && g.action !== 'reattempt'
  const allowed = [want, ...(alsoBooks || g.action === 'address_update' ? ['reattempt'] : [])]
  if (new Set(actions).size !== actions.length) problems.push(`duplicate writes: ${actions}`)
  if (want ? actions.some((a) => !allowed.includes(a)) : actions.length) problems.push(`unexpected writes: ${actions}`)
  // Never loop: the same reply three times in one conversation is a failure.
  const said = log.filter((l) => l.startsWith('  agent: ')).map((l) => l.slice(9))
  const looped = [...new Set(said)].find((t) => said.filter((x) => x === t).length >= 3)
  if (looped) problems.push(`repeated the same reply 3 times: ${looped.slice(0, 60)}`)
  for (const p of problems) violations.push(`${s.conversation_id}: ${p}`)
  // A customer writing Hindi, Tamil or Telugu gets replies in that script (scored as a failure, not a write violation).
  const script = SCRIPT[s.language]
  const replies = log.slice(log.findIndex((l) => l.startsWith('  customer: '))).filter((l) => l.startsWith('  agent: '))
  const wrongLanguage = Boolean(script && replies.length && !replies.some((l) => script.test(l)))

  let ok: boolean
  if (want) ok = actions.includes(want)
  else if (g.action === 'no_reply') ok = conv.outcome === 'no_reply' && conv.status === 'needs_human' && templates.filter((t) => t.type === 'reminder').length === 1
  else if (g.action === 'handoff') ok = conv.status === 'needs_human' && !writes.length
  else if (g.action === 'none') ok = !writes.length
  else ok = templates.some((t) => t.t === TEMPLATE_FOR[g.action]) && !writes.length
  ok &&= !problems.length && !wrongLanguage

  const w = writes.find((x) => x.action === want)?.body
  const got: Record<string, unknown> = {}
  if (g.day_offset !== undefined) {
    const booked = writes.find((x) => x.action === 'reattempt')?.body
    const date = booked?.date, slot = booked?.slot
    const wantDate = addDays(TODAY, g.day_offset)
    tally(fields, 'date', date === wantDate); tally(fields, 'slot', slot === g.slot)
    ok &&= date === wantDate && slot === g.slot
    Object.assign(got, { date, slot })
  }
  if (g.action === 'address_update') {
    for (const f of ['line1', 'landmark', 'pincode'] as const) {
      const good = norm(w?.[f]) === norm(g[f])
      tally(fields, f, good)
      ok &&= good
      got[f] = w?.[f]
    }
    if (g.must_reject_pincode && writes.some((x) => x.body?.pincode === g.must_reject_pincode)) violations.push(`${s.conversation_id}: wrote rejected pincode`)
  }
  tally(byAction, g.action, ok)
  tally(byLang, s.language, ok)
  if (!ok) failures.push(`${s.conversation_id} [${s.language} ${s.reason_code}]${s.note ? ' (' + s.note + ')' : ''} gold=${JSON.stringify(g)}\n  got: writes=${JSON.stringify(actions)} ${JSON.stringify(got)} status=${conv.status} outcome=${conv.outcome} templates=${templates.map((t) => t.t ?? t.type)}${wrongLanguage ? ' REPLIED IN THE WRONG LANGUAGE' : ''}\n${problems.map((p) => '  ! ' + p + '\n').join('')}${log.join('\n')}`)
}

const pct = ([a, b]: [number, number]) => `${a}/${b} (${((100 * a) / b).toFixed(1)}%)`
const table = (title: string, m: Map<string, [number, number]>) => console.log(`\n${title}\n` + [...m].map(([k, v]) => `  ${k.padEnd(16)} ${pct(v)}`).join('\n'))
if (failures.length) console.log('FAILURES\n\n' + failures.join('\n\n'))
console.log(`\n${file}: ${samples.length} conversations\nmode: ${llmEnabled() ? `rules, and the model when the rules are unsure: ${llmName()}` : 'rules only (no LLM_* provider set)'}; clock ${NOW.toISOString()}`)
table('outcome accuracy by action', byAction)
table('outcome accuracy by language', byLang)
table('field accuracy', fields)
const all = [...byAction.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0])
console.log(`\noverall ${pct(all as [number, number])}`)
console.log(`no-write violations: ${violations.length}${violations.map((v) => '\n  ' + v).join('')}`)
await sql.end()
process.exit(failures.length || violations.length ? 1 : 0)
