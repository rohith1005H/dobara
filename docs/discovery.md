# Discovery notes

Sources: Dellivery's client brief, the kick-off call transcript, and the sandbox data pack (2,000 NDR events,
300 sample conversations). Anything else is marked **Assumption**.

## Who uses it

| Who | What they need |
|---|---|
| Ritu, Head of Last-Mile Ops | How many shipments were rescued, and the cost of each. Above ₹10 per rescue she needs a story for finance |
| NDR desk, 40 people, led by Fatima | See every chat and take over any of them. End abusive chats politely |
| Customers with a failed cash-on-delivery order | Messages in their language. In the north half reply in Hinglish; older customers in UP and Bihar use Hindi script; Tamil Nadu mostly Tamil |
| Brands | Fewer returns (RTO), and no promise of refunds, discounts or free delivery |
| Couriers | Each re-attempt booked once. They are penalised when a shipment appears twice in a run |

## How it works today

- About 18% of COD shipments fail on the first attempt. The desk calls from a spreadsheet and reaches about 35%
  of customers, usually after the courier has marked the shipment for return.
- Each return costs the brand ₹150 to ₹200 in freight, and brands are leaving over it.
- The TMS has a paged NDR feed and a webhook that drops events. Reads and writes sometimes return 500. The
  limit is 30 requests a minute per key.
- Reasons in the data pack: not reachable 38%, address issue 23%, later delivery asked 14%, refused 13%, cash
  not ready 12%. Preferred language: Hindi 34%, none 31%, English 23%, Tamil 13%.

## Success metrics

| Metric | Definition | Today | 4-week target |
|---|---|---|---|
| RTO rate, pilot brands | Returned ÷ dispatched (**Assumption:** this denominator) | 31% | Below 24% |
| Re-attempt success | Delivered ÷ re-attempts booked by the pilot | Not given | Above 70% |
| Time to resolve (median) | Failed attempt to the TMS booking the new visit (**Assumption**) | Not given | Under 2 hours |
| Cost per rescue | Model spend ÷ rescued shipments. Messaging fees not counted yet (**Assumption**) | Not measured | ₹10 or less |
| First contact | Failed attempt to the first message | After the return is marked | Within 30 minutes |
| Reach | Customers who reply ÷ customers contacted | About 35% by phone | Not set |

A rescue is a courier visit that the TMS booked, and that did not end in a return. A new address or online payment alone
is not one: the courier does not come back until a day is booked.

## Scope

**In:** chat in English, Hinglish, Hindi and Tamil, plus Telugu, added once those four worked. New slot (today
to 3 days ahead, no Sundays), address fix with a pincode check, online payment with the TMS's link. A return
when the customer refuses and then confirms it. One reminder, then the desk. STOP. Write-back with an
idempotency key. A live desk with takeover, and metrics.

**Out, and why:**

- **Discounts, refunds, free delivery.** Brands forbid them. Last year a desk's 10% offer was billed to Dellivery.
- **The webhook.** It drops events, so we read the feed every 4 minutes.
- **Sending the link by WhatsApp or SMS.** No provider is named in the sources. This is the biggest gap before a
  real pilot.
- **A chat for every NDR.** 30 requests a minute cannot carry it. We keep at most 5 pilot chats open (a setting),
  also because no link is sent yet, so nobody can answer them.
- **Exchanges.** The TMS has no action for them. The desk gets them.

## Risks

| Risk | What we do |
|---|---|
| A retry books a courier twice | The write and its key are saved first; every retry uses the same key |
| The TMS is slow, or its answer is lost | Retry, then a background worker finishes. We say "done" only after the TMS confirms |
| The bot misreads a customer and returns a wanted order | Every booking, address and return is repeated back and needs a message that is nothing but a clear yes. A refusal said again, "not sure" or "yes, but ..." is not enough. Some misreadings will remain, so every return is read by hand in week 1 |
| Personal data reaches an AI provider | Mask first; never send messages while an address is being collected; run without a model if needed. The demo uses NVIDIA's trial API with made-up customers only; real ones need a provider with a production contract, or no model |
| The bot promises something forbidden | Fixed templates, and a check for promise words |
| A yes meant for something else is taken as a yes to a return | A yes confirms only the last question the customer saw. A desk message or a close drops the bot's open question |
| A customer who said STOP is messaged again | Opt-out is stored and checked before every message, for the desk too |
| "I never ordered this" is untrue (a relative ordered) | Confirm once, then return, as Ritu asked |

## Week 1: what to measure

1. Minutes from failed attempt to first message, against 30.
2. Reply rate, against today's 35%.
3. Rescue rate by reason and by language.
4. Hand-offs to the desk, and how long they wait.
5. Wrong bookings: the customer writes again after "done", or the TMS holds another day than we asked for. Read
   these chats by hand, and every return.
6. TMS writes: failures, retries, duplicates. Duplicates must be zero.
7. Opt-outs, abuse closures, and any brand complaint about a promise.
8. Cost per rescue, including message fees once a channel exists.

RTO rate and re-attempt success need delivery results, so week 1 gives only early signs.

## Open questions for Dellivery

1. How does the customer get the link, who pays, and does that count in cost per rescue?
2. Which brands are in the pilot, and what is the formula behind 31%?
3. Can the TMS tell us if a re-attempt was delivered? What are today's success rate and time to resolve?
4. Which contact should the bot give when it closes an abusive chat?
5. What are the desk's hours, and who takes hand-offs at night?
6. Does STOP apply to one brand or to all? (The pilot uses one phone, all brands.)
7. Can the 30 requests a minute be raised, so the cap can grow?
