import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { fakeTms } from './support.ts'
import { tms, tmsConfig, resetRateLimiter, TmsError } from '../src/tms.ts'

const now = () => new Date('2026-12-22T03:30:00Z') // Tue 09:00 IST
let fake: ReturnType<typeof fakeTms>
let slept: number[]
let t: number // a fake Date.now that only moves when the client sleeps

beforeEach(() => {
  fake = fakeTms(now)
  slept = []
  t = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => t)
  Object.assign(tmsConfig, { fetch: fake.fetch, sleep: async (ms: number) => { slept.push(ms); t += ms }, perMinute: 1e6 })
  resetRateLimiter()
})
afterEach(() => vi.restoreAllMocks())

describe('TMS client', () => {
  it('a write whose response is lost is retried with the same key and applied exactly once', async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    fake.faults.push('lose')
    const s = await tms('k').write(awb, 'reattempt', { date: '2026-12-23', slot: 'evening' }, 'conv1:reattempt:1')
    expect(s.next_attempt).toEqual({ date: '2026-12-23', slot: 'evening' })
    expect(fake.writes.filter((w) => w.action === 'reattempt')).toHaveLength(1)
    const sent = fake.calls.filter((c) => c.method === 'POST')
    expect(sent).toHaveLength(2)
    expect(sent.every((c) => c.key === 'conv1:reattempt:1')).toBe(true)
  })

  it('waits for Retry-After on 429, then succeeds', async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    fake.faults.push('429')
    await tms('k').shipment(awb)
    expect(slept).toEqual([2000])
    expect(fake.calls).toHaveLength(2)
  })

  it('retries 500s with backoff and gives up after maxAttempts with a retryable error', async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    fake.faults.push('500', '500')
    await tms('k').shipment(awb)
    expect(fake.calls).toHaveLength(3)
    expect(slept.every((ms) => ms >= 0 && ms <= 8000)).toBe(true)

    fake.faults.push(...Array(10).fill('500'))
    slept = []
    const err = await tms('k').shipment(awb).catch((e) => e)
    expect(err).toBeInstanceOf(TmsError)
    expect(err.retryable).toBe(true)
    expect(fake.calls).toHaveLength(3 + tmsConfig.maxAttempts)
  })

  it('does not retry a 422 and passes its code through', async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const err = await tms('k').write(awb, 'reattempt', { date: '2026-12-27', slot: 'evening' }, 'k1').catch((e) => e)
    expect(err.code).toBe('BAD_DATE')
    expect(err.retryable).toBe(false)
    expect(fake.calls).toHaveLength(1)
  })

  it('follows next_page to the end of the feed', async () => {
    for (let i = 0; i < 120; i++) fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const all = await tms('k').allNdrs()
    expect(all).toHaveLength(120)
    expect(fake.calls.map((c) => c.path)).toEqual([1, 2, 3].map((p) => `/v1/ndr?status=open&page=${p}&per_page=50`))
  })

  it('keeps each key under its per-minute limit', async () => {
    tmsConfig.perMinute = 2
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    for (let i = 0; i < 3; i++) await tms('key-a').shipment(awb, { deadline: Date.now() + 120_000 })
    expect(slept).toEqual([60_000]) // the third call waited for the window
    await tms('key-b').shipment(awb) // another key has its own window
    expect(slept).toEqual([60_000])
  })

  it('fails at once, as retryable, when waiting for the rate window would cross the deadline', async () => {
    tmsConfig.perMinute = 1
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    await tms('k').shipment(awb)
    const err = await tms('k').shipment(awb, { deadline: Date.now() + 5_000 }).catch((e) => e)
    expect(err).toBeInstanceOf(TmsError)
    expect(err.retryable).toBe(true)
    expect(slept).toEqual([])
  })

  it("another call's Retry-After counts against this call's deadline too", async () => {
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    fake.faults.push('429') // Retry-After: 2
    await tms('k').shipment(awb, { deadline: Date.now() + 1_000 }).catch(() => {})
    const err = await tms('k').pincode('400050', { deadline: Date.now() + 1_000 }).catch((e) => e)
    expect(err.retryable).toBe(true)
    expect(slept).toEqual([])
    expect(fake.calls).toHaveLength(1)
  })

  it('background calls leave a third of the window free for chats and demos', async () => {
    tmsConfig.perMinute = 3
    const { awb } = fake.seed({ reason_code: 'CUSTOMER_NOT_REACHABLE' })
    const long = { deadline: Date.now() + 120_000 }
    await tms('k').shipment(awb, { ...long, background: true })
    await tms('k').shipment(awb, { ...long, background: true })
    await tms('k').shipment(awb) // a chat's call does not wait
    expect(slept).toEqual([])
    await tms('k').shipment(awb, { ...long, background: true }) // the poller waits for the window
    expect(slept).toEqual([60_000])
  })
})
