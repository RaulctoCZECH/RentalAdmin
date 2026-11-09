import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

export async function fixtureSession(app: FastifyInstance) {
  if (process.env.AUDIT_INTEGRATION !== '1' || !new URL(process.env.DATABASE_URL!).pathname.startsWith('/audit_')) throw new Error('An isolated audit database is required');
  const { db } = await import('../src/db/index.js');
  const { users, appSettings } = await import('../src/db/schema.js');
  const { createSession } = await import('../src/services/session.service.js');
  await db.insert(appSettings).values({ id: 1, companyName: 'Audit fixture', address: 'Syntetická adresa' }).onConflictDoNothing();
  const [user] = await db.insert(users).values({ email: `${randomUUID()}@audit.invalid`, fullName: 'Audit správce', passwordHash: 'disabled-fixture-login', role: 'admin' }).returning();
  return createSession(app, user.id);
}
