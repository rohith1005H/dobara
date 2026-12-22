-- TMS keys sent to the eval hooks, AES-256-GCM encrypted (iv | tag | ciphertext), so writes
-- still pending at a restart can finish. Saved only after the TMS accepted the key.
create table eval_keys (
  tenant text primary key,
  sealed bytea not null,
  at timestamptz not null default now()
);
