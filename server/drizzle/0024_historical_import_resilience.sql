ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "imported_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "is_imported" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "imported_at" timestamp with time zone;
