// Whole conversations through the eval hooks, against Postgres (ndr_test) and the fake TMS.
import { describe, it, expect, beforeEach } from 'vitest'
import { setup } from './support.ts'
import { app } from '../src/server.ts'
import { clock, forgetEvalKeys, handleCustomerMessage, runOutbox, runTimers } from '../src/conversation.ts'
import { tmsConfig } from '../src/tms.ts'
import { newState } from '../src/engine.ts'
import { setHuman } from '../src/conversation.ts'
import { llmConfig } from '../src/llm.ts'
import { sql } from '../src/db.ts'

const NOW = new Date('2026-12-22T03:30:00Z') // Tue 09:00 IST
clock.now = () => NOW
let fake: Awaited<ReturnType<typeof setup>>
beforeEach(async () => {
  fake = await setup(() => NOW)
  await sql`truncate eval_keys`
})

const post = async (path: string, body: object) => {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  expect(res.status).toBe(200)
  return res.json() as Promise<any>
}
async function start(seed: Parameters<typeof fake.seed>[0]) {
  const { awb } = fake.seed(seed)
  const r = await post('/api/eval/conversations', { awb, tms_api_key: 'grader-key' })
  const say = async (text: string) => ((await post(`/api/eval/conversations/${r.conversation_id}/messages`, { text })).messages as { text: string }[]).map((m) => m.text)
  return { awb, id: r.conversation_id as string, opener: r.messages, say }
}
async function login() {
  const res = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-password' }) })
  return res.headers.get('set-cookie')!.split(';')[0]
}
const status = async (id: string) => (await sql`select status, outcome from conversations where id = ${id}`)[0]

describe('conversation flow', () => {
  it('books a re-attempt only after the yes', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    expect(c.opener).toHaveLength(1)
    await c.say('kal shaam ko aana')
    expect(fake.writes).toHaveLength(0)
    const done = await c.say('haan')
    expect(fake.writes).toEqual([{ awb: c.awb, action: 'reattempt', body: { date: '2026-12-23', slot: 'evening' }, key: expect.stringMatching(new RegExp(`^${c.id}:reattempt:1:[0-9a-f]{8}$`)) }])
    expect(done).toHaveLength(1)
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  })

  it('sends nothing after an opt-out, records it in the TMS, and the desk cannot message', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    expect(await c.say('STOP')).toHaveLength(1) // the one acknowledgement
    expect(fake.writes.map((w) => w.action)).toEqual(['opt-out'])
    expect(await c.say('tomorrow evening please')).toEqual([])
    await runTimers(new Date(NOW.getTime() + 5 * 3600_000))
    expect(fake.writes.map((w) => w.action)).toEqual(['opt-out'])
    const [{ n }] = await sql`select count(*)::int as n from events where conversation_id = ${c.id} and actor = 'agent'`
    expect(n).toBe(2) // opener + acknowledgement
  })

  it('a lost response and a TMS outage end in exactly one write, sent later with the same key', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push('lose', '500', '500', '500', '500', '500') // applied, then every retry in this request fails
    const reply = await c.say('yes')
    expect(reply).toEqual([expect.stringContaining("We're finalising this")]) // never "done"
    expect(await status(c.id)).toMatchObject({ outcome: null })

    // The outbox row survives a restart; the worker sends it again with the key it was stored with.
    await sql`update outbox set locked_until = null`
    await runOutbox()
    const posts = fake.calls.filter((x) => x.method === 'POST')
    expect(new Set(posts.map((p) => p.key)).size).toBe(1)
    expect(posts[0].key).toMatch(new RegExp(`^${c.id}:reattempt:1:`))
    expect(fake.writes).toHaveLength(1)
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  })

  it('a 422 from the TMS hands over to a human instead of claiming success', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow evening')
    // The engine never proposes a bad date, so corrupt the pending proposal to see the TMS refuse it.
    await sql`update conversations set state = jsonb_set(state, '{pending,0,date}', '"2026-12-31"') where id = ${c.id}`
    await c.say('yes')
    expect(fake.writes).toHaveLength(0)
    expect(await status(c.id)).toMatchObject({ status: 'needs_human' })
  })

  it('reminds once after silence, then hands over', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await runTimers(new Date(NOW.getTime() + 30 * 60_000))
    await runTimers(new Date(NOW.getTime() + 61 * 60_000))
    await runTimers(new Date(NOW.getTime() + 62 * 60_000))
    const ev = await sql`select type from events where conversation_id = ${c.id} and actor = 'agent'`
    expect(ev.map((e) => e.type)).toEqual(['message_out', 'reminder'])
    await runTimers(new Date(NOW.getTime() + 122 * 60_000))
    expect(await status(c.id)).toEqual({ status: 'needs_human', outcome: 'no_reply' })
  })

  it('the exact LLM request carries no phone, address, pincode or name', async () => {
    const bodies: string[] = []
    llmConfig.fetch = (async (_url: any, init: any) => {
      bodies.push(String(init.body))
      const out = { intents: ['want_it'], day: { kind: 'offset', offset: 1, weekday: 0, month: 0, date: 0 }, slot: 'evening', language: 'en' }
      return Response.json({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 400, output_tokens: 40 } })
    }) as typeof fetch
    process.env.ANTHROPIC_API_KEY = 'test'
    try {
      const c = await start({ reason_code: 'ADDRESS_ISSUE', name: 'Kavya Sharma' })
      await c.say('Kavya here. New address: Flat 302, Shanti Apartments, Sector 21, near Lotus Temple, 110019. Call 9876543210 or kavya@mail.com')
      expect(bodies).toHaveLength(1)
      for (const secret of ['9876543210', '110019', 'Shanti', 'Flat 302', 'Lotus', 'Kavya', 'kavya@mail.com', '9000000001']) expect(bodies[0]).not.toContain(secret)
      const [e] = await sql`select data from events where conversation_id = ${c.id} and type = 'model_parse'`
      expect(e.data).toMatchObject({ source: 'llm', inputTokens: 400, outputTokens: 40 })
      expect(e.data.costInr).toBeGreaterThan(0)
    } finally {
      process.env.ANTHROPIC_API_KEY = ''
    }
  })
})

const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms))])

describe('concurrency', () => {
  it('40 messages at once, across chats and to one chat, all get answers', async () => {
    const chats = []
    for (let i = 0; i < 40; i++) chats.push(await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
    const across = chats.map((c) => c.say('tomorrow evening'))
    const one = Array.from({ length: 40 }, () => chats[1].say('hello?'))
    const replies = await within(Promise.all([...across, ...one]), 20_000)
    expect(replies.every((r) => r.length >= 1)).toBe(true)
    const [{ n }] = await sql`select count(*)::int as n from events where conversation_id = ${chats[1].id} and type = 'message_in'`
    expect(n).toBe(41)
  }, 30_000)
})

describe('one time budget per message', () => {
  it('the pincode check and the write share the 25 s budget instead of starting their own', async () => {
    const c = await start({ reason_code: 'ADDRESS_ISSUE' })
    const slept: number[] = []
    tmsConfig.sleep = async (ms: number) => { slept.push(ms) }
    fake.faults.push('429') // the pincode check is told to wait 2 s
    const t0 = Date.now()
    await handleCustomerMessage(c.id, 'Flat 9, Rose Villa, Hill Road, near the post office, 400050', 1_000)
    expect(slept).toEqual([])
    expect(Date.now() - t0).toBeLessThan(1_000)
  })
})

describe('eval keys', () => {
  it('a pending eval write still goes out after a restart, and the key is stored only encrypted', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push('lose', '500', '500', '500', '500', '500')
    await c.say('yes')
    forgetEvalKeys() // what a restart does to the in-memory copy
    await sql`update outbox set locked_until = null`
    await runOutbox()
    expect(fake.writes.map((w) => w.action)).toEqual(['reattempt'])
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
    const rows = await sql`select * from eval_keys`
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain('grader-key')
    expect(Buffer.from(rows[0].sealed).includes('grader-key')).toBe(false)
  })
})

describe('idempotency keys', () => {
  it('a different booking after a lost state update gets its own key instead of replaying the old one', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    await c.say('yes')
    // The crash: the TMS write landed but the conversation's new state was never committed.
    await sql`update conversations set state = ${sql.json(newState() as any)}, status = 'active', outcome = null where id = ${c.id}`
    await c.say('thursday evening')
    const done = await c.say('yes')
    expect(fake.writes.map((w) => w.body)).toEqual([{ date: '2026-12-23', slot: 'morning' }, { date: '2026-12-24', slot: 'evening' }])
    expect(done.join(' ')).toContain('Thu 24 Dec')
  })

  it('a takeover during a write does not roll the intent sequence back', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    const fast = tmsConfig.fetch
    tmsConfig.fetch = async (url, init) => {
      if (init.method === 'POST') await new Promise((r) => setTimeout(r, 300))
      return fast(url, init)
    }
    const yes = c.say('yes')
    await new Promise((r) => setTimeout(r, 100)) // the write is in flight, the row is locked
    await setHuman(c.id, true)
    await yes
    const [row] = await sql`select status, state from conversations where id = ${c.id}`
    expect(row.status).toBe('human')
    expect(row.state.seq).toBe(1)
    expect(row.state.done).toEqual(['reattempt'])
  })
})

describe('desk takeover', () => {
  it('an opt-out while the desk has the chat is recorded, sent to the TMS, and blocks the desk', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await setHuman(c.id, true)
    expect(await c.say('hello?')).toEqual([]) // the desk answers ordinary messages
    expect(await c.say('unsubscribe')).toHaveLength(1) // "STOP" takes the same path
    expect(fake.writes.map((w) => w.action)).toEqual(['opt-out'])
    expect(await status(c.id)).toMatchObject({ status: 'opted_out' })
    const res = await app.request(`/api/conversations/${c.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: await login() }, body: JSON.stringify({ text: 'hi' }),
    })
    expect(res.status).toBe(403)
  })
})
