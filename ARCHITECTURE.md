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

**A yes answers only the last question the customer saw.** `closeOldQuestion()` in `src/engine.ts` drops an open proposal
when the bot says anything else after it. When the desk takes over or closes a chat, the open question is dropped too. The
reminder repeats the question that is still open, so a "yes" to it means what the customer just read.

**A write needs a clear yes.** A booking, an address or a return is repeated back. It is written only after a message
that is nothing but a clear yes. `onlyYes()` in `src/understand.ts` takes out the yes words, polite words, and the day,
address or wish that was named. If anything is left, or there is a "?", it is not a clear yes. "Not sure" and
"yes but ..." are asked again. So is the same request without a yes; after three unclear answers the desk gets the chat.
Four things to know:

- "Yes, cancel it" and "cancel kar do" ("go ahead and cancel") hold a yes and nothing else new, so sent after our
  question they confirm.
- "ha" and "haan haan" are a yes. "ha ha ha" is laughter and is not.
- Online payment asked for twice counts as agreed, because nothing is paid until the customer uses the link.
- STOP has no confirmation step. It is written at once. When it is unclear ("don't send", or STOP next to a
  request for the order) the bot asks first, or serves the request ("stop it, I want my order").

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
5. A newer booking or return of the same chat replaces an older one that has not gone out. Otherwise a late retry would
   undo the customer's last choice. If the old one is being sent at that moment, the new one waits and goes after it.

"Done" is said only after the TMS confirmed, with the day the TMS returned.

**Rate limit.** A sliding one-minute window per TMS key, in memory. A 429 blocks the key for its `Retry-After`.
The feed watch leaves a third of each minute free for chats. Graders bring their own key and get their own window.

**One message at a time per chat.** Messages queue in the process, and a Postgres row lock guards across
processes. The lock transactions have their own small pool, so they never wait for the queries inside them.

## Background work

Nothing polls the database. At startup the app finishes pending writes and overdue reminders. After that each job
wakes when the next one is due. One exception: while the feed watch is at its cap, each check asks the database once
how many chats are open.

**Feed watch** (on when `TMS_API_KEY` is set). Every 4 minutes one TMS call reads the last known page of open
NDRs, since the feed lists the oldest first. If nothing is new, that is all. Otherwise it reads the pages that can
hold new NDRs and opens chats for those attempted in the last 48 hours, with at most `PILOT_CAP` (5) open at once.
Chats that wait for the desk count too. At the cap, new failed deliveries get no chat until one is closed, and the log
says so once. Four minutes keeps first contact inside the 30-minute goal. The call also keeps the host awake: Railway
can put a service without outbound traffic to sleep.

**Reminders.** One after 60 minutes of silence, only between 9:00 and 21:00 IST. It repeats the open question. After 60
more minutes the desk gets the chat. Eval chats get neither.

**Shutdown.** On SIGTERM the app lets messages and writes finish for up to 25 s. The host must allow that; on
Railway, set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30`. A write that is killed anyway is finished by the next start.

## The optional model

Without `LLM_*` settings there is no model. The live demo has two on NVIDIA's hosted trial API: a main one
(`nemotron-3-nano-omni-30b-a3b-reasoning`) and a fallback (`nemotron-3.5-super-vl-120b-a12b`), on the same account.
A model is asked only when the rules found nothing at all in a message (`rulesUnsure()`), and never while an address
is being collected. It gets masked text, the delivery problem and our last question. Its answer is checked field by
field and merged with the rules (`merge()`):

- **A model answer alone writes nothing.** Its "yes" gets "reply just YES or NO". Its "stop" gets "reply STOP and we
  will". Its "abuse" is ignored, because abuse closes the chat.
- It cannot bring back a day or slot the customer ruled out, and it never supplies an address.
- One limit (4 s) covers both models. The main one gets half of it (2 s) and the fallback whatever remains, so the fallback
  helps when the main one answers with an error and also when it hangs. A model that is alone gets all 4 s.
- A 429 or three failures in a row (a timeout is one) rest a model for 5 minutes; then only the other one is asked. At
  most 300 messages a day go to a model. If both fail, the rules' result is used.
- The faster model goes first, because the customer is waiting. On 24 Dec 2026 the 120b model, then the main one, hung for a
  while. Every call used up the 4 s and the fallback, which answered in 0.5 s, was never asked.
- Both use one trial account, so a problem with the account stops both.

`readers` in `/api/metrics` shows how many messages each reader handled. A small test by hand on 24 Dec
2026, with 24 made-up messages the rules cannot read: the main model read 21 right within 4 seconds, the fallback 22. That
list is not in this repo, and 24 messages are too few for an accuracy figure. That API is for testing and evaluation only.
A rollout would use a provider with a production contract, or no model (see the [README](README.md#the-ai-model-and-privacy)).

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
| `rescued` | Chats where the TMS booked a courier visit, and that did not end in a return. A new address or online payment alone does not count, because no courier comes. Closing a chat by hand does not count either |
| `rescuedPct` | rescued ÷ contacted (everyone we messaged) |
| `medianResolveMinutes` | Over rescued chats: failed attempt to the first booked visit |
| `costPerRescueInr` | Model spend ÷ rescued. Message fees are not included |
| `needsHuman`, `optedOut` | Chats in that status now |

The desk leads with another share: rescued out of those who **replied**. Nobody can rescue a delivery whose customer
never answers. How many were messaged stands beside it, because no link is sent yet and most feed chats get no reply.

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
- **An address fix does not bring the courier back** (checked by hand, 22 Dec 2026). Nor does online payment. So after
  either one the bot asks for a day.
- **Only STOP ends the chat page.** After "Done" the customer can still change the day or cancel. "Thanks" just repeats
  what is booked. After the desk closed a chat, "ok" and "thanks" get no answer; anything else opens the chat again.
- **We keep the order's own city.** An address that names another one goes to the desk. One wrong digit is enough for a
  pincode of another city, so the bot asks once: "560001 is not a Mumbai pincode". The same pincode again goes to the
  desk. We compare the city name and the first two digits of the pincode for about 30 large cities (`CITY_PIN` in
  `src/lang.ts`). Other cities are not checked.
- **An address is saved in the customer's own words.** The bot only takes it apart into house and street, landmark and
  pincode. Fixing typos once made "around floor" out of "ground floor".
- **Some questions have one fixed answer.** "Who are you?", "what is it?" and "how much?" get the brand, the item and the
  amount to pay. A wrong number, a rude courier and "I already paid" (when our record says cash) go to the desk.
- **The TMS accepts a re-attempt after a return** (same check). The engine refuses it.
- **After an abusive chat is closed, a calm message is answered.** Refusing someone who wants the parcel helps nobody.
- **Anger is not abuse.** "Worst service, nobody came" gets a sorry and the question again. Only swearing or an insult at
  us ("you are useless") closes the chat.
- **An insult next to a request serves the request.** "Idiots, come tomorrow evening" is asked to confirm tomorrow
  evening. This needs something to act on in the message: a day, a slot, an address, online payment, or clear words
  that they want the order.
- **A customer who asks for a person stays with the desk**, even if they then book, because we said a person will reply.
- **The desk can talk, take over and close, but not write to the TMS.** "Close as" sets a label. Two exceptions: **Send
  again**, for a write the customer had already confirmed, and "Close as: Asked us to stop", which does what STOP does: no
  more messages, and an opt-out in the TMS.

## What broke and how we fixed it

All found before any real customer. Each has a test that would fail if it came back.

1. **"Don't cancel", sent twice, returned the order.** The parser saw "cancel" and proposed a return; the engine took
   the repeat as agreement. Both evals were at 100%. Fixed twice: the parser now reads "don't cancel" as "I want it"
   (`1c7b5bc`), and a repeated refusal is no longer a yes (`cd22000`). We thought that this closed the whole class of
   bug. It did not.
2. **"Not sure" returned the order.** `cancel it`, then `not sure`, and the parcel went back to the seller. The parser
   looked for a yes word anywhere, and "not sure" has "sure" in it. A review on 24 December caught it, on the live demo,
   with 92 messages like it. Now a message must be nothing but a clear yes (`e4ffee3`). The tests hold those messages and
   100 more of the same kind. This does not cover every possible misreading: an odd message made only of words we take
   for a yes would still write.
3. **A new booking could replay an old one.** After a crash the sequence number repeated, so a new slot reused the old
   key and the customer was told the old day. The key now includes a hash of the payload (`484ed7c`).
4. **Ten messages at once hung the app.** Each held a database connection while waiting for a second one. The lock
   transactions now have their own pool (`395f6d4`).
5. **STOP was ignored while the desk had the chat.** It is now read there too, and blocks the desk (`7ced03c`).
6. **"Ok" to the desk returned the order.** On 24 December Claude used the whole site as a customer and as the desk. The
   bot had asked about a return. The desk took over, wrote a message and handed the chat back. The customer
   answered "ok" to the desk, and the order was returned: the bot's old question was still open. The reminder had the
   same fault. It asked "Do you still want this order?", and "yes" returned the order, because it answered the older
   question. Both were a clear yes, so the fix of number 2 could not help: it was a yes to another question. Now a yes
   confirms only the last question the customer saw (`12a23da`). The tests play both cases.

## Adding a language

Add one entry in `src/lang.ts` (words and templates; TypeScript rejects a missing template), its script in
`normalize()` and `detectLanguage()`, its code in the model's schema, a migration for the brands' default, and its
labels in `web/src/api.ts`. Telugu was added this way. Write the eval conversations before the parser work.
