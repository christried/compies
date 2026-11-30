-- Release 0.30 „Aufholjagd“ (#666, spec #1060): the Release's one migration, for Loser's Advantage (#666) and Loser's Pick (#665).
-- 1. The Selection mode `losers_advantage` goes: Loser's Advantage is an option of the Lucky Wheel, `events.loser_advantage` (null = off: every row from before 0.30).
--    Nothing is rewritten silently: an Event in the dropped mode stops the migration, and the operator moves it by hand first. No code ever stored the mode
--    (parseSettings refused it with `mode_unavailable`), so none is.
-- 2. `bans`: a Party's ban or pass, one per Party and Round. `catchup_turns`: the catch-up turns the Activity feed has announced. Both are new tables.
-- 3. `draw_kind` gets `pick` and `draws.team` the picking Party (#665 writes them). The check compares the kind as text: Postgres refuses a new enum value
--    inside the transaction that added it, and that is also why nothing else in this file uses `pick` or one of the new Activity types.
-- 4. The Activity enum gets the Release's six types (one Activity enum migration per Release).
-- Switch-over (ADR 0007): the 0.29 code that serves until the switch-over never writes `losers_advantage`; its inserts and updates of `events` and `draws` name
-- their columns and neither `loser_advantage` nor `team`, so both stay null for the rows it writes (a spin and a set pass the new checks); it sends the
-- Selection mode as a parameter, which Postgres types as the new `selection_mode`. Every request opens its own Pool (ADR 0005), so no prepared statement
-- outlives the type's replacement. The ALTER COLUMN rewrites `events` (a few rows) under the table's lock. It knows neither new table nor new value, and a
-- 0.29 browser tab that stays open drops an entry of a type it does not know (`readEntry`).
DO $$
DECLARE dropped_count integer;
BEGIN
  SELECT count(*) INTO dropped_count FROM "events" WHERE "selection_mode" = 'losers_advantage';
  IF dropped_count > 0 THEN
    RAISE EXCEPTION 'Event in the Selection mode losers_advantage (%): move it by hand before this migration', dropped_count;
  END IF;
END $$;--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'ban_turn';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'game_banned';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'ban_passed';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'pick_turn';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'game_picked';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'wheel_decides';--> statement-breakpoint
ALTER TYPE "public"."draw_kind" ADD VALUE 'pick';--> statement-breakpoint
CREATE TABLE "bans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"team" integer NOT NULL,
	"for_round" integer NOT NULL,
	"game_id" uuid,
	"made_at" timestamp with time zone NOT NULL,
	CONSTRAINT "bans_team_check" CHECK ("bans"."team" >= 1),
	CONSTRAINT "bans_for_round_check" CHECK ("bans"."for_round" >= 2)
);
--> statement-breakpoint
CREATE TABLE "catchup_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"for_round" integer NOT NULL,
	"kind" text NOT NULL,
	"team" integer,
	"opened_at" timestamp with time zone NOT NULL,
	CONSTRAINT "catchup_turns_kind_check" CHECK ("catchup_turns"."kind" IN ('ban', 'pick', 'wheel')),
	CONSTRAINT "catchup_turns_team_check" CHECK (("catchup_turns"."kind" = 'wheel') = ("catchup_turns"."team" IS NULL) AND ("catchup_turns"."team" IS NULL OR "catchup_turns"."team" >= 1)),
	CONSTRAINT "catchup_turns_for_round_check" CHECK ("catchup_turns"."for_round" >= 1)
);
--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "selection_mode" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."selection_mode";--> statement-breakpoint
CREATE TYPE "public"."selection_mode" AS ENUM('lucky_wheel', 'admin_pick', 'pick_ban', 'losers_pick');--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "selection_mode" SET DATA TYPE "public"."selection_mode" USING "selection_mode"::"public"."selection_mode";--> statement-breakpoint
ALTER TABLE "draws" ADD COLUMN "team" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "loser_advantage" boolean;--> statement-breakpoint
ALTER TABLE "bans" ADD CONSTRAINT "bans_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bans" ADD CONSTRAINT "bans_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catchup_turns" ADD CONSTRAINT "catchup_turns_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bans_event_id_for_round_team_idx" ON "bans" USING btree ("event_id","for_round","team");--> statement-breakpoint
CREATE INDEX "bans_game_id_idx" ON "bans" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catchup_turns_party_idx" ON "catchup_turns" USING btree ("event_id","for_round","kind","team") WHERE "catchup_turns"."team" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "catchup_turns_wheel_idx" ON "catchup_turns" USING btree ("event_id","for_round","kind") WHERE "catchup_turns"."team" IS NULL;--> statement-breakpoint
ALTER TABLE "draws" ADD CONSTRAINT "draws_pick_team_check" CHECK (("draws"."kind"::text = 'pick') = ("draws"."team" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "draws" ADD CONSTRAINT "draws_team_check" CHECK ("draws"."team" IS NULL OR "draws"."team" >= 1);