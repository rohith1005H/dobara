# NDR Rescue: discovery notes

Sources: Dellivery's client brief, the kick-off call transcript, and the sandbox data pack (2,000 NDR events, 300 sample conversations). Anything not stated in those is marked **Assumption**.

## Who uses it

| Who | What they need |
|---|---|
| Ritu, Head of Last-Mile Ops | See how many shipments were rescued and what each rescue cost. Above ₹10 per rescue she needs a story for finance. |
| NDR desk (40 people in Gurugram; Fatima is the lead) | See every conversation and take over any of them. Told to end abusive chats politely. |
| Customers whose cash-on-delivery order failed | Get a message in their own language. In the north, half reply in Hinglish (Roman script). Older customers in UP and Bihar write in Hindi script. Tamil Nadu customers mostly reply in Tamil. |
| Brands (pilot brands) | A lower RTO rate, with no promise of refunds, discounts or free delivery. Brands are leaving Dellivery over RTO rates. |
| Couriers | A re-attempt booked only once. Couriers get penalised when the same shipment appears twice in their run. |
| Karan, TMS engineer | No damage to the sandbox, and an `Idempotency-Key` on every write. |

## How it works today

- About 18% of COD shipments fail on the first attempt. Each failure creates an NDR (non-delivery report).
- The desk calls customers from a spreadsheet and reaches about 35% of them. That is usually after the courier has already marked the shipment for return.
- Each return to origin (RTO) costs the brand ₹150 to ₹200 in two-way freight.
- The TMS has a paginated NDR feed (50 per page) and a webhook. The webhook sometimes drops events, so the feed must be polled. Reads and writes sometimes return 500 errors, and the rate limit is 30 requests per minute per key.
- The sandbox NDR mix: customer not reachable 38%, address issue 23%, future delivery requested 14%, customer refused 13%, COD not ready 12%. Every event is COD. Preferred language: Hindi 34%, none 31%, English 23%, Tamil 13%.

## Success metrics

| Metric | Definition | Baseline | 4-week target |
|---|---|---|---|
| RTO rate, pilot brands | Shipments returned to origin ÷ shipments dispatched, for pilot brands. **Assumption:** this denominator; to confirm with Ritu. | 31% | Below 24% |
| Re-attempt success | Re-attempts booked through the pilot that end in delivery ÷ all re-attempts booked through the pilot. | Not given | Above 70% |
| Median time to resolve | Time from the failed attempt (`attempted_at`) to the TMS confirming the fix, or to the conversation closing. **Assumption:** this start and end point. | Not given | Under 2 hours |
| Cost per rescue | Model spend ÷ rescued shipments. A rescue is a re-attempt, an address update or a prepaid switch that the TMS confirmed. **Assumption:** messaging fees are not counted yet. | Not measured | ₹10 or less |
| Time to first contact | Failed attempt to the bot's first message. | Calls, usually after the shipment is already marked for return | Within 30 minutes |
| Reach rate | NDR customers who reply ÷ NDR customers contacted. | About 35% (calls) | Not set |

## Scope

**In scope:**

- Chat in English, Hinglish, Hindi and Tamil.
- Three fixes the brief asks for: book a new slot (today to 3 days ahead, no Sundays, morning, afternoon or evening), correct an address (house number, landmark, pincode, checked against the pincode endpoint), and switch to online payment with the link the TMS returns.
- RTO when the customer insists they do not want the order ("don't fight").
- One reminder, then a hand-off to the desk.
- STOP sends an opt-out to the TMS and the customer is never messaged again.
- Every confirmed outcome is written to the TMS with an idempotency key.
- A desk console that shows every conversation and lets the desk take over, plus metrics for Ritu.
- A demo starter for trying the product without a real NDR.

**Not in scope, and why:**

- **Discounts, refunds, free delivery.** Forbidden by brands. Last year a desk offer of 10% off was billed back to Dellivery.
- **Phone calls.** The brief asks for chat.
- **Relying on the webhook.** It drops events, so we poll.
- **Telugu.** Planned after the first four languages work well.
- **Sending the chat link over WhatsApp or SMS.** No channel or provider is named in the sources. **Assumption:** the pilot uses a web chat link, and how the link is delivered is decided with the client.
- **Opening a chat for every NDR in the feed.** The 30 requests per minute limit cannot support it. The pilot reads the whole feed but opens chats for a configurable cap (60 by default).

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A retried write double-books a courier | Every write is saved first with one idempotency key per intent, and retries reuse that key. The customer is told it is done only after the TMS confirms. |
| The TMS is slow or returns 500s; a write succeeds but the response is lost | Retry with the same key. A background worker finishes writes that run out of time during the request. |
| The 30 requests per minute limit is shared, including with graders | A cap on open chats, as few calls as possible, and respect for `Retry-After`. |
| Customer phone numbers or addresses reach AI logs (legal) | Personal details are masked before any model call and in our logs. Addresses are parsed locally and never sent to the model. |
| The bot promises something brands forbid | Replies come from reviewed templates. A guard blocks promise words. Discount requests, including injected ones, get the standard refusal. |
| A customer who said STOP gets another message | Opt-out goes to the TMS, and later messages get no reply. |
| An abusive customer | Close politely, give the ops contact, and write nothing to the TMS. |
| "I never ordered this" is sometimes untrue (a relative ordered it) | Confirm once, then mark RTO, as Ritu asked. |
| A wrong or unserviceable pincode | Check it against the pincode endpoint before writing, and ask again if it fails. |
| The model is down or slow | A rules parser takes over, so chats keep working. |

## What to measure in week 1

1. Minutes from failed attempt to first message, against the 30-minute goal.
2. Reply rate against today's 35% reach.
3. Rescue rate by NDR reason and by language.
4. Hand-offs to the desk, and how long they wait before someone takes over.
5. TMS writes: failures, retries, and duplicate re-attempts. Duplicates must be zero.
6. Opt-out rate and abuse closures.
7. Cost per rescue, and how often the rules parser was used instead of the model.
8. Any brand complaint about a promise. The target is zero.
9. Desk feedback from Fatima's team on the console.

RTO rate and re-attempt success need delivery results, which take days to come in. Week 1 shows early signs, not the final numbers.

## Open questions for Dellivery

1. How does the customer receive the chat link (WhatsApp Business, SMS), and who pays for it? Should that cost count in cost per rescue?
2. Which brands are in the pilot, and what is the exact RTO rate formula and data source behind the 31%?
3. Can the TMS tell us whether a re-attempt was delivered? We need that to measure re-attempt success.
4. What are today's re-attempt success rate and time to resolve, so we have baselines?
5. What ops contact should the bot give when it closes an abusive chat?
6. What are the desk's hours? Who handles hand-offs at night?
7. Does STOP apply per phone across all brands, or per brand? (The pilot uses per phone.)
8. Can the TMS team raise the 30 requests per minute limit, so the cap of 60 chats can grow?
