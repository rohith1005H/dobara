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
| `TMS_API_KEY` | | Sandbox key for the poller and the demo endpoint |
| `TMS_BASE_URL` | sandbox URL | |
| `TMS_RATE_PER_MIN` | 30 | Client-side limit per key |
| `ANTHROPIC_API_KEY` | | Optional; unset means rules only. The model sits behind `src/llm.ts` alone |
| `LLM_TIMEOUT_MS` | 4000 | After this the rules result is used |
| `LLM_DAILY_CAP_INR` | 100 | Model spend per IST day; after it, rules only |
| `USD_INR` | 92 | For the cost shown on the desk |
| `EVAL_HOOKS` | 0 | `1` enables `POST /api/eval/...` |
| `POLLER` / `POLL_MINUTES` / `PILOT_CAP` | 0 / 10 / 60 | Poll the TMS feed (keeps the database awake) and keep at most `PILOT_CAP` pilot chats open |
| `REMIND_AFTER_MIN` / `HANDOFF_AFTER_MIN` | 60 / 60 | One reminder after silence (9:00-21:00 IST), then hand to the desk |
| `OPS_CONTACT` | support@dellivery.example | Given to abusive customers and on failed writes |
| `CLIENT_IP_HEADER` | | Header your proxy puts the client IP in (e.g. `x-forwarded-for`). Unset: the socket address is used, which behind a proxy is the proxy's |
| `PUBLIC_URL` | same origin | Prefix for chat links on the desk |
| `PORT` | 3000 | |

## Running on free tiers

- An idle app sends the database no queries (no polling loops), so a free database can suspend.
  On startup the app finishes pending writes and sends reminders that fell due while it slept.
  The first query retries for 10 s while a suspended database wakes.
- `/api/health` touches no database (for the host's restart check); `/api/health/db` runs
  `select 1` and returns 503 if the database does not answer in 3 s (for uptime monitoring).
- On SIGTERM the app stops taking work, lets in-flight messages and writes finish (up to 25 s) and exits.
- The poller is off by default; turning it on keeps the database awake.

## Limits on the public endpoints

Per client IP: 60 eval starts and 180 messages a minute, 10 failed logins per 15 minutes. At most 200
customer messages per conversation; up to 5,000 characters per message, of which the first 1,000 are
read; request bodies up to 16 KB. These are far above what a grader or a customer does. They live in
memory, per process.

## Feature status

| Feature | Status | Evidence |
|---|---|---|
| Rules parser: dates (kal/parso, weekdays, "28 Dec", "28/12", tonight, "after 6"), slots, address, intents in 4 languages | Works | `pnpm eval`: 300/300 outcomes, all field checks exact; `test/engine.test.ts` |
| State machine: confirm before write, corrections, "no", multi-intent, mind changes, Sunday / range / past-slot rules | Works | `test/engine.test.ts` |
| STOP vs "stop wasting my time", nothing sent after opt-out | Works | `test/engine.test.ts`, `test/flow.test.ts`, eval |
| TMS client: retries with jitter, Retry-After, per-key limiter, pagination, timeouts | Works | `test/tms.test.ts` |
| Outbox: same idempotency key on every retry and after a restart; lost response gives exactly one write | Works | `test/tms.test.ts`, `test/flow.test.ts` |
| Reminder, then handoff to the desk | Works | `test/flow.test.ts`, eval (`no_reply`) |
| Desk API, SSE, login, takeover, metrics, brand settings | Works | checked through the built web app against the real sandbox; metrics definitions in ARCHITECTURE.md |
| Eval hooks | Works | eval harness; five live conversations against the sandbox |
| Masking: the LLM request has no phone, name, address, pincode or email | Works for what the test covers | `test/flow.test.ts` asserts on the exact request body |
| No model call while an address is being collected | Works | `test/flow.test.ts` |
| LLM adapter (Claude Haiku 5.5, structured output) | **Never run against a real API.** No key exists and none will be bought; the provider may change. Request shape, merging and cost recording are tested with a fake fetch | `src/llm.ts` |
| Idle app makes no database queries; startup recovery; graceful shutdown | Works | `test/flow.test.ts` |
| Desk retry for a write the worker gave up on (`POST /api/conversations/:id/retry-write`) | Works | `test/flow.test.ts` |
| Telugu | Not built. Planned as one more language pack | ARCHITECTURE.md |

## Privacy: what is and is not covered

- Addresses are parsed locally. The model is never called while an address part is being asked for,
  or on an address-issue chat before its address is saved.
- Before any model call, the customer's name from the NDR, phone numbers, emails, other long numbers
  and any address span the parser found are replaced by placeholders.
- Limits: masking is pattern-based. A name the NDR does not carry (a relative's), numbers written in
  words, or an address the parser did not recognise, sent outside an address step, could reach the
  model. Logs never hold message text, but the database does (the desk needs it).
- Without a model key nothing leaves the server except TMS calls.

## Metrics

The desk's numbers leave out grader (eval) chats and include pilot and demo chats, so a judge's demo
moves them. A rescue is a write the TMS confirmed, not an outcome marked by hand. Definitions are in
ARCHITECTURE.md.

## AI usage log

TODO(author): fill in how AI tools were used while building this (which tools, for what, what you
changed or rejected).

| Date | Tool | Used for | What I checked or changed |
|---|---|---|---|
| | | | |
