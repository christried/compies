-- Release 0.34 „Push“ (#672, spec #1085): `push_registrations`, a device's registration for Push messages: the User, the push service's address (`endpoint`,
-- unique: registering the same address again replaces its row) and the device's two keys. Nothing else about the device is stored. The index on `user_id` serves
-- the deletion of a User and the sender, which reads the registrations of an Event's Members. A new table; no data migration.
-- Switch-over (ADR 0007): the code that serves until the switch-over never names the table, and its writes of `users` are untouched.
CREATE TABLE "push_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_registrations_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
ALTER TABLE "push_registrations" ADD CONSTRAINT "push_registrations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_registrations_user_id_idx" ON "push_registrations" USING btree ("user_id");