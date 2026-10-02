CREATE TABLE IF NOT EXISTS "customer_credit_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"payment_id" text,
	"schedule_id" uuid,
	"amount" numeric(10, 2) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "credit_balance" numeric(10, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "credit_balance" numeric(10, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_payment_id_bank_transactions_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."bank_transactions"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_schedule_id_payment_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."payment_schedules"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;