-- Release 0.39.1 „Funkstille“ (#1156): the reminder an hour before a Session is gone, and with it the index of its search. `reminded_for` is gone from
-- server/db/schema.ts but stays in the database, nullable and read by nobody: drizzle-kit's DROP COLUMN is taken out of this file on purpose.
-- Switch-over (ADR 0007): the 0.36.1 to 0.39 code that serves while this runs names `reminded_for` in every read of a Session. A follow-up migration drops the
-- column once this Release is on production (as #286 and #301 did). The old code's search only gets slower without the index. No data migration.
DROP INDEX "sessions_reminder_due_idx";
