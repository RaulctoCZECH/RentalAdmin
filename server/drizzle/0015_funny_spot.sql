CREATE TABLE "customer_credit_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"payment_id" text,
	"schedule_id" uuid,
	"amount" numeric(10, 2) NOT NULL,
	"entry_type" varchar(30) DEFAULT 'overpayment' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_payment_id_bank_transactions_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."bank_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_credit_ledger" ADD CONSTRAINT "customer_credit_ledger_schedule_id_payment_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."payment_schedules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP COLUMN "note";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP COLUMN "cancelled_by";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP COLUMN "cancelled_at";