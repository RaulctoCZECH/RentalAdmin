ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "import_fingerprint" varchar(64);--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_import_fingerprint_unique" UNIQUE("import_fingerprint"); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
