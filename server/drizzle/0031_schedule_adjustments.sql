CREATE TABLE schedule_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES payment_schedules(id) ON DELETE RESTRICT,
  kind varchar(16) NOT NULL CHECK (kind IN ('discount', 'writeoff')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0 AND amount = round(amount)),
  scheduled_before numeric(12,2) NOT NULL,
  scheduled_after numeric(12,2) NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_adjustment_amount CHECK (scheduled_after >= 0 AND scheduled_before - scheduled_after = amount)
);
--> statement-breakpoint
CREATE INDEX idx_schedule_adjustments_schedule ON schedule_adjustments(schedule_id);
--> statement-breakpoint
CREATE TRIGGER capture_financial_audit AFTER INSERT ON schedule_adjustments FOR EACH ROW EXECUTE FUNCTION capture_financial_audit();
--> statement-breakpoint
CREATE TRIGGER prevent_adjustment_mutation BEFORE UPDATE OR DELETE ON schedule_adjustments FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
