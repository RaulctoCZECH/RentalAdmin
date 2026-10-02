ALTER TABLE "customer_bank_accounts" ADD COLUMN IF NOT EXISTS "verification_source" varchar(20) DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD COLUMN IF NOT EXISTS "entry_type" varchar(30) DEFAULT 'overpayment' NOT NULL;--> statement-breakpoint
UPDATE "customer_credit_ledger" SET "entry_type" = CASE WHEN "amount" < 0 THEN 'applied' ELSE 'overpayment' END;
