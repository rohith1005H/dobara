# NDR Rescue

When a courier cannot deliver a parcel (an NDR), the customer gets a chat in their language
(English, Hinglish, Hindi, Tamil). What they confirm (a new slot, a corrected address, online
payment, or a return) is written to the Dellivery TMS. An ops desk watches every chat live and can
take one over.

The model understands, code decides: an optional LLM turns a masked message into structured
fields, a plain state machine picks the action, and every reply is a reviewed template.
See [ARCHITECTURE.md](ARCHITECTURE.md).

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

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | `postgres://ndr:ndr@localhost:5433/ndr` | Postgres |
| `ADMIN_PASSWORD` | none (required) | Desk password. The server refuses to start without it |
| `SESSION_SECRET` | random per start | Signs the session cookie |
| `NODE_ENV` | | `production` makes the cookie `Secure` (needs HTTPS) |
| `TMS_API_KEY` | | Sandbox key for the poller and the demo endpoint |
| `TMS_BASE_URL` | sandbox URL | |
| `TMS_RATE_PER_MIN` | 30 | Client-side limit per key |
| `ANTHROPIC_API_KEY` | | Optional. Without it the rules parser handles every message |
| `LLM_TIMEOUT_MS` | 4000 | After this the rules result is used |
| `USD_INR` | 86 | For the cost shown on the desk |
| `EVAL_HOOKS` | 0 | `1` enables `POST /api/eval/...` |
| `POLLER` / `POLL_MINUTES` / `PILOT_CAP` | 0 / 10 / 60 | Poll the TMS feed and open at most `PILOT_CAP` pilot chats |
| `REMIND_AFTER_MIN` / `HANDOFF_AFTER_MIN` | 60 / 60 | One reminder after silence, then hand to the desk |
| `OPS_CONTACT` | support@dellivery.example | Given to abusive customers and on failed writes |
| `PUBLIC_URL` | same origin | Prefix for chat links on the desk |
| `PORT` | 3000 | |

## Feature status

| Feature | Status | Evidence |
|---|---|---|
| Rules parser: dates (kal/parso, weekdays, "28 Dec", "28/12", tonight, "after 6"), slots, address, intents in 4 languages | Works | `pnpm eval`: 300/300 outcomes, all field checks exact; `test/engine.test.ts` |
| State machine: confirm before write, corrections, "no", multi-intent, mind changes, Sunday / range / past-slot rules | Works | `test/engine.test.ts` |
| STOP vs "stop wasting my time", nothing sent after opt-out | Works | `test/engine.test.ts`, `test/flow.test.ts`, eval |
| TMS client: retries with jitter, Retry-After, per-key limiter, pagination, timeouts | Works | `test/tms.test.ts` |
| Outbox: same idempotency key on every retry and after a restart; lost response gives exactly one write | Works | `test/tms.test.ts`, `test/flow.test.ts` |
| Reminder, then handoff to the desk | Works | `test/flow.test.ts`, eval (`no_reply`) |
| Desk API, SSE, login, takeover, metrics, brand settings | Works | checked through the built web app against the real sandbox |
| Eval hooks | Works | eval harness; five live conversations against the sandbox |
| Masking: the LLM request has no phone, name, address, pincode or email | Works | `test/flow.test.ts` asserts on the exact request body |
| LLM adapter (Claude Haiku 5.5, structured output) | **Untested against the real API** (no key while building). Request shape and cost recording are tested with a fake fetch | `src/llm.ts` |
| Telugu | Not built. Planned as one more language pack | ARCHITECTURE.md |

## AI usage log

TODO(author): fill in how AI tools were used while building this (which tools, for what, what you
changed or rejected).

| Date | Tool | Used for | What I checked or changed |
|---|---|---|---|
| | | | |
