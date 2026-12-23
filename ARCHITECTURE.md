# Architecture

## One process

```
  customer ──/chat/:token────────┐            ┌── ops desk (web/dist, cookie session, live updates)
  grader ──/api/eval/...─────────┤            │
                                 ▼            ▼
                    ┌──────────── server.ts (Hono) ─────────────┐
                    │  conversation.ts                          │
                    │   1. one message per chat at a time       │
                    │   2. understand.ts  rules parser          │
                    │        └─ llm.ts  (optional, masked text) │
                    │   3. engine.ts  decide()  (pure)          │
                    │   4. outbox row ──► tms.ts ──► TMS        │
                    │   5. lang.ts templates ─► output guard    │
                    │   6. events (append-only log)             │
                    └───────────────────────────────────────────┘
        in the background: outbox worker · reminders · feed watch
                                 │
                             Postgres
```

| File | Job |
|---|---|
| `src/main.ts` | Starts everything; finishes work in progress on shutdown |
| `src/server.ts` | HTTP: desk API, customer chat, eval endpoints, limits, the built web app |
| `src/conversation.ts` | One message from start to end; outbox, reminders, desk actions, feed watch |
| `src/understand.ts` | Rules parser: text to facts (day, slot, address, intent, language). Masking |
| `src/lang.ts` | Data: the words the parser looks for and every reply template, per language |
| `src/engine.ts` | State machine: `(state, facts, now)` to what to say and what to write |
| `src/tms.ts` | TMS client: rate limit, retries, timeouts, idempotency header |
| `src/llm.ts` | The only file that talks to a model |
| `src/db.ts` | Connection pools, migrations, the event log |

## Understanding and deciding are separate

The parser turns a message into facts. The engine, a pure function, decides. So every rule is a unit test, and
every write can be explained from the event log. Replies are templates, so the bot cannot invent a promise. An
output guard also checks each reply for words like "refund" or "free", ignoring the customer's own address. If
it blocks a reply, the open proposal is dropped and the desk is called: nothing can be confirmed unless the
customer was shown it.

**A write needs a yes.** A booking, an address or a return is repeated back, then written only after a yes the
rules can read. Saying the same thing again is not a yes: the bot asks for a plain YES or NO, then calls the
desk (`propose()` in `src/engine.ts`). Three things to know:

- "Yes, cancel it" and "cancel kar do" ("go ahead and cancel") contain a yes, so sent a second time they confirm.
- Online payment asked for twice counts as agreed, because nothing is paid until the customer uses the link.
- STOP has no confirmation step. It is written at once. When it is unclear ("don't send", or STOP next to a
  request) the bot asks first.

The full table of what the customer says and what happens is in [docs/SPEC.md](docs/SPEC.md).

## Writes to the TMS

The TMS can apply a write and lose the answer. So:

1. A row with the payload and its idempotency key is committed to `outbox` **before** the call. The key is
   `chat:action:sequence:hash of the payload`. The sequence goes up with every confirmed proposal.
2. The request retries for up to 25 s. The rate-limit wait, the pincode check and all retries share that time.
   Network errors, 429 and 5xx are retried with the same key; other 4xx are not.
3. Not confirmed in time? The customer reads "we're finalising this". The worker goes on with the same row and
   key, also after a restart. The TMS replays the first result for a key, so nothing is applied twice.
4. After 30 rounds the chat goes to the desk, which has a **Send again** button. It uses the same key.

"Done" is said only after the TMS confirmed, with the day the TMS returned.

**Rate limit.** A sliding one-minute window per TMS key, in memory. A 429 blocks the key for its `Retry-After`.
The feed watch leaves a third of each minute free for chats. Graders bring their own key and get their own window.

**One message at a time per chat.** Messages queue in the process, and a Postgres row lock guards across
processes. The lock transactions have their own small pool, so they never wait for the queries inside them.

## Background work

Nothing polls the database. At startup the app finishes pending writes and overdue reminders. After that each job
wakes when the next one is due.

**Feed watch** (on when `TMS_API_KEY` is set). Every 4 minutes one TMS call reads the last known page of open
NDRs, since the feed lists the oldest first. If nothing is new, that is all. Otherwise it reads the pages that can
hold new NDRs and opens chats for those attempted in the last 48 hours, with at most `PILOT_CAP` (60) open at once.
Four minutes keeps first contact inside the 30-minute goal. The call also keeps the host awake: Railway can put a
service without outbound traffic to sleep.

**Reminders.** One after 60 minutes of silence, only between 9:00 and 21:00 IST. After 60 more minutes the desk
gets the chat. Eval chats get neither.

**Shutdown.** On SIGTERM the app lets messages and writes finish for up to 25 s. The host must allow that; on
Railway, set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30`. A write that is killed anyway is finished by the next start.

## The optional model

Without `LLM_*` settings there is no model. The live demo has one: NVIDIA's hosted trial API, no fallback provider.
A model is asked only when the rules found nothing at all in a message (`rulesUnsure()`), and never while an address
is being collected. It gets masked text, the delivery problem and our last question. Its answer is checked field by field and merged with the rules (`merge()`):

- **A model answer alone writes nothing.** Its "yes" gets "reply just YES or NO". Its "stop" gets "reply STOP and we
  will". Its "abuse" is ignored, because abuse closes the chat.
- It cannot bring back a day or slot the customer ruled out, and it never supplies an address.
- One deadline (4 s) covers the main and the fallback provider. A 429 or three failures in a row rest a provider
  for 5 minutes. At most 300 calls a day. After any failure the rules' result is used.

`readers` in `/api/metrics` shows how many messages each reader handled. Tested by hand on 23 Dec 2026 with
NVIDIA's trial API (`nemotron-3-ultra-550b-a55b`): of 82 made-up messages the rules could not read, 72 were read
right, 6 got a wrong day, and none was misread as a yes, a return or a stop. The prompt had been adjusted on 64 of
them; of the 18 new ones, 14 were right. That API is for testing and evaluation only. A rollout would use a provider
with a production contract, or no model (see the [README](README.md#the-ai-model-and-privacy)).

## Data

| Table | Holds |
|---|---|
| `ndrs` | The NDR as received |
| `conversations` | One row per chat: customer, status, outcome, engine `state`, chat token |
| `events` | Append-only log: messages, what was understood, write attempts, hand-offs. The desk and the chat page read it |
| `outbox` | One row per TMS write: key, payload, status, attempts, result |
| `opt_outs` | Who must not be messaged |
| `brands` | Tone, languages, allowed actions |
| `eval_keys` | Graders' TMS keys, AES-256-GCM encrypted, saved only after the TMS accepted them |

Every row belongs to a tenant: `pilot` (the feed), `demo`, or `eval:<hash of the key>`.

## Metrics (`GET /api/metrics`)

Eval chats are left out. Demo chats count, so a demo moves the numbers.

| Field | Definition |
|---|---|
| `contacted` | Chats where at least one message was sent |
| `replied` | Chats where the customer wrote at least once |
| `rescued` | Chats with a re-attempt, address or online-payment write the TMS confirmed, that did not end in a return. Closing a chat by hand is not a rescue |
| `rescuedPct` | rescued ÷ contacted |
| `medianResolveMinutes` | Over rescued chats: failed attempt to the first confirming write |
| `costPerRescueInr` | Model spend ÷ rescued. Message fees are not included |
| `needsHuman`, `optedOut` | Chats in that status now |

## The web app

React, served by the same process. The desk updates over server-sent events and falls back to a refresh every
10 s. The customer's page refreshes every 5 s.

**Front page.** About 2,000 boxes build the word DOBARA (three.js, with the physics in a worker). On the desk they
form the rescue count. A browser without WebGL 2 or a real graphics chip, or one that is too slow, gets a recorded
film instead. If the device asks for less motion, nothing plays and the word just stands there. `/login?why` shows on
the page what happened on that device.

**Speed.** The sign-in form is inside the HTML, so it works before any script. The browser may keep a page for one
session cookie, and asks for the newest behind it. In a simulation of a slow phone (4 Mbit/s, CPU 4 times slower)
the boxes were there after 3.3 s on a first visit (commit `dfac185`, before the move to Singapore).

## Choices worth knowing

- **Rules first.** Word lists can be tested, explained and run for free. The price is wording nobody thought of; that
  ends at the desk.
- **One process, one database.** The limit is 30 TMS calls a minute, not our throughput. Several copies would need
  the rate limit and the reminder claims in Postgres.
- **STOP is per phone for the pilot, per shipment for demo and eval.** Sandbox NDRs share one phone (checked by
  hand, 22 Dec 2026), so one STOP would silence every later test.
- **An address fix does not bring the courier back** (checked by hand, 22 Dec 2026). So the bot asks for a day after it.
- **The TMS accepts a re-attempt after a return** (same check). The engine refuses it.
- **After an abusive chat is closed, a calm message is answered.** Refusing someone who wants the parcel helps nobody.
- **A customer who asks for a person stays with the desk**, even if they then book, because we said a person will reply.

## What broke and how we fixed it

All found in testing, before any real customer. Each has a test that would fail if it came back.

1. **"Don't cancel", sent twice, returned the order.** The parser saw "cancel" and proposed a return; the engine took
   the repeat as agreement. Both evals were at 100%. Fixed twice: the parser now reads "don't cancel" as "I want it"
   (`1c7b5bc`), and a repeated refusal is no longer a yes (`cd22000`). The second fix also covers misreadings we
   have not found yet.
2. **A new booking could replay an old one.** After a crash the sequence number repeated, so a new slot reused the old
   key and the customer was told the old day. The key now includes a hash of the payload (`484ed7c`).
3. **Ten messages at once hung the app.** Each held a database connection while waiting for a second one. The lock
   transactions now have their own pool (`395f6d4`).
4. **STOP was ignored while the desk had the chat.** It is now read there too, and blocks the desk (`7ced03c`).

## Adding a language

Add one entry in `src/lang.ts` (words and templates; TypeScript rejects a missing template), its script in
`normalize()` and `detectLanguage()`, its code in the model's schema, a migration for the brands' default, and its
labels in `web/src/api.ts`. Telugu was added this way. Write the eval conversations before the parser work.
