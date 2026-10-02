ALTER TYPE "public"."bank_transaction_status" ADD VALUE IF NOT EXISTS 'cancelled';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_idempotency" (
	"scope" text PRIMARY KEY NOT NULL,
	"fingerprint" varchar(64) NOT NULL,
	"status_code" integer NOT NULL,
	"response" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_bank_transaction_id_bank_transactions_id_fk";
--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_payment_schedule_id_payment_schedules_id_fk";
--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ALTER COLUMN "amount" SET DATA TYPE numeric(12, 2);--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "credit_balance" SET DATA TYPE numeric(12, 2);--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "credit_balance" SET DEFAULT '0.00';--> statement-breakpoint
ALTER TABLE "equipment" ALTER COLUMN "credit_balance" SET DATA TYPE numeric(12, 2);--> statement-breakpoint
ALTER TABLE "equipment" ALTER COLUMN "credit_balance" SET DEFAULT '0.00';--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "note" text;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(255);--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bank_transaction_id_bank_transactions_id_fk" FOREIGN KEY ("bank_transaction_id") REFERENCES "public"."bank_transactions"("id") ON DELETE restrict ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_schedule_id_payment_schedules_id_fk" FOREIGN KEY ("payment_schedule_id") REFERENCES "public"."payment_schedules"("id") ON DELETE restrict ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_rentals_one_active_per_equipment" ON "rentals" USING btree ("equipment_id") WHERE "rentals"."equipment_id" IS NOT NULL AND "rentals"."status" = 'active';--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "rentals" ADD CONSTRAINT "ck_rental_dates" CHECK ("rentals"."end_date" IS NULL OR "rentals"."end_date" > "rentals"."start_date"); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "rentals" ADD CONSTRAINT "ck_rental_return" CHECK ("rentals"."returned_at" IS NULL OR "rentals"."returned_at" > "rentals"."start_date"); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "rentals" ADD CONSTRAINT "ck_rental_values" CHECK ("rentals"."quantity" > 0 AND ("rentals"."equipment_id" IS NULL OR "rentals"."quantity" = 1) AND "rentals"."monthly_price" >= 0 AND "rentals"."billing_day_in_month" BETWEEN 1 AND 28); EXCEPTION WHEN duplicate_object THEN NULL; END $$;