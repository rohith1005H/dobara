// Run with `npm run check`. Checks the timeline wording and that a write and its retries stay one item,
// for both the real backend's event shape and the mock's.
import assert from 'node:assert/strict'
import { describeEvent, groupTimeline, writeGaveUp } from '../src/events.ts'
import type { TimelineEvent } from '../src/api.ts'

let id = 0
const ev = (type: string, data = {}, actor = 'tms') => ({ id: String(++id), type, at: '2026-12-22T10:00:00Z', actor, data }) as TimelineEvent

// Backend: only write_attempt has the key, and its actor is "system".
const real = groupTimeline([
  ev('ndr_received', { reason: 'COD_NOT_READY', attemptNo: 2 }),
  ev('write_attempt', { action: 'reattempt', key: 'k1', attempt: 1 }, 'system'),
  ev('write_retry', { action: 'reattempt', attempt: 1, httpStatus: 500 }),
  ev('write_ok', { action: 'reattempt', httpStatus: 200 }),
  ev('write_attempt', { action: 'reattempt', key: 'k2', attempt: 1 }, 'system'),
])
assert.equal(real.length, 3)
assert.deepEqual(real.slice(1).map((i) => i.kind === 'write' && [i.w.key, i.w.tries, i.w.state]), [['k1', 2, 'ok'], ['k2', 1, 'pending']])

const mock = groupTimeline([1, 2].flatMap((n) => [ev(n === 1 ? 'write_attempt' : 'write_retry', { action: 'reattempt', idempotencyKey: 'a' }), ev('write_failed', { action: 'reattempt', idempotencyKey: 'a', status: 500 })]))
assert.deepEqual(mock.map((i) => i.kind === 'write' && [i.w.tries, i.w.state]), [[2, 'bad']])

assert.equal(describeEvent(ev('ndr_received', { reason: 'COD_NOT_READY', attemptNo: 2 })).title, 'Delivery attempt 2 failed')
assert.equal(describeEvent(ev('model_parse', { intents: ['yes'], day: { kind: 'offset', days: 1 }, slot: 'evening' })).title, 'Understood: yes, tomorrow evening')
assert.equal(describeEvent(ev('model_parse', { intents: [], address: [] })).title, 'Couldn’t tell what they meant')
const gaveUp = [ev('handoff', { reason: 'write_gave_up' })]
assert.equal(writeGaveUp(gaveUp), true)
assert.equal(writeGaveUp([...gaveUp, ev('write_requeued')]), false)
assert.equal(writeGaveUp([ev('handoff', { reason: 'no_reply' })]), false)
console.log('events ok')
