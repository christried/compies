-- Release 0.42.0 „Nicht stören“ (#1176): no Push message is sent any more, so the devices' registrations for them go. `push_registrations` is gone from
-- server/db/schema.ts but stays in the database, empty and used by nobody: drizzle-kit's DROP TABLE is taken out of this file on purpose.
-- Switch-over (ADR 0007): the 0.34 to 0.41 code that serves while this runs still reads the table in a Host's write and deletes from it with an account, so a
-- drop would fail those writes. Without rows it sends nothing. A device it registers before the new code serves leaves a row nobody reads; a follow-up
-- migration drops the table with it once this Release is on production.
DELETE FROM "push_registrations";
