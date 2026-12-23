# Architecture

## One process

```
  customer phone ──/chat/:token──┐            ┌── ops desk (web/dist, cookie session, SSE)
  grader ──/api/eval/...─────────┤            │
                                 ▼            ▼
                    ┌──────────── server.ts (Hono) ─────────────┐
                    │  limits per IP · 64 KB bodies             │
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
   background, woken from memory: outbox worker · reminder/handoff · feed watch (every 4 min)
                                 │
                             Postgres
```

| File | Job |
|---|---|
| `src/lang.ts` | Everything language-specific: the words the parser looks for, and every template, per language |
| `src/understand.ts` | Rules parser: dates, slots, address, intents, language; masking for the model |
| `src/llm.ts` | The only file that talks to a model (OpenAI-compatible fetch, primary then fallback); validates and merges its answer with the rules result |
| `src/engine.ts` | State machine: `(state, parsed message, now) -> what to say, what to write` |
| `src/tms.ts` | TMS client: per-key limiter, retries, Retry-After, one deadline per request, idempotency keys |
| `src/conversation.ts` | Glue: locking, outbox, rendering and guard, reminders, desk actions, background scheduling |
| `src/server.ts` | HTTP: desk API, customer chat, SSE, eval hooks, limits, static web app |
| `src/db.ts` | Two connection pools, migrations, the event log |
| `src/main.ts` | Required settings, startup recovery, feed watch timer, graceful shutdown |

## Why it is shaped like this

**The model understands, code decides.** The rules parser always runs and the app is complete on rules
alone; the model is optional and set by env. The adapter was tested live with NVIDIA's hosted trial API
(`nemotron-3-ultra-550b-a55b`), whose terms allow testing only; a real rollout needs another provider
(README, "How this runs on ₹0").
When a model is configured and the rules are unsure of a message, it sees
the message with names, phones, emails, numbers and the address replaced by placeholders, and returns
intents, a day expression, a slot and a language. `merge()` in `src/llm.ts` combines the two:

- the address comes from the rules only (the model never sees it), and rule-found days and slots win;
- flags are OR-ed, so the model can add what the rules missed, with these limits:
  - an opt-out only the model saw is never written, because an opt-out has no confirmation step. The bot asks
    ("reply STOP and we will"), sends no reminder, and opts out on STOP or a plain yes. It is dropped if the
    message also asks for a delivery, online payment or an address change. A bare "don't send", which can mean
    the parcel, is asked about in the same way;
  - abuse only the model saw is ignored, because it closes the chat;
  - a "yes" only the model saw counts only if the message has no day, slot, question mark or objection
    (no, refuse, discount, abuse, opt-out). Customers agree in many ways, but "fine, but evening?" must
    never confirm a booking.

**A model answer alone writes nothing.** A message only the model could read is marked `guessed`. A guessed yes
is answered with "reply just YES or NO", and a guessed return or day repeated is not an agreement: only words
the rules read complete a write. In tests models took "maybe" and "देखता हूँ" ("I'll see") for a yes.

**A return needs a yes.** A return cannot be undone, and any refusal word can be misread ("the delivery boy
refused to come"). So a refusal only proposes the return. "Yes return it" and "haan wapas kar do" agree to
it; the refusal said again does not. It gets a plain "YES or NO", then the desk takes over and the bot stays
quiet about it. Days, slots and addresses follow the same rule (`propose()` in `src/engine.ts`). Only online
payment asked for twice counts as agreed: nothing is paid until the customer uses the link.

### When the model is asked

Only when the rules are unsure: `rulesUnsure()` in `src/llm.ts` is true when the rules found **none**
of: opt-out, abuse, a request for a person, discount request, refusal or refusal reason, online payment, "I want it", yes,
no, a day, a slot, a ruled-out time ("not tomorrow"), a numbered choice, or any address part. A
message with any of these is acted on by the rules alone: the model could only add flags, and the
free quota is kept for messages the rules could not read at all ("bhaiya dekh
lo", a sentence in a language mix the word lists miss). Also never:

- while an address part is being asked for, or on an address-issue chat before its address is
  saved (addresses never go to the model);
- while every provider is resting, or after `LLM_DAILY_CALLS` (300) model calls this IST day.

Each skip is logged as a `model_parse` event with `source: 'rules'` and why (`no_model`, `address`,
`rules_sure`, `resting`, `daily_cap`); `/api/metrics` adds these up under `readers`.

### Model output is untrusted

The call is a plain `fetch` to `${LLM_BASE_URL}/chat/completions` with a strict JSON schema
(`response_format`, checked live with NVIDIA). NVIDIA's models also get
`enable_thinking: false`, sent to no one else. If that
provider fails, the fallback (`LLM_FALLBACK_*`) is tried, within the **same** `LLM_TIMEOUT_MS`
deadline. `validate()` parses the answer (stripping a ```json fence), keeps only known intents, and
drops a day, slot or language that is not one of the allowed values. A 429, an HTTP error, a cut-off
or unparseable answer, a timeout or no key: the rules result is used, and the reason is logged. A
provider that answers 429, or fails 3 times in a row, is skipped for `LLM_REST_MINUTES` (5). The
model can never revive a day or slot the rules saw ruled out, nor add one next to a "no". Cost is tokens × the configured price
(0 on free tiers), kept so a paid model would show its real cost.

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
window. The feed watch's calls are "background": they leave a third of each minute free, so a demo
or a chat never queues behind it, and a check gives up after 5 s rather than wait for room.

**An idle app sends the database nothing.** The free database suspends after 5 idle minutes. There
is no database polling: at startup the worker finishes pending writes and the timers send reminders that
fell due while the app slept; after that each runs only at the next due time, known from memory (set
when a write is left pending or a chat starts waiting for the customer). The first query at startup
retries for 10 s while a suspended database wakes. `/api/health` touches no database;
`/api/health/db` runs `select 1`. On SIGTERM the app stops waking, lets in-flight messages and writes
finish for up to 25 s, then exits.

**The feed watch touches the TMS, not the database.** Every `FEED_CHECK_MINUTES` (4) one TMS call
reads the last known page of open NDRs, because the feed lists the oldest first. If every NDR there
is already seen and no page follows, it is done, with no query. Otherwise it counts open pilot
chats, steps back while a page starts with an unseen NDR (rescued ones drop out and move the rest
forward), reads from there to the end, stores the new NDRs and opens chats for those attempted in
the last 48 hours, up to `PILOT_CAP`. NDRs left out for lack of room are not stored, so later checks
try them again. An earlier version compared the feed's total and first NDR id; one rescue plus one
new failure left both unchanged, and the new customer was missed. Why every 4
minutes: the job is to reach a customer within 30 minutes of a failed attempt, and Railway's free
plan sleeps a service after 5 to 10 minutes without outbound traffic, which would stop the
in-memory timers. The check is that traffic; there is no separate self-ping.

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

Tenants: `pilot` (feed watch, `TMS_API_KEY`), `demo` (demo endpoint, same key), `eval:<hash of key>`
(grader keys, never logged or returned).

## Metrics (`GET /api/metrics`)

Eval (grader) chats are left out. Pilot and demo chats count, because judges expect their demo to
move the numbers.

| Field | Definition |
|---|---|
| `ndrs` | NDRs received (pilot and demo) |
| `contacted` | Chats where at least one message (opener or reminder) was actually sent |
| `replied` | Chats where the customer wrote at least once, counted from the event log over the same chats as `rescued`. Every rescue has a reply, so rescued ÷ replied (shown next to `rescuedPct` on the desk) is never over 100% |
| `rescued` | Chats with a re-attempt, address or online-payment write the TMS confirmed, that did not end in RTO. An outcome marked by hand on the desk is not a rescue |
| `rescuedPct` | rescued ÷ contacted × 100 |
| `medianResolveMinutes` | Over rescued chats: from the NDR's `attempted_at` (else the chat's start) to the first confirming write |
| `llmCostInr`, `costPerRescueInr` | Model spend, and that ÷ rescued (null with no rescues). 0 on free providers |
| `readers` | Customer messages read by the rules alone (`rules`), by each model (`model`: provider host and model, count), and by the rules after a failed model call (`modelFailedRulesUsed`) |
| `needsHuman`, `optedOut` | Chats in that status now |

## Choices worth knowing

- **Opt-out scope.** Per phone for the pilot. Sandbox NDRs all share one phone (checked: three
  created NDRs had the same number), so for demo and eval tenants it is per AWB, or one STOP would
  silence every later test. An opt-out sent while the desk has the chat is honoured the same way.
- **Asking for a person.** "Connect me to an agent" or "kisi se baat karao" hands the chat to the desk with
  reason `asked`. The bot says so once, then stays quiet until the customer writes something it can act
  on. A day, address or return in the same message is still read and confirmed as usual, never booked on
  the request alone, and a yes that comes with the request is asked for once more. Unlike other
  handoffs, the chat stays `needs_human` even after a booking, until the desk takes over or closes it:
  we said a person will reply. "Call me" counts only when it is not about the courier's visit ("call me
  before coming") and the message asks for no delivery ("come tomorrow and call me").
- **After an abuse close, a calm later message is served.** The chat closes politely with the ops
  contact and no write. If the same customer later writes calmly ("sorry, tomorrow evening please"),
  the bot helps them. Refusing a customer who wants their parcel would cost a rescue for no safety gain.
- **Reminders and handoffs** are skipped for eval chats (nobody reads them) and reminders wait for
  9:00-21:00 IST. A chat whose write is being finalised is not waiting for the customer.
- **Pilot cap.** The feed watch runs whenever `TMS_API_KEY` is set (`FEED_WATCH=0` turns it off).
  It keeps at most `PILOT_CAP` (default 60) pilot chats open, reads no pages when the cap is
  reached, and only opens NDRs attempted in the last 48 hours. Reading the whole feed is 40 calls;
  after the first check, a grown feed costs one call per new page.
- **Address then slot.** An address update leaves the shipment in status NDR with no next attempt
  (checked live). The bot asks for a slot after the address is saved, but books nothing unless the
  customer gives one.
- **The TMS accepts a re-attempt after RTO** (checked live). The engine refuses it instead.
- **Per-process state.** The TMS limiter, the abuse limits and the per-chat message queue live in the
  process. Fine for one instance; several replicas would each allow the full amounts.
- **tsx at runtime.** The local Node build cannot strip TypeScript types, so `tsx` runs the source
  (as `node --import tsx`: one process, not a wrapper and a child).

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

## Adding a language

A language is one entry in `src/lang.ts`: a `Pack` with its locale, slot names, the words the parser
looks for (yes, no, opt-out, weekdays, months, hours spelled out, busy words, "near", pincode cues,
promise words, ...) and every template. TypeScript refuses a pack that misses a template. Telugu was
added this way:

1. `te` in `Lang` and `LANGS`, `suffixes: true` (Telugu, like Tamil, glues case endings onto words, so
   its words match as stems).
2. Romanised words in the same pack (the parser matches every pack's words) and a marker list
   (`TELUGU_MARKERS`) so detection can tell it from Hinglish and romanised Tamil.
3. The digit range in `normalize()` and the script range in `detectLanguage()`.
4. Cities in `CITY_LANG` (not Hyderabad or Secunderabad: many customers there read Urdu, Hindi or English); `te` in the language
   enum in `src/llm.ts`; `migrations/003_telugu.sql` adds it to every brand's languages.
5. Sample conversations in the held-out eval, written **before** the parser work, then a blind batch
   written after it to get an honest unseen score.
