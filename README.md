# NDR Rescue

When a courier cannot deliver a parcel (an NDR), the customer gets a chat in their language
(English, Hinglish, Hindi, Tamil). What they confirm (a new slot, a corrected address, online
payment, or a return) is written to the Dellivery TMS. An ops desk watches every chat live and can
take one over.

The model understands, code decides: a rules parser reads each message (an optional LLM can add
to it), a plain state machine picks the action, and every reply is a reviewed template. It runs
fully on the rules parser, with no paid service. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Demo login (judges)

The desk has one shared password: the `ADMIN_PASSWORD` environment variable.

- **Live link:** TODO(author): say exactly where judges find the password (for example the
  submission form's notes field). It is not in this repository because the repository is public.
- **Running it yourself:** it is whatever you put in `ADMIN_PASSWORD` in `.env`.

After signing in, **Start a demo** creates a real sandbox NDR and opens its customer chat next to the
desk view, so you can play the customer.

## Run it locally

Needs Node 24, pnpm 11 (`corepack enable`), Docker.

```sh
docker compose up -d db          # Postgres 17 on localhost:5433 (also creates ndr_test, ndr_eval)
pnpm install
cp .env.example .env             # set ADMIN_PASSWORD, TMS_API_KEY
pnpm build:web                   # builds web/dist, which the API serves
pnpm dev                         # http://localhost:3000
```

Checks:

```sh
pnpm test        # unit + flow tests (uses the ndr_test database)
pnpm eval        # replays eval/sample_conversations.jsonl against an in-process fake TMS
pnpm typecheck
```

One image with the API and the built web app:

```sh
docker build -t ndr-rescue .
docker run --env-file .env -p 3000:3000 ndr-rescue
```

The container needs `DATABASE_URL` pointing at a reachable Postgres. Migrations run at start.

## Environment

Required in production (`NODE_ENV=production`): the server refuses to start without them.
**`SESSION_SECRET` and `EVAL_KEY_SECRET` must not change while the app is live**: a new session
secret logs the desk out, and a new eval-key secret makes stored grader keys unreadable, stranding
their pending writes. Generate each once, e.g. `openssl rand -hex 32`.

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | `postgres://ndr:ndr@localhost:5433/ndr` | Postgres |
| `DB_MAX_CONNECTIONS` | 12 | Both connection pools together |
| `ADMIN_PASSWORD` | none (always required) | Desk password |
| `SESSION_SECRET` | random per start (dev) | Signs the session cookie. Required in production |
| `EVAL_KEY_SECRET` | random per start (dev) | Encrypts stored grader TMS keys. Required in production |
| `NODE_ENV` | | `production` makes the cookie `Secure` (needs HTTPS) and the two secrets required |
| `TMS_API_KEY` | | Sandbox key for the feed watch and the demo endpoint |
| `TMS_BASE_URL` | sandbox URL | |
| `TMS_RATE_PER_MIN` | 30 | Client-side limit per key |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | | Optional model, any OpenAI-compatible `/chat/completions` endpoint. Unset: rules only. Tested live with NVIDIA's hosted trial, `https://integrate.api.nvidia.com/v1`, `nvidia/nemotron-3-ultra-550b-a55b` (**trial use only**, see below) |
| `LLM_FALLBACK_BASE_URL` / `LLM_FALLBACK_API_KEY` / `LLM_FALLBACK_MODEL` | | Optional second provider, tried when the first fails, inside the same deadline. For example Groq, `https://api.groq.com/openai/v1`, `openai/gpt-oss-120b` |
| `LLM_USD_PER_MTOK` / `LLM_FALLBACK_USD_PER_MTOK` | `0,0` | Price per million input,output tokens, for the cost on the desk. 0 on free tiers |
| `LLM_TIMEOUT_MS` | 4000 | One deadline for both providers; after it the rules result is used |
| `LLM_DAILY_CALLS` | 300 | Model calls per IST day; after it, rules only |
| `LLM_REST_MINUTES` | 5 | A provider that failed 3 times in a row, or answered 429, is skipped this long |
| `USD_INR` | 92 | For the cost shown on the desk |
| `EVAL_HOOKS` | 0 | `1` enables `POST /api/eval/...` |
| `FEED_WATCH` / `FEED_CHECK_MINUTES` / `PILOT_CAP` | on with `TMS_API_KEY` / 4 / 60 | Check the TMS feed for new NDRs (`FEED_WATCH=0` turns it off) and keep at most `PILOT_CAP` pilot chats open |
| `REMIND_AFTER_MIN` / `HANDOFF_AFTER_MIN` | 60 / 60 | One reminder after silence (9:00-21:00 IST), then hand to the desk |
| `OPS_CONTACT` | support@dellivery.example | Given to abusive customers and on failed writes |
| `CLIENT_IP_HEADER` | | Header your proxy puts the client IP in (e.g. `x-forwarded-for`). Unset: the socket address is used, which behind a proxy is the proxy's |
| `PUBLIC_URL` | same origin | Prefix for chat links on the desk |
| `PORT` | 3000 | |

## Running on free tiers

- An idle app sends the database no queries, so a free database can suspend. On startup the app
  finishes pending writes and sends reminders that fell due while it slept. The first query retries
  for 10 s while a suspended database wakes.
- **Feed watch.** With `TMS_API_KEY` set, every `FEED_CHECK_MINUTES` (4) the app makes one TMS call:
  the last page of open NDRs, because the feed lists the oldest first. If it has seen every NDR
  there, nothing else happens and the database is not touched. Otherwise it reads the pages that may
  hold new NDRs and opens chats for them. Two reasons for 4 minutes: the bot's job is to reach a customer
  within 30 minutes of a failed attempt, and the free host (Railway) puts a service to sleep after 5
  to 10 minutes without outbound traffic, which stops the in-memory timers. The check is that
  traffic; there is no other self-ping. Its calls leave a third of each minute's TMS budget free for
  chats, and a check gives up rather than wait for room. The first check after a start has no
  stored value: it reads the feed, but opens chats only for NDRs attempted in the last 48 hours and
  never more than `PILOT_CAP` open at once.
- `/api/health` touches no database (for the host's restart check); `/api/health/db` runs
  `select 1` and returns 503 if the database does not answer in 3 s (for uptime monitoring).
- On SIGTERM the app stops taking work, lets in-flight messages and writes finish (up to 25 s) and exits.
  The host has to allow that time: Railway kills the old version at once unless
  `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` is set (30 fits). A killed booking is not lost: the next start
  finishes it with the same key, up to a minute later.

**How this runs on ₹0, and what that costs in reliability.** Host, database and, if one is set, the model are
free tiers with no card, so nothing can be billed; the price is that nothing is promised. There is no
SLA: a free service can be restarted, throttled or changed at any time. Free plans stop hard at
their limits (the host's monthly usage credit, the database's compute hours) instead of charging,
so a busy month can end with the app down until the next period. If the host does sleep (no
`TMS_API_KEY`, so no feed watch), the next request waits for a cold start and may get an error
once. The model quota is small, so the model is asked only when the rules are unsure, at most
`LLM_DAILY_CALLS` times a day, and a provider that fails or says 429 is rested; past any of those the
bot is rules-only, which reads nearly every eval message anyway (the model is asked about 27 of 1,055).

**The model is optional and set by env; the adapter was tested live with a trial, not a production service:**
NVIDIA's free hosted API, under the
[NVIDIA API Trial Terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf):
internal testing and evaluation only, no production use, no personal data, and NVIDIA may log what is sent
and use it to improve its products and models. So it is for made-up chats only. Messages are masked
first, but masking is not perfect (Privacy, below), so **real customers must never be connected to it.**
A real rollout changes only the `LLM_*` settings, to a paid service whose contract allows production use
and customer data and rules out training on it (or the same open model on our own servers), or leaves them
empty and runs on the rules alone. The adapter takes any OpenAI-compatible endpoint; Workers AI and Groq
are covered by tests with a fake `fetch`, not called live.

## Limits on the public endpoints

Per client IP: 60 eval starts and 180 messages a minute, 10 failed logins per 15 minutes. At most 200
customer messages per conversation; up to 5,000 characters per message, of which the first 1,000 are
read; request bodies up to 64 KB. These are far above what a grader or a customer does. They live in
memory, per process.

## Feature status

| Feature | Status | Evidence |
|---|---|---|
| Rules parser: dates (kal/parso, weekdays, "28 Dec", "28/12", tonight, "after 6"), slots, address, intents in 5 languages (English, Hinglish, Hindi, Tamil, Telugu, plus romanised Tamil and Telugu) | Works | `pnpm eval`: 314/314; `pnpm eval:heldout`: 275/275 (conversations written before the fixes they test; a blind Telugu batch scored 22/24 before its two misses were fixed); `test/engine.test.ts` |
| State machine: confirm before write, corrections, "no", multi-intent, mind changes, Sunday / range / past-slot rules | Works | `test/engine.test.ts` |
| A customer who asks for a person ("connect me to an agent", "kisi se baat karao") is handed to the desk, reason `asked`; a day or address in the same message is kept and confirmed | Works | `test/engine.test.ts`, `test/flow.test.ts`, `pnpm eval` |
| STOP vs "stop wasting my time", nothing sent after opt-out | Works | `test/engine.test.ts`, `test/flow.test.ts`, eval |
| TMS client: retries with jitter, Retry-After, per-key limiter, pagination, timeouts | Works | `test/tms.test.ts` |
| Outbox: same idempotency key on every retry and after a restart; lost response gives exactly one write | Works | `test/tms.test.ts`, `test/flow.test.ts` |
| Reminder, then handoff to the desk | Works | `test/flow.test.ts`, eval (`no_reply`) |
| Desk API, SSE, login, takeover, metrics, brand settings | Works | checked through the built web app against the real sandbox; metrics definitions in ARCHITECTURE.md |
| Eval hooks | Works | eval harness; five live conversations against the sandbox |
| Masking: the LLM request has no phone, name, address, pincode or email | Works for what the test covers | `test/flow.test.ts` asserts on the exact request body |
| No model call while an address is being collected | Works | `test/flow.test.ts` |
| No model call when the rules are sure (ARCHITECTURE.md, "When the model is asked") | Works | `test/flow.test.ts` |
| Model adapter: OpenAI-compatible fetch, primary then fallback in one deadline, output validated field by field, provider rested after failures, daily call cap | Works live with NVIDIA's trial API: on 82 made-up messages the rules cannot read, 72 read right, none misread as a yes, a return or an opt-out, 6 with a wrong day (always shown to the customer before booking). The prompt was adjusted on 64 of them; of the 18 written afterwards, 14 read right. 429, no answer, malformed output, fallback, rest and the cap are tested with a fake `fetch` | `src/llm.ts`, `test/flow.test.ts` |
| A model answer alone writes nothing: a yes or a stop only the model read is asked again in plain words | Works | `test/flow.test.ts` |
| Feed watch: one TMS call per check, no database query when nothing changed | Works against a fake TMS; the feed's order was checked by hand against the sandbox | `test/flow.test.ts` |
| Idle app makes no database queries; startup recovery; graceful shutdown | Works | `test/flow.test.ts` |
| Desk retry for a write the worker gave up on (`POST /api/conversations/:id/retry-write`) | Works | `test/flow.test.ts` |

## Privacy: what is and is not covered

- Addresses are parsed locally. The model is never called while an address part is being asked for,
  or on an address-issue chat before its address is saved.
- Before any model call, the customer's name from the NDR, phone numbers, emails, other long numbers
  and any address span the parser found are replaced by placeholders.
- Limits: masking is pattern-based. A name the NDR does not carry (a relative's), numbers written in
  words, or an address the parser did not recognise, sent outside an address step, could reach the
  model. Logs never hold message text, but the database does (the desk needs it).
- The model sees a message only when the rules are unsure of it, so most messages never leave the server.
  With a model set, those few go, masked, to its provider. NVIDIA's trial may keep them and learn from them
  (terms above). What else is sent: the delivery problem's code and what we last asked. No order, name or phone number.
- Without `LLM_*` settings nothing leaves the server except TMS calls.

## Metrics

The desk's numbers leave out grader (eval) chats and include pilot and demo chats, so a judge's demo
moves them. A rescue is a write the TMS confirmed, not an outcome marked by hand. `readers` says how
many customer messages the rules read alone, how many each model provider read, and how many fell
back to the rules after a model failure. Definitions are in ARCHITECTURE.md.

## AI usage log

TODO(author): fill in how AI tools were used while building this (which tools, for what, what you
changed or rejected).

| Date | Tool | Used for | What I checked or changed |
|---|---|---|---|
| | | | |
