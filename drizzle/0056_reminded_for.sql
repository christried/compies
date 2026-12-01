-- Release 0.34 „Push“ (#1088, spec #1085): the reminder an hour before a Session. `sessions.reminded_for` is the Date whose reminder went out, so the
-- reminder's route claims a Session by setting it to `starts_at` and finds it due again only when its Date differs: a Reschedule needs no clearing. A write
-- that sets a Date less than an hour ahead sets it at once (story 19). The partial index serves the route's search of the Dates of the Sessions that have not
-- started. Every existing row is null: a Session within the hour of the deploy gets its reminder at the first call. No data migration.
-- Switch-over (ADR 0007): the code that serves until the switch-over inserts and updates `sessions` with explicit columns and never names `reminded_for`,
-- so a nullable column without a default keeps working for it; a Reschedule it writes changes `starts_at`, which makes the Session due again by itself.
ALTER TABLE "sessions" ADD COLUMN "reminded_for" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "sessions_reminder_due_idx" ON "sessions" USING btree ("starts_at") WHERE "sessions"."started_at" IS NULL AND "sessions"."removed_at" IS NULL;