ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "note" text;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;
