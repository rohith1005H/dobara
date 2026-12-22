// Client for the Dellivery TMS. One rule above all: a write is always retried with the same
// Idempotency-Key, because the TMS can apply a write and still lose the response.
import type { Address } from './engine.ts'

export type Ndr = {
  ndr_id: string; awb: string; brand: string; reason_code: string; courier_remark?: string; attempt_no?: number; attempted_at?: string
  payment_mode: string; cod_amount: number
  customer: { name: string; phone: string; preferred_language: string | null }
  address: { line1: string; landmark?: string; city: string; pincode: string }
  items: { sku?: string; name: string; qty: number }[]
}
export type Shipment = {
  awb: string; status: string; next_attempt: { date: string; slot: string } | null
  address: Address; payment_mode: string; payment_link: string | null; opted_out: boolean
}
export type WriteAction = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out'
export type Retry = { attempt: number; httpStatus: number; waitMs: number }

export class TmsError extends Error {
  status: number // 0 = no response (network error or timeout)
  code: string
  retryable: boolean
  constructor(status: number, code: string, message: string, retryable: boolean) {
    super(message)
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

// Tests and the eval swap `fetch` for an in-process fake and `sleep` for an instant one.
export const tmsConfig = {
  baseUrl: process.env.TMS_BASE_URL ?? 'https://d2fx6o52qv8n2b.cloudfront.net',
  fetch: (url: string, init: RequestInit) => fetch(url, init),
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  perMinute: Number(process.env.TMS_RATE_PER_MIN ?? 30),
  timeoutMs: 8_000,
  maxAttempts: 6,
}

// Sliding one-minute window per API key, shared by every caller in this process.
// ponytail: in-process only; a second replica would need the window in Postgres or Redis.
const windows = new Map<string, { calls: number[]; blockedUntil: number }>()
// Background callers (the poller) leave a third of each minute free, so a demo or a chat never queues behind a poll.
async function takeSlot(apiKey: string, deadline: number, background = false) {
  const limit = background ? tmsConfig.perMinute - Math.ceil(tmsConfig.perMinute / 3) : tmsConfig.perMinute
  for (;;) {
    const w = windows.get(apiKey) ?? { calls: [], blockedUntil: 0 }
    windows.set(apiKey, w)
    const now = Date.now()
    w.calls = w.calls.filter((t) => t > now - 60_000)
    const full = w.calls.length >= limit ? w.calls[w.calls.length - limit] + 60_000 - now : 0
    const wait = Math.max(w.blockedUntil - now, full)
    if (wait <= 0) { w.calls.push(now); return }
    if (now + wait >= deadline) throw new TmsError(429, 'OUT_OF_TIME', 'rate limit wait would pass the deadline', true)
    await tmsConfig.sleep(wait)
  }
}
export const resetRateLimiter = () => windows.clear()

// Full jitter: random wait up to 500ms, 1s, 2s, ... capped at 8s.
const backoff = (attempt: number) => Math.random() * Math.min(8_000, 500 * 2 ** (attempt - 1))
function retryAfterMs(res: Response) {
  const h = res.headers.get('retry-after')
  if (!h) return undefined
  const secs = Number(h)
  return Number.isFinite(secs) ? secs * 1000 : Math.max(0, Date.parse(h) - Date.now())
}

type CallOpts = { body?: unknown; idempotencyKey?: string; deadline?: number; background?: boolean; onRetry?: (r: Retry) => void }
export type Budget = { deadline?: number; background?: boolean }

async function call<T>(apiKey: string, method: string, path: string, o: CallOpts = {}): Promise<T> {
  const deadline = o.deadline ?? Date.now() + 25_000
  for (let attempt = 1; ; attempt++) {
    await takeSlot(apiKey, deadline, o.background)
    let res: Response | undefined
    let data: any = null
    try {
      res = await tmsConfig.fetch(tmsConfig.baseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          ...(o.body !== undefined && { 'content-type': 'application/json' }),
          ...(o.idempotencyKey && { 'idempotency-key': o.idempotencyKey }),
        },
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
        signal: AbortSignal.timeout(Math.max(1, Math.min(tmsConfig.timeoutMs, deadline - Date.now()))),
      })
      data = await res.json().catch(() => null)
    } catch {
      res = undefined // timeout or connection error: the TMS may still have applied a write
    }
    if (res?.ok) return data as T
    const status = res?.status ?? 0
    const retryable = status === 0 || status === 429 || status >= 500
    const code = data?.error?.code ?? (status ? `HTTP_${status}` : 'NO_RESPONSE')
    const message = data?.error?.message ?? (status ? `TMS answered ${status}` : 'TMS did not answer')
    if (!retryable) throw new TmsError(status, code, message, false)

    let wait = backoff(attempt)
    if (status === 429) {
      wait = retryAfterMs(res!) ?? wait
      windows.get(apiKey)!.blockedUntil = Date.now() + wait // everyone using this key waits, not just this call
    }
    if (attempt >= tmsConfig.maxAttempts || Date.now() + wait >= deadline) throw new TmsError(status, code, message, true)
    o.onRetry?.({ attempt, httpStatus: status, waitMs: Math.round(wait) })
    await tmsConfig.sleep(wait)
  }
}

export function tms(apiKey: string) {
  const enc = encodeURIComponent
  return {
    async ndrByAwb(awb: string, b: Budget = {}) {
      return (await call<{ data: Ndr[] }>(apiKey, 'GET', `/v1/ndr?awb=${enc(awb)}`, b)).data[0] ?? null
    },
    // One page. `total` is what the sandbox returns today; the API docs do not promise it, so it may be missing.
    ndrPage: (status: string, page: number, perPage: number, b: Budget = {}) =>
      call<{ data: Ndr[]; next_page: number | null; total?: number }>(apiKey, 'GET', `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`, b),
    // Follows next_page to the end, from page `from`. 2,000 NDRs = 40 calls, so the limiter spreads this over ~2 min.
    async allNdrs(status = 'open', b: Budget = {}, from = 1) {
      const out: Ndr[] = []
      for (let page: number | null = from; page;) {
        const r: { data: Ndr[]; next_page: number | null } = await call(apiKey, 'GET', `/v1/ndr?status=${status}&page=${page}&per_page=50`, b)
        out.push(...r.data)
        page = r.next_page
      }
      return out
    },
    shipment: (awb: string, b: Budget = {}) => call<Shipment>(apiKey, 'GET', `/v1/shipments/${enc(awb)}`, b),
    pincode: (p: string, b: Budget = {}) => call<{ pincode: string; valid: boolean; serviceable: boolean }>(apiKey, 'GET', `/v1/pincodes/${enc(p)}`, b),
    write: (awb: string, action: WriteAction, body: unknown, idempotencyKey: string, o: Omit<CallOpts, 'body' | 'idempotencyKey'> = {}) =>
      call<Shipment>(apiKey, 'POST', `/v1/shipments/${enc(awb)}/${action}`, { ...o, body, idempotencyKey }),
    sandboxNdr: (body: { reason_code: string; language: string; customer_name: string }) =>
      call<Ndr>(apiKey, 'POST', '/v1/sandbox/ndr', { body, idempotencyKey: crypto.randomUUID() }),
  }
}
