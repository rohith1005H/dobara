# Dobara: NDR Rescue

When a courier cannot deliver a parcel (an NDR, non-delivery report), Dobara chats with the customer in
English, Hinglish, Hindi, Tamil or Telugu. It agrees on a fix (a new slot, a corrected address, online
payment, or a return) and writes it to the Dellivery TMS. An ops desk sees every chat live and can take
one over.

Rules read each message, a state machine decides, and every reply is a fixed template. An AI model can be
added as a second reader through settings. The bot is complete without one.

**Live:** https://dobara-production.up.railway.app (the desk password is supplied with the submission)

More: [ARCHITECTURE.md](ARCHITECTURE.md) · [behaviour spec](docs/SPEC.md) · [discovery notes](docs/discovery.md)

## Try it in two minutes

1. Open the live link and sign in. The opening animation has a **Skip** button.
2. Click **Start a demo**, keep the choices, press **Start**. This creates a real NDR in the TMS sandbox and
   shows the customer's phone next to the desk's view of the same chat.
3. Press **A time**, then **haan**. The bot repeats the day and slot, and books only after the yes. (If
   tomorrow is a Sunday, it says so and offers another day.) The desk side shows "Book the new slot: saved";
   open **Tries** to see each attempt and its idempotency key.
4. Press **New demo** and type your own messages. For example:
   - `don't cancel`, twice: the order is kept and the bot asks for a day.
   - `cancel it`, twice: nothing is returned. The bot asks for a plain YES or NO.
   - `connect me to an agent`: the chat goes to the desk. Press **Take over** and reply.
   - `STOP`: the bot confirms once and never writes again.
5. **Console** has all chats and the rescue numbers. **Brands** sets the tone, the languages and what the bot
   may do without a person.

## Eval endpoints

Bring your own TMS sandbox key and an AWB that has an NDR:

```sh
APP=https://dobara-production.up.railway.app
curl -s $APP/api/eval/conversations -H 'content-type: application/json' \
  -d '{"awb":"<AWB>","tms_api_key":"<KEY>"}'
# {"conversation_id":"c_...","messages":[{"text":"..."}]}
curl -s $APP/api/eval/conversations/<conversation_id>/messages -H 'content-type: application/json' \
  -d '{"text":"tomorrow evening"}'
# {"messages":[{"text":"Please confirm: ..."}]}
```

The key is never logged or returned. It is stored encrypted, so that a pending write survives a restart.
A write can take up to about 25 s when the TMS is failing. After an opt-out, `messages` is `[]`.
Limits: 60 new chats and 180 messages a minute per IP, 200 messages per chat, 5,000 characters per message
(the first 1,000 are read).

## Run it locally

Needs Node 24, pnpm 11 (`corepack enable`) and Docker.

```sh
docker compose up -d db     # Postgres on localhost:5433, with separate test and eval databases
pnpm install
cp .env.example .env        # set ADMIN_PASSWORD; TMS_API_KEY for the demo; EVAL_HOOKS=1 for the eval endpoints
pnpm build:web              # the web app, served by the API
pnpm dev                    # http://localhost:3000
```

[.env.example](.env.example) explains every setting. In production, `SESSION_SECRET` and `EVAL_KEY_SECRET` are
also required and must not change while the app is live. With `TMS_API_KEY` set, the app also reads the NDR
feed and opens up to `PILOT_CAP` (60) chats; `FEED_WATCH=0` turns that off. `docker build -t dobara .` makes
one image with the API and the web app.

## Tests and evals

```sh
pnpm test            # unit and flow tests: real Postgres, fake TMS. Run pnpm build:web first
pnpm eval            # 314 sample conversations through the eval endpoints
pnpm eval:heldout    # 275 more, written by hand
pnpm typecheck
```

Results on 23 Dec 2026, rules only: all 875 tests pass, `eval` 314/314, `eval:heldout` 275/275, no write
without a confirmation.

**100% is not the accuracy on new customers.** The parser was improved until these files passed, so they now
guard against regressions. The first runs on unseen text are the fairer numbers: 95 of 145 before the parser
was rewritten (commit `4578a16`), and 22 of 24 on a blind Telugu batch (commit `77ee034`). Both files were at
100% while "don't cancel", sent twice, still returned an order. We found that by typing our own messages; see
[What broke](ARCHITECTURE.md#what-broke-and-how-we-fixed-it).

The tests use a fake TMS that returns 500s and 429s and loses responses. No test calls a real model.

## Not done, and known limits

- **No WhatsApp or SMS.** The customer opens a web chat link. Sending that link is not built.
- **Unusual wording is not always understood.** The bot asks again, then offers simple choices, then hands
  over to the desk.
- **A misread refusal can still propose a return.** It is only written after a yes. "kar do" ("go ahead")
  counts as a yes, so "cancel kar do" sent twice does return the order.
- **One shared desk password.** The log says "desk", not which person.
- **One process.** Rate limits and queues are in memory, so it cannot run as several copies yet.
- **We do not know if a re-attempt was delivered.** The metrics count fixes the TMS confirmed.
- **Wording.** The Hindi, Tamil and Telugu text needs a native speaker's review.

## Hosting

The app runs on Railway and the database on Supabase, both in Singapore, on free plans. There is no uptime
promise: a free service can stop at its usage limit. If the link is down, the local setup runs the same app.
A GitHub Actions job queries the database twice a day, because the free plan pauses it when it is not used.

## The AI model and privacy

A model sees a message only if the `LLM_*` settings are filled in and the rules found nothing in it. Before
that, the customer's name, phone numbers, emails, long numbers and any address found are replaced by
placeholders. No model is called while an address is being collected. Masking works by patterns, so a
relative's name or an unusual address can slip through.

The adapter takes any OpenAI-compatible endpoint. It was tested live only with NVIDIA's hosted API, whose
[trial terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf)
allow testing only and no personal data. **Never connect real customers to that endpoint.** A real rollout
needs a provider whose contract allows production use and customer data, or no model at all. Message text is
kept in our own database, because the desk needs it, and never in the logs.

## How AI was used to build this

The code, tests and documents were written with Claude; every commit carries a `Co-Authored-By: Claude` line.
What we checked it with: the test suite, held-out conversations, separate review passes that had to reproduce
each bug before it was fixed, calls to the real TMS sandbox, and our own messages typed into the chat.
