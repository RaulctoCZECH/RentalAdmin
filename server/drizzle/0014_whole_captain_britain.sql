-- Preserve financial history. The following migration extends this table in place.
SELECT 1;--> statement-breakpoint
ALTER TABLE "customer_bank_accounts" DROP COLUMN IF EXISTS "cancelled_by";--> statement-breakpoint
ALTER TABLE "customer_bank_accounts" DROP COLUMN IF EXISTS "cancelled_at";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN IF EXISTS "cancelled_by";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN IF EXISTS "cancelled_at";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP COLUMN IF EXISTS "cancelled_by";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP COLUMN IF EXISTS "cancelled_at";--> statement-breakpoint
ALTER TABLE "rentals" DROP COLUMN IF EXISTS "cancelled_by";--> statement-breakpoint
ALTER TABLE "rentals" DROP COLUMN IF EXISTS "cancelled_at";