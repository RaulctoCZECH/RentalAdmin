import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { db } from '../db/index.js';
import {
  adminPermissions,
  defaultUserPermissions,
  samePermissions,
  validCustomPermissions,
  type Permission,
} from '../shared/access.js';

export type Access = {
  roleId: string;
  roleName: string;
  actorName: string;
  permissions: readonly Permission[];
};
type Executor = Pick<typeof db, 'execute'>;

export async function getBuiltInUserRole(executor: Executor = db) {
  const [row] = await executor.execute(sql`SELECT permissions, revision FROM built_in_role_overrides WHERE role_id = 'user'`);
  const stored = row?.permissions;
  const permissions: readonly Permission[] =
    Array.isArray(stored) && validCustomPermissions(stored) ? stored : defaultUserPermissions;
  return {
    id: 'user' as const,
    name: 'Uživatel',
    permissions,
    revision: row ? Number(row.revision) : 1,
    builtIn: true,
    editable: true,
    isCustomized: !samePermissions(permissions, defaultUserPermissions),
  };
}

export async function getAccess(userId: string, executor: Executor = db, sessionHash?: string): Promise<Access | null> {
  const sessionCheck = sessionHash ? sql`AND u.must_change_password = false AND EXISTS (
    SELECT 1 FROM auth_sessions s WHERE s.id = ${sessionHash} AND s.user_id = u.id
      AND s.kind = 'session' AND s.revoked_at IS NULL AND s.expires_at > now()
  )` : sql``;
  const [row] = await executor.execute(sql`
    SELECT u.role, u.access_role_id, u.full_name, u.email, r.name, r.permissions,
      bo.permissions AS user_override_permissions
    FROM users u
    LEFT JOIN access_roles r ON r.id::text = u.access_role_id AND r.retired_at IS NULL
    LEFT JOIN built_in_role_overrides bo ON bo.role_id = 'user' AND u.access_role_id = 'user'
    WHERE u.id = ${userId} AND u.disabled_at IS NULL ${sessionCheck}
  `);
  if (!row) return null;
  const actorName = String(row.full_name || '').trim() || String(row.email || '').trim() || 'Neznámý uživatel';
  if (row.role === 'admin') {
    return { roleId: 'admin', roleName: 'Správce', actorName, permissions: adminPermissions };
  }
  if (row.access_role_id === 'user') {
    const override = row.user_override_permissions;
    const permissions = Array.isArray(override) && validCustomPermissions(override)
      ? override
      : defaultUserPermissions;
    return { roleId: 'user', roleName: 'Uživatel', actorName, permissions };
  }
  const permissions = row.permissions;
  if (!row.name || !Array.isArray(permissions) || !validCustomPermissions(permissions)) return null;
  return { roleId: String(row.access_role_id), roleName: String(row.name), actorName, permissions };
}

export async function getSessionAccess(userId: string, sid: string | undefined, executor: Executor = db) {
  return sid ? getAccess(userId, executor, createHash('sha256').update(sid).digest('hex')) : null;
}

const rules: Record<string, Permission[]> = {};
function allow(method: string, prefix: string, routes: Record<string, Permission[]>) {
  for (const [path, keys] of Object.entries(routes)) rules[method + ' /api/' + prefix + path] = keys;
}
allow('GET', 'customers', { '': ['customers.read'], '/:id': ['customers.read'], '/:id/credit-ledger': ['customers.read', 'payments.read'] });
allow('POST', 'customers', { '': ['customers.create'] });
allow('PUT', 'customers', { '/:id': ['customers.edit'] });
allow('PATCH', 'customers', { '/:id/archive': ['customers.archive'], '/:id/restore': ['customers.archive'] });
for (const prefix of ['equipment', 'devices']) {
  allow('GET', prefix, { '': ['devices.read'], '/:id': ['devices.read'] });
  allow('POST', prefix, { '': ['devices.create'] });
  allow('PUT', prefix, { '/:id': ['devices.edit'] });
  allow('PATCH', prefix, { '/:id/archive': ['devices.archive'], '/:id/restore': ['devices.archive'] });
}
allow('GET', 'rentals', { '': ['rentals.read'], '/:id': ['rentals.read'], '/:id/schedules': ['rentals.read', 'schedules.read'] });
allow('POST', 'rentals', { '': ['rentals.create'] });
allow('PATCH', 'rentals', { '/:id': ['rentals.edit'] });
allow('GET', 'documents', { '': ['customers.read', 'rentals.read'], '/by-customer/:customerId': ['customers.read'], '/by-rental/:rentalId': ['rentals.read'], '/:id': ['customers.read', 'rentals.read'] });
allow('GET', 'billing', { '/periods': ['schedules.read'], '/preview-period': ['schedules.read'] });
allow('GET', 'finance', { '/transactions': ['payments.read'], '/refunds': ['payments.read'], '/allocations': ['payments.read', 'schedules.read', 'customers.read'], '/schedules': ['schedules.read'], '/customer-summary/:customerId': ['customers.read', 'schedules.read'], '/period-summary/:period': ['schedules.read'] });
allow('POST', 'finance', { '/cash-payments': ['payments.cash'], '/payments/:id/pair': ['payments.pair'] });
allow('POST', 'bank', { '/parse': ['gpc.preview'], '/commit': ['gpc.commit'] });
allow('GET', 'auth', { '/me': [] });
allow('POST', 'auth', { '/logout': [], '/profile': [], '/password': [], '/2fa/setup': [], '/2fa/enable': [], '/2fa/disable': [] });
allow('GET', 'settings', { '/operational': [] });

export function hasPermission(access: Access | undefined, permission: Permission) {
  return access?.roleId === 'admin' || access?.permissions.includes(permission) === true;
}

export function allowsRequest(request: FastifyRequest, access: Access) {
  if (access.roleId === 'admin') return true;
  const path = request.routeOptions.url?.replace(/\/$/, '');
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (method === 'GET' && ['/api/documents', '/api/documents/:id', '/api/documents/:id/content'].includes(path ?? '')) {
    return access.permissions.includes('customers.read') || access.permissions.includes('rentals.read');
  }
  const required = rules[method + ' ' + path];
  if (!required || !required.every(key => access.permissions.includes(key))) return false;
  const body = (request.body ?? {}) as Record<string, unknown>;
  if (method === 'POST' && path === '/api/customers') {
    return !body.variableSymbol && !body.vs && !body.bankAccount &&
      [body.bankAccounts, body.associatedAccounts].every(value => value == null || (Array.isArray(value) && value.length === 0));
  }
  if (method === 'POST' && path === '/api/finance/cash-payments' && body.receiptNumber !== undefined) return false;
  if (method === 'POST' && path === '/api/rentals') return allowsStandardRental(body);
  if (method === 'POST' && ['/api/devices', '/api/equipment'].includes(path!) && body.initialRental) {
    return hasPermission(access, 'rentals.create') && allowsStandardRental(body.initialRental);
  }
  if (method === 'POST' && path === '/api/bank/commit') {
    const payments = Array.isArray(body) ? body : body.payments;
    if (Array.isArray(payments) && payments.some(payment => payment?.status === 'MATCHED')) {
      return hasPermission(access, 'customers.read') && hasPermission(access, 'schedules.read');
    }
  }
  if (request.method === 'PUT' && ['/api/devices/:id', '/api/equipment/:id'].includes(path!)) {
    const allowed = Object.keys(body).every(key => ['name', 'type', 'description', 'monthlyPrice', 'rental'].includes(key));
    if (!allowed || !body.rental) return allowed;
    return access.permissions.includes('rentals.edit') && typeof body.rental === 'object'
      && Object.keys(body.rental).every(key => ['id', 'installationAddress', 'note'].includes(key));
  }
  if (request.method === 'PATCH' && path === '/api/rentals/:id') {
    return Object.keys(body).every(key => ['installationAddress', 'note'].includes(key));
  }
  return !(request.method === 'POST' && path === '/api/finance/payments/:id/pair' && body.rememberAccount);
}

function allowsStandardRental(input: unknown) {
  if (!input || typeof input !== 'object') return false;
  const rental = input as Record<string, unknown>;
  return rental.firstMonthMode !== 'free' && rental.allowBackfill !== true;
}

export async function logAccess(
  executor: Executor,
  actor: string,
  action: string,
  before: unknown,
  after: unknown,
  meta?: { actorRole?: string; actorName?: string; actorRoleName?: string; txId?: string },
) {
  const beforeJson = before === null || before === undefined ? null : JSON.stringify(before);
  const afterJson = after === null || after === undefined ? null : JSON.stringify(after);
  await executor.execute(sql`
    INSERT INTO audit_events(table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id, old_row, new_row)
    VALUES (
      'access_control',
      ${action},
      ${actor},
      coalesce(${meta?.actorRole ?? null}, nullif(current_setting('app.access_role', true), '')),
      coalesce(${meta?.actorName ?? null}, nullif(current_setting('app.actor_name', true), '')),
      coalesce(${meta?.actorRoleName ?? null}, nullif(current_setting('app.actor_role_name', true), '')),
      coalesce(
        nullif(${meta?.txId ?? ''}, '')::uuid,
        CASE
          WHEN nullif(current_setting('app.tx_id', true), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN current_setting('app.tx_id', true)::uuid
          ELSE NULL
        END
      ),
      ${beforeJson}::jsonb,
      ${afterJson}::jsonb
    )
  `);
}

export async function revokeAccessSessions(executor: Executor, userIds: string[]) {
  if (!userIds.length) return;
  await executor.execute(sql`UPDATE auth_sessions SET revoked_at = now()
    WHERE user_id::text IN (${sql.join(userIds.map(id => sql`${id}`), sql`,`)}) AND revoked_at IS NULL`);
}
