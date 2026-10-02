ALTER TABLE "customer_bank_accounts" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "customer_bank_accounts" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rentals" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "rentals" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;