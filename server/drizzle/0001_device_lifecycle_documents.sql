-- =============================================================================
-- Migration: 0001_device_lifecycle_documents
-- Popis: Životní cyklus zařízení, centrální evidence dokumentů,
--        period_month/year + unique constraint v payment_schedules
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Nové enums
-- ---------------------------------------------------------------------------

-- Nahrazení device_status: přidáme nové hodnoty, překonvertujeme data, pak
-- přestavíme enum pomocí transakce s renamingem.
-- PostgreSQL nedovoluje DROP VALUE, proto: CREATE nový enum, konverze sloupce, DROP starý.

-- Nový enum device_status (čisté hodnoty)
DO $$ BEGIN CREATE TYPE "public"."device_status_new" AS ENUM('available', 'rented', 'archived', 'sold'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."archive_reason" AS ENUM('scrapped_damage', 'sold_to_customer', 'lost', 'other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."document_type" AS ENUM('contract', 'handover_protocol', 'return_protocol', 'purchase_agreement', 'other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 2. Konverze sloupce devices.status na nový enum (s backfillem starých hodnot)
-- ---------------------------------------------------------------------------

-- Nejprve přidáme pomocný textový sloupec pro konverzi
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "status_new" "device_status_new";--> statement-breakpoint

-- Backfill: mapování starých → nových hodnot
UPDATE "devices" SET "status_new" =
  CASE "status"::text
    WHEN 'in_rental'    THEN 'rented'::device_status_new
    WHEN 'Aktivní'      THEN 'rented'::device_status_new
    WHEN 'V pronájmu'   THEN 'rented'::device_status_new
    WHEN 'in_stock'     THEN 'available'::device_status_new
    WHEN 'Skladem'      THEN 'available'::device_status_new
    WHEN 'Pozastavené'  THEN 'available'::device_status_new
    WHEN 'Ukončené'     THEN 'archived'::device_status_new
    ELSE                     'available'::device_status_new
  END;--> statement-breakpoint

-- Nastavíme NOT NULL default a přepneme sloupce
ALTER TABLE "devices" ALTER COLUMN "status_new" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "status_new" SET DEFAULT 'available'::device_status_new;--> statement-breakpoint

-- Zahodíme starý sloupec a přejmenujeme nový
ALTER TABLE "devices" DROP COLUMN IF EXISTS "status";--> statement-breakpoint
ALTER TABLE "devices" RENAME COLUMN "status_new" TO "status";--> statement-breakpoint

-- Zahodíme starý enum a přejmenujeme nový
DROP TYPE "public"."device_status";--> statement-breakpoint
ALTER TYPE "public"."device_status_new" RENAME TO "device_status";--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 3. Nová pole v tabulce devices
-- ---------------------------------------------------------------------------

ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "internal_code" varchar(100);--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "archive_reason" "archive_reason";--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "sold_price" numeric(12, 2);--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 4. Nová tabulka documents (centrální evidence)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "customer_id" text NOT NULL,
  "device_id" text,
  "file_name" text NOT NULL,
  "file_url" text NOT NULL,
  "document_type" "document_type" NOT NULL DEFAULT 'other',
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN ALTER TABLE "documents"
  ADD CONSTRAINT "documents_customer_id_customers_id_fk"
  FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint

DO $$ BEGIN ALTER TABLE "documents"
  ADD CONSTRAINT "documents_device_id_devices_id_fk"
  FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 5. Rozšíření payment_schedules o period_month, period_year + unique constraint
-- ---------------------------------------------------------------------------

ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "period_month" integer;--> statement-breakpoint
ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "period_year" integer;--> statement-breakpoint

-- Backfill period_month a period_year z existujícího pole period ('YYYY-MM')
UPDATE "payment_schedules"
SET
  "period_month" = CAST(SPLIT_PART("period", '-', 2) AS integer),
  "period_year"  = CAST(SPLIT_PART("period", '-', 1) AS integer)
WHERE "period_month" IS NULL OR "period_year" IS NULL;--> statement-breakpoint

-- Nastavit NOT NULL po backfillu
ALTER TABLE "payment_schedules" ALTER COLUMN "period_month" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_schedules" ALTER COLUMN "period_year" SET NOT NULL;--> statement-breakpoint

-- Unikátní constraint: zabrání duplicitním předpisům
DO $$ BEGIN ALTER TABLE "payment_schedules"
  ADD CONSTRAINT "uq_payment_schedule_device_period"
  UNIQUE ("device_id", "period_month", "period_year"); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
