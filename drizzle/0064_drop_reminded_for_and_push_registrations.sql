-- Follow-up of Release 0.39.1 (#1157, after #1156) and of Release 0.42.0 (#1178, after #1176): drops `sessions.reminded_for` and the table `push_registrations`,
-- with any row a device registered after 0063 emptied it. Both left server/db/schema.ts with those Releases. Every Session and every User keeps its row.
-- Switch-over (ADR 0007): the 0.42.0 code that serves while this runs never names either, so the drops need no compatibility step.
ALTER TABLE "sessions" DROP COLUMN "reminded_for";--> statement-breakpoint
DROP TABLE "push_registrations";
