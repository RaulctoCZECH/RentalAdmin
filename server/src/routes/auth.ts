import { getAccess, logAccess } from '../services/access.service.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { eq, sql } from 'drizzle-orm';
import { hash, verify as verifyPassword } from '@node-rs/argon2';
import { generateSecret, verify as verifyOTP, generateURI } from 'otplib';
import qrcode from 'qrcode';
import { z } from 'zod';
import {
  allowAuthAttempt,
  consumeChallenge,
  createSession,
  openSecret,
  recoveryHash,
  revokeSession,
  sealSecret,
  setSessionCookie,
  validSession,
} from '../services/session.service.js';

const credentials = z.object({ email: z.string().trim().min(1).max(255), password: z.string().min(1).max(512) });
const passwordSchema = z.string().min(12, 'Heslo musí mít alespoň 12 znaků.').max(512);
const present = async (user: typeof users.$inferSelect) => ({
  id: user.id,
  email: user.email,
  fullName: user.fullName,
  role: user.role,
  twoFactorEnabled: user.twoFactorEnabled,
  ...await getAccess(user.id),
});

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  const dummyHash = await hash(randomBytes(32).toString('hex'));
  const safeVerifyPassword = async (storedHash: string | undefined, plain: string): Promise<boolean> => {
    if (!storedHash || !storedHash.startsWith('$argon2')) {
      await verifyPassword(dummyHash, plain).catch(() => false);
      return false;
    }
    return verifyPassword(storedHash, plain).catch(() => false);
  };

  app.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST') return;
    const pathname = request.url.split('?')[0];
    if (pathname === '/api/auth/logout') return;
    const raw = request.body as { email?: unknown } | undefined;
    const email = pathname === '/api/auth/login' && typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : null;
    const account = request.user?.userId ?? (email === 'admin' ? 'admin@admin.cz' : email) ?? request.ip;
    if (!await allowAuthAttempt(`ip:${request.ip}`, 60) || !await allowAuthAttempt(`${pathname}:${account}`, 10)) {
      return reply.code(429).header('Retry-After', '600').send({ error: 'Příliš mnoho pokusů. Zkuste to za 10 minut.' });
    }
  });

  app.post('/register', async (request, reply) => {
    if (process.env.NODE_ENV === 'production' || (process.env.NODE_ENV !== 'test' && process.env.ALLOW_INITIAL_REGISTRATION !== 'true')) {
      return reply.code(403).send({ error: 'Registraci provádí správce serveru.' });
    }
    const parsed = credentials.extend({ email: z.email('Zadejte platný e-mail.'), password: passwordSchema }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    const passwordHash = await hash(parsed.data.password);
    const user = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      if ((await tx.select({ id: users.id }).from(users).limit(1)).length) return null;
      const [created] = await tx.insert(users).values({ email: parsed.data.email.toLowerCase(), passwordHash, role: 'admin', credentialsVerifiedAt: new Date() }).returning();
      return created;
    });
    if (!user) return reply.code(403).send({ error: 'Registrace je uzavřena. Správce již existuje.' });
    return reply.code(201).send({ status: 'success', user: await present(user) });
  });

  app.post('/login', async (request, reply) => {
    const parsed = credentials.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Vyplňte přihlašovací údaje.' });
    let email = parsed.data.email.toLowerCase();
    if (email === 'admin') email = 'admin@admin.cz';
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const correct = await safeVerifyPassword(user?.passwordHash, parsed.data.password);
    if (!user || !correct) return reply.code(401).send({ error: 'Nesprávné přihlašovací údaje.' });
    if (!await getAccess(user.id)) return reply.code(403).send({ error: 'Tento účet nemá aktivní přístup.' });
    await db.execute(sql`DELETE FROM auth_rate_limits WHERE window_start < now() - interval '1 day'`);
    await db.execute(sql`DELETE FROM auth_sessions WHERE expires_at < now() - interval '7 days'`);
    const issued = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      // A password/2FA change may have completed while Argon2 was checking the password.
      if (!current || current.passwordHash !== user.passwordHash || !await getAccess(current.id, tx)) return { outcome: 'changed' as const };
      if (current.mustChangePassword) {
        if (!current.initialPasswordExpiresAt || current.initialPasswordExpiresAt.getTime() <= Date.now()) {
          return { outcome: 'expired' as const };
        }
        if (current.twoFactorEnabled) {
          return { outcome: '2fa' as const, token: await createSession(app, current.id, '2fa_pending', tx) };
        }
        await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${current.id} AND kind = 'password_change_required' AND revoked_at IS NULL`);
        return { outcome: 'password_change' as const, token: await createSession(app, current.id, 'password_change_required', tx) };
      }
      if (current.twoFactorEnabled) {
        return { outcome: '2fa' as const, token: await createSession(app, current.id, '2fa_pending', tx) };
      }
      return { outcome: 'session' as const, user: current, token: await createSession(app, current.id, 'session', tx) };
    });
    if (issued.outcome === 'changed') return reply.code(401).send({ error: 'Přihlašovací údaje se změnily. Přihlaste se znovu.' });
    if (issued.outcome === 'expired') return reply.code(401).send({ error: 'Platnost počátečního hesla vypršela. Požádejte správce o vydání nového.' });
    if (issued.outcome === '2fa') return { status: '2fa_required', tempToken: issued.token };
    if (issued.outcome === 'password_change') return { status: 'password_change_required', tempToken: issued.token };
    setSessionCookie(reply, issued.token);
    return { status: 'success', user: await present(issued.user) };
  });

  app.post('/accept-invitation', async (_request, reply) => {
    return reply.code(410).send({ error: 'Pozvánky již nejsou podporovány. Požádejte správce o přímé založení účtu s počátečním heslem.' });
  });

  app.post('/2fa/verify', async (request, reply) => {
    const parsed = z.object({ tempToken: z.string().max(2000), code: z.string().trim().min(6).max(40) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zadejte ověřovací nebo obnovovací kód.' });
    let payload: { userId: string; type: string; sid?: string };
    try { payload = app.jwt.verify(parsed.data.tempToken); }
    catch { return reply.code(401).send({ error: 'Ověření vypršelo. Přihlaste se znovu.' }); }
    if (payload.type !== '2fa_pending' || !await validSession(payload.sid, payload.userId, '2fa_pending')) return reply.code(401).send({ error: 'Ověření vypršelo nebo již bylo použito.' });
    if (!await allowAuthAttempt(`2fa-verify-account:${payload.userId}`, 10)) {
      return reply.code(429).header('Retry-After', '600').send({ error: 'Příliš mnoho pokusů. Zkuste to za 10 minut.' });
    }
    const [user] = await db.select().from(users).where(eq(users.id, payload.userId));
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) return reply.code(401).send({ error: 'Dvoufázové ověření není nastavené.' });
    const code = parsed.data.code;
    const recovery = user.twoFactorBackupCodes?.includes(recoveryHash(code));
    const valid = recovery || (/^\d{6}$/.test(code) && (await verifyOTP({ token: code, secret: openSecret(user.twoFactorSecret) })).valid);
    if (!valid) return reply.code(401).send({ error: 'Nesprávný ověřovací kód.' });
    const outcome = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!current || !current.twoFactorEnabled || !current.twoFactorSecret || current.twoFactorSecret !== user.twoFactorSecret || !await getAccess(current.id, tx)) {
        return { status: 'invalid' as const };
      }
      if (current.mustChangePassword && (!current.initialPasswordExpiresAt || current.initialPasswordExpiresAt.getTime() <= Date.now())) {
        return { status: 'expired' as const };
      }
      if (!await consumeChallenge(payload.sid!, tx, '2fa_pending')) return { status: 'invalid' as const };
      if (!recovery && !await allowAuthAttempt(`otp-used:${user.id}:${code}`, 1, 90, tx)) return { status: 'invalid' as const };
      if (!current.twoFactorSecret.startsWith('enc1:')) {
        await tx.update(users).set({ twoFactorSecret: sealSecret(current.twoFactorSecret) }).where(eq(users.id, current.id));
      }
      if (recovery) {
        const changed = await tx.update(users).set({ twoFactorBackupCodes: sql`array_remove(${users.twoFactorBackupCodes}, ${recoveryHash(code)})` })
          .where(sql`${users.id} = ${user.id} AND ${recoveryHash(code)} = ANY(${users.twoFactorBackupCodes})`).returning({ id: users.id });
        if (!changed.length) return { status: 'invalid' as const };
      }
      if (current.mustChangePassword) {
        await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${current.id} AND kind = 'password_change_required' AND revoked_at IS NULL`);
        return { status: 'password_change' as const, token: await createSession(app, current.id, 'password_change_required', tx) };
      }
      return { status: 'session' as const, user: current, token: await createSession(app, current.id, 'session', tx) };
    });
    if (outcome.status === 'invalid') return reply.code(401).send({ error: 'Tento kód nebo ověření již bylo použito.' });
    if (outcome.status === 'expired') return reply.code(401).send({ error: 'Platnost počátečního hesla vypršela. Požádejte správce o vydání nového.' });
    if (outcome.status === 'password_change') return { status: 'password_change_required', tempToken: outcome.token };
    setSessionCookie(reply, outcome.token);
    return { status: 'success', user: await present(outcome.user) };
  });

  app.post('/complete-initial-password', async (request, reply) => {
    const parsed = z.object({ tempToken: z.string().max(2000), newPassword: passwordSchema }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Zadejte nové heslo o nejméně 12 znacích.' });
    let payload: { userId: string; type: string; sid?: string };
    try { payload = app.jwt.verify(parsed.data.tempToken); }
    catch { return reply.code(401).send({ error: 'Ověření vypršelo. Přihlaste se znovu.' }); }
    if (payload.type !== 'password_change_required' || !payload.sid || !await validSession(payload.sid, payload.userId, 'password_change_required')) {
      return reply.code(401).send({ error: 'Ověření vypršelo nebo bylo zrušeno. Přihlaste se znovu.' });
    }
    const [user] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    if (!user || user.disabledAt !== null || !user.mustChangePassword) {
      return reply.code(401).send({ error: 'Ověření vypršelo nebo již bylo použito.' });
    }
    if (!user.initialPasswordExpiresAt || user.initialPasswordExpiresAt.getTime() <= Date.now()) {
      return reply.code(401).send({ error: 'Platnost počátečního hesla vypršela. Požádejte správce o vydání nového.' });
    }
    if (await safeVerifyPassword(user.passwordHash, parsed.data.newPassword)) {
      return reply.code(400).send({ error: 'Nové heslo se musí lišit od počátečního hesla.' });
    }
    const nextHash = await hash(parsed.data.newPassword);
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!current || current.passwordHash !== user.passwordHash || current.disabledAt !== null || !current.mustChangePassword) {
        return { outcome: 'invalid' as const };
      }
      if (!current.initialPasswordExpiresAt || current.initialPasswordExpiresAt.getTime() <= Date.now()) {
        return { outcome: 'expired' as const };
      }
      const access = await getAccess(current.id, tx);
      if (!access) return { outcome: 'invalid' as const };
      if (!await consumeChallenge(payload.sid!, tx, 'password_change_required')) return { outcome: 'invalid' as const };
      const [updated] = await tx.update(users).set({
        passwordHash: nextHash,
        mustChangePassword: false,
        initialPasswordExpiresAt: null,
        credentialsVerifiedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(users.id, current.id)).returning();
      await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${current.id} AND revoked_at IS NULL`);
      await logAccess(
        tx,
        current.id,
        'PASSWORD_ACTIVATED',
        null,
        { id: current.id, targetName: access.actorName, email: current.email, roleId: access.roleId, roleName: access.roleName },
        { actorName: access.actorName, actorRole: access.roleId, actorRoleName: access.roleName, txId: randomUUID() },
      );
      return { outcome: 'success' as const, user: updated, token: await createSession(app, current.id, 'session', tx) };
    });
    if (result.outcome === 'expired') return reply.code(401).send({ error: 'Platnost počátečního hesla vypršela. Požádejte správce o vydání nového.' });
    if (result.outcome !== 'success') return reply.code(401).send({ error: 'Ověření vypršelo nebo bylo zrušeno. Přihlaste se znovu.' });
    setSessionCookie(reply, result.token);
    return { status: 'success', user: await present(result.user) };
  });

  app.post('/2fa/setup', async (request, reply) => {
    const parsed = z.object({ password: z.string().min(1).max(512) }).safeParse(request.body);
    const [user] = await db.select().from(users).where(eq(users.id, request.user.userId));
    if (!parsed.success || !user || !await safeVerifyPassword(user.passwordHash, parsed.data.password)) return reply.code(400).send({ error: 'Potvrďte nastavení současným heslem.' });
    if (user.twoFactorEnabled) return reply.code(409).send({ error: 'Dvoufázové ověření je již aktivní.' });
    const secret = generateSecret();
    const saved = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      if (!await validSession(request.user.sid, request.user.userId, 'session', tx)) return null;
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!current || current.twoFactorEnabled || current.passwordHash !== user.passwordHash) return null;
      await tx.execute(sql`DELETE FROM auth_sessions WHERE user_id = ${user.id} AND kind = '2fa_setup'`);
      await tx.execute(sql`INSERT INTO auth_sessions(id, user_id, kind, secret, expires_at)
        VALUES (${recoveryHash(request.user.sid + ':setup')}, ${user.id}, '2fa_setup', ${sealSecret(secret)}, now() + interval '10 minutes')`);
      return true;
    });
    if (!saved) return reply.code(401).send({ error: 'Přihlaste se znovu.' });
    return { secret, qrCode: await qrcode.toDataURL(generateURI({ label: user.email, issuer: 'Evidence pronájmů', secret })) };
  });

  app.post('/2fa/enable', async (request, reply) => {
    const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zadejte šestimístný kód.' });
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      if (!await validSession(request.user.sid, request.user.userId, 'session', tx)) return { sessionExpired: true as const };
      const rows = await tx.execute(sql`SELECT secret FROM auth_sessions WHERE user_id = ${request.user.userId}
        AND id = ${recoveryHash(request.user.sid + ':setup')}
        AND kind = '2fa_setup' AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`);
      if (!rows.length) return null;
      const encrypted = String(rows[0].secret);
      if (!(await verifyOTP({ token: parsed.data.code, secret: openSecret(encrypted) })).valid) return null;
      if (!await allowAuthAttempt(`otp-used:${request.user.userId}:${parsed.data.code}`, 1, 90, tx)) return null;
      const codes = Array.from({ length: 10 }, () => randomBytes(10).toString('hex'));
      await tx.update(users).set({ twoFactorSecret: encrypted, twoFactorEnabled: true, twoFactorBackupCodes: codes.map(recoveryHash), updatedAt: new Date() }).where(eq(users.id, request.user.userId));
      await tx.execute(sql`DELETE FROM auth_sessions WHERE user_id = ${request.user.userId} AND kind = '2fa_setup'`);
      await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${request.user.userId} AND kind IN ('session', '2fa_pending')`);
      return { codes, token: await createSession(app, request.user.userId, 'session', tx) };
    });
    if (result && 'sessionExpired' in result) return reply.code(401).send({ error: 'Přihlaste se znovu.' });
    if (!result) return reply.code(400).send({ error: 'Nesprávný kód nebo nastavení vypršelo.' });
    setSessionCookie(reply, result.token);
    return { status: 'success', recoveryCodes: result.codes };
  });

  app.post('/2fa/disable', async (request, reply) => {
    const parsed = z.object({ password: z.string().min(1).max(512), code: z.string().trim().min(6).max(40) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zadejte současné heslo a ověřovací nebo obnovovací kód.' });
    const [user] = await db.select().from(users).where(eq(users.id, request.user.userId));
    if (!user || !await safeVerifyPassword(user.passwordHash, parsed.data.password)) {
      return reply.code(400).send({ error: 'Současné heslo není správné.' });
    }
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      return reply.code(409).send({ error: 'Dvoufázové ověření není aktivní.' });
    }
    const code = parsed.data.code;
    const isRecovery = Boolean(user.twoFactorBackupCodes?.includes(recoveryHash(code)));
    const isTotp = !isRecovery && /^\d{6}$/.test(code) && (await verifyOTP({ token: code, secret: openSecret(user.twoFactorSecret) })).valid;
    if (!isRecovery && !isTotp) {
      return reply.code(401).send({ code: 'INVALID_2FA_CODE', error: 'Nesprávný ověřovací nebo obnovovací kód.' });
    }
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      if (!await validSession(request.user.sid, request.user.userId, 'session', tx)) return { sessionExpired: true as const };
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!current || current.passwordHash !== user.passwordHash || !current.twoFactorEnabled || !current.twoFactorSecret) return null;
      if (isRecovery) {
        if (!current.twoFactorBackupCodes?.includes(recoveryHash(code))) return null;
      } else if (!await allowAuthAttempt(`otp-used:${current.id}:${code}`, 1, 90, tx)) {
        return null;
      }
      const [updated] = await tx.update(users).set({
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
        updatedAt: new Date(),
      }).where(eq(users.id, current.id)).returning();
      await tx.execute(sql`DELETE FROM auth_sessions WHERE user_id = ${current.id} AND kind = '2fa_setup'`);
      await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${current.id} AND kind IN ('session', '2fa_pending')`);
      return { user: updated, token: await createSession(app, current.id, 'session', tx) };
    });
    if (result && 'sessionExpired' in result) return reply.code(401).send({ error: 'Přihlaste se znovu.' });
    if (!result) return reply.code(409).send({ error: 'Ověření se nepodařilo dokončit. Zkuste to znovu.' });
    setSessionCookie(reply, result.token);
    return { status: 'success', user: await present(result.user) };
  });

  app.post('/password', async (request, reply) => {
    const parsed = z.object({ currentPassword: z.string().min(1).max(512), newPassword: passwordSchema }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Nové heslo musí mít alespoň 12 znaků.' });
    const [user] = await db.select().from(users).where(eq(users.id, request.user.userId));
    if (!user || !await safeVerifyPassword(user.passwordHash, parsed.data.currentPassword)) return reply.code(400).send({ error: 'Současné heslo není správné.' });
    const nextHash = await hash(parsed.data.newPassword);
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
      if (!await validSession(request.user.sid, request.user.userId, 'session', tx)) return { sessionExpired: true as const };
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!current || current.passwordHash !== user.passwordHash) return null;
      await tx.update(users).set({
        passwordHash: nextHash,
        mustChangePassword: false,
        initialPasswordExpiresAt: null,
        credentialsVerifiedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(users.id, user.id));
      await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${user.id}`);
      return { token: await createSession(app, user.id, 'session', tx) };
    });
    if (result && 'sessionExpired' in result) return reply.code(401).send({ error: 'Přihlaste se znovu.' });
    if (!result) return reply.code(409).send({ error: 'Heslo se mezitím změnilo. Přihlaste se znovu.' });
    setSessionCookie(reply, result.token);
    return { status: 'success' };
  });

  app.get('/me', async (request, reply) => {
    const [user] = await db.select().from(users).where(eq(users.id, request.user.userId));
    if (!user) return reply.code(401).send({ error: 'Přihlaste se znovu.' });
    return { user: await present(user) };
  });

  app.post('/profile', async (request, reply) => {
    const parsed = z.object({ fullName: z.string().trim().min(2).max(100) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zadejte jméno pro vystavování dokladů (2–100 znaků).' });
    const [user] = await db.update(users).set({ fullName: parsed.data.fullName, updatedAt: new Date() }).where(eq(users.id, request.user.userId)).returning();
    return { user: await present(user) };
  });

  app.post('/logout', async (request, reply) => {
    await revokeSession(request.user.sid);
    reply.clearCookie('sessionId', { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' });
    return { status: 'success' };
  });
}
