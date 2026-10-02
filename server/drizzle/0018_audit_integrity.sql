CREATE TABLE IF NOT EXISTS api_idempotency (
  scope text PRIMARY KEY,
  fingerprint varchar(64) NOT NULL,
  status_code integer NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
-- Audit links may never be removed by deleting a payment or a prescription.
ALTER TABLE payment_allocations DROP CONSTRAINT IF EXISTS payment_allocations_bank_transaction_id_bank_transactions_id_fk;
ALTER TABLE payment_allocations ADD CONSTRAINT payment_allocations_bank_transaction_id_bank_transactions_id_fk FOREIGN KEY (bank_transaction_id) REFERENCES bank_transactions(id) ON DELETE RESTRICT;
ALTER TABLE payment_allocations DROP CONSTRAINT IF EXISTS payment_allocations_payment_schedule_id_payment_schedules_id_fk;
ALTER TABLE payment_allocations ADD CONSTRAINT payment_allocations_payment_schedule_id_payment_schedules_id_fk FOREIGN KEY (payment_schedule_id) REFERENCES payment_schedules(id) ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE customers ALTER COLUMN credit_balance TYPE numeric(12,2);
ALTER TABLE equipment ALTER COLUMN credit_balance TYPE numeric(12,2);
ALTER TABLE customer_credit_ledger ALTER COLUMN amount TYPE numeric(12,2);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_rentals_one_active_per_equipment ON rentals(equipment_id) WHERE equipment_id IS NOT NULL AND status = 'active';--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE rentals ADD CONSTRAINT ck_rental_dates CHECK (end_date IS NULL OR end_date > start_date) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE rentals ADD CONSTRAINT ck_rental_return CHECK (returned_at IS NULL OR returned_at > start_date) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE rentals ADD CONSTRAINT ck_rental_values CHECK (quantity > 0 AND (equipment_id IS NULL OR quantity = 1) AND monthly_price >= 0 AND billing_day_in_month BETWEEN 1 AND 28) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE equipment ADD CONSTRAINT ck_equipment_price CHECK (monthly_price >= 0 AND (sale_price IS NULL OR sale_price >= 0)) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE customers ADD CONSTRAINT ck_customer_credit CHECK (credit_balance >= 0) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
-- NOT VALID keeps legacy violations visible without rewriting historic contracts.
-- New and updated rows must satisfy all checks. See audit report for validation.
CREATE OR REPLACE FUNCTION guard_equipment_rented_status() RETURNS trigger AS $$ BEGIN
  IF EXISTS (SELECT 1 FROM rentals WHERE equipment_id = NEW.id AND status = 'active') THEN
    IF NEW.status <> 'rented' OR NEW.is_archived THEN
      RAISE EXCEPTION 'Active rental prevents this equipment status change' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.status = 'rented' THEN
    RAISE EXCEPTION 'Equipment cannot be rented without an active rental' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_guard_equipment_rented_status ON equipment;
CREATE TRIGGER trg_guard_equipment_rented_status BEFORE INSERT OR UPDATE OF status, is_archived ON equipment FOR EACH ROW EXECUTE FUNCTION guard_equipment_rented_status();
