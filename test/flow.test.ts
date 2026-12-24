// Whole conversations through the eval hooks, against Postgres (ndr_test) and the fake TMS.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setup } from './support.ts'
import { app, resetLimits } from '../src/server.ts'
import { clock, forgetEvalKeys, handleCustomerMessage, runOutbox, runTimers, scheduled, startBackground, stopBackground } from '../src/conversation.ts'
import { tmsConfig } from '../src/tms.ts'
import { newState } from '../src/engine.ts'
import { checkFeed, humanMessage, resetFeed, resolveByHuman, setHuman, startConversation } from '../src/conversation.ts'
import { llmConfig, merge, resetCircuits, validate } from '../src/llm.ts'
import { parseRules } from '../src/understand.ts'
import { LANGS } from '../src/lang.ts'
import { sql, dbStats } from '../src/db.ts'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { serve } from '@hono/node-server'

const NOW = new Date('2026-12-22T03:30:00Z') // Tue 09:00 IST
clock.now = () => NOW
let fake: Awaited<ReturnType<typeof setup>>
beforeEach(async () => {
  fake = await setup(() => NOW)
  await sql`truncate eval_keys`
  resetLimits()
  resetCircuits()
  resetFeed()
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

  // The stored proposal comes back from jsonb with its keys in another order.
  it.each([
    ['a slot', { reason_code: 'CUSTOMER_NOT_REACHABLE' }, ['tomorrow evening'], 'yes tomorrow evening', ['reattempt']],
    ['a slot, in Hinglish', { reason_code: 'CUSTOMER_NOT_REACHABLE' }, ['kal shaam ko aana'], 'haan kal shaam', ['reattempt']],
    ['a slot and a new address', { reason_code: 'ADDRESS_ISSUE' }, ['Flat 4, MG Road, near City Mall, 400021, come tomorrow evening'], 'yes 400021, tomorrow evening', ['address', 'reattempt']],
    ['an address without a landmark', { reason_code: 'ADDRESS_ISSUE' }, ['the address is wrong', 'Flat 9, Hill Road', 'no landmark', '400050'], 'yes 400050', ['address']],
    ['a return', { reason_code: 'CUSTOMER_REFUSED' }, ["I didn't order anything"], 'yes return it', ['rto']],
  ])('a yes that repeats the proposal books it: %s', async (_, seed, before, yes, writes) => {
    const c = await start(seed)
    for (const t of before) await c.say(t)
    expect(fake.writes).toEqual([])
    await c.say(yes)
    expect(fake.writes.map((w) => w.action)).toEqual(writes)
  })
  it.each(['yes thursday evening', 'yes tomorrow morning', 'yes but morning', 'yes to flat 7, Hill Road, near City Mall, 400050',
    // The slot said again without a yes, and a yes with a request for a person, are asked once more.
    'what time in the evening?', 'tomorrow evening', 'yes tomorrow evening, and connect me to an agent',
  ])('"%s" to a proposal for tomorrow evening asks again and books nothing', async (t) => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow evening')
    expect((await c.say(t)).length).toBeGreaterThan(0)
    expect(fake.writes).toEqual([])
    const [{ state }] = await sql`select state from conversations where id = ${c.id}`
    expect(state).toMatchObject({ asked: 'confirm', pending: expect.any(Array) })
  })
  it('a crash that loses the state after a write does not write twice, however the next yes is worded', async () => {
    const c = await start({ reason_code: 'ADDRESS_ISSUE' })
    await c.say('Flat 4, MG Road, near City Mall, 400021')
    const [{ state }] = await sql`select state from conversations where id = ${c.id}`
    await c.say('yes 400021')
    await sql`update conversations set state = ${sql.json(state)}, status = 'active' where id = ${c.id}`
    await c.say('yes')
    expect(fake.writes.map((w) => w.action)).toEqual(['address'])
  })

  it.each([
    ['a new address', { reason_code: 'ADDRESS_ISSUE' }, 'Flat 4, MG Road, near City Mall, 400021', 'address'],
    ['online payment', { reason_code: 'COD_NOT_READY' }, 'pay online', 'payment-mode'],
  ])('%s alone brings no courier: the chat stays open and asks for a day, also when the write lands late', async (_, seed, ask, action) => {
    for (const late of [false, true]) {
      const c = await start(seed)
      await c.say(ask)
      if (late) fake.faults.push(...Array(6).fill('500'))
      await c.say('yes')
      await sql`update outbox set locked_until = null`
      await runOutbox()
      const [row] = await sql`select status, last_message, waiting_since, state from conversations where id = ${c.id}`
      expect(row).toMatchObject({ status: 'active', last_message: expect.stringContaining('When should the courier come?'), waiting_since: NOW })
      await c.say('tomorrow evening')
      await c.say('yes')
      expect(fake.writes.filter((w) => w.awb === c.awb).map((w) => w.action)).toEqual([action, 'reattempt'])
      expect(await status(c.id)).toMatchObject({ status: 'resolved' })
    }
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

  // The write_attempt line is written while the courier's call runs. Only the timeline reads it.
  it('an attempt line that cannot be saved changes neither the write nor the reply', async () => {
    const [up, down] = [await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' }), await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })]
    for (const c of [up, down]) await c.say('tomorrow morning')
    await sql.unsafe(`create function refuse() returns trigger language plpgsql as $$ begin raise exception 'no room'; end $$;
      create trigger refuse before insert on events for each row when (new.type = 'write_attempt') execute function refuse()`)
    try {
      expect(await up.say('yes')).toEqual([expect.stringContaining('Done')])
      fake.faults.push(...Array(6).fill('500'))
      expect(await down.say('yes')).toEqual([expect.stringContaining("We're finalising this")])
      await sql`update outbox set locked_until = null`
      await runOutbox()
    } finally {
      await sql`drop function refuse cascade`
    }
    expect(fake.writes.map((w) => w.awb)).toEqual([up.awb, down.awb])
    for (const c of [up, down]) expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  }) // a rejection nobody handled would fail the run

  it('a process that dies while the courier works leaves one write, finished later with the same key', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    const [before] = await sql`select state, status, outcome from conversations where id = ${c.id}`
    await c.say('yes')
    // As the crash leaves it: the claimed row is committed, the chat is rolled back, no line about the attempt or its result.
    await sql`update conversations set state = ${sql.json(before.state)}, status = ${before.status}, outcome = ${before.outcome} where id = ${c.id}`
    await sql`update outbox set status = 'pending', result = null, locked_until = now() + interval '40 seconds'`
    await sql`delete from events where conversation_id = ${c.id} and type in ('write_attempt', 'write_ok')`
    await runOutbox()
    expect(await status(c.id)).toMatchObject({ outcome: null }) // still claimed: nobody else sends it
    await sql`update outbox set locked_until = now() - interval '1 second'`
    await runOutbox()
    expect(new Set(fake.calls.filter((x) => x.method === 'POST').map((x) => x.key)).size).toBe(1)
    expect(fake.writes).toHaveLength(1)
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  })

  it.each([
    ['another slot', 'tomorrow morning', 'thursday evening', { date: '2026-12-24', slot: 'evening' }],
    ['a slot after a return', 'cancel it', 'I want it, thursday evening', { date: '2026-12-24', slot: 'evening' }],
  ])('a write that still waits is dropped when the customer agrees to %s', async (_, first, second, body) => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say(first)
    fake.faults.push(...Array(6).fill('500'))
    await c.say('yes')
    await c.say(second)
    await c.say('yes')
    await sql`update outbox set locked_until = null`
    await runOutbox()
    await runOutbox()
    expect(fake.writes.map((w) => [w.action, w.body])).toEqual([['reattempt', body]])
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  })

  it('a write in flight when the customer changes the slot goes first, and is not sent again after the new one', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push(...Array(6).fill('500'))
    await c.say('yes')
    await sql`update outbox set locked_until = now() + interval '40 seconds'` // the worker is sending it
    await c.say('thursday evening')
    expect(await c.say('yes')).toEqual([expect.stringContaining("We're finalising this")])
    expect(fake.writes).toEqual([])
    await sql`update outbox set locked_until = null` // that attempt failed
    await runOutbox()
    await runOutbox()
    expect(fake.writes.map((w) => w.body)).toEqual([{ date: '2026-12-24', slot: 'evening' }])
  })

  it('a 422 from the TMS hands over to a human instead of claiming success', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow evening')
    // The engine never proposes a bad slot, and looks at the date again on the yes, so corrupt the slot to see the TMS refuse it.
    await sql`update conversations set state = jsonb_set(state, '{pending,0,slot}', '"night"') where id = ${c.id}`
    await c.say('yes')
    expect(fake.writes).toHaveLength(0)
    expect(await status(c.id)).toMatchObject({ status: 'needs_human' })
  })

  it('reminds once after silence, then hands over', async () => {
    const c = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    await runTimers(new Date(NOW.getTime() + 30 * 60_000))
    await runTimers(new Date(NOW.getTime() + 61 * 60_000))
    await runTimers(new Date(NOW.getTime() + 62 * 60_000))
    const ev = await sql`select type from events where conversation_id = ${c.id} and actor = 'agent'`
    expect(ev.map((e) => e.type)).toEqual(['message_out', 'reminder'])
    await runTimers(new Date(NOW.getTime() + 122 * 60_000))
    expect(await status(c.id)).toEqual({ status: 'needs_human', outcome: 'no_reply' })
  })

  it('after an address fix, "thanks", an empty message and the reminder ask for the day, not for the address again', async () => {
    const c = (await startConversation('demo', fake.seed({ reason_code: 'ADDRESS_ISSUE' })))!.conversation
    for (const t of ['Flat 4, MG Road, near City Mall, 400021', 'yes']) await handleCustomerMessage(c.id, t)
    const replies = [...(await handleCustomerMessage(c.id, 'thanks')), ...(await handleCustomerMessage(c.id, ''))]
    await runTimers(new Date(NOW.getTime() + 61 * 60_000))
    const [reminder] = await sql`select text from events where conversation_id = ${c.id} and type = 'reminder'`
    for (const t of [...replies, reminder.text]) expect(t).toContain('When should the courier come? We can deliver on Tue 22 Dec')
  })

  it('the exact model request carries no phone, email, address or name', async () => {
    const bodies = fakeModel()
    await withModel(async () => {
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE', name: 'Kavya Sharma' })
      // Nothing here the rules can act on, so it goes to the model: masked.
      await c.say('Kavya here. Shanti Apartments, Sector 21. Call 9876543210 or kavya@mail.com')
      expect(bodies).toHaveLength(1)
      for (const secret of ['9876543210', 'Shanti', 'Sector 21', 'Kavya', 'kavya@mail.com', '9000000001']) expect(bodies[0].body).not.toContain(secret)
      const [e] = await sql`select data from events where conversation_id = ${c.id} and type = 'model_parse'`
      expect(e.data).toMatchObject({ source: 'llm', inputTokens: 400, outputTokens: 40, costInr: 0, reader: 'workers.test @cf/test-model' })
    })
  })

  it('never calls the model while an address is being collected, or when the rules are sure', async () => {
    const bodies = fakeModel()
    await withModel(async () => {
      const c = await start({ reason_code: 'ADDRESS_ISSUE' })
      await c.say('Flat 302, Shanti Apartments, Sector 21, near Lotus Temple, 110019')
      const n = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await n.say('the address is wrong') // asked for the house and street line next
      await n.say('Flat 9, Rose Villa')
      const sure = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await sure.say('kal shaam')
      await sure.say('haan')
      expect(bodies).toHaveLength(0)
      const skipped = await sql`select data->>'skipped' as s from events where type = 'model_parse' and conversation_id = ${sure.id} order by id`
      expect(skipped.map((r) => r.s)).toEqual(['rules_sure', 'rules_sure'])
    })
  })
})

describe('free model providers', () => {
  const lastParse = async () => (await sql`select data from events where type = 'model_parse' order by id desc limit 1`)[0].data
  it('the fallback answers when the primary says 429, within the same deadline', async () => {
    const bodies = fakeModel({ 'workers.test': 429 })
    await withModel(async () => {
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await c.say('hmm, tell me something')
      expect(bodies.map((b) => b.host)).toEqual(['workers.test', 'groq.test'])
      expect(await lastParse()).toMatchObject({ source: 'llm', reader: 'groq.test openai/gpt-oss-120b' })
      expect(JSON.parse(bodies[1].body)).toMatchObject({ reasoning_effort: 'low', response_format: { type: 'json_schema' } })
    })
  })
  it('a primary that hangs gets half the time, so the fallback still answers within the limit', async () => {
    const bodies = fakeModel({ 'workers.test': 'hang' })
    const limit = llmConfig.timeoutMs
    llmConfig.timeoutMs = 1_000
    try {
      await withModel(async () => {
        const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
        await c.say('hmm, tell me something')
        expect(bodies.map((b) => b.host)).toEqual(['workers.test', 'groq.test'])
        const parse = await lastParse()
        expect(parse).toMatchObject({ source: 'llm', reader: 'groq.test openai/gpt-oss-120b' })
        expect(parse.ms).toBeGreaterThan(400)
        expect(parse.ms).toBeLessThan(1_000)
      })
    } finally { llmConfig.timeoutMs = limit }
  })
  it('after repeated failures the model rests for a few minutes and replies come from the rules at once', async () => {
    const bodies = fakeModel({ 'workers.test': 500 })
    await withModel(async () => {
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      for (let i = 0; i < 3; i++) await c.say('hmm?')
      expect(bodies).toHaveLength(3)
      await c.say('hmm?')
      expect(bodies).toHaveLength(3) // resting: no call
      expect(await lastParse()).toMatchObject({ source: 'rules', skipped: 'resting' })
    }, { fallback: false })
  })
  it('malformed model output, or output outside the schema, falls back to the rules or is dropped', async () => {
    const bodies = fakeModel({ 'workers.test': 'not json at all' })
    await withModel(async () => {
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await c.say('hmm?')
      expect(bodies).toHaveLength(1)
      expect(await lastParse()).toMatchObject({ source: 'rules', fallback: 'workers.test @cf/test-model: bad_json' })
    }, { fallback: false })
    expect(validate({ intents: ['yes', 'delete_everything', 'yes'], day: { kind: 'offset', offset: 40 }, slot: 'midnight', language: 'fr' }))
      .toEqual({ intents: ['yes'], day: undefined, slot: undefined, language: null })
    expect(() => validate({ intents: 'yes' })).toThrow('bad_output')
    expect(validate('```json\n{"intents":["refuse"],"day":{"kind":"weekday","weekday":4},"slot":"evening","language":"te"}\n```'))
      .toEqual({ intents: ['refuse'], day: { kind: 'weekday', day: 4 }, slot: 'evening', language: 'te' })
  })
  it('no provider configured: the rules read everything and say so', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('hmm?')
    expect(await lastParse()).toMatchObject({ source: 'rules', skipped: 'no_model' })
  })
})

// Points the model adapter at fake OpenAI-compatible endpoints. `answers` maps a host to an HTTP status or a raw
// message content, or to 'hang' (no answer until the caller gives up); the default is a valid answer. Every request is recorded.
function fakeModel(answers: Record<string, number | string> = {}) {
  const bodies: { host: string; body: string }[] = []
  llmConfig.fetch = (async (url: any, init: any) => {
    const host = new URL(String(url)).hostname
    bodies.push({ host, body: String(init.body) })
    const a = answers[host]
    if (a === 'hang') return new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason)))
    if (typeof a === 'number') return Response.json({ error: { message: 'nope' } }, { status: a })
    const out = { intents: ['want_it'], day: { kind: 'offset', offset: 1, weekday: 0, month: 0, date: 0 }, slot: 'evening', language: 'en' }
    return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: a ?? JSON.stringify(out) } }],
      usage: { prompt_tokens: 400, completion_tokens: 40 } })
  }) as typeof fetch
  return bodies
}
const MODEL_ENV = {
  LLM_BASE_URL: 'https://workers.test/ai/v1', LLM_API_KEY: 'k1', LLM_MODEL: '@cf/test-model',
  LLM_FALLBACK_BASE_URL: 'https://groq.test/openai/v1', LLM_FALLBACK_API_KEY: 'k2', LLM_FALLBACK_MODEL: 'openai/gpt-oss-120b',
}
async function withModel(fn: () => Promise<void>, o: { fallback?: boolean } = {}) {
  const keys = Object.keys(MODEL_ENV).filter((k) => o.fallback !== false || !k.startsWith('LLM_FALLBACK'))
  for (const k of keys) process.env[k] = MODEL_ENV[k as keyof typeof MODEL_ENV]
  try { await fn() } finally { for (const k of Object.keys(MODEL_ENV)) delete process.env[k] }
}

const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms))])

describe('concurrency', () => {
  it('40 messages at once, across chats and to one chat, all get answers', async () => {
    const chats: Awaited<ReturnType<typeof start>>[] = []
    for (let i = 0; i < 40; i++) chats.push(await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
    const across = chats.map((c) => c.say('tomorrow evening'))
    const one = Array.from({ length: 40 }, () => chats[1].say('hello?'))
    const replies = await within(Promise.all([...across, ...one]), 20_000) // every request finished with a 200
    expect(replies.slice(0, 40).every((r) => r.length >= 1)).toBe(true)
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
  it('a chat handed back to the bot is active again and gets a full wait before it returns to the desk', async () => {
    const c = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    for (const t of ['blue', 'green', 'red']) await handleCustomerMessage(c.id, t)
    expect(await status(c.id)).toMatchObject({ status: 'needs_human' })
    await sql`update conversations set waiting_since = ${new Date(NOW.getTime() - 5 * 3600_000)}, reminder_at = ${NOW} where id = ${c.id}`
    await setHuman(c.id, true)
    await setHuman(c.id, false)
    await runTimers()
    expect(await status(c.id)).toMatchObject({ status: 'active' })
    await handleCustomerMessage(c.id, 'yellow') // counted afresh: one unclear answer does not hand over
    expect(await status(c.id)).toMatchObject({ status: 'active' })
  })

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

const raw = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

// A yes may only answer the question the customer saw last. Everything here says something after the bot's question.
describe('something is said after the question', () => {
  const RETURN = 'Please confirm: cancel the delivery'
  async function openReturn() {
    const c = await start({ reason_code: 'CUSTOMER_REFUSED' })
    expect((await c.say('send it back'))[0]).toContain(RETURN)
    return c
  }
  it.each(['ok', 'ok thanks', 'yes please', 'haan', 'theek hai', 'సరే', 'ठीक है'])('the desk took over and handed back: "%s" returns nothing', async (t) => {
    const c = await openReturn()
    await setHuman(c.id, true)
    await humanMessage(c.id, 'Our courier will come once more tomorrow evening.')
    await setHuman(c.id, false)
    const [reply] = await c.say(t)
    expect(fake.writes).toEqual([])
    expect(reply).not.toContain(LANGS.en.t.done_rto)
    expect((await sql`select state from conversations where id = ${c.id}`)[0].state.pending).toBeUndefined()
  })
  it('the day the customer named before the desk took over is not booked by a yes to the desk', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('thursday evening')
    await setHuman(c.id, true)
    await setHuman(c.id, false)
    await c.say('yes')
    expect(fake.writes).toEqual([])
  })
  it.each([
    ['a return', 'CUSTOMER_REFUSED', 'send it back', RETURN],
    ['a slot', 'CUSTOMER_NOT_REACHABLE', 'tomorrow evening', 'Please confirm: delivery on Wed 23 Dec, evening'],
    ['the pincode', 'ADDRESS_ISSUE', 'Flat 4, MG Road, near City Mall', LANGS.en.t.ask_pincode],
    ['a slot on a day', 'CUSTOMER_NOT_REACHABLE', 'thursday', 'Which slot on Thu 24 Dec'],
    ['nothing yet', 'CUSTOMER_REFUSED', '', LANGS.en.t.q_CUSTOMER_REFUSED],
  ])('the reminder repeats the open question: %s', async (_, reason_code, text, question) => {
    const c = await start({ reason_code })
    if (text) await c.say(text)
    await runTimers(new Date(NOW.getTime() + 61 * 60_000), { includeEval: true })
    const [r] = await sql`select text from events where conversation_id = ${c.id} and type = 'reminder'`
    expect(r.text).toContain('Reminder from')
    expect(r.text).toContain(question)
  })
  it.each([
    ['a late "Done" is followed by the question again', 'Flat 4, MG Road, near City Mall, 400021', false, true],
    ['a late failure drops it', 'Flat 4, MG Road, near City Mall, 400021', true, false],
    ['a late return drops it', 'cancel it', false, false],
  ])('%s', async (_, first, fails, asks) => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say(first)
    await handleCustomerMessage(c.id, 'yes', 0) // out of time: the worker has to finish it
    await c.say('thursday evening')
    if (fails) fake.shipments.delete(c.awb)
    await runOutbox()
    const [last] = await sql`select text from events where conversation_id = ${c.id} and actor = 'agent' order by id desc limit 1`
    expect(last.text.includes('Please confirm: delivery on Thu 24 Dec, evening')).toBe(asks)
    await c.say('ok')
    expect(fake.writes.some((w) => w.action === 'reattempt')).toBe(asks)
  })
  it.each([
    ['reattempt', 'resolved'], ['rto', 'resolved'], ['no_reply', 'closed'], ['refused_abuse', 'closed'],
  ])('closed by the desk as %s: "ok thanks" gets no answer and it stays %s', async (outcome, end) => {
    const c = await openReturn()
    await setHuman(c.id, true)
    await resolveByHuman(c.id, outcome)
    for (const t of ['ok thanks', 'thanks', 'yes', 'సరే']) expect(await c.say(t), t).toEqual([])
    expect(await status(c.id)).toEqual({ status: end, outcome })
    expect(fake.writes).toEqual([])
    expect(await c.say('come thursday evening')).toHaveLength(1) // anything else opens it again
    await c.say('yes')
    expect(fake.writes.map((w) => w.action)).toEqual(['reattempt'])
  })
  it('closed as "Asked us to stop" does what STOP does', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await resolveByHuman(c.id, 'opted_out')
    expect(await status(c.id)).toEqual({ status: 'opted_out', outcome: 'opted_out' })
    expect(await c.say('hello')).toEqual([])
    await runOutbox()
    expect(fake.writes.map((w) => w.action)).toEqual(['opt-out'])
    await expect(humanMessage(c.id, 'hi')).rejects.toThrow('opted out')
  })
})

describe('eval hooks: edges', () => {
  it('a key the TMS rejects is a 401 and is not stored; a TMS outage is a 503', async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const real = tmsConfig.fetch
    tmsConfig.fetch = async (url, init) => new Headers(init.headers).get('authorization') === 'Bearer bad-key'
      ? Response.json({ error: { code: 'UNAUTHORIZED', message: 'bad key' } }, { status: 401 }) : real(url, init)
    const bad = await raw('/api/eval/conversations', { awb, tms_api_key: 'bad-key' })
    expect(bad.status).toBe(401)
    expect(((await bad.json()) as any).error.code).toBe('TMS_KEY_REJECTED')
    expect(await sql`select 1 from eval_keys`).toHaveLength(0)

    fake.faults.push(...Array(10).fill('500'))
    const down = await raw('/api/eval/conversations', { awb, tms_api_key: 'grader-key' })
    expect(down.status).toBe(503)
    expect(((await down.json()) as any).error.code).toBe('TMS_UNAVAILABLE')
  })

  it('accepts up to 5,000 characters but reads only the first 1,000; empty text gets the open question', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const path = `/api/eval/conversations/${c.id}/messages`
    expect((await raw(path, { text: 'a'.repeat(5_001) })).status).toBe(400)
    const long = await raw(path, { text: 'hm '.repeat(400) + 'tomorrow evening' + ' '.repeat(3_000) })
    expect(long.status).toBe(200)
    const [p] = await sql`select state from conversations where id = ${c.id}`
    expect(p.state.pending).toBeUndefined() // the slot was past the first 1,000 characters
    const empty = await raw(path, { text: '  ' })
    expect(empty.status).toBe(200)
    expect(((await empty.json()) as any).messages).toEqual([{ text: 'Which day and slot (morning, afternoon or evening) should we deliver?' }])
  })

  it('rejects bodies over 64 KB', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const res = await raw(`/api/eval/conversations/${c.id}/messages`, JSON.stringify({ text: 'a', pad: 'x'.repeat(66_000) }))
    expect(res.status).toBe(413)
  })

  it('the eval message hook only serves eval conversations', async () => {
    const ndr = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const demo = await startConversation('demo', ndr)
    expect((await raw(`/api/eval/conversations/${demo!.conversation.id}/messages`, { text: 'hello' })).status).toBe(404)
  })
})

describe('bad input is a 400, not a 500', () => {
  it('a NUL character in a message', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    expect((await raw(`/api/eval/conversations/${c.id}/messages`, { text: 'tomorrow\u0000 evening' })).status).toBe(400)
    expect(await c.say('tomorrow evening')).toHaveLength(1)
  })
  it('a cursor made by hand', async () => {
    const cookie = await login()
    const get = async (cursor: unknown) => (await app.request(`/api/conversations?cursor=${Buffer.from(JSON.stringify(cursor)).toString('base64url')}`, { headers: { cookie } })).status
    for (const bad of [5, null, {}, ['x', 'y'], ['2026-12-22T03:30:00Z', 7], ['2026-13-45T99:30:00Z', 'a']]) expect(await get(bad), JSON.stringify(bad)).toBe(400)
    expect(await get(['2026-12-22T03:30:00.000Z', 'a'])).toBe(200)
  })
  it('the log line of a real failure does not hold the chat token', async () => {
    const c = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await sql`alter table events rename to events_gone`
    try {
      expect((await app.request(`/api/chat/${c.chat_token}`)).status).toBe(500)
      expect(log.mock.calls.flat().join(' ')).toContain('/api/chat/...')
      expect(log.mock.calls.flat().join(' ')).not.toContain(c.chat_token)
    } finally {
      await sql`alter table events_gone rename to events`
      log.mockRestore()
    }
  })
})

describe('metrics', () => {
  it('leave out eval chats, count sent messages as contact and only TMS-confirmed writes as rescues', async () => {
    const pilot = (await startConversation('pilot', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    await handleCustomerMessage(pilot.id, 'tomorrow evening')
    await handleCustomerMessage(pilot.id, 'yes')
    const [w] = await sql`select updated_at from outbox where conversation_id = ${pilot.id} and status = 'done'`
    const attempted = new Date(new Date(w.updated_at).getTime() - 90 * 60_000).toISOString()
    await sql`update ndrs set data = jsonb_set(data, '{attempted_at}', ${sql.json(attempted)}) where ndr_id = ${pilot.ndr_id}`

    const hand = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    const cookie = await login()
    await app.request(`/api/conversations/${hand.id}/resolve`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ outcome: 'reattempt' }) })

    const quiet = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await sql`insert into opt_outs (tenant, subject) values ('demo', ${quiet.awb})`
    await startConversation('demo', quiet) // opted out earlier: never messaged

    const e = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await e.say('tomorrow evening')
    await e.say('yes')

    const m: any = await (await app.request('/api/metrics?range=all', { headers: { cookie } })).json()
    expect(m).toMatchObject({ ndrs: 3, contacted: 2, replied: 1, rescued: 1, rescuedPct: 50, optedOut: 1 })
    expect(m.medianResolveMinutes).toBeCloseTo(90, 0)
    expect(m.byReason).toEqual([{ reason: 'CUSTOMER_NOT_REACHABLE', contacted: 2, rescued: 1 }])

    // A crash after the write rolls the chat row back but keeps the write and the event log: still a reply, never 1 of 0.
    await sql`update conversations set state = ${sql.json(newState() as any)}, status = 'active' where id = ${pilot.id}`
    const after: any = await (await app.request('/api/metrics?range=all', { headers: { cookie } })).json()
    expect(after).toMatchObject({ replied: 1, rescued: 1 })
  })

  it('a new address or online payment is a rescue only once a courier visit is booked', async () => {
    const cookie = await login()
    const metrics = async () => (await app.request('/api/metrics?range=all', { headers: { cookie } })).json()
    const ids: string[] = []
    for (const [reason_code, ask] of [['ADDRESS_ISSUE', 'Flat 4, MG Road, near City Mall, 400021'], ['COD_NOT_READY', 'pay online']]) {
      const c = (await startConversation('demo', fake.seed({ reason_code })))!.conversation
      for (const t of [ask, 'yes']) await handleCustomerMessage(c.id, t)
      ids.push(c.id)
    }
    expect(fake.writes.map((w) => w.action)).toEqual(['address', 'payment-mode'])
    expect(await metrics()).toMatchObject({ replied: 2, rescued: 0 })
    for (const t of ['tomorrow evening', 'yes']) await handleCustomerMessage(ids[0], t)
    expect(await metrics()).toMatchObject({ replied: 2, rescued: 1 })
  })
})

describe('timers and feed watch', () => {
  const at = (min: number) => new Date(NOW.getTime() + min * 60_000)
  const agentTypes = async (id: string) => (await sql`select type from events where conversation_id = ${id} and actor = 'agent'`).map((e) => e.type)

  it('eval chats get no reminder and no handoff unless the harness asks', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await runTimers(at(61))
    await runTimers(at(122))
    expect(await agentTypes(c.id)).toEqual(['message_out'])
    expect(await status(c.id)).toMatchObject({ status: 'awaiting_customer' })
    await runTimers(at(61), { includeEval: true })
    expect(await agentTypes(c.id)).toEqual(['message_out', 'reminder'])
  })

  it('a chat that is finalising a write is not waiting for the customer', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push('lose', '500', '500', '500', '500', '500')
    await c.say('yes')
    await runTimers(at(61), { includeEval: true })
    expect((await agentTypes(c.id)).includes('reminder')).toBe(false)
  })

  it('reminders go out only between 9:00 and 21:00 IST', async () => {
    const c = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    await runTimers(at(13 * 60)) // 22:00 IST
    expect(await agentTypes(c.id)).toEqual(['message_out'])
    await runTimers(at(24 * 60 + 30)) // 9:30 IST the next day
    expect(await agentTypes(c.id)).toEqual(['message_out', 'reminder'])
  })

  it('after an abuse close, a calm later request is still served', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('You people are useless idiots, stop wasting my time')
    expect(await status(c.id)).toMatchObject({ status: 'closed', outcome: 'refused_abuse' })
    await c.say('sorry. tomorrow evening please')
    await c.say('yes')
    expect(fake.writes.map((w) => w.action)).toEqual(['reattempt'])
  })

  it('the feed watch opens only NDRs attempted in the last 48 h; at the cap it makes one TMS call and reads nothing', async () => {
    const fresh = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const old = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    fake.ndrs.get(old.awb)!.attempted_at = at(-49 * 60).toISOString()
    expect(await checkFeed(60)).toBe('read') // first check after a start
    expect((await sql`select awb from conversations where tenant = 'pilot'`).map((r) => r.awb)).toEqual([fresh.awb])
    fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const calls = fake.calls.length
    expect(await checkFeed(1)).toBe('cap')
    expect(fake.calls.slice(calls).map((c) => c.path)).toEqual(['/v1/ndr?status=open&page=1&per_page=50'])
  })

  it('when nothing changed, a check is one TMS call and no database query', async () => {
    fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(60)
    const calls = fake.calls.length, queries = dbStats.queries
    expect(await checkFeed(60)).toBe('same')
    expect(dbStats.queries).toBe(queries)
    expect(fake.calls.length).toBe(calls + 1)
  })

  it('when the feed only grew, the watch reads just the last page', async () => {
    for (let i = 0; i < 55; i++) fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(100)
    const late = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const calls = fake.calls.length
    await checkFeed(100)
    expect(fake.calls.slice(calls).map((c) => c.path)).toEqual(['/v1/ndr?status=open&page=2&per_page=50', '/v1/ndr?status=open&page=2&per_page=50'])
    expect((await sql`select count(*)::int as n from conversations where tenant = 'pilot' and awb = ${late.awb}`)[0].n).toBe(1)
  })

  it('new NDRs are found when others closed since the last check, even if the total is unchanged or they moved to an earlier page', async () => {
    const olds = Array.from({ length: 101 }, () => fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
    await checkFeed(500)
    const close = (from: number, to: number) => { for (const o of olds.slice(from, to)) fake.ndrs.get(o.awb)!.status = 'closed' }
    const opened = async (awb: string) => (await sql`select count(*)::int as n from conversations where tenant = 'pilot' and awb = ${awb}`)[0].n
    close(1, 2) // one closes, one opens: same total, same first NDR
    const swap = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(500)
    expect(await opened(swap.awb)).toBe(1)
    close(2, 62) // the last page is now empty, and the new NDR is on page 1
    const moved = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(500)
    expect(await opened(moved.awb)).toBe(1)
    expect(await checkFeed(500)).toBe('same')
  })

  it('a check gives up instead of taking budget a chat needs', async () => {
    tmsConfig.perMinute = 3 // background calls may use 2 of every 3
    fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(60) // 2 calls: the check and page 1
    expect(await checkFeed(60)).toBe('busy')
  })

  it('an NDR left out at the cap is still opened after a restart', async () => {
    const [first, second] = [0, 1].map(() => fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
    await checkFeed(1)
    await sql`update conversations set status = 'resolved' where awb = ${first.awb}`
    resetFeed() // a restart: memory is gone, the database is not
    await checkFeed(1)
    expect((await sql`select awb from conversations where tenant = 'pilot' order by created_at, awb`).map((r) => r.awb)).toEqual([first.awb, second.awb])
  })

  it('says once in the log that the cap is reached, and again only after there was room', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const said = () => log.mock.calls.filter(([m]) => String(m).includes('PILOT_CAP')).length
      const [first] = [0, 1].map(() => fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
      await checkFeed(1)
      for (let i = 0; i < 3; i++) await checkFeed(1)
      expect(said()).toBe(1)
      await sql`update conversations set status = 'resolved' where awb = ${first.awb}`
      await checkFeed(1) // room for one: the second NDR opens
      fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      for (let i = 0; i < 2; i++) expect(await checkFeed(1)).toBe('cap')
      expect(said()).toBe(2)
    } finally { log.mockRestore() }
  })

  it('the pilot cap counts open chats, not every chat ever opened', async () => {
    const first = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(1)
    await sql`update conversations set status = 'resolved' where awb = ${first.awb}`
    const second = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await checkFeed(1)
    expect((await sql`select awb from conversations where tenant = 'pilot' order by created_at, awb`).map((r) => r.awb)).toEqual([first.awb, second.awb])
  })
})

describe('merging the model with the rules', () => {
  const rules = (t: string) => parseRules(t, { city: 'Mumbai', brand: 'Plum', name: 'Kavya Sharma', now: NOW })
  const model = (intents: string[], slot?: 'evening') => ({ intents, day: undefined, slot, language: null, usage: { inputTokens: 0, outputTokens: 0, costInr: 0, ms: 0, reader: 'test' } })

  it('a model-only opt-out is only a question, and not even that when the message asks for delivery, payment or an address change', () => {
    const m = merge(rules('enough now, leave it'), model(['opt_out']))
    expect(m).toMatchObject({ optOut: false, maybeOptOut: true, guessed: true })
    for (const [t, i, slot] of [['enough already, just come in the evening', ['opt_out', 'reschedule'], 'evening'], ['enough now, I will pay online', ['opt_out', 'pay_online']],
      ['enough, new address is Flat 4, MG Road, 400050', ['opt_out', 'address']]] as [string, string[], 'evening'?][])
      expect(merge(rules(t), model(i, slot)), t).toMatchObject({ optOut: false, maybeOptOut: false })
    expect(merge(rules('STOP'), model([]))).toMatchObject({ optOut: true, guessed: false })
  })

  it('model-only abuse never closes the chat, and a day next to a model "no" is dropped', () => {
    expect(merge(rules('is this alive or just software'), model(['abuse'])).abuse).toBe(false)
    expect(merge(rules('quit pinging me'), model(['opt_out', 'abuse']))).toMatchObject({ abuse: false, maybeOptOut: true })
    const m = merge(rules('agle din mat aana'), { ...model(['no', 'reschedule'], 'evening'), day: { kind: 'offset', days: 2 } })
    expect(m).toMatchObject({ no: true, day: undefined, slot: undefined })
  })

  it('a model-only yes counts only when the message has no day, slot, question or objection', () => {
    // "that suits" is a yes the rules do not know, so each line below is the model's yes alone.
    expect(merge(rules('that suits'), model(['yes'])).yes).toBe(true)
    expect(merge(rules('that suits, evening'), model(['yes'], 'evening')).yes).toBe(false)
    expect(merge(rules('that suits for thursday'), { ...model(['yes']), day: { kind: 'weekday', day: 4 } }).yes).toBe(false)
    expect(merge(rules('that suits?'), model(['yes'])).yes).toBe(false)
    expect(merge(rules('that suits but give me a discount'), model(['yes', 'discount'])).yes).toBe(false)
    expect(merge(rules('that suits but I never ordered it'), model(['yes', 'refuse'])).yes).toBe(false)
  })
})

describe('abuse limits', () => {
  const from = (ip: string) => ({ 'x-test-ip': ip })
  beforeEach(() => { process.env.CLIENT_IP_HEADER = 'x-test-ip' })
  afterEach(() => { delete process.env.CLIENT_IP_HEADER })

  it('10 failed logins from one address lock it out for 15 minutes; others can still log in', async () => {
    await Promise.all(Array.from({ length: 10 }, () => raw('/api/login', { password: 'guess' }, from('1.1.1.1'))))
    expect((await raw('/api/login', { password: 'test-password' }, from('1.1.1.1'))).status).toBe(429)
    expect((await raw('/api/login', { password: 'test-password' }, from('2.2.2.2'))).status).toBe(204)
  })

  it('60 eval starts and 180 messages a minute per address', async () => {
    for (let i = 0; i < 60; i++) await raw('/api/eval/conversations', { awb: 'NOPE', tms_api_key: 'grader-key' }, from('3.3.3.3'))
    expect((await raw('/api/eval/conversations', { awb: 'NOPE', tms_api_key: 'grader-key' }, from('3.3.3.3'))).status).toBe(429)
    for (let i = 0; i < 180; i++) await raw('/api/eval/conversations/nope/messages', { text: 'hi' }, from('4.4.4.4'))
    expect((await raw('/api/eval/conversations/nope/messages', { text: 'hi' }, from('4.4.4.4'))).status).toBe(429)
    expect((await raw('/api/eval/conversations/nope/messages', { text: 'hi' }, from('5.5.5.5'))).status).toBe(404)
  }, 30_000)

  it('200 messages per conversation', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await sql`insert into events (conversation_id, type, actor, text) select ${c.id}, 'message_in', 'customer', 'x' from generate_series(1, 200)`
    expect((await raw(`/api/eval/conversations/${c.id}/messages`, { text: 'tomorrow evening' })).status).toBe(429)
  })

  it("after the day's model calls are used up, the rules handle every message", async () => {
    const bodies = fakeModel()
    await withModel(async () => {
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await sql`insert into events (conversation_id, type, actor, data) select ${c.id}, 'model_parse', 'system', ${sql.json({ source: 'llm', costInr: 0 })}
        from generate_series(1, 300)`
      await c.say('hmm?')
      expect(bodies).toHaveLength(0)
      const [e] = await sql`select data from events where type = 'model_parse' order by id desc limit 1`
      expect(e.data).toMatchObject({ source: 'rules', skipped: 'daily_cap' })
    })
  })
})

// What the model says is a guess: whatever it answers, it writes nothing without the customer's own plain word.
describe('a model answer alone writes nothing', () => {
  const says = (o: object) => JSON.stringify({ intents: [], day: { kind: 'none', offset: 0, weekday: 0, month: 0, date: 0 }, slot: 'none', language: 'unknown', ...o })
  async function chat(reason_code: string, before: string[], text: string, answer: object, times = 1) {
    fakeModel({ 'workers.test': says(answer) })
    const c = await start({ reason_code })
    for (const t of before) await c.say(t)
    let last: string[] = []
    await withModel(async () => { for (let i = 0; i < times; i++) last = await c.say(text) }, { fallback: false })
    return { ...c, last }
  }
  it('a yes only the model read asks for a plain yes; the plain yes books', async () => {
    const c = await chat('CUSTOMER_NOT_REACHABLE', ['tomorrow evening'], 'perhaps', { intents: ['yes'] })
    expect(c.last).toEqual([expect.stringContaining('just YES or NO')])
    expect(fake.writes).toEqual([])
    await c.say('yes')
    expect(fake.writes.map((w) => w.action)).toEqual(['reattempt'])
  })
  it('a return only the model read, said again and again, is never returned; it ends at the desk', async () => {
    const c = await chat('CUSTOMER_REFUSED', [], 'hmm that parcel', { intents: ['refuse'] }, 4)
    expect(fake.writes).toEqual([])
    expect(await status(c.id)).toMatchObject({ status: 'needs_human' })
    const y = await chat('CUSTOMER_REFUSED', ["I didn't order this"], 'perhaps', { intents: ['yes'] })
    expect(fake.writes).toEqual([])
    await y.say('yes')
    expect(fake.writes.map((w) => w.action)).toEqual(['rto'])
  })
  it('an opt-out only the model read is asked about; STOP or a plain yes opts out, a guess or a "no" does not', async () => {
    for (const [reply, out] of [['STOP', true], ['yes', true], ['no', false], ['tomorrow evening', false]] as const) {
      const c = await chat('CUSTOMER_REFUSED', [], 'had it with these pings', { intents: ['opt_out'] })
      expect(c.last, reply).toEqual([LANGS.en.t.ask_opt_out])
      expect(fake.writes.filter((w) => w.awb === c.awb)).toEqual([])
      expect((await sql`select waiting_since from conversations where id = ${c.id}`)[0].waiting_since).toBe(null) // no reminder
      await c.say(reply)
      expect(fake.writes.filter((w) => w.awb === c.awb).map((w) => w.action), reply).toEqual(out ? ['opt-out'] : [])
      expect((await status(c.id)).status === 'opted_out', reply).toBe(out)
      if (reply === 'no') expect((await sql`select state from conversations where id = ${c.id}`)[0].state.pending).toBeUndefined()
    }
    const g = await chat('CUSTOMER_NOT_REACHABLE', [], 'had it with these pings', { intents: ['opt_out', 'yes'] }, 4)
    expect(fake.writes.filter((w) => w.awb === g.awb)).toEqual([])
    expect(await status(g.id)).toMatchObject({ status: 'needs_human' })
  })
  it('a day only the model read is proposed, not booked', async () => {
    await chat('CUSTOMER_NOT_REACHABLE', [], 'once the sun is gone', { intents: ['reschedule', 'yes'], day: { kind: 'offset', offset: 1 }, slot: 'evening' }, 3)
    expect(fake.writes).toEqual([])
  })
  it('thinking is turned off for NVIDIA only: other providers may refuse the field', async () => {
    const bodies = fakeModel({ 'workers.test': 500 })
    await withModel(async () => {
      process.env.LLM_BASE_URL = 'https://integrate.api.nvidia.com/v1'
      const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
      await c.say('hmm?')
      process.env.LLM_BASE_URL = MODEL_ENV.LLM_BASE_URL
      await c.say('hmm?')
    })
    expect(bodies.map((b) => [b.host, JSON.parse(b.body).chat_template_kwargs])).toEqual([
      ['integrate.api.nvidia.com', { enable_thinking: false }], ['workers.test', undefined], ['groq.test', undefined]])
  })
})

describe('an idle app (free database that sleeps)', () => {
  afterEach(() => stopBackground(0))
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

  it('makes no database queries once its startup work is done', async () => {
    startBackground()
    await pause(300)
    const n = dbStats.queries
    await pause(2_000)
    expect(dbStats.queries).toBe(n)
    expect(scheduled()).toEqual({ outbox: null, timers: null })
  })

  it('a chat waiting for the customer schedules its reminder from memory', async () => {
    startBackground()
    await pause(100)
    await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' }))
    expect(scheduled().timers).toBe(NOW.getTime() + 60 * 60_000)
  })

  it('on startup it finishes pending writes and sends reminders that fell due while it slept', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push('lose', '500', '500', '500', '500', '500')
    await c.say('yes')
    await sql`update outbox set locked_until = null`
    const d = (await startConversation('demo', fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })))!.conversation
    await sql`update conversations set waiting_since = ${new Date(NOW.getTime() - 61 * 60_000)} where id = ${d.id}`
    startBackground()
    await pause(500)
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
    expect((await sql`select 1 from events where conversation_id = ${d.id} and type = 'reminder'`)).toHaveLength(1)
  })

  it('the desk search finds a chat by name, AWB or city', async () => {
    const pune = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE', city: 'Pune' })
    const mumbai = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE', city: 'Mumbai' })
    await sql`update conversations set customer_name = 'Zoya Khan' where id = ${mumbai.id}`
    const cookie = await login()
    const search = async (q: string) => {
      const res = await app.request(`/api/conversations?q=${encodeURIComponent(q)}`, { headers: { cookie } })
      return ((await res.json()) as { items: { id: string }[] }).items.map((x) => x.id)
    }
    expect(await search('pune')).toEqual([pune.id])
    expect(await search('zoya')).toEqual([mumbai.id])
    expect(await search(pune.awb)).toEqual([pune.id])
    expect(await search('Chennai')).toEqual([])
  })

  it('/api/health does not touch the database; /api/health/db does', async () => {
    const n = dbStats.queries
    expect((await app.request('/api/health')).status).toBe(200)
    expect(dbStats.queries).toBe(n)
    expect((await app.request('/api/health/db')).status).toBe(200)
    expect(dbStats.queries).toBe(n + 1)
  })
})

describe('the pages', () => {
  it('the answer that carries a page names what the page asks first, and those addresses work', async () => {
    const cookie = await login(), first = async (path: string) => [...((await app.request(path, { headers: { cookie } })).headers.get('link') ?? '').matchAll(/<(.+?)>; rel=preload; as=fetch; crossorigin/g)].map((m) => m[1])
    expect(await first('/chat/some-token')).toEqual(['/api/chat/some-token'])
    expect(await first('/login')).toEqual([])
    expect(await first('/')).toHaveLength(5)
    for (const u of new Set([...(await first('/')), ...(await first('/demo')), ...(await first('/settings'))])) expect((await app.request(u, { headers: { cookie } })).status, u).toBe(200)
  })

  it('a browser may keep a page, but only for the session cookie it came with, and the sign-in form only for /login', async () => {
    const cookie = await login(), forged = 'sid=ops.9999999999999.forged'
    for (const [path, sid, desk] of [['/', '', false], ['/', forged, false], ['/', cookie, true], ['/login', cookie, false], ['/chat/some-token', '', true]] as const) {
      const { headers } = await app.request(path, { headers: { cookie: sid } })
      expect(headers.get('cache-control'), `${path} ${sid}`).toBe(desk || path === '/login' ? 'private, max-age=43200' : 'no-store')
      expect(headers.get('vary')).toMatch(/cookie/i)
      expect(headers.has('link'), `${path} ${sid}`).toBe(desk) // only the sign-in page asks for nothing
    }
  })

  it('a page knows whether the browser kept it, whatever that browser says', async () => {
    const script = (await readFile('web/index.html', 'utf8')).match(/<script>([^]*?)<\/script>/)![1]
    const kept = (visit?: object) => new Function('performance', 'addEventListener', `${script}; return kept()`)({ getEntriesByType: () => (visit ? [visit] : []) }, () => {})
    expect(kept({ type: 'navigate', transferSize: 0 })).toBe(true) // Chrome, Firefox, and Safari with a large page
    expect(kept({ type: 'navigate', transferSize: 300 })).toBe(true) // Safari with a small one
    expect(kept({ type: 'navigate' })).toBe(true) // an old Safari does not say
    expect(kept({ type: 'navigate', transferSize: 791 })).toBe(false)
    expect(kept({ type: 'reload', transferSize: 300 })).toBe(false) // or a file that is missing for good would load it for ever
    expect(kept()).toBe(false)
  })

  it('/favicon.ico is a 404, not the sign-in page', async () => expect((await app.request('/favicon.ico')).status).toBe(404))

  it('no cache on the way may keep what the API says', async () => {
    for (const path of ['/api/me', '/api/conversations', '/api/chat/some-token']) expect((await app.request(path)).headers.get('cache-control')).toBe('no-store')
  })
})

describe('the process', () => {
  const run = (env: Record<string, string>, onOut?: (s: string, kill: () => void) => void) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const p = spawn('node', ['--import', 'tsx', 'src/main.ts'], { // the Dockerfile's command
        env: { PATH: process.env.PATH!, ADMIN_PASSWORD: 'x', DATABASE_URL: process.env.DATABASE_URL!, ...env } })
      let out = ''
      const read = (b: Buffer) => { out += b; onOut?.(out, () => p.kill('SIGTERM')) }
      p.stdout.on('data', read)
      p.stderr.on('data', read)
      p.on('exit', (code) => done({ code, out }))
    })

  it('refuses to start in production without the session and eval-key secrets', async () => {
    const r = await run({ NODE_ENV: 'production', PORT: '0' })
    expect(r.code).toBe(1)
    expect(r.out).toContain('SESSION_SECRET')
    expect(r.out).toContain('EVAL_KEY_SECRET')
  }, 20_000)

  it('stops cleanly on SIGTERM', async () => {
    const r = await run({ PORT: '3917' }, (out, kill) => { if (out.includes('listening')) kill() })
    expect(r.code).toBe(0)
    expect(r.out).toContain('stopped')
  }, 30_000)

  it('a booking in progress when SIGTERM arrives is finished, and the customer gets the answer', async () => {
    // A courier that takes a second. The signal arrives while it works, and once more, as an impatient host would.
    let kill = () => {}
    const slow = serve({ port: 0, fetch: async (r) => {
      if (r.method === 'POST') { kill(); setTimeout(kill, 300); await new Promise((d) => setTimeout(d, 1_000)) }
      return fake.fetch(r.url, { method: r.method, headers: r.headers, body: r.method === 'POST' ? await r.text() : undefined })
    } })
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const chat = async () => {
      const api = async (path: string, body: object) => (await fetch('http://localhost:3917/api/eval/conversations' + path,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<any>
      const { conversation_id: id } = await api('', { awb, tms_api_key: 'grader-key' })
      await api(`/${id}/messages`, { text: 'tomorrow morning' })
      return (await api(`/${id}/messages`, { text: 'yes' })).messages[0].text
    }
    let answer: Promise<string> | undefined
    const r = await run({ PORT: '3917', EVAL_HOOKS: '1', TMS_BASE_URL: `http://localhost:${(slow.address() as { port: number }).port}` },
      (out, k) => { kill = k; if (out.includes('listening')) answer ??= chat().catch((e) => `no answer: ${e}`) })
    slow.close()
    expect(await answer).toContain('Done')
    expect(r).toMatchObject({ code: 0 })
    expect(fake.writes).toHaveLength(1)
  }, 30_000)

  // As process 1 in a container it would otherwise ignore the signal until the host kills it.
  it('stops at once on SIGTERM while it still waits for the database', async () => {
    const r = await run({ PORT: '0', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x' }, (out, kill) => { if (out.includes('database not ready')) kill() })
    expect(r.code).toBe(0)
  }, 20_000)
})

describe('the output guard', () => {
  it("does not block the customer's own address when it is read back", async () => {
    const c = await start({ reason_code: 'ADDRESS_ISSUE' })
    const confirm = await c.say('Flat 12, Free School Street, near the park, pincode 400016')
    expect(confirm.join(' ')).toContain('Free School Street')
    await c.say('ok')
    expect(fake.writes.map((w) => w.body.line1)).toEqual(['Flat 12, Free School Street'])
  })

  it('nothing is confirmed unless its confirmation was actually sent', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const real = LANGS.en.t.confirm
    LANGS.en.t.confirm = 'Free delivery: {summary}. Reply YES.' // a template that fails the guard
    try {
      await c.say('tomorrow evening')
    } finally {
      LANGS.en.t.confirm = real
    }
    await c.say('ok')
    expect(fake.writes).toEqual([])
  })
})

describe('handoff reasons', () => {
  it('three unclear answers hand off as unclear; an action the brand does not allow as not_allowed', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    for (const t of ['asdf', 'qwer', 'zxcv']) await c.say(t)
    const [h] = await sql`select data from events where conversation_id = ${c.id} and type = 'handoff'`
    expect(h.data).toMatchObject({ reason: 'unclear' })
    await sql`insert into brands (name, allowed_actions) values ('NoRto', '{reattempt}') on conflict (name) do update set allowed_actions = '{reattempt}'`
    const r = await start({ reason_code: 'CUSTOMER_REFUSED', brand: 'NoRto' })
    await r.say('I never ordered this')
    const [n] = await sql`select data from events where conversation_id = ${r.id} and type = 'handoff'`
    expect(n.data).toMatchObject({ reason: 'not_allowed' })
  })
})

describe('a customer who asks for a person', () => {
  const handoffs = async (id: string) => (await sql`select data->>'reason' as reason from events where conversation_id = ${id} and type = 'handoff' order by id`).map((e) => e.reason)
  it('goes to the desk with its own reason, also from a chat the desk already has as unclear', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'hinglish' })
    expect(await c.say('mujhe kisi insaan se baat karni hai')).toEqual([LANGS.hinglish.t.human])
    expect(await c.say('mujhe kisi insaan se baat karni hai')).toEqual([])
    expect(await status(c.id)).toEqual({ status: 'needs_human', outcome: null })
    expect(await handoffs(c.id)).toEqual(['asked'])
    const u = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    for (const t of ['asdf', 'qwer', 'zxcv', 'connect me to an agent']) await u.say(t)
    expect(await handoffs(u.id)).toEqual(['unclear', 'asked'])
  })
  it('a booking they confirm themselves is made, and the chat still waits for a person until the desk acts', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    expect(await c.say('kal shaam bhej do, aur kisi se baat karao')).toHaveLength(2)
    expect(fake.writes).toEqual([])
    await c.say('haan')
    expect(fake.writes.map((w) => w.action)).toEqual(['reattempt'])
    expect(await status(c.id)).toEqual({ status: 'needs_human', outcome: 'reattempt' })
    await resolveByHuman(c.id, 'reattempt')
    await c.say('thursday morning')
    await c.say('yes')
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
  })
  it('the same message sent again and again books nothing and does not loop', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const said: number[] = []
    for (let i = 0; i < 5; i++) said.push((await c.say('kal shaam bhej do, aur kisi se baat karao')).length)
    expect(said).toEqual([2, 1, 0, 0, 0])
    expect(fake.writes).toEqual([])
  })
  it('a write that fails or is given up on is still named as the reason, so the desk can send it again', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('connect me to an agent, and come tomorrow morning')
    fake.faults.push(...Array(6).fill('500'))
    await c.say('yes')
    await sql`update outbox set attempts = 29, locked_until = null`
    fake.faults.push(...Array(6).fill('500'))
    await runOutbox()
    expect(await handoffs(c.id)).toEqual(['asked', 'write_gave_up'])
  })
})

describe('a write the worker gave up on', () => {
  it('hands the chat to the desk, and the desk can requeue it with the same key', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('tomorrow morning')
    fake.faults.push(...Array(6).fill('500'))
    await c.say('yes') // runs out of retries inside the request: "finalising"
    await sql`update outbox set attempts = 29, locked_until = null`
    fake.faults.push(...Array(6).fill('500'))
    await runOutbox() // the last allowed attempt fails too
    expect(await status(c.id)).toMatchObject({ status: 'needs_human' })
    const [h] = await sql`select data from events where conversation_id = ${c.id} and type = 'handoff'`
    expect(h.data).toMatchObject({ reason: 'write_gave_up', action: 'reattempt' })

    const [{ idem_key }] = await sql`select idem_key from outbox where conversation_id = ${c.id}`
    const path = `/api/conversations/${c.id}/retry-write`
    expect((await app.request(path, { method: 'POST' })).status).toBe(401) // desk only
    const cookie = await login()
    const res = await app.request(path, { method: 'POST', headers: { cookie } })
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ requeued: 1 })
    await runOutbox()
    expect(fake.writes.map((w) => w.key)).toEqual([idem_key])
    expect(await status(c.id)).toEqual({ status: 'resolved', outcome: 'reattempt' })
    expect((await app.request(path, { method: 'POST', headers: { cookie } })).status).toBe(409)
  })
})

describe('what the customer reads', () => {
  it.each([
    ['who are you', 'This is Plum delivery support. Your order: Kurta. To pay on delivery: ₹499.'],
    ['my address is correct', 'The address we have is: 108, Civil Lines'],
    ['tomorrow night', 'Please confirm: delivery on Wed 23 Dec, evening (4–8).'],
    ['Flat 4, MG Road, behind the temple, 400021', 'new address Flat 4, MG Road, behind the temple, Mumbai 400021.'],
    ['Flat 4, MG Road, near City Mall, 560001', '560001 is not a Mumbai pincode.'],
    ['27 dec', "We don't deliver on Sundays."],
    ['asdf', "Sorry, I didn't understand that."],
  ])('%s -> %s', async (text, want) => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE', city: 'Mumbai', brand: 'Plum' })
    if (text === '27 dec') clock.now = () => new Date('2026-12-24T03:30:00Z')
    try { expect((await c.say(text)).join('\n')).toContain(want) } finally { clock.now = () => NOW }
  })
  it('a booked day said again keeps the chat sorted, so no reminder follows', async () => {
    const c = await start({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await c.say('kal shaam')
    await c.say('haan')
    await c.say('kal shaam na?')
    expect(await status(c.id)).toMatchObject({ status: 'resolved' })
    await runTimers(new Date(NOW.getTime() + 61 * 60_000), { includeEval: true })
    expect(await sql`select 1 from events where conversation_id = ${c.id} and type = 'reminder'`).toHaveLength(0)
  })
})
