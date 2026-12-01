-- Release 0.36 „Rundgang 2“ (#1098, spec #1095 § The offer): whether a User has seen the Tour's second chapter, the demo. `users` gets `demo_seen_version`
-- (integer, NOT NULL, default 0) beside `tour_seen_version` and `host_tour_seen_version`: the version of the demo the User last finished, left or dismissed
-- the offer of, 0 for never. Existing Users get 0, so every Member gets the offer once on an Event page with a Date; the first chapter's numbers stay as
-- they are. No index (nothing filters on it), no CHECK, no data migration and no backfill.
-- Switch-over (ADR 0007): the code that serves until the switch-over inserts and updates `users` with explicit columns and never names `demo_seen_version`: a
-- User it creates, by Better Auth's insert or the dev sign-in, gets the default 0, and its UPDATEs (the Tour's routes included) keep the value.
ALTER TABLE "users" ADD COLUMN "demo_seen_version" integer DEFAULT 0 NOT NULL;
