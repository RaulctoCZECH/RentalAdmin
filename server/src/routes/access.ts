import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hash } from '@node-rs/argon2';
import { db } from '../db/index.js';
import {
  adminPermissions,
  defaultUserPermissions,
  diffPermissions,
  samePermissions,
  validateDelegablePermissions,
} from '../shared/access.js';
import { getBuiltInUserRole, logAccess, revokeAccessSessions } from '../services/access.service.js';
import {
  canAccessAuditTargetKind,
  listReadableAuditEvents,
  resolveAuditEventTarget,
  type AuditCategory,
  type AuditTargetKind,
} from '../services/auditPresentation.service.js';

const roleName = z
  .string()
  .trim()
  .min(2, 'Název role musí mít alespoň 2 znaky.')
  .max(80, 'Název role smí mít nejvýše 80 znaků.')
  .refine(
    name => !['správce', 'uživatel'].includes(name.toLocaleLowerCase('cs')),
    'Názvy „Správce“ a „Uživatel“ jsou vyhrazené vestavěným rolím.',
  );

const roleId = z.union([z.literal('admin'), z.literal('user'), z.uuid()]);
const idParam = z.object({ id: z.uuid() });
const roleParam = z.object({ id: z.union([z.literal('admin'), z.literal('user'), z.uuid()]) });

const createAccountBody = z.object({
  fullName: z.string().trim().min(2, 'Zadejte jméno alespoň o 2 znacích.').max(100),
  email: z.email('Zadejte platný e-mail.').trim().toLowerCase().max(255),
  roleId: roleId.default('user'),
});

const activateAccountBody = z.object({
  roleId: roleId.optional(),
});

const batchRolesBody = z.object({
  changes: z.array(z.object({
    accountId: z.uuid(),
    roleId,
    expectedRoleId: roleId.nullable().optional(),
  })).min(1, 'Vyberte alespoň jeden účet ke změně.').max(200),
});

const writeAccountBody = z.object({
  roleId: roleId.optional(),
  deactivate: z.boolean().optional(),
});

const INITIAL_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const INITIAL_PASSWORD_LIMIT = Math.floor(256 / INITIAL_PASSWORD_ALPHABET.length) * INITIAL_PASSWORD_ALPHABET.length;

function generateInitialPassword(): string {
  let chars = '';
  while (chars.length < 16) {
    const buf = randomBytes(24);
    for (const byte of buf) {
      if (byte < INITIAL_PASSWORD_LIMIT) {
        chars += INITIAL_PASSWORD_ALPHABET[byte % INITIAL_PASSWORD_ALPHABET.length];
        if (chars.length === 16) break;
      }
    }
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

async function roleMapById() {
  const rows = await db.execute(sql`SELECT id, name FROM access_roles WHERE retired_at IS NULL`);
  const map = new Map<string, string>([
    ['admin', 'Správce'],
    ['user', 'Uživatel'],
  ]);
  for (const row of rows) map.set(String(row.id), String(row.name));
  return map;
}

async function roleExists(id: string) {
  if (id === 'admin' || id === 'user') return true;
  const [role] = await db.execute(sql`SELECT id FROM access_roles WHERE id = ${id} AND retired_at IS NULL`);
  return Boolean(role);
}

function accountState(row: {
  disabled_at: unknown;
  role: unknown;
  access_role_id: unknown;
  must_change_password: unknown;
  initial_password_expires_at: unknown;
}): 'active' | 'pending_first_login' | 'expired_initial_password' | 'inactive' {
  const isHistoricalCashier = row.role === 'cashier' && !row.access_role_id;
  if (row.disabled_at !== null && row.disabled_at !== undefined) return 'inactive';
  if (isHistoricalCashier) return 'inactive';
  if (row.must_change_password) {
    const expires = row.initial_password_expires_at ? new Date(String(row.initial_password_expires_at)).getTime() : 0;
    return expires > Date.now() ? 'pending_first_login' : 'expired_initial_password';
  }
  return 'active';
}

export default async function accessRoutes(app: FastifyInstance) {
  app.get('/', async () => {
    const customRoles = await db.execute(sql`SELECT id, name, permissions, revision FROM access_roles WHERE retired_at IS NULL ORDER BY lower(name)`);
    const builtInUser = await getBuiltInUserRole(db);
    const accountRows = await db.execute(sql`
      SELECT id, email, full_name, role, access_role_id, disabled_at, must_change_password, initial_password_expires_at, two_factor_enabled
      FROM users
      ORDER BY lower(full_name), lower(email)
    `);
    const accounts = accountRows.map(row => ({
      id: String(row.id),
      email: String(row.email),
      fullName: String(row.full_name ?? ''),
      roleId: row.role === 'admin' ? 'admin' : row.access_role_id ? String(row.access_role_id) : null,
      twoFactorEnabled: Boolean(row.two_factor_enabled),
      initialPasswordExpiresAt: row.initial_password_expires_at ? new Date(String(row.initial_password_expires_at)).toISOString() : null,
      isHistoricalCashier: row.role === 'cashier' && !row.access_role_id,
      state: accountState(row as {
        disabled_at: unknown;
        role: unknown;
        access_role_id: unknown;
        must_change_password: unknown;
        initial_password_expires_at: unknown;
      }),
    }));
    return {
      roles: [
        { id: 'admin', name: 'Správce', permissions: adminPermissions, builtIn: true, editable: false, isCustomized: false },
        builtInUser,
        ...customRoles.map(role => ({
          id: String(role.id),
          name: String(role.name),
          permissions: role.permissions,
          revision: Number(role.revision),
          builtIn: false,
          editable: true,
          isCustomized: false,
        })),
      ],
      accounts,
    };
  });

  const auditCursor = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.int().max(2147483647));
  app.get<{ Querystring: { cursor?: string; limit?: string; category?: string; q?: string } }>('/audit', async (request, reply) => {
    const pagination = z.object({ cursor: auditCursor.optional(), limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.int().max(100)).optional() }).safeParse(request.query);
    if (!pagination.success) return reply.code(400).send({ error: 'Neplatný rozsah výpisu důležitých změn.' });
    const { cursor, limit = 30 } = pagination.data;
    const allowedCategories = new Set<AuditCategory>(['accounts', 'payments', 'adjustments', 'organization']);
    const category = allowedCategories.has(request.query.category as AuditCategory)
      ? (request.query.category as AuditCategory)
      : undefined;
    const query = typeof request.query.q === 'string' ? request.query.q : undefined;
    return listReadableAuditEvents({ cursor, limit, category, query, access: request.access });
  });

  app.get<{ Params: { eventNumber: string }; Querystring: { kind?: string } }>('/audit/:eventNumber/target', async (request, reply) => {
    const eventNumber = auditCursor.safeParse(request.params.eventNumber);
    const allowedKinds = new Set<AuditTargetKind>(['payment', 'schedule', 'customer', 'accounts', 'organization']);
    const kind = request.query.kind as AuditTargetKind;
    if (!eventNumber.success || !allowedKinds.has(kind)) {
      return reply.code(400).send({ error: 'Neplatný odkaz na cílový záznam.' });
    }
    if (!canAccessAuditTargetKind(request.access, kind)) {
      return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
    }
    const target = await resolveAuditEventTarget(eventNumber.data, kind, request.access);
    if (target && 'forbidden' in target) {
      return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
    }
    if (!target) {
      return reply.code(404).send({ error: 'Cílový záznam již není dostupný.' });
    }
    return target;
  });

  app.post('/roles', async (request, reply) => {
    const raw = (request.body ?? {}) as { name?: unknown; permissions?: unknown };
    const nameParsed = roleName.safeParse(raw.name);
    if (!nameParsed.success) {
      return reply.code(400).send({ error: nameParsed.error.issues[0]?.message || 'Zkontrolujte název role.' });
    }
    if (!Array.isArray(raw.permissions) || !raw.permissions.every(v => typeof v === 'string')) {
      return reply.code(400).send({ error: 'Zkontrolujte vybraná oprávnění.' });
    }
    const permCheck = validateDelegablePermissions(raw.permissions);
    if (!permCheck.ok) {
      return reply.code(400).send({ error: permCheck.error });
    }
    const name = nameParsed.data;
    const permissions = permCheck.permissions;
    const [role] = await db.execute(sql`
      INSERT INTO access_roles(name, permissions)
      SELECT ${name}, ARRAY[${sql.join(permissions.map(key => sql`${key}`), sql`,`)}]::text[]
      WHERE NOT EXISTS(SELECT 1 FROM access_roles WHERE lower(name) = lower(${name}) AND retired_at IS NULL)
      RETURNING id, name, permissions, revision
    `);
    if (!role) return reply.code(409).send({ error: 'Role s tímto názvem již existuje.' });
    await logAccess(db, request.user.userId, 'ROLE_NEW', null, {
      id: role.id,
      name: role.name,
      permissions: role.permissions,
    });
    return reply.code(201).send({
      id: String(role.id),
      name: String(role.name),
      permissions: role.permissions,
      revision: Number(role.revision),
      builtIn: false,
      editable: true,
      isCustomized: false,
    });
  });

  app.put('/roles/:id', async (request, reply) => {
    const params = roleParam.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'Vyberte platnou roli.' });
    const { id } = params.data;
    if (id === 'admin') {
      return reply.code(403).send({ error: 'Vestavěnou roli Správce nelze upravovat.' });
    }

    const raw = (request.body ?? {}) as { name?: unknown; permissions?: unknown; revision?: unknown };
    const revisionParsed = z.number().int().positive().safeParse(raw.revision);
    if (!revisionParsed.success) {
      return reply.code(400).send({ error: 'Chybí verze role. Obnovte stránku a zkuste to znovu.' });
    }
    if (!Array.isArray(raw.permissions) || !raw.permissions.every(v => typeof v === 'string')) {
      return reply.code(400).send({ error: 'Zkontrolujte vybraná oprávnění.' });
    }
    const permCheck = validateDelegablePermissions(raw.permissions);
    if (!permCheck.ok) {
      return reply.code(400).send({ error: permCheck.error });
    }
    const permissions = permCheck.permissions;
    const revision = revisionParsed.data;

    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);

    if (id === 'user') {
      const before = await getBuiltInUserRole(db);
      if (before.revision !== revision) {
        return reply.code(409).send({ error: 'Role Uživatel se mezitím změnila. Obnovte údaje.' });
      }
      const nextArray = sql`ARRAY[${sql.join(permissions.map(key => sql`${key}`), sql`,`)}]::text[]`;
      await db.execute(sql`
        INSERT INTO built_in_role_overrides(role_id, permissions, revision, updated_at)
        VALUES ('user', ${nextArray}, 2, now())
        ON CONFLICT (role_id) DO UPDATE
        SET permissions = EXCLUDED.permissions,
            revision = built_in_role_overrides.revision + 1,
            updated_at = now()
      `);
      const diff = diffPermissions(before.permissions, permissions);
      const changed = diff.added.length > 0 || diff.removed.length > 0;
      const affectedRows = changed
        ? await db.execute(sql`SELECT id, full_name, email FROM users WHERE access_role_id = 'user'`)
        : [];
      const affected = affectedRows.map(row => String(row.id));
      await revokeAccessSessions(db, affected);
      const isResetToDefault = before.isCustomized && samePermissions(permissions, defaultUserPermissions);
      await logAccess(
        db,
        request.user.userId,
        isResetToDefault ? 'ROLE_RESET' : 'ROLE_EDIT',
        { id: 'user', name: 'Uživatel', permissions: before.permissions },
        {
          id: 'user',
          name: 'Uživatel',
          permissions,
          addedPermissions: diff.added,
          removedPermissions: diff.removed,
          affectedCount: affected.length,
          affected,
        },
      );
      return getBuiltInUserRole(db);
    }

    const nameParsed = roleName.safeParse(raw.name);
    if (!nameParsed.success) {
      return reply.code(400).send({ error: nameParsed.error.issues[0]?.message || 'Zkontrolujte název role.' });
    }
    const name = nameParsed.data;

    const [before] = await db.execute(sql`SELECT id, name, permissions, revision FROM access_roles WHERE id = ${id} AND retired_at IS NULL`);
    if (!before || Number(before.revision) !== revision) {
      return reply.code(409).send({ error: 'Role se změnila. Obnovte údaje.' });
    }
    const [role] = await db.execute(sql`
      UPDATE access_roles
      SET name = ${name},
          permissions = ARRAY[${sql.join(permissions.map(key => sql`${key}`), sql`,`)}]::text[],
          revision = revision + 1
      WHERE id = ${id}
        AND NOT EXISTS(SELECT 1 FROM access_roles WHERE id <> ${id} AND lower(name) = lower(${name}) AND retired_at IS NULL)
      RETURNING id, name, permissions, revision
    `);
    if (!role) return reply.code(409).send({ error: 'Role s tímto názvem již existuje.' });
    const beforePerms = (Array.isArray(before.permissions) ? before.permissions : []) as typeof permissions;
    const diff = diffPermissions(beforePerms, permissions);
    const changed = diff.added.length > 0 || diff.removed.length > 0;
    const affectedRows = changed
      ? await db.execute(sql`SELECT id FROM users WHERE access_role_id = ${id}`)
      : [];
    const affected = affectedRows.map(row => String(row.id));
    await revokeAccessSessions(db, affected);
    await logAccess(
      db,
      request.user.userId,
      'ROLE_EDIT',
      { id: before.id, name: before.name, permissions: beforePerms },
      {
        id: role.id,
        name: role.name,
        permissions: role.permissions,
        addedPermissions: diff.added,
        removedPermissions: diff.removed,
        affectedCount: affected.length,
        affected,
      },
    );
    return {
      id: String(role.id),
      name: String(role.name),
      permissions: role.permissions,
      revision: Number(role.revision),
      builtIn: false,
      editable: true,
      isCustomized: false,
    };
  });

  app.delete('/roles/:id', async (request, reply) => {
    const params = idParam.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'Vestavěné role nelze smazat.' });
    const { id } = params.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const [assigned] = await db.execute(sql`SELECT id FROM users WHERE access_role_id = ${id} AND disabled_at IS NULL LIMIT 1`);
    if (assigned) return reply.code(409).send({ error: 'Nejdřív přeřaďte všechny účty na jinou roli.' });
    await db.execute(sql`
      UPDATE users
      SET access_role_id = 'user',
          updated_at = now()
      WHERE access_role_id = ${id} AND disabled_at IS NOT NULL
    `);
    const [role] = await db.execute(sql`
      UPDATE access_roles SET retired_at = now()
      WHERE id = ${id} AND retired_at IS NULL
      RETURNING id, name, permissions, revision
    `);
    if (!role) return reply.code(404).send({ error: 'Role nebyla nalezena.' });
    await logAccess(db, request.user.userId, 'ROLE_DROP', { id: role.id, name: role.name, permissions: role.permissions }, null);
    return { id };
  });

  app.post('/accounts', async (request, reply) => {
    const parsed = createAccountBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Zkontrolujte údaje nového účtu.' });
    }
    const { fullName, email, roleId: nextRole } = parsed.data;
    if (!await roleExists(nextRole)) {
      return reply.code(400).send({ error: 'Vybraná role nebyla nalezena.' });
    }
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const [existing] = await db.execute(sql`SELECT id, role, access_role_id, disabled_at FROM users WHERE lower(email) = ${email} FOR UPDATE`);
    if (existing) {
      const inactive = existing.disabled_at !== null || (existing.role === 'cashier' && !existing.access_role_id);
      return reply.code(409).send({
        error: inactive
          ? 'Účet s tímto e-mailem již existuje jako neaktivní. Aktivujte ho v seznamu účtů.'
          : 'Účet s tímto e-mailem již existuje.',
      });
    }
    const initialPassword = generateInitialPassword();
    const passwordHash = await hash(initialPassword);
    const roles = await roleMapById();
    const [created] = await db.execute(sql`
      INSERT INTO users(email, full_name, password_hash, role, access_role_id, disabled_at, must_change_password, initial_password_expires_at)
      VALUES (
        ${email},
        ${fullName},
        ${passwordHash},
        ${nextRole === 'admin' ? 'admin' : 'cashier'}::user_role,
        ${nextRole === 'admin' ? null : nextRole},
        NULL,
        true,
        now() + interval '24 hours'
      )
      RETURNING id, email, full_name, role, access_role_id, initial_password_expires_at
    `);
    const expiresAt = new Date(String(created.initial_password_expires_at)).toISOString();
    const roleNameText = roles.get(nextRole) ?? nextRole;
    await logAccess(db, request.user.userId, 'ACCOUNT_CREATE', null, {
      id: String(created.id),
      targetName: fullName,
      email,
      roleId: nextRole,
      roleName: roleNameText,
      expiresAt,
    });
    return reply.code(201).send({
      account: {
        id: String(created.id),
        email,
        fullName,
        roleId: nextRole,
        twoFactorEnabled: false,
        initialPasswordExpiresAt: expiresAt,
        isHistoricalCashier: false,
        state: 'pending_first_login' as const,
      },
      initialPassword,
      expiresAt,
    });
  });

  app.post('/accounts/:id/reset-password', async (request, reply) => {
    const params = idParam.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'Vyberte platný účet.' });
    const { id } = params.data;
    if (id === request.user.userId) {
      return reply.code(409).send({ error: 'Vlastní heslo změňte v sekci Můj účet.' });
    }
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const [before] = await db.execute(sql`
      SELECT id, email, full_name, role, access_role_id, disabled_at, must_change_password, two_factor_enabled
      FROM users WHERE id = ${id} FOR UPDATE
    `);
    if (!before) return reply.code(404).send({ error: 'Účet nebyl nalezen.' });
    const isHistoricalCashier = before.role === 'cashier' && !before.access_role_id;
    if (before.disabled_at !== null || isHistoricalCashier) {
      return reply.code(409).send({
        error: 'Deaktivovaný nebo neaktivní účet nelze obnovit vydáním počátečního hesla. Použijte akci Aktivovat účet.',
      });
    }
    if (before.role === 'admin' && !before.must_change_password) {
      const [otherAdmin] = await db.execute(sql`
        SELECT id FROM users
        WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false
          AND credentials_verified_at IS NOT NULL AND length(trim(full_name)) >= 2 AND id <> ${id}
        LIMIT 1
      `);
      if (!otherAdmin) {
        return reply.code(409).send({ error: 'Musí zůstat alespoň jeden aktivní Správce.' });
      }
    }
    const initialPassword = generateInitialPassword();
    const passwordHash = await hash(initialPassword);
    const [updated] = await db.execute(sql`
      UPDATE users
      SET password_hash = ${passwordHash},
          must_change_password = true,
          initial_password_expires_at = now() + interval '24 hours',
          updated_at = now()
      WHERE id = ${id}
      RETURNING id, initial_password_expires_at
    `);
    await revokeAccessSessions(db, [id]);
    const roles = await roleMapById();
    const currentRoleId = before.role === 'admin' ? 'admin' : String(before.access_role_id);
    const expiresAt = new Date(String(updated.initial_password_expires_at)).toISOString();
    const targetName = String(before.full_name || '').trim() || String(before.email);
    await logAccess(
      db,
      request.user.userId,
      'PASSWORD_RESET',
      { id, targetName, email: String(before.email), roleId: currentRoleId, roleName: roles.get(currentRoleId) ?? currentRoleId },
      { id, targetName, email: String(before.email), roleId: currentRoleId, roleName: roles.get(currentRoleId) ?? currentRoleId, expiresAt },
    );
    return { id, initialPassword, expiresAt };
  });

  app.post('/accounts/:id/activate', async (request, reply) => {
    const params = idParam.safeParse(request.params);
    const body = activateAccountBody.safeParse(request.body ?? {});
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Vyberte platný účet a roli.' });
    }
    const { id } = params.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const [before] = await db.execute(sql`
      SELECT id, email, full_name, role, access_role_id, disabled_at
      FROM users WHERE id = ${id} FOR UPDATE
    `);
    if (!before) return reply.code(404).send({ error: 'Účet nebyl nalezen.' });
    const isHistoricalCashier = before.role === 'cashier' && !before.access_role_id;
    if (before.disabled_at === null && !isHistoricalCashier) {
      return reply.code(409).send({ error: 'Tento účet je již aktivní.' });
    }
    const fallbackRole = isHistoricalCashier
      ? 'user'
      : before.role === 'admin'
        ? 'admin'
        : String(before.access_role_id || 'user');
    const nextRoleId = body.data.roleId ?? fallbackRole;
    if (before.role !== 'admin' && nextRoleId === 'admin') {
      return reply.code(409).send({ error: 'Účet nejprve aktivujte s běžnou rolí. Poté může dokončit přihlášení a nastavit dvoufázové ověření.' });
    }
    if (!await roleExists(nextRoleId)) {
      return reply.code(400).send({ error: 'Vybraná role již neexistuje.' });
    }
    const initialPassword = generateInitialPassword();
    const passwordHash = await hash(initialPassword);
    const roles = await roleMapById();
    const [updated] = await db.execute(sql`
      UPDATE users
      SET role = ${nextRoleId === 'admin' ? 'admin' : 'cashier'}::user_role,
          access_role_id = ${nextRoleId === 'admin' ? null : nextRoleId},
          disabled_at = NULL,
          password_hash = ${passwordHash},
          must_change_password = true,
          initial_password_expires_at = now() + interval '24 hours',
          updated_at = now()
      WHERE id = ${id}
      RETURNING id, initial_password_expires_at
    `);
    await revokeAccessSessions(db, [id]);
    const expiresAt = new Date(String(updated.initial_password_expires_at)).toISOString();
    const targetName = String(before.full_name || '').trim() || String(before.email);
    const prevRoleId = before.role === 'admin' ? 'admin' : before.access_role_id ? String(before.access_role_id) : null;
    await logAccess(
      db,
      request.user.userId,
      'ACCOUNT_ACTIVATE',
      {
        id,
        targetName,
        email: String(before.email),
        roleId: prevRoleId,
        roleName: prevRoleId ? (roles.get(prevRoleId) ?? prevRoleId) : 'Historický pokladník',
        wasHistoricalCashier: isHistoricalCashier,
      },
      {
        id,
        targetName,
        email: String(before.email),
        roleId: nextRoleId,
        roleName: roles.get(nextRoleId) ?? nextRoleId,
        expiresAt,
      },
    );
    return { id, roleId: nextRoleId, initialPassword, expiresAt };
  });

  app.patch('/accounts/roles', async (request, reply) => {
    const parsed = batchRolesBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Zkontrolujte vybrané změny rolí.' });
    }
    const changes = parsed.data.changes;
    const seen = new Set<string>();
    for (const item of changes) {
      if (seen.has(item.accountId)) {
        return reply.code(400).send({
          error: 'Účet je v požadavku uveden vícekrát.',
          fieldErrors: { [item.accountId]: 'Duplicitní položka v dávce změn.' },
        });
      }
      seen.add(item.accountId);
    }

    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const roles = await roleMapById();
    const allUsers = await db.execute(sql`
      SELECT id, email, full_name, role, access_role_id, disabled_at, must_change_password, two_factor_enabled, credentials_verified_at
      FROM users
      ORDER BY id
      FOR UPDATE
    `);
    const userById = new Map(allUsers.map(row => [String(row.id), row]));
    const fieldErrors: Record<string, string> = {};

    for (const item of changes) {
      const target = userById.get(item.accountId);
      if (!target) {
        fieldErrors[item.accountId] = 'Účet nebyl nalezen.';
        continue;
      }
      const isHistoricalCashier = target.role === 'cashier' && !target.access_role_id;
      if (isHistoricalCashier) {
        fieldErrors[item.accountId] = 'Historický účet nejprve aktivujte akcí Aktivovat účet.';
        continue;
      }
      if (target.disabled_at !== null) {
        fieldErrors[item.accountId] = 'Deaktivovaný účet nejprve aktivujte akcí Aktivovat účet.';
        continue;
      }
      const currentRoleId = target.role === 'admin' ? 'admin' : String(target.access_role_id);
      if (item.roleId === 'admin' && currentRoleId !== 'admin' && (
        target.must_change_password || !target.two_factor_enabled || !target.credentials_verified_at || String(target.full_name ?? '').trim().length < 2
      )) {
        fieldErrors[item.accountId] = 'Před povýšením musí účet dokončit první přihlášení, mít jméno pro doklady a zapnout dvoufázové ověření.';
        continue;
      }
      if (item.expectedRoleId !== undefined && currentRoleId !== item.expectedRoleId) {
        fieldErrors[item.accountId] = 'Role účtu se mezitím změnila. Obnovte seznam.';
        continue;
      }
      if (!roles.has(item.roleId)) {
        fieldErrors[item.accountId] = 'Vybraná role již neexistuje.';
      }
    }

    const plannedRole = new Map<string, string>();
    for (const row of allUsers) {
      const id = String(row.id);
      plannedRole.set(id, row.role === 'admin' ? 'admin' : row.access_role_id ? String(row.access_role_id) : '');
    }
    for (const item of changes) {
      if (!fieldErrors[item.accountId]) plannedRole.set(item.accountId, item.roleId);
    }

    const remainingWorkingAdmins = allUsers.filter(row => {
      const id = String(row.id);
      return row.disabled_at === null && !row.must_change_password && row.credentials_verified_at !== null && String(row.full_name ?? '').trim().length >= 2 && plannedRole.get(id) === 'admin';
    }).length;

    if (remainingWorkingAdmins < 1) {
      for (const item of changes) {
        const target = userById.get(item.accountId);
        if (target && target.role === 'admin' && item.roleId !== 'admin' && !fieldErrors[item.accountId]) {
          fieldErrors[item.accountId] = 'Musí zůstat alespoň jeden aktivní Správce.';
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(409).send({
        error: Object.values(fieldErrors)[0] || 'Změny rolí se nepodařilo uložit.',
        fieldErrors,
      });
    }

    const applied: Array<{ accountId: string; roleId: string }> = [];
    for (const item of changes) {
      const target = userById.get(item.accountId)!;
      const prevRoleId = target.role === 'admin' ? 'admin' : String(target.access_role_id);
      if (prevRoleId === item.roleId) continue;
      await db.execute(sql`
        UPDATE users
        SET role = ${item.roleId === 'admin' ? 'admin' : 'cashier'}::user_role,
            access_role_id = ${item.roleId === 'admin' ? null : item.roleId},
            updated_at = now()
        WHERE id = ${item.accountId}
      `);
      const targetName = String(target.full_name || '').trim() || String(target.email);
      await logAccess(
        db,
        request.user.userId,
        'ASSIGN',
        {
          id: item.accountId,
          targetName,
          email: String(target.email),
          roleId: prevRoleId,
          roleName: roles.get(prevRoleId) ?? prevRoleId,
        },
        {
          id: item.accountId,
          targetName,
          email: String(target.email),
          roleId: item.roleId,
          roleName: roles.get(item.roleId) ?? item.roleId,
        },
      );
      applied.push({ accountId: item.accountId, roleId: item.roleId });
    }

    await revokeAccessSessions(db, applied.map(item => item.accountId));
    return { updated: applied };
  });

  app.patch('/accounts/:id', async (request, reply) => {
    const params = idParam.safeParse(request.params);
    const data = writeAccountBody.safeParse(request.body);
    if (!params.success || !data.success) {
      return reply.code(400).send({ error: 'Vyberte platný účet a roli.' });
    }
    const { id } = params.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190425)`);
    const roles = await roleMapById();
    const [before] = await db.execute(sql`
      SELECT id, email, full_name, role, access_role_id, disabled_at, must_change_password, two_factor_enabled, credentials_verified_at
      FROM users WHERE id = ${id} FOR UPDATE
    `);
    if (!before) return reply.code(404).send({ error: 'Účet nebyl nalezen.' });
    if (before.role === 'cashier' && !before.access_role_id) {
      return reply.code(409).send({ error: 'Historický účet nejprve aktivujte akcí Aktivovat účet.' });
    }
    const currentRoleId = before.role === 'admin' ? 'admin' : String(before.access_role_id);
    const nextRoleId = data.data.roleId ?? currentRoleId;
    if (!roles.has(nextRoleId)) {
      return reply.code(400).send({ error: 'Vyberte platnou roli.' });
    }
    if (nextRoleId === 'admin' && currentRoleId !== 'admin' && (
      before.must_change_password || !before.two_factor_enabled || !before.credentials_verified_at || String(before.full_name ?? '').trim().length < 2
    )) {
      return reply.code(409).send({ error: 'Před povýšením musí účet dokončit první přihlášení, mít jméno pro doklady a zapnout dvoufázové ověření.' });
    }
    const deactivate = Boolean(data.data.deactivate);
    if (!deactivate && before.disabled_at !== null) {
      return reply.code(409).send({ error: 'Deaktivovaný účet nejprve aktivujte akcí Aktivovat účet.' });
    }
    if (before.role === 'admin' && before.disabled_at === null && (nextRoleId !== 'admin' || deactivate)) {
      const [other] = await db.execute(sql`
        SELECT id FROM users
        WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false
          AND credentials_verified_at IS NOT NULL AND length(trim(full_name)) >= 2 AND id <> ${id}
        LIMIT 1
      `);
      if (!other) return reply.code(409).send({ error: 'Musí zůstat alespoň jeden aktivní Správce.' });
    }
    const disable = Boolean(deactivate || before.disabled_at !== null);
    const [after] = await db.execute(sql`
      UPDATE users
      SET role = ${nextRoleId === 'admin' ? 'admin' : 'cashier'}::user_role,
          access_role_id = ${nextRoleId === 'admin' ? null : nextRoleId},
          disabled_at = CASE WHEN ${disable} THEN coalesce(disabled_at, now()) ELSE NULL END,
          updated_at = now()
      WHERE id = ${id}
      RETURNING id, role, access_role_id, disabled_at
    `);
    await revokeAccessSessions(db, [id]);
    const targetName = String(before.full_name || '').trim() || String(before.email);
    await logAccess(
      db,
      request.user.userId,
      deactivate ? 'DEACTIVATE' : 'ASSIGN',
      {
        id,
        targetName,
        email: String(before.email),
        roleId: currentRoleId,
        roleName: roles.get(currentRoleId) ?? currentRoleId,
      },
      {
        id,
        targetName,
        email: String(before.email),
        roleId: nextRoleId,
        roleName: roles.get(nextRoleId) ?? nextRoleId,
        disabledAt: after.disabled_at,
      },
    );
    return after;
  });
}
