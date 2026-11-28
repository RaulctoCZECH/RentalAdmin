import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { adminPermissions, userPermissions, validCustomPermissions } from '../shared/access.js';
import { logAccess, revokeAccessSessions } from '../services/access.service.js';

const roleName = z.string().trim().min(2).max(80).refine(name => !['správce','uživatel'].includes(name.toLocaleLowerCase('cs')));
const roleBody = z.object({ name:roleName, permissions:z.array(z.string()).refine(validCustomPermissions) });
const roleId = z.union([z.literal('admin'), z.literal('user'), z.uuid()]);
const idBody = z.object({ id:z.uuid() });
const writeAccount = z.object({ roleId, deactivate:z.boolean().optional() });
const inviteAccount = z.object({ email:z.email().trim().toLowerCase(), fullName:z.string().trim().min(2).max(100), roleId });
export const invitationHash = (token:string) => createHash('sha256').update(token).digest('hex');

async function roleExists(id:string) {
  if (id === 'admin' || id === 'user') return true;
  const [role] = await db.execute(sql`SELECT id FROM access_roles WHERE id=${id} AND retired_at IS NULL`);
  return Boolean(role);
}

export default async function accessRoutes(app:FastifyInstance) {
  app.get('/',async () => {
    const roles = await db.execute(sql`SELECT id,name,permissions,revision FROM access_roles WHERE retired_at IS NULL ORDER BY lower(name)`);
    const accounts = await db.execute(sql`SELECT u.id,u.email,u.full_name AS "fullName",
      CASE WHEN u.role='admin' THEN 'admin' ELSE u.access_role_id END AS "roleId",
      CASE WHEN i.expires_at>now() THEN 'invited'
        WHEN u.disabled_at IS NOT NULL OR (u.role='cashier' AND u.access_role_id IS NULL) THEN 'inactive'
        ELSE 'active' END AS state
      FROM users u LEFT JOIN access_invitations i ON i.user_id=u.id ORDER BY lower(u.email)`);
    return { roles:[
      {id:'admin', name:'Správce', permissions:adminPermissions, builtIn:true},
      {id:'user', name:'Uživatel', permissions:userPermissions, builtIn:true}, ...roles
    ], accounts };
  });
  app.get('/audit',async () => db.execute(sql`SELECT e.id,e.table_name AS section,e.operation AS action,e.actor,
     u.full_name AS "actorName", e.actor_role AS "actorRole", e.created_at AS "createdAt",
     CASE WHEN e.table_name='access_control' THEN e.old_row END AS "before",
     CASE WHEN e.table_name='access_control' THEN e.new_row END AS "after",
     coalesce(e.new_row->>'id',e.old_row->>'id') AS "recordId",
     CASE WHEN e.table_name='bank_transactions' AND e.new_row->>'status'='cancelled'
       THEN e.new_row->>'pairing_reason'
       WHEN e.table_name IN ('schedule_adjustments','customer_credit_ledger') THEN e.new_row->>'note'
       WHEN e.table_name='access_control' THEN e.new_row->>'reason' END AS reason
     FROM audit_events e LEFT JOIN users u ON u.id::text=e.actor
     WHERE e.table_name IN ('access_control','app_settings','bank_transactions','schedule_adjustments','customer_credit_ledger','payment_allocations')
     ORDER BY e.id DESC LIMIT 100`));
  app.post('/roles',async (request,reply) => {
    const data = roleBody.safeParse(request.body);
    if (!data.success) return reply.code(400).send({error:'Zkontrolujte název, práva a jejich závislosti.'});
    const {name,permissions} = data.data;
    const [role] = await db.execute(sql`INSERT INTO access_roles(name,permissions) SELECT ${name}, ARRAY[${sql.join(permissions.map(key=>sql`${key}`),sql`,`)}]::text[]
      WHERE NOT EXISTS(SELECT 1 FROM access_roles WHERE lower(name)=lower(${name}) AND retired_at IS NULL)
      RETURNING id,name,permissions,revision`);
    if (!role) return reply.code(409).send({error:'Role s tímto názvem již existuje.'});
    await logAccess(db,request.user.userId,'ROLE_NEW',null,role);
    return reply.code(201).send(role);
  });
  app.put('/roles/:id',async (request,reply) => {
    const params = idBody.safeParse(request.params);
    const data = roleBody.extend({revision:z.number().int().positive()}).safeParse(request.body);
    if (!params.success || !data.success) return reply.code(400).send({error:'Zkontrolujte název, práva a jejich závislosti.'});
    const {id} = params.data;
    const {name,permissions,revision} = data.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190423)`);
    const [before] = await db.execute(sql`SELECT id,name,permissions,revision FROM access_roles WHERE id=${id} AND retired_at IS NULL`);
    if (!before || before.revision !== revision) return reply.code(409).send({error:'Role se změnila. Obnovte údaje.'});
    const [role] = await db.execute(sql`UPDATE access_roles SET name=${name},permissions=ARRAY[${sql.join(permissions.map(key=>sql`${key}`),sql`,`)}]::text[],revision=revision+1
      WHERE id=${id} AND NOT EXISTS(SELECT 1 FROM access_roles WHERE id<>${id} AND lower(name)=lower(${name}) AND retired_at IS NULL)
      RETURNING id,name,permissions,revision`);
    if (!role) return reply.code(409).send({error:'Role s tímto názvem již existuje.'});
    const changed = JSON.stringify([...(before.permissions as string[])].sort()) !== JSON.stringify([...permissions].sort());
    const affected = changed ? (await db.execute(sql`SELECT id FROM users WHERE access_role_id=${id}`)).map(row=>String(row.id)) : [];
    await revokeAccessSessions(db,affected);
    await logAccess(db,request.user.userId,'ROLE_EDIT',before,{...role,affected});
    return role;
  });
  app.delete('/roles/:id',async (request,reply) => {
    const params = idBody.safeParse(request.params);
    if (!params.success) return reply.code(400).send({error:'Vestavěné role nelze smazat.'});
    const {id} = params.data;
    const [assigned] = await db.execute(sql`SELECT id FROM users WHERE access_role_id=${id} LIMIT 1`);
    if (assigned) return reply.code(409).send({error:'Nejdřív přeřaďte všechny účty na jinou roli.'});
    const [role] = await db.execute(sql`UPDATE access_roles SET retired_at=now() WHERE id=${id} AND retired_at IS NULL
       RETURNING id,name,permissions,revision`);
    if (!role) return reply.code(404).send({error:'Role nebyla nalezena.'});
    await logAccess(db,request.user.userId,'ROLE_DROP',role,null);
    return {id};
  });
  app.patch('/accounts/:id',async (request,reply) => {
    const params = idBody.safeParse(request.params);
    const data = writeAccount.safeParse(request.body);
    if (!params.success || !data.success || !await roleExists(data.data.roleId)) return reply.code(400).send({error:'Vyberte platný účet a roli.'});
    const {id} = params.data;
    const {roleId:next,deactivate} = data.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190423)`);
    const [before] = await db.execute(sql`SELECT id,role,access_role_id,disabled_at,credentials_verified_at FROM users WHERE id=${id} FOR UPDATE`);
    if (!before) return reply.code(404).send({error:'Účet nebyl nalezen.'});
    if (before.role==='cashier' && !before.access_role_id) {
      return reply.code(409).send({error:'Historický účet nejprve aktivujte pozvánkou pro roli Uživatel.'});
    }
    if (before.role==='admin' && before.disabled_at===null && (next!=='admin' || deactivate)) {
      const [other] = await db.execute(sql`SELECT id FROM users WHERE role='admin' AND disabled_at IS NULL AND id<>${id} LIMIT 1`);
      if (!other) return reply.code(409).send({error:'Musí zůstat alespoň jeden aktivní Správce.'});
    }
    const disable = Boolean(deactivate || before.disabled_at || (before.role==='cashier' && !before.access_role_id));
    const [after] = await db.execute(sql`UPDATE users SET role=${next==='admin'?'admin':'cashier'}::user_role,
      access_role_id=${next==='admin'?null:next},disabled_at=CASE WHEN ${disable} THEN coalesce(disabled_at,now()) ELSE NULL END,
      updated_at=now() WHERE id=${id} RETURNING id,role,access_role_id,disabled_at`);
    if (deactivate) await db.execute(sql`DELETE FROM access_invitations WHERE user_id=${id}`);
    await revokeAccessSessions(db,[id]);
    await logAccess(db,request.user.userId,deactivate?'DEACTIVATE':'ASSIGN',before,after);
    return after;
  });
  app.post('/invitations',async (request,reply) => {
    const data = inviteAccount.safeParse(request.body);
    if (!data.success || !await roleExists(data.data.roleId)) return reply.code(400).send({error:'Zkontrolujte údaje pozvánky.'});
    const {email,fullName,roleId:next} = data.data;
    await db.execute(sql`SELECT pg_advisory_xact_lock(73190423)`);
    const [before] = await db.execute(sql`SELECT id,role,access_role_id,disabled_at FROM users WHERE lower(email)=${email} FOR UPDATE`);
    if (before && !before.disabled_at && (before.role==='admin' || before.access_role_id)) return reply.code(409).send({error:'Tento účet je již aktivní.'});
    if (before?.role==='cashier' && !before.access_role_id && next!=='user') {
      return reply.code(409).send({error:'Historický účet nejprve pozvěte jako Uživatele.'});
    }
    const [account] = before
      ? await db.execute(sql`UPDATE users SET full_name=${fullName},role=${next==='admin'?'admin':'cashier'}::user_role,
        access_role_id=${next==='admin'?null:next},disabled_at=now() WHERE id=${before.id} RETURNING id`)
      : await db.execute(sql`INSERT INTO users(email,full_name,password_hash,role,access_role_id,disabled_at)
        VALUES (${email},${fullName},'!invited',${next==='admin'?'admin':'cashier'}::user_role,${next==='admin'?null:next},now()) RETURNING id`);
    const token = randomBytes(32).toString('base64url');
    await db.execute(sql`INSERT INTO access_invitations(user_id,token_hash,expires_at) VALUES (${account.id},${invitationHash(token)},now()+interval '24 hours')
      ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`);
    await revokeAccessSessions(db,[String(account.id)]);
    await logAccess(db,request.user.userId,'INVITE',before??null,{id:account.id,roleId:next});
    return {token};
  });
}
