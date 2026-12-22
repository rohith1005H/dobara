-- Telugu joins the chat languages. New brands get it by default; brands still on the old default get it too.
-- A brand that chose its own list keeps it.
alter table brands alter column languages set default '{en,hinglish,hi,ta,te}';
update brands set languages = '{en,hinglish,hi,ta,te}' where languages = '{en,hinglish,hi,ta}';
