-- Release 0.31 „Pick & Ban“ (#1068, spec #1066): the turns of Pick & Ban, and what #1070 needs beside them (one Activity enum migration per Release).
-- 1. `pickban_turns`: a Ban turn or Pick turn the Host started, with the Parties that count in it, its end and, once it is revealed, the places it counted and the
--    games a draw took. `pickban_choices`: a Party's choice in a turn, one per Party; `user_id` is who chose, set to null at the reveal, and a cancelled or
--    discarded turn deletes its rows; its index serves the deletion of a User; `left_pool_at` marks a pick whose game left the Game pool while it waited, which is then gone for good. Both are new tables.
-- 2. The Activity enum gets the Release's three types: a turn's ban and pick (#1068) and „Herausnehmen“ (#1070). Nothing else in this file uses them: Postgres
--    refuses a new enum value inside the transaction that added it.
-- 3. `events.last_game_at`: the instant of the Host's last „Letztes Spiel“ in Pick & Ban, which #1070 writes; until a Round has its Result after it, no turn
--    starts and no waiting pick is offered. Null for every existing row. No data migration.
-- Switch-over (ADR 0007): the code that serves until the switch-over knows neither table, neither value nor the column; its inserts and updates of `events` name
-- their columns, so `last_game_at` stays null for the rows it writes. No Event plays Pick & Ban before this Release (parseSettings refused the mode), so no turn
-- can exist that the old code would have to respect. A browser tab of the old code that stays open drops an entry of a type it does not know (`readEntry`).
ALTER TYPE "public"."activity_type" ADD VALUE 'turn_game_banned';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'turn_game_picked';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'pick_taken_out';--> statement-breakpoint
CREATE TABLE "pickban_choices" (
	"turn_id" uuid NOT NULL,
	"team" integer NOT NULL,
	"game_id" uuid NOT NULL,
	"user_id" uuid,
	"chosen_at" timestamp with time zone NOT NULL,
	"result" text,
	"left_pool_at" timestamp with time zone,
	CONSTRAINT "pickban_choices_turn_id_team_pk" PRIMARY KEY("turn_id","team"),
	CONSTRAINT "pickban_choices_team_check" CHECK ("pickban_choices"."team" >= 1),
	CONSTRAINT "pickban_choices_result_check" CHECK ("pickban_choices"."result" IS NULL OR "pickban_choices"."result" IN ('banned', 'picked', 'not_drawn', 'void')),
	CONSTRAINT "pickban_choices_chooser_check" CHECK ("pickban_choices"."result" IS NULL OR "pickban_choices"."user_id" IS NULL),
	CONSTRAINT "pickban_choices_left_pool_check" CHECK ("pickban_choices"."left_pool_at" IS NULL OR "pickban_choices"."result" = 'picked')
);
--> statement-breakpoint
CREATE TABLE "pickban_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"parties" integer[] NOT NULL,
	"outcome" text,
	"settled_at" timestamp with time zone,
	"places" integer,
	"drawn" uuid[],
	CONSTRAINT "pickban_turns_kind_check" CHECK ("pickban_turns"."kind" IN ('ban', 'pick')),
	CONSTRAINT "pickban_turns_outcome_check" CHECK ("pickban_turns"."outcome" IS NULL OR "pickban_turns"."outcome" IN ('revealed', 'cancelled', 'discarded')),
	CONSTRAINT "pickban_turns_settled_check" CHECK (("pickban_turns"."outcome" IS NULL) = ("pickban_turns"."settled_at" IS NULL)),
	CONSTRAINT "pickban_turns_instants_check" CHECK ("pickban_turns"."ends_at" > "pickban_turns"."started_at"),
	CONSTRAINT "pickban_turns_places_check" CHECK ("pickban_turns"."places" IS NULL OR ("pickban_turns"."places" >= 0 AND "pickban_turns"."kind" = 'pick' AND "pickban_turns"."outcome" = 'revealed')),
	CONSTRAINT "pickban_turns_drawn_check" CHECK ("pickban_turns"."drawn" IS NULL OR "pickban_turns"."places" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "last_game_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pickban_choices" ADD CONSTRAINT "pickban_choices_turn_id_pickban_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."pickban_turns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickban_choices" ADD CONSTRAINT "pickban_choices_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickban_choices" ADD CONSTRAINT "pickban_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickban_turns" ADD CONSTRAINT "pickban_turns_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickban_turns" ADD CONSTRAINT "pickban_turns_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pickban_choices_game_id_idx" ON "pickban_choices" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "pickban_choices_user_id_idx" ON "pickban_choices" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pickban_turns_one_running_per_event_idx" ON "pickban_turns" USING btree ("event_id") WHERE "pickban_turns"."outcome" IS NULL;--> statement-breakpoint
CREATE INDEX "pickban_turns_event_id_started_at_idx" ON "pickban_turns" USING btree ("event_id","started_at");--> statement-breakpoint
CREATE INDEX "pickban_turns_session_id_idx" ON "pickban_turns" USING btree ("session_id");