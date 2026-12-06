/** Explicit operator action. Secrets are read only from the process environment. */
import 'dotenv/config';
import postgres from 'postgres';
import { hash } from '@node-rs/argon2';
const { ADMIN_EMAIL: email, ADMIN_NAME: name, ADMIN_PASSWORD: password, ADMIN_OPERATION: operation, DATABASE_URL: url } = process.env;
if (!['create', 'rotate'].includes(operation) || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name?.trim() || !password || password.length < 12 || !url) {
  console.error('Set ADMIN_OPERATION=create|rotate, ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD (at least 12 characters) in the process environment.'); process.exit(1);
}
const query = postgres(url, { max: 1, onnotice: () => {} });
try {
  const passwordHash = await hash(password);
  await query.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(73190425)`;
    const existing = await tx`SELECT id FROM users WHERE lower(email) = ${email.toLowerCase()}`;
    if ((operation === 'create') === Boolean(existing.length)) throw new Error('Account operation does not match current state; nothing changed.');
    if (operation === 'create') await tx`INSERT INTO users(email, full_name, password_hash, role, must_change_password, initial_password_expires_at, credentials_verified_at) VALUES (${email.toLowerCase()}, ${name.trim()}, ${passwordHash}, 'admin', false, null, now())`;
    else {
      await tx`UPDATE users SET full_name = ${name.trim()}, password_hash = ${passwordHash}, must_change_password = false, initial_password_expires_at = null, disabled_at = null, credentials_verified_at = now(), updated_at = now() WHERE id = ${existing[0].id}`;
      await tx`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${existing[0].id}`;
    }
  });
  console.log('Administrator credentials saved; existing sessions revoked on rotation. Two-factor configuration retained.');
} catch (error) { console.error(error instanceof Error && /Account operation/.test(error.message) ? error.message : 'Administrator update failed.'); process.exitCode = 1; }
finally { await query.end(); }
