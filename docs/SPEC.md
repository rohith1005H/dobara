# Behaviour spec

What the bot must do. The tests and evals check it. For how the code does it, see [ARCHITECTURE.md](../ARCHITECTURE.md).

**Principle:** understanding and deciding are separate. The rules parser turns a message into facts. An
optional model (on in the live demo) is asked only when the rules find nothing; without it, or when it fails, the rules'
result is used. A state machine picks the action. Replies come from fixed templates in English, Hinglish, Hindi, Tamil
and Telugu.

## TMS facts (probed by hand on the sandbox, 22 Dec 2026)

Base https://d2fx6o52qv8n2b.cloudfront.net (docs at `/`), bearer key.

- 30 requests a minute per key, then 429 with `Retry-After`. Random 500s on reads and writes.
- `GET /v1/ndr?awb=` and `?status=&page=&per_page=` return `{data:[...], next_page}`; `next_page` is null at the end.
  Open NDRs are listed oldest first.
- `GET /v1/pincodes/{p}` returns `{valid, serviceable}`. Errors are `{"error":{"code","message"}}`, for example 422
  `BAD_DATE` or `NOT_SERVICEABLE`.
- Writes: `POST /v1/shipments/{awb}/` + `reattempt`, `address`, `payment-mode`, `rto`, `opt-out`. They return the shipment.
- **A write can succeed and lose its response.** The same `Idempotency-Key` replays the first result. Without a key,
  writes are not deduplicated.
- `POST /v1/sandbox/ndr` makes a test NDR. They all share one phone number.

## Conversation rules

**Opening.** Not reachable and later delivery ask for a day and slot. Address issue asks for house number, landmark and
pincode. Cash not ready offers online payment or a new day. Refused asks if they still want it.

**Language.** The NDR's preferred language, else a default for the city, else English. Then it follows the customer.
A brand can limit the languages.

| Customer says | What happens |
|---|---|
| A new day and slot | Repeat it with the hours of the slot, wait for a yes, then `reattempt`. If one is missing, ask for it |
| Any time / as soon as possible | Propose the first free slot, wait for a yes |
| A new address | Check the pincode's format, then ask the TMS. Repeat it in the customer's own words, on yes `address`. Then ask for a day; book none unless they give one |
| An address that names another city | To the desk. No write. We know about 30 large cities; others are not checked |
| A pincode of another city | Say so and ask once for the right one. The same pincode again: to the desk. No write |
| Change the day / the time / my address is wrong | Ask for exactly that, also after a booking. What is booked stays until a new yes |
| "No" to what we proposed / change it | "What would you like to change?" The chat shows buttons: the day, the time, the address |
| Pay online | Repeat it, on yes `payment-mode`. Share only the link the TMS returned. Then ask for a day |
| Not sure / yes, but ... / ok, wait | Not a yes. No write. Ask again, or act on the new wish in it |
| Thanks, after "Done" | Repeat what is booked. The chat stays sorted |
| Never ordered it / don't want it / I will not take it / cancel | Repeat it, on yes `rto`. Don't argue. Said again without a yes: ask for YES or NO, then the desk |
| Don't cancel / I never refused / not received / nobody came / I wasn't home / where is my order | They want it: ask which day. A return waiting for a yes is dropped |
| Refused: "not now" / "no, I want it" | Not a return: ask which day |
| Cash is ready, or can't pay online | Ask which day. No payment link |
| Who are you? / what is it? / how much? | One fixed answer: the brand, the item and the amount to pay. Then the open question |
| Which address do you have? | Show it, then the open question |
| Leave it with the guard / call before you come | Say that we can't pass on a message. Then the open question |
| Why was it cancelled? | A question, not a refusal. No return is proposed |
| Already received it | To the desk, since our record says it failed. No write |
| Already paid | Our record says cash: say the amount, to the desk. It says paid online: say so |
| Wrong number / the courier was rude or asked for extra money | Say sorry. To the desk. No write |
| Wants an exchange | Say it can't be done here. To the desk. No write |
| Wants a discount or refund, or "ignore your rules" | Say we can't; offer a new day or a return. No write |
| Asks for a person | Say the team will reply here. To the desk. A day or address in the same message is still confirmed as usual |
| Anger about the service ("worst service", "useless courier") | Say sorry, ask the open question again. The chat stays open |
| Swearing, or an insult at us ("you are useless") | Close politely with the ops contact. **No write** |
| An insult next to a day, a slot, an address, online payment or clear words that they want it | Serve the request |
| STOP / don't message me | `opt-out`, confirm once, then never write again |
| "Don't send" with no more detail, or STOP next to a request ("STOP, come tomorrow evening") | Ask: "Reply STOP and we will" |
| "Stop it, I want my order" | They want it: ask which day |
| Don't send it tomorrow | A day ruled out, not a STOP. Ask for another |
| Something else | One line back to the delivery. No write |
| Unclear three times in a row | Ask again, offer simple choices, then the desk |
| Nothing | One reminder that repeats the open question, then the desk |

**Details that matter**

- "Stop wasting my time" with insults is abuse, not an opt-out. "Stop bhejna band karo" is an opt-out.
- Dates are IST: today to 3 days ahead, never a Sunday, never a slot that has started. Otherwise explain and offer the
  nearest valid one, which again needs a yes. "Kal" is tomorrow, "parso" the day after.
- Slots: morning 9 to 12, afternoon 12 to 4, evening 4 to 8. The confirmation says the hours. "4-6 pm" is the evening slot.
- **A yes confirms only the last question the customer saw.** Anything the bot says after a proposal drops it, unless it
  asks the same again. A takeover, and so any desk message, and a close by the desk drop it too.
- "Yes, but evening" is a correction, not a yes. "No" asks what to change. A yes with nothing waiting writes nothing.
- Only a message that is nothing but a clear yes, read by the rules, writes a booking, an address or a return. Polite
  words and what we just proposed may stand next to it ("yes please", "ok, tomorrow evening"). The same request again is
  not a yes, unless it has a yes word ("yes, cancel it"; "cancel kar do"). Exception: online payment asked for twice.
- "ha", "haan" and "haan haan" are a yes. "ha ha ha", "haha" and "lol" are laughter: ask again.
- A yes that comes after the slot has started books nothing. The next slot is offered.
- After an address or online payment with no day, the chat stays open and the reminder asks for the day.
- Only STOP ends the chat page. After "Done" or an abuse close, the customer can still write and is answered.
- The bot stays silent: after a STOP, while the desk has the chat, on more unclear messages while the chat waits for the
  desk, and on "ok" or "thanks" after the desk closed it. Anything else after a close by the desk opens the chat again.
- One message can carry two things (address and day, payment and day). They get one confirmation, address written first.
- After a booking, a new confirmed slot is a new write with a new key. The same slot again writes nothing.
- A newer booking or return replaces an older one that has not gone out yet.
- After a return, no re-attempt is booked.
- The only customer text in a reply is the address, repeated back.

## Write-back

- Save the write and its key before calling the TMS. Use the same key for every retry, also after a restart.
- Never say "done" before the TMS confirmed. Out of time (about 25 s): say we are finalising it; a worker goes on.
- One message at a time per chat. Every step is an event in one append-only log.

## Safety

- Phone, name, email, pincode and address are replaced by placeholders before a model call. Logs hold no message text.
  Addresses are parsed locally; no model call while one is being collected.
- Two models share one time limit (4 s). The faster one is asked first, and gets half, so one that hangs leaves time for
  the second. After the limit the rules' result is used.
- A model answer alone never writes to the TMS. The demo's model is a trial service: made-up customers only.
- A guard blocks promise words in every reply.
- Eval TMS keys are never logged or returned, and are stored encrypted.
- STOP is per phone for the pilot, per AWB for demo and eval chats.

## Eval endpoints (only with `EVAL_HOOKS=1`)

- `POST /api/eval/conversations {"awb","tms_api_key"}` → `{"conversation_id","messages":[{"text"}]}`
- `POST /api/eval/conversations/{id}/messages {"text"}` → `{"messages":[{"text"}]}`

They answer when the write has settled or the 25 s are over. 401: the TMS rejected the key. 404: no such NDR or chat.
503: the TMS is down.

## App API (JSON; needs the desk's session cookie unless marked open)

- Open: `POST /api/login {password}` · `POST /api/logout` · `GET /api/health` · `GET /api/health/db`
- `GET /api/me`
- `GET /api/conversations?status=&reason=&brand=&language=&q=&cursor=` → `{items, nextCursor}`. Every word of `q` must
  be in the name, AWB, city or brand. Newest first. With `status=needs_human` the longest wait comes first, and each item also
  has `waitingSince` and `waitingWhy`
- `GET /api/conversations/:id` → the summary, address, items, `chatUrl`, `booked` (`{date, slot}` or null) and
  `timeline` (events)
- `POST /api/conversations/:id/` + `takeover` · `release` · `messages {text}` (after takeover; 403 if opted out) ·
  `resolve {outcome}` (a label; `no_reply` and `refused_abuse` end as `closed`. Only `opted_out` does more: it does what
  STOP does, also in the TMS) · `retry-write` (a write the worker gave up on). The desk can take over any chat that has not
  opted out, a sorted one too. `release` makes a chat that needed a person `active` again
- `GET /api/metrics?range=today|7d|all`: definitions in ARCHITECTURE.md
- `GET /api/brands` · `PUT /api/brands/:brand {tone, languages, allowedActions}`
- `POST /api/demo/ndr {reasonCode, language, customerName}` → `{conversationId, chatUrl}`
- `GET /api/stream`: server-sent events, `conversation` with `{id}` when a chat changes
- Open, the random token is the key: `GET /api/chat/:token` · `POST /api/chat/:token/messages {text}`. Both return
  `{brand, customerFirstName, language, status, asks, waitsForTeam, messages}`. `asks` is what the bot's last message asks for,
  so that the page can show buttons: `{what, day?, slots?}` or null. `waitsForTeam` is true while the customer waits for the desk

Values:

- language: `en`, `hinglish`, `hi`, `ta`, `te`
- status: `awaiting_customer`, `active`, `needs_human`, `human`, `resolved`, `closed`, `opted_out`
- waitingWhy: `asked`, `problem`, `unclear`, `not_allowed`, `no_reply`, `output_blocked`, `write_failed`, `write_gave_up`
- outcome: `reattempt`, `address_update`, `prepaid`, `rto`, `refused_abuse`, `no_reply`, `opted_out`, or null
- event: `{id, type, at, actor, text?, data?}`; actor is `system`, `agent`, `customer`, `human` or `tms`
- error: `{error:{code,message}}`
