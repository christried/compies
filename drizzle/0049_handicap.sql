-- Release 0.28 (#817, spec #1048): the Handicap, `events.handicap`: each Party's own Veto allowance as a list of numbers (index 0 = team 1), null = off.
-- Switch-over (ADR 0007): the 0.27 code that serves until the switch-over inserts and updates `events` with explicit columns and never names `handicap`,
-- so a nullable column without a default keeps working for it, and a row it updates keeps its numbers. Every existing row is null: no Handicap. No data migration.
ALTER TABLE "events" ADD COLUMN "handicap" jsonb;
