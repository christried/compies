-- Release 0.39 „Turnierbaum“ (#693, ADR 0022): the Pairing plan, on which the League (#694) builds too. `events` gets `pairing_plan` (jsonb, the setting: which plan,
-- and whether the bracket has a match for third place), `seeding` (integer[], the team positions by Seed, drawn at the first Session start) and `walkovers` (jsonb, the
-- Pairings the Host decided without a game). `rounds` gets `pairing` (the number of the Pairing the Round plays; one standing Round per Pairing). The Activity enum gets
-- the Release's four types. `pickban_turns` gets `pairing`, the number of the Pairing a turn of Pick & Ban is for. A Round of a
-- Pairing that waits for a respin can go with a Walkover or a Correction, so `rounds_put_back_after_set_check` lets such a Round be put back without a game; for every
-- Round without a Pairing it says what it said. No data migration and no backfill: null means no plan, and every Event so far has none.
-- Switch-over (ADR 0007): the code that serves until the switch-over writes `events`, `rounds` and `pickban_turns` with explicit columns and names none of the new ones, so its
-- Events, Rounds and turns have no plan and no Pairing, and the checks hold for them. No Host can choose a plan before the screens of 0.39 are
-- there, so it meets no bracket either; if it did, it would show one as an ordinary Event with the bracket's Game count and one point per win. The enum's new values are used only by the new code.
ALTER TYPE "public"."activity_type" ADD VALUE 'pairings_drawn';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'walkover_given';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'walkover_revoked';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'turn_dropped';--> statement-breakpoint
ALTER TABLE "rounds" DROP CONSTRAINT "rounds_put_back_after_set_check";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "pairing_plan" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "seeding" integer[];--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "walkovers" jsonb;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "pairing" integer;--> statement-breakpoint
ALTER TABLE "pickban_turns" ADD COLUMN "pairing" integer;--> statement-breakpoint
ALTER TABLE "pickban_turns" ADD CONSTRAINT "pickban_turns_pairing_check" CHECK ("pickban_turns"."pairing" IS NULL OR "pickban_turns"."pairing" >= 1);--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_one_per_pairing_idx" ON "rounds" USING btree ("event_id","pairing") WHERE "rounds"."put_back_at" IS NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_pairing_check" CHECK ("rounds"."pairing" IS NULL OR "rounds"."pairing" >= 1);--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_put_back_after_set_check" CHECK ("rounds"."put_back_at" IS NULL OR "rounds"."set_at" IS NOT NULL OR "rounds"."pairing" IS NOT NULL);
