import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { db } from '../db/index.js';
import { adminPermissions, userPermissions, validCustomPermissions, type Permission } from '../shared/access.js';

export type Access = { roleId: string; roleName: string; permissions: readonly Permission[] };
type Executor = Pick<typeof db, 'execute'>;

export async function getAccess(userId: string, executor: Executor = db, sessionHash?: string): Promise<Access | null> {
  const sessionCheck = sessionHash ? sql`AND EXISTS (
    SELECT 1 FROM auth_sessions s WHERE s.id=${sessionHash} AND s.user_id=u.id
      AND s.kind='session' AND s.revoked_at IS NULL AND s.expires_at>now()
  )` : sql``;
  const [row] = await executor.execute(sql`SELECT u.role, u.access_role_id, r.name, r.permissions
    FROM users u LEFT JOIN access_roles r ON r.id::text = u.access_role_id AND r.retired_at IS NULL
    WHERE u.id = ${userId} AND u.disabled_at IS NULL ${sessionCheck}`);
  if (!row) return null;
  if (row.role === 'admin') return { roleId:'admin', roleName:'Správce', permissions:adminPermissions };
  if (row.access_role_id === 'user') return { roleId:'user', roleName:'Uživatel', permissions:userPermissions };
  const permissions = row.permissions;
  if (!row.name || !Array.isArray(permissions) || !validCustomPermissions(permissions)) return null;
  return { roleId:String(row.access_role_id), roleName:String(row.name), permissions };
}

export async function getSessionAccess(userId: string, sid: string | undefined, executor: Executor = db) {
  return sid ? getAccess(userId, executor, createHash('sha256').update(sid).digest('hex')) : null;
}

const rules: Record<string, Permission[]> = {};
function allow(method: string, prefix: string, routes: Record<string, Permission[]>) {
  for (const [path, keys] of Object.entries(routes)) rules[method+' /api/'+prefix+path] = keys;
}
allow('GET','customers',{'':['customers.read'],'/:id':['customers.read'],'/:id/credit-ledger':['customers.read','payments.read']});
allow('POST','customers',{'':['customers.create']});
allow('PUT','customers',{'/:id':['customers.edit']});
allow('PATCH','customers',{'/:id/archive':['customers.archive'],'/:id/restore':['customers.archive']});
for (const prefix of ['equipment','devices']) {
  allow('GET',prefix,{'':['devices.read'],'/:id':['devices.read']});
  allow('POST',prefix,{'':['devices.create']});
  allow('PUT',prefix,{'/:id':['devices.edit']});
  allow('PATCH',prefix,{'/:id/archive':['devices.archive'],'/:id/restore':['devices.archive']});
}
allow('GET','rentals',{'':['rentals.read'],'/:id':['rentals.read'],'/:id/schedules':['rentals.read','schedules.read']});
allow('POST','rentals',{'':['rentals.create']});
allow('PATCH','rentals',{'/:id':['rentals.edit']});
allow('GET','documents',{'':['customers.read','rentals.read'],'/by-customer/:customerId':['customers.read'],'/by-rental/:rentalId':['rentals.read'],'/:id':['customers.read','rentals.read']});
allow('GET','billing',{'/periods':['schedules.read'],'/preview-period':['schedules.read']});
allow('GET','finance',{'/transactions':['payments.read'],'/allocations':['payments.read','schedules.read','customers.read'],'/schedules':['schedules.read'],'/customer-summary/:customerId':['customers.read','payments.read'],'/period-summary/:period':['schedules.read']});
allow('POST','finance',{'/cash-payments':['payments.cash'],'/payments/:id/pair':['payments.pair']});
allow('POST','bank',{'/parse':['gpc.preview'],'/commit':['gpc.commit']});
allow('GET','auth',{'/me':[]});
allow('POST','auth',{'/logout':[],'/profile':[],'/password':[],'/2fa/setup':[],'/2fa/enable':[],'/2fa/disable':[]});

export function allowsRequest(request: FastifyRequest, access: Access) {
  if (access.roleId === 'admin') return true;
  const path = request.routeOptions.url?.replace(/\/$/, '');
  const required = rules[request.method+' '+path];
  if (!required || !required.every(key => access.permissions.includes(key))) return false;
  const body = (request.body ?? {}) as Record<string, unknown>;
  if (request.method === 'POST' && ['/api/devices','/api/equipment'].includes(path!) && body.initialRental) {
    return access.permissions.includes('rentals.create');
  }
  if (request.method === 'PUT' && ['/api/devices/:id','/api/equipment/:id'].includes(path!)) {
    const allowed = Object.keys(body).every(key => ['name','type','description','monthlyPrice','rental'].includes(key));
    if (!allowed || !body.rental) return allowed;
    return access.permissions.includes('rentals.edit') && typeof body.rental === 'object'
      && Object.keys(body.rental).every(key => ['id','installationAddress','note'].includes(key));
  }
  if (request.method === 'PATCH' && path === '/api/rentals/:id') {
    return Object.keys(body).every(key => ['installationAddress','note'].includes(key));
  }
  return !(request.method === 'POST' && path === '/api/finance/payments/:id/pair' && body.rememberAccount);
}

export async function logAccess(executor:Executor, actor:string, action:string, before:unknown, after:unknown) {
  await executor.execute(sql`INSERT INTO audit_events(table_name,operation,actor,actor_role,old_row,new_row)
    VALUES ('access_control',${action},${actor},nullif(current_setting('app.access_role',true),''),${JSON.stringify(before)}::jsonb,${JSON.stringify(after)}::jsonb)`);
}

export async function revokeAccessSessions(executor:Executor, userIds:string[]) {
  if (!userIds.length) return;
  await executor.execute(sql`UPDATE auth_sessions SET revoked_at=now()
    WHERE user_id::text IN (${sql.join(userIds.map(id=>sql`${id}`),sql`,`)}) AND revoked_at IS NULL`);
}
