-- Earlier migrations already added terminated, import fingerprint and ledger fields.
ALTER TYPE "public"."schedule_status" ADD VALUE IF NOT EXISTS 'cancelled';--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "note" text;
