TRUNCATE TABLE "payment_schedules" CASCADE;--> statement-breakpoint
TRUNCATE TABLE "devices" CASCADE;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."archive_reason" AS ENUM('scrapped_damage', 'sold_to_customer', 'lost', 'other'); EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."document_type" AS ENUM('contract', 'handover_protocol', 'return_protocol', 'purchase_agreement', 'other'); EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" text NOT NULL,
	"device_id" text,
	"file_name" text NOT NULL,
	"file_url" text NOT NULL,
	"document_type" "document_type" DEFAULT 'other' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "internal_code" varchar(100);--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "archive_reason" "archive_reason";--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "sold_price" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "period_month" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "period_year" integer DEFAULT 2026 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD CONSTRAINT "uq_payment_schedule_device_period" UNIQUE("device_id","period_month","period_year");--> statement-breakpoint
ALTER TABLE "public"."devices" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "public"."devices" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
UPDATE "public"."devices" SET "status" = 'available' WHERE "status" = 'Skladem';--> statement-breakpoint
UPDATE "public"."devices" SET "status" = 'rented' WHERE "status" = 'Pronajato';--> statement-breakpoint
DROP TYPE "public"."device_status";--> statement-breakpoint
CREATE TYPE "public"."device_status" AS ENUM('available', 'rented', 'archived', 'sold');--> statement-breakpoint
ALTER TABLE "public"."devices" ALTER COLUMN "status" SET DATA TYPE "public"."device_status" USING "status"::"public"."device_status";--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "status" SET DEFAULT 'available';