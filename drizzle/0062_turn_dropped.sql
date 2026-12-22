-- Release 0.40 (#694): a turn of Pick & Ban that a Walkover or a Correction ended says so with an outcome of its own, `dropped`, so the stage can give the real reason; until now
-- it was stored as `cancelled`, as if the Host had pressed „Zug abbrechen“. The check gets the value, every row passes the new one, and nothing is rewritten: only the latest turn is
-- ever shown, and one dropped before keeps the old text until the next turn.
-- Switch-over (ADR 0007): the code that serves until the switch-over writes only the three old values and shows no reason for a `dropped` turn.
ALTER TABLE "pickban_turns" DROP CONSTRAINT "pickban_turns_outcome_check";--> statement-breakpoint
ALTER TABLE "pickban_turns" ADD CONSTRAINT "pickban_turns_outcome_check" CHECK ("pickban_turns"."outcome" IS NULL OR "pickban_turns"."outcome" IN ('revealed', 'cancelled', 'discarded', 'dropped'));
