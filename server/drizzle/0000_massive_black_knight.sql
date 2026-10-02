DO $$ BEGIN CREATE TYPE "public"."bank_transaction_status" AS ENUM('paired', 'partially_allocated', 'requires_confirmation', 'unassigned'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."customer_status" AS ENUM('active', 'paused', 'inactive'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."device_status" AS ENUM('in_rental', 'in_stock', 'Aktivní', 'Skladem', 'V pronájmu', 'Pozastavené', 'Ukončené'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."payment_type" AS ENUM('bank', 'cash'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."schedule_status" AS ENUM('paid', 'partially_paid', 'unpaid', 'overdue', 'prepaid'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."user_role" AS ENUM('admin', 'cashier'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"company_name" text,
	"ico" varchar(20),
	"dic" varchar(20),
	"address" text,
	"contact_email" text,
	"contact_phone" text,
	"bank_account" text,
	"bank_code" varchar(10),
	"receipt_prefix" varchar(30),
	"next_receipt_number" integer DEFAULT 1,
	"default_due_days" integer DEFAULT 15,
	"overdue_grace_days" integer DEFAULT 14,
	"auto_pair_by_name" boolean DEFAULT true,
	"allow_partial_payments" boolean DEFAULT true,
	"default_period" varchar(7),
	"currency_format" varchar(5) DEFAULT 'Kč',
	"table_density" varchar(20) DEFAULT 'standard',
	"auto_pair_tolerance_days" integer DEFAULT 7,
	"overdue_threshold_days" integer DEFAULT 14,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_users" (
	"id" text PRIMARY KEY NOT NULL,
	"login" varchar(100) NOT NULL,
	"full_name" text NOT NULL,
	"role" "user_role" DEFAULT 'cashier' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"email" text,
	"password_hash" text,
	"require_password_change" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_users_login_unique" UNIQUE("login")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "bank_transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"counter_account" text,
	"counter_account_name" text,
	"vs" varchar(20),
	"message" text,
	"status" "bank_transaction_status" DEFAULT 'unassigned' NOT NULL,
	"payment_type" "payment_type" DEFAULT 'bank',
	"receipt_number" varchar(50),
	"cashier_name" text,
	"is_suspicious_duplicate" boolean DEFAULT false,
	"raw_csv_row" text,
	"pairing_reason" text,
	"pairing_priority" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" text NOT NULL,
	"account" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"name" text NOT NULL,
	"size" text,
	"upload_date" date,
	"device_code" text,
	"device_id" text,
	"device_name" text,
	"file_url" text,
	"type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customers" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"ico" varchar(20) NOT NULL,
	"dic" varchar(20),
	"phone" text,
	"email" text,
	"address" text,
	"note" text,
	"created_date" date,
	"variable_symbol" varchar(20) NOT NULL,
	"status" "customer_status" DEFAULT 'active',
	"contact_person" text,
	"street" text,
	"city" text,
	"zip" varchar(10),
	"bank_account" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_ico_unique" UNIQUE("ico")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "devices" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"code" varchar(50) NOT NULL,
	"serial_number" varchar(100),
	"status" "device_status" DEFAULT 'in_stock' NOT NULL,
	"customer_id" text,
	"customer_name" text,
	"variable_symbol" varchar(20),
	"monthly_price" numeric(12, 2),
	"monthly_rent" numeric(12, 2),
	"payment_day" integer,
	"rent_start_date" date,
	"rent_end_date" date,
	"start_date" date,
	"end_date" date,
	"installation_address" text,
	"location" text,
	"vs" varchar(20),
	"protocol_file" jsonb,
	"handover_protocol" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"bank_transaction_id" text NOT NULL,
	"payment_schedule_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"device_id" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"allocated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_type" "payment_type" DEFAULT 'bank',
	"receipt_number" varchar(50),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment_schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"period" varchar(7) NOT NULL,
	"device_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"vs" varchar(20) NOT NULL,
	"due_date" date NOT NULL,
	"scheduled_amount" numeric(12, 2) NOT NULL,
	"paid_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"remaining_amount" numeric(12, 2) NOT NULL,
	"status" "schedule_status" DEFAULT 'unpaid' NOT NULL,
	"is_prepaid" boolean DEFAULT false,
	"last_payment_date" date,
	"invoice_number" varchar(50),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "customer_bank_accounts" ADD CONSTRAINT "customer_bank_accounts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "customer_documents" ADD CONSTRAINT "customer_documents_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "devices" ADD CONSTRAINT "devices_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bank_transaction_id_bank_transactions_id_fk" FOREIGN KEY ("bank_transaction_id") REFERENCES "public"."bank_transactions"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_schedule_id_payment_schedules_id_fk" FOREIGN KEY ("payment_schedule_id") REFERENCES "public"."payment_schedules"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_schedules" ADD CONSTRAINT "payment_schedules_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "payment_schedules" ADD CONSTRAINT "payment_schedules_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;