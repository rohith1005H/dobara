-- tenant: 'pilot' (the client's live key), 'demo' (sandbox NDRs made from the console),
-- or 'eval:<sha256 of key, 12 chars>' (graders' keys; the key itself is never stored).

create table ndrs (
  tenant text not null,
  ndr_id text not null,
  awb text not null,
  data jsonb not null,
  received_at timestamptz not null,
  primary key (tenant, ndr_id)
);

create table conversations (
  id text primary key,
  tenant text not null,
  ndr_id text not null,
  awb text not null,
  brand text not null,
  customer_name text not null,
  phone text not null,
  city text not null,
  address jsonb not null,
  cod_amount integer not null,
  payment_mode text not null,
  items jsonb not null,
  reason_code text not null,
  language text not null,
  status text not null,
  outcome text,
  state jsonb not null,
  chat_token text not null unique,
  last_message text,
  last_message_at timestamptz,
  waiting_since timestamptz,   -- set when the bot is waiting for the customer; drives the reminder
  last_customer_at timestamptz,
  reminder_at timestamptz,     -- the one reminder
  created_at timestamptz not null,
  resolved_at timestamptz
);
-- The poller must never open two chats for one pilot NDR. Eval and demo may open several per AWB.
create unique index conversations_pilot_ndr on conversations (ndr_id) where tenant = 'pilot';
create index conversations_list on conversations (created_at desc, id desc);

-- Append-only log of everything that happened. Messages are events with text.
create table events (
  id bigserial primary key,
  conversation_id text references conversations (id),
  type text not null,
  actor text not null,         -- system | agent | customer | human | tms
  text text,
  data jsonb,
  at timestamptz not null default now()
);
create index events_conversation on events (conversation_id, id);
create index events_type_at on events (type, at);

-- Every TMS write is persisted here before it is sent, and the key is reused on every retry.
create table outbox (
  id bigserial primary key,
  conversation_id text not null references conversations (id),
  idem_key text not null unique,
  action text not null,
  payload jsonb not null,
  status text not null default 'pending', -- pending | done | failed
  attempts integer not null default 0,
  result jsonb,
  error text,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index outbox_pending on outbox (id) where status = 'pending';

-- subject = phone for the pilot tenant, AWB for eval and demo (sandbox NDRs all share one phone).
create table opt_outs (
  tenant text not null,
  subject text not null,
  at timestamptz not null default now(),
  primary key (tenant, subject)
);

create table brands (
  name text primary key,
  tone text not null default 'friendly',
  languages text[] not null default '{en,hinglish,hi,ta}',
  allowed_actions text[] not null default '{reattempt,address_update,prepaid,rto}'
);
