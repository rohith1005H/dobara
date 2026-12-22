// In-process fake of the TMS sandbox for tests and the eval: same routes, same error shapes,
// idempotent replays, and injectable faults (500, 429, a write whose response is lost).
import { Hono } from 'hono'
import type { Ndr, Shipment } from '../src/tms.ts'
import { checkSlot } from '../src/understand.ts'

type Fault = '500' | '429' | 'lose'

export function fakeTms(now: () => Date) {
  const ndrs = new Map<string, Ndr & { status: string }>()
  const shipments = new Map<string, Shipment>()
  const replays = new Map<string, { status: number; body: unknown }>()
  const writes: { awb: string; action: string; body: any; key: string | null }[] = [] // applied writes only
  const calls: { method: string; path: string; key: string | null }[] = []
  const faults: Fault[] = []
  const app = new Hono()
  const err = (code: string, message: string) => ({ error: { code, message } })

  app.use('*', async (c, next) => {
    if (!c.req.header('authorization')?.startsWith('Bearer ')) return c.json(err('UNAUTHORIZED', 'missing key'), 401)
    await next()
  })
  app.get('/v1/ndr', (c) => {
    const awb = c.req.query('awb')
    const status = c.req.query('status')
    const all = [...ndrs.values()].filter((n) => (awb ? n.awb === awb : !status || n.status === status))
    const per = Number(c.req.query('per_page') ?? 50), page = Number(c.req.query('page') ?? 1)
    const data = all.slice((page - 1) * per, page * per)
    return c.json({ data, page, per_page: per, total: all.length, next_page: page * per < all.length ? page + 1 : null })
  })
  app.get('/v1/shipments/:awb', (c) => {
    const s = shipments.get(c.req.param('awb'))
    return s ? c.json(s) : c.json(err('NOT_FOUND', 'No such shipment'), 404)
  })
  app.get('/v1/pincodes/:p', (c) => {
    const p = c.req.param('p')
    const valid = /^[1-9]\d{5}$/.test(p)
    return c.json({ pincode: p, valid, serviceable: valid && !p.startsWith('99') })
  })
  app.post('/v1/sandbox/ndr', async (c) => {
    const b: any = await c.req.json()
    const n = seed({ reason_code: b.reason_code, language: b.language, name: b.customer_name })
    return c.json(n, 201)
  })
  app.post('/v1/shipments/:awb/:action', async (c) => {
    const key = c.req.header('idempotency-key') ?? null
    if (key && replays.has(key)) {
      const r = replays.get(key)!
      c.header('idempotent-replay', 'true')
      return c.json(r.body as object, r.status as 200)
    }
    const awb = c.req.param('awb'), action = c.req.param('action')
    const s = shipments.get(awb)
    if (!s) return c.json(err('NOT_FOUND', 'No such shipment'), 404)
    const body: any = await c.req.json().catch(() => ({}))
    let status = 200, out: unknown = s
    if (action === 'reattempt') {
      if (!['morning', 'afternoon', 'evening'].includes(body.slot)) { status = 422; out = err('BAD_SLOT', 'slot must be morning, afternoon or evening') }
      else if (!['ok', 'slot_passed'].includes(checkSlot(body.date, undefined, now()))) { status = 422; out = err('BAD_DATE', 'bad date') }
      else Object.assign(s, { status: 'REATTEMPT_SCHEDULED', next_attempt: { date: body.date, slot: body.slot } })
    } else if (action === 'address') {
      if (body.pincode?.startsWith('99')) { status = 422; out = err('NOT_SERVICEABLE', 'We do not deliver to this pincode') }
      else s.address = { line1: body.line1, landmark: body.landmark, city: body.city, pincode: body.pincode }
    } else if (action === 'payment-mode') Object.assign(s, { payment_mode: 'PREPAID_PENDING', payment_link: `https://pay.example/${awb}` })
    else if (action === 'rto') s.status = 'RTO_CONFIRMED'
    else if (action === 'opt-out') s.opted_out = true
    else return c.json(err('NOT_FOUND', 'no such action'), 404)
    if (status === 200) { writes.push({ awb, action, body, key }); out = structuredClone(s) }
    if (key) replays.set(key, { status, body: out })
    return c.json(out as object, status as 200)
  })

  let n = 0
  function seed(o: { awb?: string; reason_code: string; language?: string | null; name?: string; city?: string; brand?: string; payment_mode?: string }) {
    n++
    const ndr: Ndr & { status: string } = {
      ndr_id: `NDRFAKE${n}`, awb: o.awb ?? `AWBFAKE${n}`, brand: o.brand ?? 'Plum', reason_code: o.reason_code,
      attempt_no: 1, attempted_at: now().toISOString(), payment_mode: o.payment_mode ?? 'COD', cod_amount: 499,
      customer: { name: o.name ?? 'Kavya Sharma', phone: '9000000001', preferred_language: o.language ?? null },
      address: { line1: '108, Civil Lines', city: o.city ?? 'Mumbai', pincode: '400013' },
      items: [{ sku: 'SKU1', name: 'Kurta', qty: 1 }], status: 'open',
    }
    ndrs.set(ndr.awb, ndr)
    shipments.set(ndr.awb, { awb: ndr.awb, status: 'NDR', next_attempt: null, address: { ...ndr.address, landmark: '' },
      payment_mode: ndr.payment_mode, payment_link: null, opted_out: false })
    return ndr
  }

  async function fetch(url: string, init: RequestInit) {
    const u = new URL(url)
    calls.push({ method: init.method ?? 'GET', path: u.pathname + u.search, key: new Headers(init.headers).get('idempotency-key') })
    const fault = faults.shift()
    if (fault === '500') return Response.json(err('INTERNAL', 'random failure'), { status: 500 })
    if (fault === '429') return Response.json(err('RATE_LIMITED', 'slow down'), { status: 429, headers: { 'retry-after': '2' } })
    const res = await app.request(u.pathname + u.search, init)
    if (fault === 'lose') throw new TypeError('fetch failed') // the write happened; the response did not arrive
    return res
  }

  return { fetch, seed, writes, calls, faults, shipments, ndrs }
}

// Points the TMS client at a fresh fake, with instant sleeps and no rate limit, and empties the database.
export async function setup(now: () => Date) {
  const { tmsConfig, resetRateLimiter } = await import('../src/tms.ts')
  const { sql, migrate } = await import('../src/db.ts')
  const fake = fakeTms(now)
  Object.assign(tmsConfig, { fetch: fake.fetch, sleep: async () => {}, perMinute: 1e6 })
  resetRateLimiter()
  await migrate()
  await sql`truncate events, outbox, opt_outs, conversations, ndrs, brands restart identity cascade`
  return fake
}
