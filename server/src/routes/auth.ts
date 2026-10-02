import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { eq, or, sql } from 'drizzle-orm';
import { hash, verify as verifyPassword } from '@node-rs/argon2';
import { generateSecret, verify as verifyOTP, generateURI } from 'otplib';
import qrcode from 'qrcode';
import { z } from 'zod';

const registerSchema = z.object({
  email: z.string().email('Zadejte platný formát e-mailu.'),
  password: z.string().min(8, 'Heslo musí mít alespoň 8 znaků.'),
});

const loginSchema = z.object({
  email: z.string().min(1, 'Zadejte přihlašovací jméno nebo e-mail.'),
  password: z.string().min(1, 'Zadejte heslo.'),
});

const verify2faSchema = z.object({
  tempToken: z.string(),
  code: z.string().length(6, 'Kód musí mít 6 znaků.'),
});

const enable2faSchema = z.object({
  secret: z.string(),
  code: z.string().length(6, 'Kód musí mít 6 znaků.'),
});

export default async function (app: FastifyInstance): Promise<void> {
  // Prvotní registrace - pouze pokud neexistuje žádný uživatel
  app.post('/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Neplatná data' });
    }
    const { email, password } = parsed.data;
    
    const passwordHash = await hash(password);
    const newUser = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73190423)`);
      const existing = await tx.select({ id: users.id }).from(users).limit(1);
      if (existing.length) return null;
      const [created] = await tx.insert(users).values({
      email,
      passwordHash,
      role: 'admin',
      twoFactorEnabled: false
    }).returning();
      return created;
    });
    if (!newUser) return reply.code(403).send({ error: 'Registrace je uzavřena. Administrátor již existuje.' });
    
    return reply.status(201).send({ status: 'success', user: { id: newUser.id, email: newUser.email } });
  });

  // Login
  app.post('/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Neplatná data' });
    }
    const { email, password } = parsed.data;

    let cleanEmail = email.trim().toLowerCase();
    if (cleanEmail === 'admin') {
      cleanEmail = 'admin@admin.cz';
    }

    const [user] = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.email, cleanEmail),
          eq(users.email, `${cleanEmail}@admin.cz`),
          eq(users.email, `${cleanEmail}@rental.cz`)
        )
      )
      .limit(1);

    if (!user) {
      return reply.status(401).send({ error: 'Nesprávné přihlašovací údaje.' });
    }

    const isMatch = await verifyPassword(user.passwordHash, password);
    if (!isMatch) {
      return reply.status(401).send({ error: 'Nesprávné přihlašovací údaje.' });
    }

    if (user.twoFactorEnabled) {
      // 2FA required
      const tempToken = app.jwt.sign({ userId: user.id, type: '2fa_pending' }, { expiresIn: '5m' });
      return reply.send({ status: '2fa_required', tempToken });
    }

    // No 2FA -> fully login
    const token = app.jwt.sign({ userId: user.id, type: 'session' }, { expiresIn: '7d' });
    
    reply.setCookie('sessionId', token, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7 // 7 days
    });

    return reply.send({
      status: 'success',
      user: { id: user.id, email: user.email, role: user.role, twoFactorEnabled: user.twoFactorEnabled }
    });
  });

  // Verify 2FA
  app.post('/2fa/verify', async (request, reply) => {
    const parsed = verify2faSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid input' });
    }
    const { tempToken, code } = parsed.data;

    let payload: { userId: string; type: 'session' | '2fa_pending' };
    try {
      payload = app.jwt.verify(tempToken);
    } catch {
      return reply.status(401).send({ error: 'Invalid or expired token' });
    }

    if (payload.type !== '2fa_pending') {
      return reply.status(401).send({ error: 'Invalid token type' });
    }

    const [user] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    if (!user || !user.twoFactorSecret) {
      return reply.status(401).send({ error: '2FA not properly configured' });
    }

    const result = await verifyOTP({ token: code, secret: user.twoFactorSecret });
    if (!result.valid) {
      return reply.status(401).send({ error: 'Invalid 2FA code' });
    }

    const token = app.jwt.sign({ userId: user.id, type: 'session' }, { expiresIn: '7d' });
    reply.setCookie('sessionId', token, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7 // 7 days
    });

    return reply.send({
      status: 'success',
      user: { id: user.id, email: user.email, role: user.role, twoFactorEnabled: user.twoFactorEnabled }
    });
  });

  // 2FA Setup
  app.post('/2fa/setup', async (request, reply) => {
    // Relies on preHandler to authenticate
    const reqUser = request.user;
    const [user] = await db.select().from(users).where(eq(users.id, reqUser.userId)).limit(1);
    
    if (!user) return reply.status(404).send({ error: 'User not found' });
    
    const secret = generateSecret();
    const otpauth = generateURI({ label: user.email, issuer: 'RentalSystem', secret });
    const qrCode = await qrcode.toDataURL(otpauth);
    
    return reply.send({ secret, qrCode });
  });

  // 2FA Enable
  app.post('/2fa/enable', async (request, reply) => {
    const reqUser = request.user;
    
    const parsed = enable2faSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Invalid input' });
    const { secret, code } = parsed.data;
    
    const result = await verifyOTP({ token: code, secret });
    if (!result.valid) {
      return reply.status(401).send({ error: 'Invalid code' });
    }
    
    await db.update(users).set({
      twoFactorSecret: secret,
      twoFactorEnabled: true,
      updatedAt: new Date()
    }).where(eq(users.id, reqUser.userId));
    
    return reply.send({ status: 'success' });
  });

  // Me
  app.get('/me', async (request, reply) => {
    const reqUser = request.user;
    const [user] = await db.select().from(users).where(eq(users.id, reqUser.userId)).limit(1);
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    
    return reply.send({
      user: { id: user.id, email: user.email, role: user.role, twoFactorEnabled: user.twoFactorEnabled }
    });
  });

  // Logout
  app.post('/logout', async (_request, reply) => {
    reply.clearCookie('sessionId', { path: '/' });
    return reply.send({ status: 'success' });
  });
}
