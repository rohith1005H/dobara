# Architecture

## One process

```
  customer phone ──/chat/:token──┐            ┌── ops desk (web/dist, cookie session, SSE)
  grader ──/api/eval/...─────────┤            │
                                 ▼            ▼
                    ┌──────────── server.ts (Hono) ─────────────┐
                    │                                           │
                    │  conversation.ts  handleCustomerMessage   │
                    │   1. lock the conversation row            │
                    │   2. understand.ts  rules parser          │
                    │        └─ llm.ts  (optional, masked text) │
                    │   3. engine.ts  decide()  (pure)          │
                    │   4. outbox row ──► tms.ts ──► TMS        │
                    │   5. lang.ts templates ─► output guard    │
                    │   6. events (append-only)                 │
                    └───────────────────────────────────────────┘
   main.ts timers:  outbox worker 15 s · reminder/handoff 60 s · poller (optional)
                                 │
                             Postgres
```

| File | Job |
|---|---|
| `src/lang.ts` | Everything language-specific: the words the parser looks for, and every template, per language |
| `src/understand.ts` | Rules parser: dates, slots, address, intents, language; masking for the model |
| `src/llm.ts` | Claude Haiku 5.5 call with a JSON schema; merges with the rules result |
| `src/engine.ts` | State machine: `(state, parsed message, now) -> what to say, what to write` |
| `src/tms.ts` | TMS client: limiter, retries, Retry-After, timeouts, idempotency keys |
| `src/conversation.ts` | Glue: locking, outbox, rendering, reminders, desk actions, entry points |
| `src/server.ts` | HTTP: desk API, customer chat, SSE, eval hooks, static web app |
| `src/main.ts` | Starts the server and the timers |

## Why it is shaped like this

**The model understands, code decides.** The rules parser always runs. If an Anthropic key is set,
the model sees the message with names, phones, emails, numbers and the address span replaced by
placeholders, and returns intents, a day expression, a slot and a language. Its result can only add
what the rules missed; the rules win on STOP, dates they found, and the address (which the model
never sees). The engine is a pure function, so every rule is a unit test. Replies are templates, so
the bot cannot promise a refund; an output guard also checks the one place customer text appears
(the restated address).

**Writes go through an outbox.** Before any TMS write, a row with its idempotency key
(`conversation:action:intent-seq`) is committed. The request then tries for up to ~25 s. If the TMS
does not confirm in time, the customer is told we are finalising it, and the worker retries the same
row with the same key, also after a restart. The TMS replays a key's first result, so a write that
succeeded but lost its response is not applied twice. The customer is told "done" only after the TMS
confirmed.

**One message at a time per conversation.** `select ... for no key update` on the conversation row.
A second message waits for the first to finish.

**Rate limit.** A sliding one-minute window per API key, shared by everything in the process. A 429
blocks the whole key for its Retry-After. Graders send their own key, so their calls get their own
window.

## Data model

| Table | Holds |
|---|---|
| `ndrs` | Raw NDR as received, per tenant |
| `conversations` | One chat per NDR: customer, address, reason, language, `status`, `outcome`, engine `state` (jsonb), chat token, reminder timestamps |
| `events` | Append-only log: ndr_received, message_in/out, model_parse (flags and token cost, never raw text), write_attempt/retry/ok/failed (with HTTP status), reminder, handoff, takeover, opt_out. The desk timeline and the customer chat are both read from here |
| `outbox` | One row per TMS write: idempotency key, payload, status, attempts, result |
| `opt_outs` | `(tenant, subject)`; subject is the phone for the pilot, the AWB elsewhere |
| `brands` | Tone, allowed languages, allowed actions |

`state` is the engine's memory: what we last asked, the draft (date, slot, address parts), the
pending proposal waiting for a yes, the intent sequence, what was booked and done.

Tenants: `pilot` (poller, `TMS_API_KEY`), `demo` (demo endpoint, same key), `eval:<hash of key>`
(grader keys, held in memory only and never stored or logged).

## Trade-offs

- **Opt-out scope.** Per phone for the pilot. Sandbox NDRs all share one phone (checked: three
  created NDRs had the same number), so for demo and eval tenants it is per AWB, or one STOP would
  silence every later test.
- **Pilot cap.** The feed is 2,000 NDRs, 40 pages. The poller reads all of it (about 80 s at 30/min)
  but opens at most `PILOT_CAP` chats (default 60), so writes and reads of live chats still fit the
  budget.
- **Address then slot.** An address update leaves the shipment in status NDR with no next attempt
  (checked live). The bot asks for a slot after the address is saved, but books nothing unless the
  customer gives one.
- **The TMS accepts a re-attempt after RTO** (checked live). The engine refuses it instead.
- **In-process limiter and timers.** Fine for one instance. A second replica would need the limiter
  window and the worker claims (already row-based) to live in Postgres.
- **Eval keys in memory.** After a restart, a pending eval write waits until the grader uses that key
  again.
- **tsx at runtime.** The local Node build cannot strip TypeScript types, so `tsx` runs the source.
  No build step for the API.

## Adding a language (Telugu next)

A language is one entry in `src/lang.ts`: a `Pack` with its locale, slot names, the words the parser
looks for (yes, no, opt-out, weekdays, months, "near", pincode cues, promise words, ...) and every
template. TypeScript refuses a pack that misses a template. Then:

1. Add `te` (Telugu script) to `Lang` and `LANGS`; set `suffixes: true` (Telugu, like Tamil, glues
   case endings onto words).
2. Romanised "Tenglish": add its words to the `te` pack (the parser matches every pack's words) and
   a marker list like `HINGLISH_MARKERS` so detection can tell Tenglish from Hinglish.
3. Add the Telugu digit range to `normalize()` and the script range to `detectLanguage()`.
4. Map Telugu cities in `CITY_LANG`; add `te` to the language enum in `src/llm.ts`.
5. Add Telugu sample conversations to the eval and run it.
