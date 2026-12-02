-- Release 0.31 „Pick & Ban“ (#1123, spec #1066): the Veto time, whole seconds from 15 to 180 in steps of 15. `events.veto_seconds` is the Host's setting, null
-- under Pick & Ban; settingsFromRow reads a null as 30 in a mode with Vetoes, so every existing Event behaves as before. `draws.veto_seconds` is the time a
-- Veto window was written with, on a draw with a window only: the window keeps it when the setting changes, for a skip of the Clip and for a card without a
-- video. A null there counts 30, the fixed time every window before had. Every existing row is null. No data migration.
-- Switch-over (ADR 0007): the 0.30 code that serves until the switch-over inserts and updates `events` and `draws` with explicit columns and never names
-- `veto_seconds`, so nullable columns without a default keep working for it, and every row it writes passes the checks (null). Its windows and skips keep the
-- fixed 30 s, which a null counts. The events check is not tied to the mode, for the reason 0052 gives.
ALTER TABLE "draws" ADD COLUMN "veto_seconds" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "veto_seconds" integer;--> statement-breakpoint
ALTER TABLE "draws" ADD CONSTRAINT "draws_veto_seconds_check" CHECK ("draws"."veto_seconds" IS NULL OR ("draws"."veto_ends_at" IS NOT NULL AND "draws"."veto_seconds" BETWEEN 15 AND 180 AND "draws"."veto_seconds" % 15 = 0));--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_veto_seconds_check" CHECK ("events"."veto_seconds" IS NULL OR ("events"."veto_seconds" BETWEEN 15 AND 180 AND "events"."veto_seconds" % 15 = 0));