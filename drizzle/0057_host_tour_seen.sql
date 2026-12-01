-- Release 0.35 „Host-Einstieg“ (#462, spec #1092): the Host tour a User has seen (GLOSSARY: Host tour). `users` gets `host_tour_seen_version` (integer, NOT NULL,
-- default 0) beside `tour_seen_version`: the version of the Host tour the User last saw, 0 for never. Existing Users get 0, so every Host, the Platform admin
-- included, gets the Host tour once on the next Event they host. No index (nothing filters on it), no CHECK, no data migration and no backfill.
-- Switch-over (ADR 0007): the code that serves until the switch-over inserts and updates `users` with explicit columns and never names `host_tour_seen_version`: a
-- User it creates, by Better Auth's insert or the dev sign-in, gets the default 0, and its UPDATEs (the Tour's routes included) keep the value.
ALTER TABLE "users" ADD COLUMN "host_tour_seen_version" integer DEFAULT 0 NOT NULL;
