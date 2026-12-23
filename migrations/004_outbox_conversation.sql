-- Metrics and the outbox worker look writes up by conversation; without this each lookup read the whole table.
create index outbox_conversation on outbox (conversation_id);
