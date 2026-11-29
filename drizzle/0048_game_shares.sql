-- Release 0.27 (#715, spec #1042): the Game share. Two new tables: `game_shares` (owner, token, instant) and `game_share_games` (the games it holds); no data migration.
-- Switch-over (ADR 0007): the 0.26 code serves until the switch-over and never reads or writes the new tables, so adding them breaks nothing.
CREATE TABLE "game_share_games" (
	"share_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	CONSTRAINT "game_share_games_share_id_game_id_pk" PRIMARY KEY("share_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "game_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_shares_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "game_share_games" ADD CONSTRAINT "game_share_games_share_id_game_shares_id_fk" FOREIGN KEY ("share_id") REFERENCES "public"."game_shares"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_share_games" ADD CONSTRAINT "game_share_games_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_shares" ADD CONSTRAINT "game_shares_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_share_games_game_id_idx" ON "game_share_games" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "game_shares_owner_id_idx" ON "game_shares" USING btree ("owner_id");