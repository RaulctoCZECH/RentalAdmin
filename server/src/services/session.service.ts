import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';

export type SessionKind = 'session' | '2fa_pending' | 'password_change_required';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const fallbackKey = randomBytes(32);
const encryptionKey = () => process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_SECRET
  ? createHash('sha256').update('rental-totp-v1\0').update(process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_SECRET!).digest()
  : fallbackKey;

export function sealSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['enc1', iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
}

export function openSecret(value: string): string {
  if (!value.startsWith('enc1:')) return value; // Old enabled accounts keep working; upgrade on successful authentication.
  const [, iv, tag, encrypted] = value.split(':');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'hex')), decipher.final()]).toString('utf8');
}

export async function createSession(
  app: FastifyInstance,
  userId: string,
  kind: SessionKind = 'session',
  executor: Pick<typeof db, 'execute'> = db,
) {
  const sid = randomBytes(32).toString('hex');
  const seconds = kind === 'session' ? 60 * 60 * 12 : kind === 'password_change_required' ? 900 : 300;
  await executor.execute(sql`INSERT INTO auth_sessions(id, user_id, kind, expires_at) VALUES
    (${hash(sid)}, ${userId}, ${kind}, now() + ${seconds} * interval '1 second')`);
  return app.jwt.sign({ userId, type: kind, sid }, { expiresIn: seconds });
}

export async function validSession(
  sid: string | undefined,
  userId: string,
  kind: SessionKind,
  executor: Pick<typeof db, 'execute'> = db,
) {
  if (!sid) return false;
  const passwordGate = kind === 'session' ? sql`AND u.must_change_password = false` : sql``;
  const rows = await executor.execute(sql`SELECT 1 FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ${hash(sid)} AND s.user_id::text = ${userId} AND s.kind = ${kind}
    AND s.revoked_at IS NULL AND s.expires_at > now() AND u.disabled_at IS NULL ${passwordGate}
    AND (u.role = 'admin' OR u.access_role_id = 'user' OR EXISTS (SELECT 1 FROM access_roles r WHERE r.id::text = u.access_role_id AND r.retired_at IS NULL))`);
  return rows.length === 1;
}

export async function revokeSession(sid?: string) {
  if (sid) await db.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE id = ${hash(sid)} AND revoked_at IS NULL`);
}

export async function consumeChallenge(
  sid: string,
  executor: Pick<typeof db, 'execute'> = db,
  kind: '2fa_pending' | 'password_change_required' = '2fa_pending',
) {
  const rows = await executor.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE id = ${hash(sid)}
    AND kind = ${kind} AND revoked_at IS NULL AND expires_at > now() RETURNING id`);
  return rows.length === 1;
}

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie('sessionId', token, { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production' || reply.request.protocol === 'https', sameSite: 'strict', maxAge: 60 * 60 * 12 });
}

export async function allowAuthAttempt(
  key: string,
  limit: number,
  seconds = 600,
  executor: Pick<typeof db, 'execute'> = db,
): Promise<boolean> {
  const [row] = await executor.execute(sql`INSERT INTO auth_rate_limits(key) VALUES (${hash(key)})
    ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN auth_rate_limits.window_start < now() - ${seconds} * interval '1 second'
      THEN 1 ELSE auth_rate_limits.attempts + 1 END,
      window_start = CASE WHEN auth_rate_limits.window_start < now() - ${seconds} * interval '1 second' THEN now() ELSE auth_rate_limits.window_start END
    RETURNING attempts`);
  return Number(row.attempts) <= limit;
}

export const recoveryHash = hash;
