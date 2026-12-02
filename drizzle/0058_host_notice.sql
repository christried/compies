-- Release 0.35 „Host-Einstieg“ (#461, spec #1092): whether the notice „Du darfst jetzt hosten“ waits for a User. `users` gets `host_notice_waiting` (boolean,
-- NOT NULL, default false): the Admin page's grant of the Host permission sets it, taking the permission and closing the dialog clear it. Existing Users get
-- false, so nobody who has the permission today, the Platform admin included, sees the dialog. No index (nothing filters on it), no data migration.
-- Switch-over (ADR 0007): the code that serves until the switch-over inserts and updates `users` with explicit columns and never names `host_notice_waiting`:
-- a User it creates gets false, its UPDATEs keep the value, and a grant it makes leaves no notice waiting (that User learns of the permission as before 0.35).
ALTER TABLE "users" ADD COLUMN "host_notice_waiting" boolean DEFAULT false NOT NULL;