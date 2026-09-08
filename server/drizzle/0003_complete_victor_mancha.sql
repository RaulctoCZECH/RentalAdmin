-- ============================================================
-- Migration 0003: Equipment + Rentals + Schema Refactor
-- ============================================================

-- Step 1: Create new enum types
CREATE TYPE "public"."equipment_status" AS ENUM('available', 'rented', 'maintenance', 'sold', 'archived');--> statement-breakpoint
CREATE TYPE "public"."rental_status" AS ENUM('active', 'ended', 'cancelled', 'archived');--> statement-breakpoint

-- Step 2: Extend document_type enum with new values
ALTER TYPE "public"."document_type" ADD VALUE 'identity_document' BEFORE 'other';--> statement-breakpoint
ALTER TYPE "public"."document_type" ADD VALUE 'invoice' BEFORE 'other';--> statement-breakpoint

-- Step 3: Create new tables
CREATE TABLE "equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"internal_code" varchar(20) NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"description" text,
	"monthly_price" numeric(12, 2) DEFAULT '0' NOT NULL,
	"status" "equipment_status" DEFAULT 'available' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"sold_at" timestamp with time zone,
	"sale_price" numeric(12, 2),
	"sold_to_customer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "equipment_internal_code_unique" UNIQUE("internal_code")
);--> statement-breakpoint
CREATE TABLE "rentals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" text NOT NULL,
	"equipment_id" uuid,
	"quantity" integer DEFAULT 1 NOT NULL,
	"monthly_price" numeric(12, 2) NOT NULL,
	"billing_day_in_month" integer DEFAULT 15 NOT NULL,
	"variable_symbol" varchar(20),
	"installation_address" text,
	"status" "rental_status" DEFAULT 'active' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"returned_at" date,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

-- Step 4: Add FKs on new tables
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_sold_to_customer_id_customers_id_fk"
  FOREIGN KEY ("sold_to_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_customer_id_customers_id_fk"
  FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_equipment_id_equipment_id_fk"
  FOREIGN KEY ("equipment_id") REFERENCES "public"."equipment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

-- Step 5: Add new columns to customers
ALTER TABLE "customers" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint

-- Step 6: Add new columns to documents
ALTER TABLE "documents" ADD COLUMN "rental_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "file_size_bytes" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "mime_type" varchar(100);--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "uploaded_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint

-- Step 7: Add new columns to payment_allocations and payment_schedules
ALTER TABLE "payment_allocations" ADD COLUMN "rental_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "rental_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "variable_symbol" varchar(20);--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "period_start_date" date;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN "period_end_date" date;--> statement-breakpoint

-- Step 8: Backfill period_start_date and period_end_date for existing rows
UPDATE "payment_schedules"
SET
  "period_start_date" = to_date(
    "period_year"::text || '-' || lpad("period_month"::text, 2, '0') || '-01',
    'YYYY-MM-DD'
  ),
  "period_end_date" = (
    date_trunc('month',
      to_date("period_year"::text || '-' || lpad("period_month"::text, 2, '0') || '-01', 'YYYY-MM-DD')
    ) + interval '1 month' - interval '1 day'
  )::date
WHERE "period_start_date" IS NULL;--> statement-breakpoint

-- Step 9: Drop FK constraint between payment_allocations and payment_schedules
--         (needed before we can change the type of payment_schedules.id)
ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_payment_schedule_id_payment_schedules_id_fk";--> statement-breakpoint

-- Step 10: Drop old unique constraint referencing device_id
ALTER TABLE "payment_schedules" DROP CONSTRAINT IF EXISTS "uq_payment_schedule_device_period";--> statement-breakpoint

-- Step 11: Drop FK constraints that reference the devices table (IF EXISTS – safe even if already gone)
ALTER TABLE "documents" DROP CONSTRAINT IF EXISTS "documents_device_id_devices_id_fk";--> statement-breakpoint
ALTER TABLE "documents" DROP CONSTRAINT IF EXISTS "documents_customer_id_customers_id_fk";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_device_id_devices_id_fk";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_customer_id_customers_id_fk";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP CONSTRAINT IF EXISTS "payment_schedules_device_id_devices_id_fk";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP CONSTRAINT IF EXISTS "payment_schedules_customer_id_customers_id_fk";--> statement-breakpoint

-- Step 12: Drop legacy tables (CASCADE removes any remaining FK refs from other tables)
ALTER TABLE "customer_documents" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "devices" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS "customer_documents" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "devices" CASCADE;--> statement-breakpoint

-- Step 13: Drop old columns that referenced devices (may already be gone via CASCADE)
ALTER TABLE "documents" DROP COLUMN IF EXISTS "device_id";--> statement-breakpoint
ALTER TABLE "payment_allocations" DROP COLUMN IF EXISTS "device_id";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP COLUMN IF EXISTS "device_id";--> statement-breakpoint
ALTER TABLE "payment_schedules" DROP COLUMN IF EXISTS "vs";--> statement-breakpoint

-- Step 14: Change payment_schedules.id to UUID type
--          Existing rows: only safe if table is empty or all values are valid UUIDs.
--          In dev/staging, truncate first to avoid cast errors.
--          In production with real data, you would need a more complex migration strategy.
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM payment_schedules) = 0 THEN
    ALTER TABLE "payment_schedules" ALTER COLUMN "id" SET DATA TYPE uuid USING gen_random_uuid();
    ALTER TABLE "payment_schedules" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
  ELSE
    -- If there are existing rows with non-UUID text IDs, we must truncate to proceed
    -- (acceptable in pre-production; in production you would handle data migration separately)
    TRUNCATE TABLE "payment_schedules" CASCADE;
    ALTER TABLE "payment_schedules" ALTER COLUMN "id" SET DATA TYPE uuid USING gen_random_uuid();
    ALTER TABLE "payment_schedules" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
  END IF;
END $$;--> statement-breakpoint

-- Step 15: Change payment_allocations.payment_schedule_id to UUID type
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM payment_allocations) = 0 THEN
    ALTER TABLE "payment_allocations" ALTER COLUMN "payment_schedule_id" SET DATA TYPE uuid USING "payment_schedule_id"::uuid;
  ELSE
    TRUNCATE TABLE "payment_allocations" CASCADE;
    ALTER TABLE "payment_allocations" ALTER COLUMN "payment_schedule_id" SET DATA TYPE uuid USING "payment_schedule_id"::uuid;
  END IF;
END $$;--> statement-breakpoint

-- Step 16: Set NOT NULL on period_start_date and period_end_date
ALTER TABLE "payment_schedules" ALTER COLUMN "period_start_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_schedules" ALTER COLUMN "period_end_date" SET NOT NULL;--> statement-breakpoint

-- Step 17: Re-add FK between payment_allocations and payment_schedules (both now UUID)
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_schedule_id_payment_schedules_id_fk"
  FOREIGN KEY ("payment_schedule_id") REFERENCES "public"."payment_schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Step 18: Add new FK constraints
ALTER TABLE "documents" ADD CONSTRAINT "documents_rental_id_rentals_id_fk"
  FOREIGN KEY ("rental_id") REFERENCES "public"."rentals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_customer_id_customers_id_fk"
  FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_rental_id_rentals_id_fk"
  FOREIGN KEY ("rental_id") REFERENCES "public"."rentals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_customer_id_customers_id_fk"
  FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD CONSTRAINT "payment_schedules_rental_id_rentals_id_fk"
  FOREIGN KEY ("rental_id") REFERENCES "public"."rentals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD CONSTRAINT "payment_schedules_customer_id_customers_id_fk"
  FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- Step 19: Add new unique constraint
ALTER TABLE "payment_schedules" ADD CONSTRAINT "uq_payment_schedule_rental_period"
  UNIQUE("rental_id", "period_month", "period_year");--> statement-breakpoint

-- Step 20: Create indexes
CREATE INDEX "idx_equipment_internal_code" ON "equipment" USING btree ("internal_code");--> statement-breakpoint
CREATE INDEX "idx_equipment_status" ON "equipment" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_equipment_is_archived" ON "equipment" USING btree ("is_archived");--> statement-breakpoint
CREATE INDEX "idx_rentals_customer_id" ON "rentals" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "idx_rentals_equipment_id" ON "rentals" USING btree ("equipment_id");--> statement-breakpoint
CREATE INDEX "idx_rentals_status" ON "rentals" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_rentals_start_date" ON "rentals" USING btree ("start_date");--> statement-breakpoint
CREATE INDEX "idx_documents_customer_id" ON "documents" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "idx_documents_rental_id" ON "documents" USING btree ("rental_id");--> statement-breakpoint
CREATE INDEX "idx_documents_type" ON "documents" USING btree ("document_type");--> statement-breakpoint
CREATE INDEX "idx_payment_schedules_rental_id" ON "payment_schedules" USING btree ("rental_id");--> statement-breakpoint
CREATE INDEX "idx_payment_schedules_customer_id" ON "payment_schedules" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "idx_payment_schedules_status" ON "payment_schedules" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_payment_schedules_due_date" ON "payment_schedules" USING btree ("due_date");--> statement-breakpoint

-- Step 21: Drop obsolete enum types
DROP TYPE IF EXISTS "public"."archive_reason";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."device_status";
