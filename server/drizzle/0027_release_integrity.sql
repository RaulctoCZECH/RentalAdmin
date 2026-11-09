-- Additive only: historical payment amounts and customer balances are untouched.
ALTER TABLE payment_allocations ADD COLUMN original_amount numeric(12,2);
ALTER TABLE bank_transactions ADD COLUMN receipt_snapshot jsonb;
ALTER TABLE customer_credit_ledger ADD COLUMN receipt_number varchar(50);
ALTER TABLE customer_credit_ledger ADD COLUMN receipt_snapshot jsonb;
--> statement-breakpoint
CREATE TABLE cash_document_counters (
  year integer NOT NULL,
  kind varchar(3) NOT NULL CHECK (kind IN ('PPD', 'VPD')),
  next_number integer NOT NULL DEFAULT 1,
  PRIMARY KEY (year, kind)
);
CREATE TABLE cash_document_numbers (
  number varchar(50) PRIMARY KEY,
  kind varchar(3) NOT NULL CHECK (kind IN ('PPD', 'VPD')),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE auth_sessions (
  id varchar(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(20) NOT NULL CHECK (kind IN ('session', '2fa_pending', '2fa_setup')),
  secret text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE TABLE auth_rate_limits (
  key varchar(64) PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1
);
