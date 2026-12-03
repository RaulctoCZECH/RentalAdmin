CREATE TABLE access_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  permissions text[] NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  retired_at timestamptz
);
CREATE UNIQUE INDEX access_roles_active_name ON access_roles (lower(name)) WHERE retired_at IS NULL;

ALTER TABLE users ADD COLUMN access_role_id text;
ALTER TABLE users ADD COLUMN disabled_at timestamptz;
ALTER TABLE users ADD CONSTRAINT users_access_role CHECK (
  access_role_id IS NULL OR (role = 'cashier' AND
    (access_role_id = 'user' OR access_role_id ~ '^[a-f0-9-]{36}$'))
);
CREATE TABLE access_invitations (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  token_hash text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL
);

ALTER TABLE audit_events ADD COLUMN actor_role text;
CREATE OR REPLACE FUNCTION capture_financial_audit() RETURNS trigger AS $$ BEGIN
  INSERT INTO audit_events(table_name, operation, actor, actor_role, old_row, new_row)
  VALUES (TG_TABLE_NAME, TG_OP, coalesce(nullif(current_setting('app.actor', true), ''), 'system'),
    nullif(current_setting('app.access_role', true), ''),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE NULL END);
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER capture_financial_audit AFTER INSERT OR UPDATE ON app_settings
  FOR EACH ROW EXECUTE FUNCTION capture_financial_audit();
