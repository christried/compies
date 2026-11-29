-- Release 0.27 (#1025, spec #1042): a game's Store link, `games.store_url` (null = none), an https address as the URL parser writes it, at most 500 characters.
-- Switch-over (ADR 0007): the 0.26 code that serves until the switch-over inserts and updates `games` with explicit columns and never names `store_url`,
-- so a nullable column without a default keeps working for it, and a row it updates keeps its link. The CHECK holds for every existing row (all null). No data migration.
ALTER TABLE "games" ADD COLUMN "store_url" text;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_store_url_check" CHECK ("games"."store_url" IS NULL OR (left("games"."store_url", 8) = 'https://' AND char_length("games"."store_url") <= 500));