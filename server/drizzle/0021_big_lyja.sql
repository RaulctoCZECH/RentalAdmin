CREATE TABLE IF NOT EXISTS "audit_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"table_name" text NOT NULL,
	"operation" varchar(10) NOT NULL,
	"actor" text NOT NULL,
	"old_row" jsonb,
	"new_row" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE OR REPLACE FUNCTION capture_financial_audit() RETURNS trigger AS $$ BEGIN
  INSERT INTO audit_events(table_name, operation, actor, old_row, new_row)
  VALUES (TG_TABLE_NAME, TG_OP, coalesce(nullif(current_setting('app.actor', true), ''), 'system'),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE NULL END);
  RETURN NULL;
END $$ LANGUAGE plpgsql;--> statement-breakpoint
DO $$ DECLARE target text; BEGIN
  FOREACH target IN ARRAY ARRAY['bank_transactions','payment_allocations','payment_schedules','customer_credit_ledger','rentals','customers','equipment'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS capture_financial_audit ON %I', target);
    EXECUTE format('CREATE TRIGGER capture_financial_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION capture_financial_audit()', target);
  END LOOP;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$ BEGIN
  RAISE EXCEPTION 'Financial audit history is immutable' USING ERRCODE = '23514';
END $$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS prevent_audit_mutation ON audit_events;
CREATE TRIGGER prevent_audit_mutation BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
