-- Release 0.31 „Pick & Ban“ (#664, spec #1066): the turn time of Pick & Ban, `events.turn_seconds`: whole seconds from 15 to 180 in steps of 15. Null under
-- every other Selection mode; settingsFromRow reads a null as 60 under Pick & Ban. Every existing row is null. No data migration.
-- Switch-over (ADR 0007): the 0.30 code that serves until the switch-over inserts and updates `events` with explicit columns and never names `turn_seconds`,
-- so a nullable column without a default keeps working for it, and every row it writes passes the check (null). The check is not tied to the mode for the
-- same reason: that code changes a mode without knowing the column.
ALTER TABLE "events" ADD COLUMN "turn_seconds" integer;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_turn_seconds_check" CHECK ("events"."turn_seconds" IS NULL OR ("events"."turn_seconds" BETWEEN 15 AND 180 AND "events"."turn_seconds" % 15 = 0));
