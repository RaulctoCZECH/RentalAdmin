ALTER TABLE "bank_transactions" ADD COLUMN "import_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_import_fingerprint_unique" UNIQUE("import_fingerprint");
