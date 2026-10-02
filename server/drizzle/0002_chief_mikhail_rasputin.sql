-- Migration 0001 already applies these device lifecycle and document changes.
-- Keep this migration slot for existing Drizzle histories without replaying them.
SELECT 1;
