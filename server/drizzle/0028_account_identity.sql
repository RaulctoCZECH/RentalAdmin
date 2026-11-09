ALTER TABLE users ADD COLUMN full_name text NOT NULL DEFAULT '';
-- Only an explicit administrative credential rotation qualifies a pre-existing account for production.
ALTER TABLE users ADD COLUMN credentials_verified_at timestamptz;
