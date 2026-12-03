ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN initial_password_expires_at timestamptz;
--> statement-breakpoint
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'auth_sessions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE auth_sessions DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;
ALTER TABLE auth_sessions ALTER COLUMN kind TYPE text;
ALTER TABLE auth_sessions
  ADD CONSTRAINT auth_sessions_kind_check
  CHECK (kind IN ('session', '2fa_pending', '2fa_setup', 'password_change_required'));
--> statement-breakpoint
DROP TABLE IF EXISTS access_invitations;
--> statement-breakpoint
CREATE TABLE built_in_role_overrides (
  role_id text PRIMARY KEY CHECK (role_id = 'user'),
  permissions text[] NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE audit_events ALTER COLUMN operation TYPE text;
ALTER TABLE audit_events ADD COLUMN actor_name text;
ALTER TABLE audit_events ADD COLUMN actor_role_name text;
ALTER TABLE audit_events ADD COLUMN tx_id uuid;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION capture_financial_audit() RETURNS trigger AS $$
DECLARE raw_tx_id text := nullif(current_setting('app.tx_id', true), '');
BEGIN
  INSERT INTO audit_events(table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id, old_row, new_row)
  VALUES (
    TG_TABLE_NAME,
    TG_OP,
    coalesce(nullif(current_setting('app.actor', true), ''), 'system'),
    nullif(current_setting('app.access_role', true), ''),
    nullif(current_setting('app.actor_name', true), ''),
    nullif(current_setting('app.actor_role_name', true), ''),
    CASE WHEN raw_tx_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN raw_tx_id::uuid ELSE NULL END,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE NULL END
  );
  RETURN NULL;
END $$ LANGUAGE plpgsql;
