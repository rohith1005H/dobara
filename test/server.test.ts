// What the screens rely on: the buttons of the chat, and the order and the search of the desk's list.
import { describe, it, expect, beforeEach } from 'vitest'
import { setup } from './support.ts'
import { app, resetLimits } from '../src/server.ts'
import { clock, handleCustomerMessage, setHuman, startConversation } from '../src/conversation.ts'
import { parseRules } from '../src/understand.ts'
import { sql } from '../src/db.ts'

// By address, not by name: the type check of the server does not cover the web code.
const { CHAT_UI } = await import(new URL('../web/src/api.ts', import.meta.url).href)

const NOW = new Date('2026-12-22T03:30:00Z') // Tue 09:00 IST
clock.now = () => NOW
let fake: Awaited<ReturnType<typeof setup>>, cookie = ''
beforeEach(async () => {
  fake = await setup(() => NOW)
  resetLimits()
  const res = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-password' }) })
  cookie = res.headers.get('set-cookie')!.split(';')[0]
})
const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json() as Promise<any>
const open = async (seed: Parameters<typeof fake.seed>[0]) => (await startConversation('demo', fake.seed({ language: 'en', ...seed })))!.conversation

describe('the chat says what the bot is waiting for', () => {
  const chat = async (reason: string, ...texts: string[]) => {
    const c = await open({ reason_code: reason })
    for (const t of texts) await handleCustomerMessage(c.id, t)
    return get('/api/chat/' + c.chat_token)
  }
  it.each([
    ['CUSTOMER_NOT_REACHABLE', [], { what: 'day', day: '2026-12-23' }],
    ['FUTURE_DELIVERY_REQUESTED', [], { what: 'day', day: '2026-12-23' }],
    ['COD_NOT_READY', [], { what: 'pay_or_day', day: '2026-12-23' }],
    ['CUSTOMER_REFUSED', [], { what: 'still_want' }],
    ['ADDRESS_ISSUE', [], { what: 'line1' }],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow'], { what: 'slot', slots: ['morning', 'afternoon', 'evening'] }],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow evening'], { what: 'confirm' }],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes'], null],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'no'], { what: 'change' }],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes', 'no'], { what: 'change' }],
    ['CUSTOMER_NOT_REACHABLE', ['tomorrow evening', 'yes', 'no', 'thanks'], null],
  ])('%s after %j', async (reason, texts, asks) => {
    expect(await chat(reason, ...texts)).toMatchObject({ language: 'en', asks, waitsForTeam: false })
  })
  it('and when a person has to answer', async () => {
    const c = await open({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await handleCustomerMessage(c.id, 'connect me to an agent')
    expect(await get('/api/chat/' + c.chat_token)).toMatchObject({ asks: null, waitsForTeam: true })
    await setHuman(c.id, true)
    expect(await get('/api/chat/' + c.chat_token)).toMatchObject({ asks: null, waitsForTeam: true })
  })
})

it.each(Object.entries<any>(CHAT_UI))('the bot understands every button of the chat: %s', (_, ui) => {
  const read = (text: string, asked: string) => parseRules(text, { city: 'Pune', brand: 'Plum', name: 'Asha Verma', asked, now: NOW })
  for (const slot of ['morning', 'afternoon', 'evening'] as const) {
    expect(read(ui.slots[slot], 'slot')).toMatchObject({ slot })
    expect(read(`${ui.tomorrow} ${ui.slots[slot].toLowerCase()}`, 'day')).toMatchObject({ day: { kind: 'offset', days: 1 }, slot })
    for (let day = 0; day < 7; day++) {
      const name = new Date(Date.UTC(2026, 11, 20 + day)).toLocaleDateString(ui.locale, { timeZone: 'UTC', weekday: 'long' })      // the 20th is a Sunday
      expect(read(`${name} ${ui.slots[slot].toLowerCase()}`, 'day')).toMatchObject({ day: { kind: 'weekday', day }, slot })
    }
  }
  expect(read(ui.payOnline, 'day')).toMatchObject({ payOnline: true })
  expect(read(ui.answers[0], 'confirm')).toMatchObject({ yes: true, no: false })
  expect(read(ui.answers[1], 'confirm')).toMatchObject({ yes: false, no: true })
  const change = ui.change.map((t: string) => parseRules(t, { city: 'Pune', brand: 'Plum', name: 'Asha Verma', question: 'change', now: NOW }))
  expect(change.map((p: any) => p.change)).toEqual(['day', 'time', 'address'])
  if (_ !== 'en') expect(change.map((p: any) => p.language)).not.toContain('en') // a tap does not turn the chat to English
})

describe('the list of the desk', () => {
  it('shows who has waited longest first, page after page, with the reason', async () => {
    await open({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await sql`insert into conversations (id, chat_token, ndr_id, status, tenant, awb, brand, customer_name, phone, city, address, cod_amount, payment_mode, items, reason_code, language, state, created_at)
      select 'w' || n, 'w' || n, 'w' || n, 'needs_human', tenant, awb, brand, customer_name, phone, city, address, cod_amount, payment_mode, items, reason_code, language, state, created_at
      from conversations, generate_series(1, 60) n`
    await sql`insert into events (conversation_id, type, actor, at, data) select 'w' || n, 'handoff', 'system', ${NOW}::timestamptz - n * interval '1 hour', '{"reason":"asked"}' from generate_series(1, 60) n`
    const one = await get('/api/conversations?status=needs_human')
    const two = await get('/api/conversations?status=needs_human&cursor=' + one.nextCursor)
    expect([...one.items, ...two.items].map((c: any) => c.id)).toEqual(Array.from({ length: 60 }, (_, i) => 'w' + (60 - i)))
    expect(one.items[0]).toMatchObject({ waitingWhy: 'asked', waitingSince: '2026-12-19T15:30:00.000Z' })
    expect(two.nextCursor).toBeNull()
  })
  it('finds every word of a search in any order, and the brand', async () => {
    await open({ reason_code: 'CUSTOMER_NOT_REACHABLE', name: 'Asha Rani Verma', brand: 'Wakefit', city: 'Pune' })
    await open({ reason_code: 'CUSTOMER_NOT_REACHABLE', name: 'Asha Gupta' })
    const names = async (q: string) => (await get('/api/conversations?q=' + encodeURIComponent(q))).items.map((c: any) => c.customerName)
    expect(await names('verma  asha')).toEqual(['Asha Rani Verma'])
    expect(await names('wakefit pune')).toEqual(['Asha Rani Verma'])
    expect(await names('asha')).toHaveLength(2)
    expect(await names('asha chennai')).toEqual([])
  })
})

it('a page fetched to be compared does not make the browser ask for its data once more', async () => {
  const link = async (dest: string) => (await app.request('/settings', { headers: { cookie, accept: 'text/html', 'sec-fetch-dest': dest } })).headers.get('link')
  expect(await link('document')).toContain('/api/brands')
  expect(await link('empty')).toBeNull()
})
