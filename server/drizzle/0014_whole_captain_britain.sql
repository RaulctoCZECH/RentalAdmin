DROP TABLE "customer_credit_ledger" CASCADE;--> statement-breakpoint
ALTER TABLE "customer_bank_accounts" DROP COLUMN "cancelled_by";--> statement-breakpoint
ALTER TABLE "customer_bank_accounts" DROP COLUMN "cancelled_at";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "cancelled_by";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "cancelled_at";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP COLUMN "cancelled_by";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP COLUMN "cancelled_at";--> statement-breakpoint
ALTER TABLE "rentals" DROP COLUMN "cancelled_by";--> statement-breakpoint
ALTER TABLE "rentals" DROP COLUMN "cancelled_at";