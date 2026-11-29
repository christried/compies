-- Release 0.28 (#1051, spec #1048): a change of the Vetoes after the first start goes into the Activity feed. The Activity enum gets the type `vetoes_changed`; no table changes and no data migration.
-- Switch-over (ADR 0007): the 0.27 code serves until the switch-over and never writes the value, so an added enum value breaks nothing. A 0.27 browser tab that stays open across the switch-over drops an entry of a type it does not know (`readEntry`).
-- Postgres runs `ALTER TYPE … ADD VALUE` inside the migration's transaction only because nothing in this file uses the new value.
ALTER TYPE "public"."activity_type" ADD VALUE 'vetoes_changed';
