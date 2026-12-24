# Dobara: NDR Rescue

When a courier cannot deliver a parcel (an NDR, non-delivery report), Dobara chats with the customer in
English, Hinglish, Hindi, Tamil or Telugu. It agrees on a fix (a new slot, a corrected address, online
payment, or a return) and writes it to the Dellivery TMS. An ops desk sees every chat live and can take
one over.

Rules read each message, a state machine decides, and every reply is a fixed template. In the live demo an AI
model is the second reader: it is asked only when the rules find nothing in a message. If it fails, or is switched
off, the bot works on rules alone.

**Live:** https://dobara-production.up.railway.app (test login: there is no user name, only one desk
password; it is in the text of our contest submission)

More: [ARCHITECTURE.md](ARCHITECTURE.md) · [behaviour spec](docs/SPEC.md) · [discovery notes](docs/discovery.md)

## Try it in two minutes

Please do not type real personal details in the demo chat: some messages go to an outside AI model
([details](#the-ai-model-and-privacy)).

1. Open the live link and sign in. The opening animation has a **Skip** button.
2. Click **Start a demo**, keep the choices, press **Start**. This creates a real NDR in the TMS sandbox and
   shows the customer's phone next to the desk's view of the same chat.
3. Press **A time**, then **haan**. The bot repeats the day and slot, and books only after the yes. (If
   tomorrow is a Sunday, it says so and offers another day.) The desk side shows "Book the new slot: saved";
   open **Tries** to see each attempt and its idempotency key. The chat stays open: try
   `change the day`.
4. Press **New demo** before each of these, and try your own messages too:
   - `don't cancel`, twice: the order is kept and the bot asks for a day.
   - `cancel it`, then `not sure`: nothing is returned. The bot asks again.
   - `cancel it`, twice: nothing is returned. The bot asks for a plain YES or NO.
   - Press **An address**, then `yes`: the address is saved, and the bot asks for a day. No courier comes without one.
   - Press **Pay online**, then `yes`: you get the link the TMS gives. In the sandbox it is a sample address, so it
     opens nothing.
   - `connect me to an agent`: the chat goes to the desk. Press **Take over** and reply.
   - `STOP`: the bot confirms once and never writes again.
5. **Console** has all chats and the rescue numbers. **Brands** sets the tone, the languages and what the bot
   may do without a person.

## Feature status

| | Requirement | Status |
|---|---|---|
| M1 | Discovery note | Done: [docs/discovery.md](docs/discovery.md) |
| M2 | TMS integration | Done: retries, rate limit, pagination, idempotent writes |
| M3 | Conversation agent | Done, in five languages: new slot, address with pincode check, landmark, online payment, one reminder |
| M4 | Write-back and timeline | Done |
| M5 | Ops console | Done: live list, filters, chat view, takeover, metrics |
| M6 | Safety | Done: masking, no promises, STOP |
| G1 | Eval harness, cost per rescue | Done. The cost shown is ₹0 because the demo's models are free |
| G2 | Settings per brand | Done: tone, allowed actions, languages |
| Bonus | Pincode serviceability check | Done, with the TMS pincode endpoint |
| Bonus | Replies in Hindi and Tamil script | Done, and Telugu |
| Bonus | Voice call | Not built |

What each one cannot do is under [known limits](#not-done-and-known-limits).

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
A write can take up to about 25 s when the TMS is failing. `messages` is `[]` when the bot stays silent: always after
an opt-out, and for unclear messages once the desk has been called.
Limits: 60 new chats and 180 messages a minute per IP, 200 messages per chat, 5,000 characters per message
(the first 1,000 are read). When an AI model is on, these chats use it too, so a message the rules cannot read
can take up to 4 s longer.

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
feed and opens up to `PILOT_CAP` (5) chats; `FEED_WATCH=0` turns that off. `docker build -t dobara .` makes
one image with the API and the web app.

## Tests and evals

```sh
pnpm test            # unit and flow tests: real Postgres, fake TMS. Run pnpm build:web first
pnpm eval            # 314 sample conversations through the eval endpoints
pnpm eval:heldout    # 275 more, written with Claude like the rest
pnpm typecheck
```

Results on 24 Dec 2026, rules only: all 1,508 tests pass, `eval` 314/314, `eval:heldout` 275/275, no write
without a confirmation. They say nothing about the model.

**100% is not the accuracy on new customers.** The parser was improved until both files passed, the "held-out" one
too. So neither is unseen any more; they guard against regressions. When the bot changed on 24 December, we also changed
ten expected answers in the held-out file (commit `da46e71` says why). The first runs on unseen text are the fairer
numbers: 95 of 145 before the parser was rewritten (commit `4578a16`), and 22 of 24 on a blind Telugu batch (commit `77ee034`). Both files were at
100% while "don't cancel", sent twice, returned an order, again while "not sure" did, and again while an "ok" to the
desk did. Typing our own messages found the first, a review the second, a test like a real customer the third; see
[What broke](ARCHITECTURE.md#what-broke-and-how-we-fixed-it).

**The latest unseen text** is a blind test of 24 December: 101 new messages, not used while the rules were
written. 88 got the first answer we expected. None wrote anything wrong. We then fixed some of the other 13 (commit `0289744`), so
these messages are no longer unseen either.

The tests use a fake TMS that returns 500s and 429s and loses responses. No test calls a real model.

## Not done, and known limits

- **No link is sent to customers.** There is no WhatsApp or SMS. The chat is a web page, and sending its link is not
  built. So chats opened from the feed get no reply; the demo is the way to try it.
- **The desk can talk, but not fix.** It can take over a chat, write to the customer and close it. It cannot book a
  slot, change an address or return an order from the screen; that is done in the TMS. "Close as" only sets a label,
  with one exception: "Asked us to stop" does what STOP does, also in the TMS.
- **Unusual wording is not always understood.** The bot asks again, then offers simple choices, then hands
  over to the desk.
- **A message can still be misread.** Then the bot proposes the wrong thing, and writes it only after a message that
  is nothing but a clear yes. "kar do" ("go ahead") counts as a yes, so "cancel kar do" sent twice does return the order.
- **A new address must be in the same city.** One that names another city goes to the desk. A pincode of another city
  may be a typing mistake, so the bot asks once; sent again, it goes to the desk. The bot knows about 30 large cities
  and the start of their pincodes; other cities are not checked.
- **No message to the courier.** "Leave it with the guard" or "call before you come" cannot be passed on. The bot says so.
- **One shared desk password.** The log says "desk", not which person.
- **One process.** Rate limits and queues are in memory, so it cannot run as several copies yet.
- **We do not know if a parcel was delivered.** "Rescued" means that the TMS booked a courier visit.
- **Wording.** A Telugu speaker checked the Telugu lines. The Hindi and Tamil text still needs a native speaker's review.

## Hosting

The app runs on Railway, on a free trial with limited time and credit. The database runs on Supabase's free plan. Both
are in Singapore. There is no uptime promise: either can stop at its limit. If the link is down, the local setup runs
the same app. A GitHub Actions job queries the database twice a day, because Supabase pauses a free one that is not used.

## The AI model and privacy

The live demo uses `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` on NVIDIA's hosted trial API. If it fails or takes more
than 2 seconds, `nvidia/nemotron-3.5-super-vl-120b-a12b` on the same trial account gets the rest of the shared 4-second
limit. At most 300 messages a day go to a model. If both fail, or a limit is reached, the rules' result is used. A model
never writes a reply, and its answer alone never changes an order: the customer still has to confirm.

The faster model goes first, because the customer is waiting. In our small hand test it read 21 of 24 messages right and
the other one 22, too close to matter. On 24 December 2026 the other one, then first, hung for a while and used up the
whole limit on every call, while the faster one answered in 0.5 seconds.

The rules do keep the bot running: the same day, NVIDIA stopped serving an earlier model to this account. Every call
failed, and the chats went on with the rules alone until we changed the model.

**What it sees.** Only messages in which the rules found nothing, and none while an address is being collected. The
customer's name, phone numbers, emails, long numbers and any address found are first replaced by placeholders.
Masking works by patterns, so a relative's name or an unusual address can slip through.

**Trial only.** NVIDIA's
[trial terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf)
allow internal testing and evaluation, not production, and no personal data. NVIDIA may log what is sent and use it to
improve its products, including AI models. So this is an evaluation demo with made-up customers. **Never connect real
customers to that endpoint.** A real rollout needs a provider whose contract allows production use and customer data,
or no model at all. Either one is a change of the `LLM_*` settings: any OpenAI-compatible endpoint fits, and empty
settings mean rules only.

Message text is kept in our own database, because the desk needs it, and never in the logs.

## AI usage log: how AI was used to build this

The code, tests and documents were written with Claude; every commit carries a `Co-Authored-By: Claude` line.
What we checked it with: the test suite, both sets of conversations, separate review passes that had to reproduce
each bug before it was fixed, calls to the real TMS sandbox, our own messages typed into the chat, and a test in
which Claude used the whole site in a browser, as a customer and as the desk.
