# Architecture

## One process

```
  customer phone ──/chat/:token──┐            ┌── ops desk (web/dist, cookie session, SSE)
  grader ──/api/eval/...─────────┤            │
                                 ▼            ▼
                    ┌──────────── server.ts (Hono) ─────────────┐
                    │  limits per IP · 16 KB bodies             │
                    │  conversation.ts  handleCustomerMessage   │
                    │   1. one message per chat at a time,      │
                    │      row lock (own small pool)            │
                    │   2. understand.ts  rules parser          │
                    │        └─ llm.ts  (optional, masked text) │
                    │   3. engine.ts  decide()  (pure)          │
                    │   4. outbox row ──► tms.ts ──► TMS        │
                    │   5. lang.ts templates ─► output guard    │
                    │   6. events (append-only)                 │
                    └───────────────────────────────────────────┘
   background, woken from memory: outbox worker · reminder/handoff · poller (off by default)
                                 │
                             Postgres
```

| File | Job |
|---|---|
| `src/lang.ts` | Everything language-specific: the words the parser looks for, and every template, per language |
| `src/understand.ts` | Rules parser: dates, slots, address, intents, language; masking for the model |
| `src/llm.ts` | The only file that talks to a model; merges its answer with the rules result |
| `src/engine.ts` | State machine: `(state, parsed message, now) -> what to say, what to write` |
| `src/tms.ts` | TMS client: per-key limiter, retries, Retry-After, one deadline per request, idempotency keys |
| `src/conversation.ts` | Glue: locking, outbox, rendering and guard, reminders, desk actions, background scheduling |
| `src/server.ts` | HTTP: desk API, customer chat, SSE, eval hooks, limits, static web app |
| `src/db.ts` | Two connection pools, migrations, the event log |
| `src/main.ts` | Required settings, startup recovery, poller, graceful shutdown |

## Why it is shaped like this

**The model understands, code decides.** The rules parser always runs and the app is complete on rules
alone; the model is optional (no key is bought for this project). When a model is configured it sees
the message with names, phones, emails, numbers and the address replaced by placeholders, and returns
intents, a day expression, a slot and a language. `merge()` in `src/llm.ts` combines the two:

- the address comes from the rules only (the model never sees it), and rule-found days and slots win;
- flags are OR-ed, so the model can add what the rules missed, with two limits:
  - an opt-out only the model saw counts unless the same message also asks for a delivery, online
    payment or an address change;
  - a "yes" only the model saw counts only if the message has no day, slot, question mark or objection
    (no, refuse, discount, abuse, opt-out). Customers agree in many ways, but "fine, but evening?" must
    never confirm a booking.

The model is not called while an address part is being asked for, or on an address-issue chat before
its address is saved, and not after the day's model budget (`LLM_DAILY_CAP_INR`) is spent.

The engine is a pure function, so every rule is a unit test. Replies are templates, so the bot cannot
promise a refund. An output guard checks every outgoing message for promise words, ignoring the
customer's own restated address ("12 Free School Street" is theirs, not our promise). If the guard
blocks a message, the pending proposal is dropped and the desk is called: **nothing can be confirmed
unless its confirmation was actually sent.**

**Writes go through an outbox.** Before any TMS write, a row with its idempotency key is committed.
The key is `conversation:action:intent-seq:payload-hash` (the hash is the first 8 hex characters of
the SHA-256 of the request body). The request then tries for up to 25 s; the rate-limit wait, the
pincode check and every retry share that one deadline, and a wait that would cross it fails at once.
If the TMS has not confirmed in time, the customer is told we are finalising it, and the worker retries
the same row with the same key, also after a restart. The TMS replays a key's first result, so a write
that succeeded but lost its response is not applied twice. The customer is told "done" only after the
TMS confirmed. If the worker gives up (30 attempts), the chat goes to the desk with reason
`write_gave_up`, and `POST /api/conversations/:id/retry-write` puts the row back with the same key.

**One message at a time per conversation.** In the process, messages to one chat queue behind each
other; across processes, `select ... for no key update` on the conversation row. The row-lock
transactions use their own small pool (a third of `DB_MAX_CONNECTIONS`, default 12 in total), and
their inner queries use the main pool, so lock holders can always finish.

**Rate limit.** A sliding one-minute window per TMS key, shared by everything in the process. A 429
blocks the whole key for its Retry-After. Graders send their own key, so their calls get their own
window. The poller's calls are "background": they leave a third of each minute free, so a demo or a
chat never queues behind a poll.

**An idle app sends the database nothing.** The free database suspends after 5 idle minutes. There
is no polling loop: at startup the worker finishes pending writes and the timers send reminders that
fell due while the app slept; after that each runs only at the next due time, known from memory (set
when a write is left pending or a chat starts waiting for the customer). The first query at startup
retries for 10 s while a suspended database wakes. `/api/health` touches no database;
`/api/health/db` runs `select 1`. On SIGTERM the app stops waking, lets in-flight messages and writes
finish for up to 25 s, then exits.

## Data model

| Table | Holds |
|---|---|
| `ndrs` | Raw NDR as received, per tenant |
| `conversations` | One chat per NDR: customer, address, reason, language, `status`, `outcome`, engine `state` (jsonb), chat token, reminder timestamps |
| `events` | Append-only log: ndr_received, message_in/out, model_parse (flags and token cost, never raw text), write_attempt/retry/ok/failed (with HTTP status), reminder, handoff (with reason), takeover, opt_out, write_requeued. The desk timeline and the customer chat are both read from here |
| `outbox` | One row per TMS write: idempotency key, payload, status, attempts, result |
| `opt_outs` | `(tenant, subject)`; subject is the phone for the pilot, the AWB elsewhere |
| `brands` | Tone, allowed languages, allowed actions |
| `eval_keys` | Grader TMS keys, AES-256-GCM encrypted with a key derived (HKDF) from `EVAL_KEY_SECRET`, the tenant bound in as associated data. Saved only after the TMS accepted the key |

`state` is the engine's memory: what we last asked, the draft (date, slot, address parts), the
pending proposal waiting for a yes, the intent sequence, what was booked and done.

Tenants: `pilot` (poller, `TMS_API_KEY`), `demo` (demo endpoint, same key), `eval:<hash of key>`
(grader keys, never logged or returned).

## Metrics (`GET /api/metrics`)

Eval (grader) chats are left out. Pilot and demo chats count, because judges expect their demo to
move the numbers.

| Field | Definition |
|---|---|
| `ndrs` | NDRs received (pilot and demo) |
| `contacted` | Chats where at least one message (opener or reminder) was actually sent |
| `replied` | Chats where the customer wrote at least once |
| `rescued` | Chats with a re-attempt, address or online-payment write the TMS confirmed, that did not end in RTO. An outcome marked by hand on the desk is not a rescue |
| `rescuedPct` | rescued ÷ contacted × 100 |
| `medianResolveMinutes` | Over rescued chats: from the NDR's `attempted_at` (else the chat's start) to the first confirming write |
| `llmCostInr`, `costPerRescueInr` | Model spend, and that ÷ rescued (null with no rescues) |
| `needsHuman`, `optedOut` | Chats in that status now |

## Choices worth knowing

- **Opt-out scope.** Per phone for the pilot. Sandbox NDRs all share one phone (checked: three
  created NDRs had the same number), so for demo and eval tenants it is per AWB, or one STOP would
  silence every later test. An opt-out sent while the desk has the chat is honoured the same way.
- **After an abuse close, a calm later message is served.** The chat closes politely with the ops
  contact and no write. If the same customer later writes calmly ("sorry, tomorrow evening please"),
  the bot helps them. Refusing a customer who wants their parcel would cost a rescue for no safety gain.
- **Reminders and handoffs** are skipped for eval chats (nobody reads them) and reminders wait for
  9:00-21:00 IST. A chat whose write is being finalised is not waiting for the customer.
- **Pilot cap.** The poller is off by default. When on, it keeps at most `PILOT_CAP` (default 60)
  pilot chats open, does not read the feed at all when the cap is reached, and only opens NDRs
  attempted in the last 48 hours. Reading the whole feed is 40 calls.
- **Address then slot.** An address update leaves the shipment in status NDR with no next attempt
  (checked live). The bot asks for a slot after the address is saved, but books nothing unless the
  customer gives one.
- **The TMS accepts a re-attempt after RTO** (checked live). The engine refuses it instead.
- **Per-process state.** The TMS limiter, the abuse limits and the per-chat message queue live in the
  process. Fine for one instance; several replicas would each allow the full amounts.
- **tsx at runtime.** The local Node build cannot strip TypeScript types, so `tsx` runs the source.

## What broke and how we fixed it

Each of these was found by an independent review of the code, which reproduced it. We then wrote a
test that failed on the old code, fixed it, and kept the test (`test/flow.test.ts`).

**1. Ten messages at once hung the app.** `handleCustomerMessage` held a pooled connection for its
row-lock transaction, and its inner queries (event log, outbox, brand settings) needed a second
connection from the same 10-connection pool. With ten messages in flight, every connection was held
by a transaction waiting for a connection: a deadlock that lasted until restart. The test sends 40
messages at once, across 40 chats and to one chat; on the old code it was still waiting after 20 s.
Fix: the row-lock transactions get their own small pool, so inner queries always find a connection,
and messages to one chat queue in the process so a busy chat holds at most one lock connection. (A
semaphore around the handler was rejected: a slow TMS call would block unrelated chats.)

**2. A new booking could replay an old one.** The idempotency key was `conversation:action:seq`. If
the process died after the TMS applied a write but before the conversation's new state (with
`seq + 1`) was committed, the next booking reused the same `seq`, hence the same key. The TMS replays
the first result for a key, so a customer who then chose Thursday evening was told their delivery was
booked for the old slot. The test rolls the state back after a booking, books a different slot, and
checks that the TMS got the new one. Fix: the key ends with a hash of the request body, so a different
request can never reuse a key, while a retry of the same request still does. In the same area, taking
over a chat read the whole state and wrote it back, which could undo a `seq` change made by a message
being handled at that moment; takeover and release are now single atomic updates.

**3. STOP was ignored while the desk had the chat.** For a chat taken over by the desk, incoming
messages returned `[]` before anything was read, so an opt-out was never recorded, never sent to the
TMS, and the desk could keep messaging. The test takes over a chat, sends an opt-out, and checks the
TMS write, the status, and that a desk message is then refused (403). Fix: while the desk has a chat,
each message is still checked for an opt-out by the rules; one is handled exactly as it would be
without the desk.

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
