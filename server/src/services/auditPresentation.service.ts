import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { permissionLabel } from '../shared/access.js';

export type AuditCategory = 'accounts' | 'payments' | 'adjustments' | 'organization';

export interface AuditChangeDiff {
  label: string;
  before: string | null;
  after: string | null;
}

export interface ReadableAuditEvent {
  id: number;
  eventNumber: number;
  category: AuditCategory;
  categoryLabel: string;
  createdAt: string;
  actorName: string;
  actorRoleName: string | null;
  summary: string;
  targetLabel: string | null;
  reason: string | null;
  changes: AuditChangeDiff[];
}

export interface AuditFeedResponse {
  items: ReadableAuditEvent[];
  nextCursor: number | null;
  hasMore: boolean;
}

interface RawAuditRow {
  id: number;
  tableName: string;
  operation: string;
  actor: string;
  actorRole: string | null;
  actorName: string | null;
  actorRoleName: string | null;
  txId: string | null;
  oldRow: Record<string, unknown> | null;
  newRow: Record<string, unknown> | null;
  createdAt: string;
}

interface Lookups {
  users: Map<string, { fullName: string; email: string; disabled: boolean }>;
  roles: Map<string, string>;
  customers: Map<string, string>;
  schedules: Map<string, { period: string; customerId: string; equipmentName: string | null }>;
  rentals: Map<string, { equipmentName: string | null; customerName: string | null }>;
  transactions: Map<string, {
    receiptNumber: string | null;
    paymentType: string | null;
    amount: string | null;
    vs: string | null;
    customerId: string | null;
  }>;
}

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const PREFIXED_ID_RE = /\b(?:TX-CASH|TXN|ALLOC|GPC)-[0-9a-f-]{16,}\b/gi;
const LONG_HEX_RE = /\b[0-9a-f]{32,}\b/gi;
const TABLE_NAME_RE = /\b(?:audit_events|access_control|access_roles|access_invitations|built_in_role_overrides|auth_sessions|auth_rate_limits|app_settings|app_users|bank_transactions|payment_allocations|payment_schedules|schedule_adjustments|customer_credit_ledger|customer_bank_accounts|customers|equipment|rentals|documents|users)\b/g;
const SQL_OP_RE = /\b(?:INSERT|UPDATE|DELETE)\b/g;

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  accounts: 'Účty a role',
  payments: 'Platby a párování',
  adjustments: 'Kredit, storna a slevy',
  organization: 'Organizace a doklady',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paired: 'Spárováno',
  partially_allocated: 'Částečně přiřazeno',
  requires_confirmation: 'K potvrzení',
  unassigned: 'K vyřízení',
  cancelled: 'Stornováno',
};

const MONTHS = ['Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen', 'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'];

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function formatCzk(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0 Kč';
  return `${new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(Math.abs(n)))} Kč`;
}

function formatPeriodCs(period: string | null | undefined): string {
  if (!period) return '';
  if (period === 'ODKUP') return 'Odkup';
  const [year, month] = period.split('-');
  const idx = Number(month) - 1;
  return year && idx >= 0 && idx < 12 ? `${MONTHS[idx]} ${year}` : period;
}

function paymentStatusCs(status: string | null | undefined): string {
  if (!status) return 'Neznámý stav';
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

function czechAccountCount(count: number): string {
  const n = Math.abs(Math.trunc(count));
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${n} účtů`;
  if (mod10 === 1) return `${n} účet`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} účty`;
  return `${n} účtů`;
}

export function sanitizeAuditText(text: string): string {
  return text
    .replace(PREFIXED_ID_RE, 'interní záznam')
    .replace(UUID_RE, 'interní záznam')
    .replace(LONG_HEX_RE, 'interní záznam')
    .replace(TABLE_NAME_RE, 'záznam')
    .replace(SQL_OP_RE, 'změna')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeNullable(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = sanitizeAuditText(text);
  return cleaned || null;
}

function cleanUserNote(raw: string | null | undefined, lookups: Lookups): { reason: string | null; embeddedActorId?: string } {
  const text = (raw ?? '').trim();
  if (!text) return { reason: null };

  const legacyCancel = /^PPD stornováno uživatelem ([0-9a-f-]{36}) dne /i.exec(text);
  if (legacyCancel) {
    return { reason: null, embeddedActorId: legacyCancel[1] };
  }

  let cleaned = text
    .replace(/^Poznámka ke stornu:\s*/i, '')
    .replace(/^Odpárováno uživatelem:\s*/i, '')
    .replace(/^Vráceno hotově;\s*/i, '')
    .trim();

  if (!cleaned) return { reason: null };

  cleaned = cleaned.replace(/Kredit z (odpuštěného|poměrného) vyúčtování pronájmu ([0-9a-f-]{36})/gi, (_, kind: string, rentalId: string) => {
    const rental = lookups.rentals.get(rentalId);
    if (rental?.equipmentName && rental?.customerName) {
      return `Kredit z ${kind} vyúčtování pronájmu (${rental.equipmentName}, ${rental.customerName})`;
    }
    if (rental?.equipmentName) return `Kredit z ${kind} vyúčtování pronájmu (${rental.equipmentName})`;
    return `Kredit z ${kind} vyúčtování pronájmu`;
  });

  cleaned = cleaned.replace(/PPD PPD-\d{4}-([0-9a-f-]{36})(.*)/gi, (_, __, suffix: string) => {
    return `Pokladní doklad${suffix}`;
  });

  cleaned = cleaned.replace(/Přeplatek z platby ((?:TX-CASH|TXN)-[0-9a-f-]{36}|GPC-[0-9a-f]{20,})/gi, (_, txId: string) => {
    const tx = lookups.transactions.get(txId);
    if (tx?.receiptNumber) return `Přeplatek z dokladu ${tx.receiptNumber}`;
    if (tx?.vs) return `Přeplatek z platby (VS ${tx.vs})`;
    return 'Přeplatek z platby';
  });

  return { reason: sanitizeNullable(cleaned) };
}

async function loadLookups(rows: RawAuditRow[]): Promise<Lookups> {
  const userIds = new Set<string>();
  const roleIds = new Set<string>();
  const customerIds = new Set<string>();
  const scheduleIds = new Set<string>();
  const rentalIds = new Set<string>();
  const txIds = new Set<string>();

  for (const row of rows) {
    if (/^[0-9a-f-]{36}$/i.test(row.actor)) userIds.add(row.actor);
    if (row.actorRole && /^[0-9a-f-]{36}$/i.test(row.actorRole)) roleIds.add(row.actorRole);
    for (const payload of [row.oldRow, row.newRow]) {
      if (!payload) continue;
      for (const key of ['id', 'user_id', 'cancelled_by', 'created_by']) {
        const val = str(payload[key]);
        if (/^[0-9a-f-]{36}$/i.test(val)) userIds.add(val);
      }
      if (Array.isArray(payload.affected)) {
        for (const item of payload.affected) {
          if (typeof item === 'string' && /^[0-9a-f-]{36}$/i.test(item)) userIds.add(item);
        }
      }
      for (const key of ['roleId', 'access_role_id']) {
        const val = str(payload[key]);
        if (/^[0-9a-f-]{36}$/i.test(val)) roleIds.add(val);
      }
      if (row.tableName === 'access_control' && /^ROLE_/.test(row.operation) && /^[0-9a-f-]{36}$/i.test(str(payload.id))) {
        roleIds.add(str(payload.id));
      }
      const cust = str(payload.customer_id);
      if (cust) customerIds.add(cust);
      const sch = str(payload.schedule_id) || str(payload.payment_schedule_id);
      if (/^[0-9a-f-]{36}$/i.test(sch)) scheduleIds.add(sch);
      const rId = str(payload.rental_id);
      if (/^[0-9a-f-]{36}$/i.test(rId)) rentalIds.add(rId);
      const txRef = str(payload.bank_transaction_id) || str(payload.payment_id) || (row.tableName === 'bank_transactions' ? str(payload.id) : '');
      if (txRef) txIds.add(txRef);
      if (row.tableName === 'access_control' && (row.operation === 'UNPAIR' || row.operation === 'GPC_COMMIT')) {
        const ref = str(payload.id);
        if (ref) txIds.add(ref);
      }
      for (const noteField of [payload.note, payload.pairing_reason, payload.reason]) {
        const noteText = str(noteField);
        if (!noteText) continue;
        const cancelMatch = /PPD stornováno uživatelem ([0-9a-f-]{36})/i.exec(noteText);
        if (cancelMatch) userIds.add(cancelMatch[1]);
        const rentalMatch = /vyúčtování pronájmu ([0-9a-f-]{36})/i.exec(noteText);
        if (rentalMatch) rentalIds.add(rentalMatch[1]);
        const txMatch = /Přeplatek z platby ((?:TX-CASH|TXN)-[0-9a-f-]{36}|GPC-[0-9a-f]{20,})/i.exec(noteText);
        if (txMatch) txIds.add(txMatch[1]);
      }
    }
  }

  const usersMap = new Map<string, { fullName: string; email: string; disabled: boolean }>();
  if (userIds.size) {
    const uRows = await db.execute(sql`
      SELECT id, full_name, email, disabled_at FROM users
      WHERE id::text IN (${sql.join([...userIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const u of uRows) {
      usersMap.set(String(u.id), {
        fullName: String(u.full_name ?? '').trim(),
        email: String(u.email ?? '').trim(),
        disabled: u.disabled_at !== null && u.disabled_at !== undefined,
      });
    }
  }

  const rolesMap = new Map<string, string>([
    ['admin', 'Správce'],
    ['user', 'Uživatel'],
  ]);
  if (roleIds.size) {
    const rRows = await db.execute(sql`
      SELECT id, name FROM access_roles
      WHERE id::text IN (${sql.join([...roleIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const r of rRows) rolesMap.set(String(r.id), String(r.name));
  }

  const schedulesMap = new Map<string, { period: string; customerId: string; equipmentName: string | null }>();
  if (scheduleIds.size) {
    const sRows = await db.execute(sql`
      SELECT s.id, s.period, s.customer_id, e.name AS equipment_name
      FROM payment_schedules s
      LEFT JOIN rentals r ON r.id = s.rental_id
      LEFT JOIN equipment e ON e.id = r.equipment_id
      WHERE s.id::text IN (${sql.join([...scheduleIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const s of sRows) {
      const custId = String(s.customer_id ?? '');
      if (custId) customerIds.add(custId);
      schedulesMap.set(String(s.id), {
        period: String(s.period ?? ''),
        customerId: custId,
        equipmentName: s.equipment_name ? String(s.equipment_name) : null,
      });
    }
  }

  const transactionsMap = new Map<string, { receiptNumber: string | null; paymentType: string | null; amount: string | null; vs: string | null; customerId: string | null }>();
  if (txIds.size) {
    const tRows = await db.execute(sql`
      SELECT id, receipt_number, payment_type, amount, vs, customer_id
      FROM bank_transactions
      WHERE id IN (${sql.join([...txIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const t of tRows) {
      const custId = t.customer_id ? String(t.customer_id) : null;
      if (custId) customerIds.add(custId);
      transactionsMap.set(String(t.id), {
        receiptNumber: t.receipt_number ? String(t.receipt_number) : null,
        paymentType: t.payment_type ? String(t.payment_type) : null,
        amount: t.amount != null ? String(t.amount) : null,
        vs: t.vs ? String(t.vs) : null,
        customerId: custId,
      });
    }
  }

  const customersMap = new Map<string, string>();
  if (customerIds.size) {
    const cRows = await db.execute(sql`
      SELECT id, name FROM customers
      WHERE id IN (${sql.join([...customerIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const c of cRows) customersMap.set(String(c.id), String(c.name));
  }

  const rentalsMap = new Map<string, { equipmentName: string | null; customerName: string | null }>();
  if (rentalIds.size) {
    const rRows = await db.execute(sql`
      SELECT r.id, e.name AS equipment_name, c.name AS customer_name
      FROM rentals r
      LEFT JOIN equipment e ON e.id = r.equipment_id
      LEFT JOIN customers c ON c.id = r.customer_id
      WHERE r.id::text IN (${sql.join([...rentalIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const r of rRows) {
      rentalsMap.set(String(r.id), {
        equipmentName: r.equipment_name ? String(r.equipment_name) : null,
        customerName: r.customer_name ? String(r.customer_name) : null,
      });
    }
  }

  return { users: usersMap, roles: rolesMap, customers: customersMap, schedules: schedulesMap, rentals: rentalsMap, transactions: transactionsMap };
}

function resolveActor(row: RawAuditRow, lookups: Lookups, fallbackUserId?: string): { actorName: string; actorRoleName: string | null } {
  const actor = row.actor;
  if (actor === 'system') {
    return { actorName: 'Systém (automatická operace)', actorRoleName: null };
  }
  if (actor.startsWith('operator:')) {
    return { actorName: 'Správce serveru (servisní zásah)', actorRoleName: null };
  }
  const storedName = row.actorName?.trim();
  const storedRoleName = row.actorRoleName?.trim() || (row.actorRole ? (lookups.roles.get(row.actorRole) ?? null) : null);
  if (storedName) {
    return { actorName: storedName, actorRoleName: storedRoleName };
  }
  const userLookup = lookups.users.get(actor) ?? (fallbackUserId ? lookups.users.get(fallbackUserId) : undefined);
  if (userLookup) {
    const label = userLookup.fullName || userLookup.email || 'Neznámý uživatel';
    return {
      actorName: userLookup.disabled ? `${label} (neaktivní účet)` : label,
      actorRoleName: storedRoleName,
    };
  }
  return { actorName: 'Neznámý aktér (historický záznam)', actorRoleName: storedRoleName };
}

function paymentLabel(txId: string | null, rowData: Record<string, unknown> | null, lookups: Lookups): string {
  const fromTx = txId ? lookups.transactions.get(txId) : undefined;
  const receipt = str(rowData?.receipt_number) || fromTx?.receiptNumber;
  if (receipt) return `doklad ${receipt}`;
  const vs = str(rowData?.vs) || fromTx?.vs;
  const type = str(rowData?.payment_type) || fromTx?.paymentType;
  if (type === 'cash') return 'hotovostní platbu';
  if (vs) return `bankovní platbu (VS ${vs})`;
  return 'bankovní platbu';
}

function customerNameFor(customerId: string | null | undefined, rowData: Record<string, unknown> | null, lookups: Lookups): string | null {
  if (customerId && lookups.customers.has(customerId)) return lookups.customers.get(customerId)!;
  const snapshot = asObj(rowData?.receipt_snapshot);
  const payerName = str(snapshot?.payerName);
  if (payerName) return payerName;
  const counterName = str(rowData?.counter_account_name);
  return counterName || null;
}

function txRefOf(row: RawAuditRow): string | null {
  const src = row.newRow ?? row.oldRow;
  if (!src) return null;
  if (row.tableName === 'bank_transactions') return str(src.id) || null;
  if (row.tableName === 'payment_allocations') return str(src.bank_transaction_id) || null;
  if (row.tableName === 'customer_credit_ledger') return str(src.payment_id) || null;
  if (row.tableName === 'access_control' && row.operation === 'UNPAIR') return str(src.id) || null;
  return null;
}

function formatRolePermissionList(perms: unknown): string {
  if (!Array.isArray(perms) || perms.length === 0) return 'Žádná oprávnění';
  return perms.map(item => permissionLabel(String(item))).join(', ');
}

function presentAccessControl(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const before = row.oldRow ?? {};
  const after = row.newRow ?? {};
  const eventNumber = row.id;

  const targetUser = lookups.users.get(str(after.id) || str(before.id));
  const targetName =
    str(after.targetName) ||
    str(before.targetName) ||
    targetUser?.fullName ||
    targetUser?.email ||
    str(after.email) ||
    str(before.email) ||
    'Neznámý účet';

  const prevRoleName =
    str(before.roleName) ||
    (before.roleId ? lookups.roles.get(str(before.roleId)) : '') ||
    (before.role === 'admin' ? 'Správce' : before.access_role_id ? lookups.roles.get(str(before.access_role_id)) : '') ||
    'Původní hodnota není zaznamenána';
  const nextRoleName =
    str(after.roleName) ||
    (after.roleId ? lookups.roles.get(str(after.roleId)) : '') ||
    (after.role === 'admin' ? 'Správce' : after.access_role_id ? lookups.roles.get(str(after.access_role_id)) : '') ||
    'Neznámá role';

  let summary = `${actorName} provedl správu přístupu.`;
  let targetLabel: string | null = targetName;
  let reason: string | null = null;
  const changes: AuditChangeDiff[] = [];

  switch (row.operation) {
    case 'ACCOUNT_CREATE': {
      summary = `${actorName} založil účet „${targetName}“ s rolí „${nextRoleName}“.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Role účtu', before: null, after: nextRoleName });
      changes.push({ label: 'Počáteční heslo', before: null, after: 'Vydáno jednorázově (platnost 24 h)' });
      break;
    }
    case 'ACCOUNT_ACTIVATE': {
      summary = `${actorName} aktivoval účet „${targetName}“ s rolí „${nextRoleName}“.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Role účtu', before: prevRoleName, after: nextRoleName });
      changes.push({ label: 'Stav účtu', before: 'Neaktivní', after: 'Čeká na první přihlášení' });
      break;
    }
    case 'PASSWORD_RESET': {
      summary = `${actorName} vydal nové počáteční heslo pro účet „${targetName}“.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Přístupové heslo', before: 'Dosavadní heslo', after: 'Nové jednorázové heslo (24 h)' });
      break;
    }
    case 'PASSWORD_ACTIVATED': {
      summary = `${actorName} dokončil první přihlášení a nastavil vlastní heslo.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Stav účtu', before: 'Čeká na první přihlášení', after: 'Aktivní' });
      break;
    }
    case 'ASSIGN':
    case 'ACCOUNT_ROLE_CHANGE': {
      summary = `${actorName} změnil roli účtu „${targetName}“ z „${prevRoleName}“ na „${nextRoleName}“.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Role účtu', before: prevRoleName, after: nextRoleName });
      break;
    }
    case 'DEACTIVATE': {
      summary = `${actorName} deaktivoval účet „${targetName}“.`;
      targetLabel = str(after.email) ? `${targetName} (${str(after.email)})` : targetName;
      changes.push({ label: 'Stav účtu', before: 'Aktivní', after: 'Neaktivní' });
      break;
    }
    case 'INVITE': {
      summary = `${actorName} připravil historickou pozvánku k účtu s rolí „${nextRoleName}“.`;
      targetLabel = targetName;
      changes.push({ label: 'Role pozvánky', before: null, after: nextRoleName });
      break;
    }
    case 'ACCEPT': {
      summary = `${actorName} přijal pozvánku a aktivoval účet.`;
      targetLabel = targetName;
      changes.push({ label: 'Stav účtu', before: 'Pozván', after: 'Aktivní' });
      break;
    }
    case 'ROLE_NEW': {
      const rName = str(after.name) || 'Nová role';
      summary = `${actorName} vytvořil roli „${rName}“.`;
      targetLabel = rName;
      changes.push({ label: 'Oprávnění', before: null, after: formatRolePermissionList(after.permissions) });
      break;
    }
    case 'ROLE_RESET': {
      const rName = str(after.name) || 'Uživatel';
      const count = typeof after.affectedCount === 'number'
        ? after.affectedCount
        : Array.isArray(after.affected) ? after.affected.length : 0;
      summary = `${actorName} obnovil výchozí oprávnění role „${rName}“. Změna se týká ${czechAccountCount(count)}.`;
      targetLabel = rName;
      const added = Array.isArray(after.addedPermissions) ? after.addedPermissions : [];
      const removed = Array.isArray(after.removedPermissions) ? after.removedPermissions : [];
      if (added.length) changes.push({ label: 'Přidaná oprávnění', before: null, after: formatRolePermissionList(added) });
      if (removed.length) changes.push({ label: 'Odebraná oprávnění', before: formatRolePermissionList(removed), after: null });
      changes.push({ label: 'Dotčené účty', before: null, after: czechAccountCount(count) });
      break;
    }
    case 'ROLE_EDIT': {
      const rName = str(after.name) || str(before.name) || lookups.roles.get(str(after.id)) || 'Role';
      const oldName = str(before.name);
      const count = typeof after.affectedCount === 'number'
        ? after.affectedCount
        : Array.isArray(after.affected) ? after.affected.length : 0;
      const beforePerms = Array.isArray(before.permissions) ? before.permissions.map(String) : [];
      const afterPerms = Array.isArray(after.permissions) ? after.permissions.map(String) : [];
      const added = Array.isArray(after.addedPermissions)
        ? after.addedPermissions.map(String)
        : afterPerms.filter(p => !beforePerms.includes(p));
      const removed = Array.isArray(after.removedPermissions)
        ? after.removedPermissions.map(String)
        : beforePerms.filter(p => !afterPerms.includes(p));

      if (added.length === 1 && removed.length === 0) {
        summary = `${actorName} přidal roli „${rName}“ oprávnění „${permissionLabel(added[0])}“. Změna se týká ${czechAccountCount(count)}.`;
      } else if (removed.length === 1 && added.length === 0) {
        summary = `${actorName} odebral roli „${rName}“ oprávnění „${permissionLabel(removed[0])}“. Změna se týká ${czechAccountCount(count)}.`;
      } else {
        summary = `${actorName} upravil roli „${rName}“. Změna se týká ${czechAccountCount(count)}.`;
      }
      targetLabel = rName;
      if (oldName && oldName !== rName) {
        changes.push({ label: 'Název role', before: oldName, after: rName });
      }
      if (added.length) changes.push({ label: 'Přidaná oprávnění', before: null, after: formatRolePermissionList(added) });
      if (removed.length) changes.push({ label: 'Odebraná oprávnění', before: formatRolePermissionList(removed), after: null });
      changes.push({ label: 'Dotčené účty', before: null, after: czechAccountCount(count) });
      break;
    }
    case 'ROLE_DROP': {
      const rName = str(before.name) || lookups.roles.get(str(before.id)) || 'Role';
      summary = `${actorName} smazal roli „${rName}“.`;
      targetLabel = rName;
      changes.push({ label: 'Stav role', before: 'Aktivní', after: 'Smazaná' });
      break;
    }
    case 'UNPAIR': {
      const txId = str(after.id);
      const txInfo = txId ? lookups.transactions.get(txId) : undefined;
      const cust = txInfo?.customerId ? lookups.customers.get(txInfo.customerId) : null;
      const cleaned = cleanUserNote(str(after.reason), lookups);
      summary = `${actorName} odpároval ${paymentLabel(txId, null, lookups)}${txInfo?.amount ? ` (${formatCzk(txInfo.amount)})` : ''}.`;
      targetLabel = cust || (txInfo?.vs ? `VS ${txInfo.vs}` : null);
      reason = cleaned.reason;
      break;
    }
    case 'GPC_COMMIT': {
      const committed = Number(after.committed ?? 0);
      const matched = Number(after.matched ?? 0);
      const unmatched = Number(after.unmatched ?? 0);
      const duplicates = Number(after.duplicates ?? 0);
      summary = `${actorName} zaúčtoval bankovní výpis GPC (${committed} ${committed === 1 ? 'platba' : committed >= 2 && committed <= 4 ? 'platby' : 'plateb'}).`;
      targetLabel = `Spárováno: ${matched}, k vyřízení: ${unmatched}`;
      changes.push({ label: 'Zaúčtované platby', before: null, after: String(committed) });
      changes.push({ label: 'Spárováno / K vyřízení', before: null, after: `${matched} / ${unmatched}` });
      if (duplicates > 0) changes.push({ label: 'Přeskočené duplicity', before: null, after: String(duplicates) });
      break;
    }
  }

  return {
    id: eventNumber,
    eventNumber,
    category: row.operation === 'UNPAIR' || row.operation === 'GPC_COMMIT' ? 'payments' : 'accounts',
    categoryLabel: CATEGORY_LABELS[row.operation === 'UNPAIR' || row.operation === 'GPC_COMMIT' ? 'payments' : 'accounts'],
    createdAt: row.createdAt,
    actorName: sanitizeAuditText(actorName),
    actorRoleName: sanitizeNullable(actorRoleName),
    summary: sanitizeAuditText(summary),
    targetLabel: sanitizeNullable(targetLabel),
    reason: sanitizeNullable(reason),
    changes: changes.map(c => ({
      label: sanitizeAuditText(c.label),
      before: sanitizeNullable(c.before),
      after: sanitizeNullable(c.after),
    })),
  };
}

const APP_SETTINGS_FIELDS: Array<[string, string, (val: unknown) => string]> = [
  ['company_name', 'Název společnosti', v => str(v) || '—'],
  ['ico', 'IČO', v => str(v) || '—'],
  ['dic', 'DIČ', v => str(v) || '—'],
  ['address', 'Adresa společnosti', v => str(v) || '—'],
  ['contact_email', 'Kontaktní e-mail', v => str(v) || '—'],
  ['contact_phone', 'Kontaktní telefon', v => str(v) || '—'],
  ['bank_account', 'Bankovní účet', v => str(v) || '—'],
  ['bank_code', 'Kód banky', v => str(v) || '—'],
  ['receipt_prefix', 'Prefix dokladů', v => str(v) || '—'],
  ['default_due_days', 'Výchozí splatnost (dny)', v => String(v ?? '—')],
  ['overdue_grace_days', 'Tolerance po splatnosti (dny)', v => String(v ?? '—')],
  ['auto_pair_by_name', 'Automatické párování dle jména', v => (v ? 'Zapnuto' : 'Vypnuto')],
  ['allow_partial_payments', 'Povolit částečné úhrady', v => (v ? 'Zapnuto' : 'Vypnuto')],
];

function presentAppSettings(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const oldRow = row.oldRow ?? {};
  const newRow = row.newRow ?? {};
  const changes: AuditChangeDiff[] = [];
  for (const [col, label, format] of APP_SETTINGS_FIELDS) {
    const prev = oldRow[col];
    const next = newRow[col];
    if (row.operation === 'INSERT') {
      if (next !== null && next !== undefined && str(next) !== '') {
        changes.push({ label, before: 'Nenastaveno', after: format(next) });
      }
    } else if (JSON.stringify(prev ?? null) !== JSON.stringify(next ?? null)) {
      changes.push({ label, before: format(prev), after: format(next) });
    }
  }
  return {
    id: row.id,
    eventNumber: row.id,
    category: 'organization',
    categoryLabel: CATEGORY_LABELS.organization,
    createdAt: row.createdAt,
    actorName: sanitizeAuditText(actorName),
    actorRoleName: sanitizeNullable(actorRoleName),
    summary: sanitizeAuditText(`${actorName} ${row.operation === 'INSERT' ? 'nastavil' : 'upravil'} údaje společnosti a dokladů.`),
    targetLabel: sanitizeNullable(str(newRow.company_name) || 'Organizace'),
    reason: null,
    changes: changes.map(c => ({
      label: sanitizeAuditText(c.label),
      before: sanitizeNullable(c.before),
      after: sanitizeNullable(c.after),
    })),
  };
}

function presentScheduleAdjustment(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const data = row.newRow ?? {};
  const kind = str(data.kind);
  const schedule = lookups.schedules.get(str(data.schedule_id));
  const customer = schedule?.customerId ? lookups.customers.get(schedule.customerId) : null;
  const periodLabel = formatPeriodCs(schedule?.period) || 'předpis';
  const amount = formatCzk(data.amount);
  const verb = kind === 'discount' ? 'uplatnil slevu' : 'odepsal nedoplatek';
  const targetParts = [periodLabel, schedule?.equipmentName, customer].filter(Boolean);
  const cleanedReason = cleanUserNote(str(data.reason), lookups);

  return {
    id: row.id,
    eventNumber: row.id,
    category: 'adjustments',
    categoryLabel: CATEGORY_LABELS.adjustments,
    createdAt: row.createdAt,
    actorName: sanitizeAuditText(actorName),
    actorRoleName: sanitizeNullable(actorRoleName),
    summary: sanitizeAuditText(`${actorName} ${verb} ${amount} u předpisu ${periodLabel}${customer ? ` (${customer})` : ''}.`),
    targetLabel: sanitizeNullable(targetParts.join(' · ')),
    reason: cleanedReason.reason,
    changes: [
      { label: 'Druh úpravy', before: null, after: kind === 'discount' ? 'Jednorázová sleva' : 'Úplný odpis' },
      { label: 'Předepsaná částka', before: formatCzk(data.scheduled_before), after: formatCzk(data.scheduled_after) },
    ],
  };
}

function presentCreditLedger(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const data = row.newRow ?? row.oldRow ?? {};
  const entryType = str(data.entry_type);
  const customer = customerNameFor(str(data.customer_id), data, lookups) || 'zákazník';
  const amount = formatCzk(data.amount);
  const receipt = str(data.receipt_number);
  const schedule = lookups.schedules.get(str(data.schedule_id));
  const cleaned = cleanUserNote(str(data.note), lookups);

  let summary = `${actorName} upravil kredit zákazníka ${customer} (${amount}).`;
  let targetLabel: string | null = customer;
  const changes: AuditChangeDiff[] = [];

  if (row.operation === 'DELETE') {
    summary = `${actorName} zrušil dřívější pohyb kreditu ${amount} u zákazníka ${customer}.`;
    changes.push({ label: 'Zrušený pohyb', before: `${amount}`, after: 'Odstraněno' });
  } else if (entryType === 'refund') {
    summary = `${actorName} vrátil zákazníkovi ${customer} kredit ${amount}${receipt ? ` (${receipt})` : ''}.`;
    if (receipt) targetLabel = `${receipt} · ${customer}`;
    changes.push({ label: 'Vrácená částka', before: null, after: amount });
  } else if (entryType === 'credit_applied') {
    const period = formatPeriodCs(schedule?.period);
    summary = `${actorName} započetl kredit ${amount} na předpis ${period || ''}${period ? ' ' : ''}(${customer}).`.replace(/\s+\(/, ' (');
    if (period) targetLabel = `${customer} · ${period}`;
    changes.push({ label: 'Započtený kredit', before: null, after: amount });
  } else if (entryType === 'overpayment' || entryType === 'bank_payment') {
    summary = `${actorName} připsal kredit ${amount} zákazníkovi ${customer}.`;
    changes.push({ label: 'Připsaný kredit', before: null, after: amount });
  }

  return {
    id: row.id,
    eventNumber: row.id,
    category: entryType === 'refund' ? 'adjustments' : 'payments',
    categoryLabel: CATEGORY_LABELS[entryType === 'refund' ? 'adjustments' : 'payments'],
    createdAt: row.createdAt,
    actorName: sanitizeAuditText(actorName),
    actorRoleName: sanitizeNullable(actorRoleName),
    summary: sanitizeAuditText(summary),
    targetLabel: sanitizeNullable(targetLabel),
    reason: cleaned.reason,
    changes: changes.map(c => ({
      label: sanitizeAuditText(c.label),
      before: sanitizeNullable(c.before),
      after: sanitizeNullable(c.after),
    })),
  };
}

function presentTransactionGroup(
  txId: string,
  groupRows: RawAuditRow[],
  lookups: Lookups,
): ReadableAuditEvent {
  const bankRows = groupRows.filter(r => r.tableName === 'bank_transactions');
  const allocRows = groupRows.filter(r => r.tableName === 'payment_allocations');
  const creditRows = groupRows.filter(r => r.tableName === 'customer_credit_ledger');
  const unpairRow = groupRows.find(r => r.tableName === 'access_control' && r.operation === 'UNPAIR');

  const lastRow = groupRows[groupRows.length - 1];
  const primaryRow = unpairRow ?? bankRows[bankRows.length - 1] ?? lastRow;
  const firstBank = bankRows[0];
  const lastBank = bankRows[bankRows.length - 1];
  const refData = (lastBank?.newRow ?? lastBank?.oldRow ?? firstBank?.newRow ?? {}) as Record<string, unknown>;

  const txMeta = lookups.transactions.get(txId);
  const paymentType = str(refData.payment_type) || txMeta?.paymentType || 'bank';
  const receipt = str(refData.receipt_number) || txMeta?.receiptNumber || '';
  const vs = str(refData.vs) || txMeta?.vs || '';
  const amount = formatCzk(refData.amount || txMeta?.amount || 0);
  const custId = str(refData.customer_id) || txMeta?.customerId || str((allocRows[0]?.newRow ?? allocRows[0]?.oldRow)?.customer_id);
  const customerName = customerNameFor(custId, refData, lookups);

  const noteData = cleanUserNote(
    str(unpairRow?.newRow?.reason) || str(refData.pairing_reason) || str(refData.message),
    lookups,
  );
  const { actorName, actorRoleName } = resolveActor(primaryRow, lookups, noteData.embeddedActorId);

  const firstStatus = str(firstBank?.oldRow?.status) || null;
  const finalStatus = str(lastBank?.newRow?.status) || null;
  const isCancel = finalStatus === 'cancelled';
  const isUnpair = Boolean(unpairRow) || (
    bankRows.some(r => r.operation === 'UPDATE') &&
    (firstStatus === 'paired' || firstStatus === 'partially_allocated') &&
    (finalStatus === 'unassigned' || (finalStatus === 'partially_allocated' && allocRows.some(r => r.operation === 'DELETE')))
  );
  const isCashInsert = bankRows.some(r => r.operation === 'INSERT' && str((r.newRow ?? {}).payment_type) === 'cash');
  const isBankInsert = bankRows.some(r => r.operation === 'INSERT' && str((r.newRow ?? {}).payment_type) !== 'cash');
  const isManualPair = !isCashInsert && !isBankInsert && !isCancel && !isUnpair && (
    allocRows.some(r => r.operation === 'INSERT') ||
    finalStatus === 'paired' ||
    finalStatus === 'partially_allocated'
  );

  let category: AuditCategory = 'payments';
  let summary = `${actorName} upravil ${paymentLabel(txId, refData, lookups)}.`;
  let reason: string | null = null;
  const changes: AuditChangeDiff[] = [];

  if (isCancel) {
    category = 'adjustments';
    summary = `${actorName} stornoval ${receipt ? `PPD č. ${receipt}` : 'hotovostní doklad'} (${amount})${customerName ? ` u zákazníka ${customerName}` : ''}.`;
    reason = noteData.reason;
    changes.push({ label: 'Stav dokladu', before: paymentStatusCs(firstStatus), after: 'Stornováno' });
    changes.push({ label: 'Částka', before: amount, after: 'Stornováno' });
  } else if (isUnpair) {
    category = 'adjustments';
    summary = `${actorName} odpároval ${paymentLabel(txId, refData, lookups)} (${amount})${customerName ? ` od zákazníka ${customerName}` : ''}.`;
    reason = noteData.reason;
    changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
    if (allocRows.length > 0) {
      const detachedTotal = allocRows.reduce((sum, r) => sum + Number((r.oldRow ?? {}).amount ?? 0), 0);
      if (detachedTotal > 0) changes.push({ label: 'Odpárovaná částka', before: formatCzk(detachedTotal), after: 'Vráceno k vyřízení' });
    }
  } else if (isCashInsert) {
    summary = `${actorName} přijal hotovost ${amount}${receipt ? ` (${receipt})` : ''}${customerName ? ` od zákazníka ${customerName}` : ''}.`;
    reason = cleanUserNote(str(refData.message), lookups).reason;
    changes.push({ label: 'Přijatá částka', before: null, after: amount });
  } else if (isManualPair) {
    summary = `${actorName} ručně spároval ${paymentLabel(txId, refData, lookups)} (${amount})${customerName ? ` se zákazníkem ${customerName}` : ''}.`;
    reason = cleanUserNote(str((allocRows[0]?.newRow ?? {}).note), lookups).reason;
    if (firstStatus && finalStatus && firstStatus !== finalStatus) {
      changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
    }
  } else if (isBankInsert) {
    summary = `${actorName} zaevidoval bankovní platbu ${amount}${vs ? ` (VS ${vs})` : ''}${customerName ? ` – ${customerName}` : ''}.`;
    changes.push({ label: 'Stav platby', before: null, after: paymentStatusCs(finalStatus) });
  } else if (bankRows.some(r => r.operation === 'UPDATE') && creditRows.some(r => r.operation === 'DELETE')) {
    summary = `${actorName} provedl korekci vazby platby ${amount}${vs ? ` (VS ${vs})` : ''}.`;
    changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
  }

  for (const alloc of allocRows) {
    const aData = (alloc.newRow ?? alloc.oldRow ?? {}) as Record<string, unknown>;
    const sch = lookups.schedules.get(str(aData.payment_schedule_id));
    const period = formatPeriodCs(sch?.period) || 'předpis';
    if (alloc.operation === 'INSERT') {
      changes.push({ label: `Úhrada předpisu (${period})`, before: null, after: formatCzk(aData.amount) });
    }
  }

  for (const credit of creditRows) {
    const cData = (credit.newRow ?? credit.oldRow ?? {}) as Record<string, unknown>;
    if (credit.operation === 'INSERT' && str(cData.entry_type) === 'overpayment') {
      changes.push({ label: 'Přeplatek převedený do kreditu', before: null, after: formatCzk(cData.amount) });
    }
  }

  const targetParts = [receipt || (vs ? `VS ${vs}` : ''), customerName].filter(Boolean);

  return {
    id: primaryRow.id,
    eventNumber: primaryRow.id,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    createdAt: primaryRow.createdAt,
    actorName: sanitizeAuditText(actorName),
    actorRoleName: sanitizeNullable(actorRoleName),
    summary: sanitizeAuditText(summary),
    targetLabel: sanitizeNullable(targetParts.join(' · ') || (paymentType === 'cash' ? 'Hotovost' : 'Bankovní převod')),
    reason: sanitizeNullable(reason),
    changes: changes.map(c => ({
      label: sanitizeAuditText(c.label),
      before: sanitizeNullable(c.before),
      after: sanitizeNullable(c.after),
    })),
  };
}

function presentGroup(groupRows: RawAuditRow[], lookups: Lookups): ReadableAuditEvent[] {
  const ordered = [...groupRows].sort((a, b) => a.id - b.id);
  const events: ReadableAuditEvent[] = [];
  const consumed = new Set<number>();

  // 1. Legacy system bulk cleanup deletes
  if (ordered.every(r => r.actor === 'system' && r.operation === 'DELETE')) {
    const first = ordered[0];
    const { actorName } = resolveActor(first, lookups);
    return [{
      id: first.id,
      eventNumber: first.id,
      category: 'adjustments',
      categoryLabel: CATEGORY_LABELS.adjustments,
      createdAt: first.createdAt,
      actorName: sanitizeAuditText(actorName),
      actorRoleName: null,
      summary: `Systém odstranil sadu historických testovacích nebo resetovaných záznamů (počet položek: ${ordered.length}).`,
      targetLabel: 'Historický hromadný úklid dat',
      reason: null,
      changes: [{ label: 'Odstraněné položky', before: String(ordered.length), after: '0' }],
    }];
  }

  // 2. GPC import batch within a transaction
  const gpcControl = ordered.find(r => r.tableName === 'access_control' && r.operation === 'GPC_COMMIT');
  const bankInserts = ordered.filter(r => r.tableName === 'bank_transactions' && r.operation === 'INSERT' && str((r.newRow ?? {}).payment_type) !== 'cash');
  if (gpcControl || bankInserts.length >= 2) {
    const batchTxIds = new Set(bankInserts.map(r => str((r.newRow ?? {}).id)).filter(Boolean));
    const anchor = gpcControl ?? bankInserts[0];
    const { actorName, actorRoleName } = resolveActor(anchor, lookups);
    const changes: AuditChangeDiff[] = [];

    for (const r of ordered) {
      if (r === gpcControl) {
        consumed.add(r.id);
        continue;
      }
      const ref = txRefOf(r);
      if (ref && batchTxIds.has(ref)) consumed.add(r.id);
      if (r.tableName === 'customer_credit_ledger' && r.operation === 'INSERT' && str((r.newRow ?? {}).entry_type) === 'credit_applied') {
        consumed.add(r.id);
      }
    }

    const stats = (gpcControl?.newRow ?? {}) as Record<string, unknown>;
    const committed = gpcControl ? Number(stats.committed ?? bankInserts.length) : bankInserts.length;
    const matched = gpcControl
      ? Number(stats.matched ?? 0)
      : bankInserts.filter(r => str((r.newRow ?? {}).status) === 'paired').length;
    const unmatched = gpcControl
      ? Number(stats.unmatched ?? 0)
      : bankInserts.filter(r => str((r.newRow ?? {}).status) !== 'paired').length;
    changes.push({ label: 'Zaúčtované platby', before: null, after: String(committed) });
    changes.push({ label: 'Spárováno / K vyřízení', before: null, after: `${matched} / ${unmatched}` });

    events.push({
      id: anchor.id,
      eventNumber: anchor.id,
      category: 'payments',
      categoryLabel: CATEGORY_LABELS.payments,
      createdAt: anchor.createdAt,
      actorName: sanitizeAuditText(actorName),
      actorRoleName: sanitizeNullable(actorRoleName),
      summary: sanitizeAuditText(`${actorName} zaúčtoval bankovní výpis GPC (${committed} ${committed === 1 ? 'platba' : committed >= 2 && committed <= 4 ? 'platby' : 'plateb'}).`),
      targetLabel: `Spárováno: ${matched}, k vyřízení: ${unmatched}`,
      reason: null,
      changes,
    });
  }

  // 3. Transaction-scoped bank/cash payment lifecycle sub-steps (cash receipt, manual pairing, unpair, cancel)
  const byTx = new Map<string, RawAuditRow[]>();
  for (const r of ordered) {
    if (consumed.has(r.id)) continue;
    const ref = txRefOf(r);
    if (!ref) continue;
    if (r.tableName === 'customer_credit_ledger' && r.operation === 'INSERT' && str((r.newRow ?? {}).entry_type) === 'refund') {
      continue; // Refunds are always standalone VPD events.
    }
    const list = byTx.get(ref) ?? [];
    list.push(r);
    byTx.set(ref, list);
  }

  for (const [txId, txRows] of byTx) {
    const hasBankRow = txRows.some(r => r.tableName === 'bank_transactions');
    const hasUnpair = txRows.some(r => r.tableName === 'access_control' && r.operation === 'UNPAIR');
    const hasAlloc = txRows.some(r => r.tableName === 'payment_allocations');
    if (hasBankRow || hasUnpair || (hasAlloc && txRows.length > 1)) {
      for (const r of txRows) consumed.add(r.id);
      events.push(presentTransactionGroup(txId, txRows, lookups));
    }
  }

  // 4. Termination settlement reallocation (payment_allocations:UPDATE + overpayment credit in same tx)
  const allocUpdates = ordered.filter(r => !consumed.has(r.id) && r.tableName === 'payment_allocations' && r.operation === 'UPDATE');
  const overpayments = ordered.filter(r => !consumed.has(r.id) && r.tableName === 'customer_credit_ledger' && r.operation === 'INSERT' && str((r.newRow ?? {}).entry_type) === 'overpayment');
  if (allocUpdates.length && overpayments.length) {
    const anchor = overpayments[0];
    const { actorName, actorRoleName } = resolveActor(anchor, lookups);
    const totalReleased = overpayments.reduce((sum, r) => sum + Number((r.newRow ?? {}).amount ?? 0), 0);
    const cust = customerNameFor(str((anchor.newRow ?? {}).customer_id), anchor.newRow, lookups);
    const cleaned = cleanUserNote(str((anchor.newRow ?? {}).note), lookups);
    for (const r of [...allocUpdates, ...overpayments]) consumed.add(r.id);
    events.push({
      id: anchor.id,
      eventNumber: anchor.id,
      category: 'adjustments',
      categoryLabel: CATEGORY_LABELS.adjustments,
      createdAt: anchor.createdAt,
      actorName: sanitizeAuditText(actorName),
      actorRoleName: sanitizeNullable(actorRoleName),
      summary: sanitizeAuditText(`${actorName} upravil alokaci při vyúčtování a převedl ${formatCzk(totalReleased)} do kreditu${cust ? ` zákazníka ${cust}` : ''}.`),
      targetLabel: sanitizeNullable(cust),
      reason: cleaned.reason,
      changes: [{ label: 'Připsaný kredit', before: null, after: formatCzk(totalReleased) }],
    });
  }

  // 5. All remaining standalone events (never silently dropped!)
  for (const r of ordered) {
    if (consumed.has(r.id)) continue;
    if (r.tableName === 'access_control') {
      events.push(presentAccessControl(r, lookups));
    } else if (r.tableName === 'app_settings') {
      events.push(presentAppSettings(r, lookups));
    } else if (r.tableName === 'schedule_adjustments') {
      events.push(presentScheduleAdjustment(r, lookups));
    } else if (r.tableName === 'customer_credit_ledger') {
      events.push(presentCreditLedger(r, lookups));
    } else if (r.tableName === 'payment_allocations') {
      const { actorName, actorRoleName } = resolveActor(r, lookups);
      const data = r.newRow ?? r.oldRow ?? {};
      const cust = customerNameFor(str(data.customer_id), data, lookups);
      const sch = lookups.schedules.get(str(data.payment_schedule_id));
      const period = formatPeriodCs(sch?.period);
      events.push({
        id: r.id,
        eventNumber: r.id,
        category: 'payments',
        categoryLabel: CATEGORY_LABELS.payments,
        createdAt: r.createdAt,
        actorName: sanitizeAuditText(actorName),
        actorRoleName: sanitizeNullable(actorRoleName),
        summary: sanitizeAuditText(`${actorName} upravil přiřazení platby (${formatCzk(data.amount)})${period ? ` na předpis ${period}` : ''}${cust ? ` – ${cust}` : ''}.`),
        targetLabel: sanitizeNullable([period, cust].filter(Boolean).join(' · ')),
        reason: cleanUserNote(str(data.note), lookups).reason,
        changes: [{ label: 'Přiřazená částka', before: null, after: formatCzk(data.amount) }],
      });
    } else {
      const { actorName, actorRoleName } = resolveActor(r, lookups);
      events.push({
        id: r.id,
        eventNumber: r.id,
        category: 'organization',
        categoryLabel: CATEGORY_LABELS.organization,
        createdAt: r.createdAt,
        actorName: sanitizeAuditText(actorName),
        actorRoleName: sanitizeNullable(actorRoleName),
        summary: sanitizeAuditText(`${actorName} provedl systémovou změnu záznamu.`),
        targetLabel: null,
        reason: null,
        changes: [],
      });
    }
  }

  return events.sort((a, b) => b.eventNumber - a.eventNumber);
}

function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export async function listReadableAuditEvents(options?: {
  cursor?: number;
  limit?: number;
  category?: AuditCategory;
  query?: string;
}): Promise<AuditFeedResponse> {
  const limit = Math.min(Math.max(options?.limit ?? 30, 1), 100);
  const needle = options?.query ? normalizeSearch(options.query.trim()) : '';

  // Read sufficient rows across the 6 audited domains while ensuring no group boundary is cut in half.
  const cursorClause = options?.cursor ? sql`AND id < ${options.cursor}` : sql``;
  const rawRows = await db.execute(sql`
    SELECT id, table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id::text AS tx_id,
           old_row, new_row, created_at
    FROM audit_events
    WHERE table_name IN ('access_control', 'app_settings', 'bank_transactions', 'schedule_adjustments', 'customer_credit_ledger', 'payment_allocations')
      ${cursorClause}
    ORDER BY id DESC
    LIMIT 600
  `);

  const mapped: RawAuditRow[] = rawRows.map(r => ({
    id: Number(r.id),
    tableName: String(r.table_name),
    operation: String(r.operation),
    actor: String(r.actor),
    actorRole: r.actor_role ? String(r.actor_role) : null,
    actorName: r.actor_name ? String(r.actor_name) : null,
    actorRoleName: r.actor_role_name ? String(r.actor_role_name) : null,
    txId: r.tx_id ? String(r.tx_id) : null,
    oldRow: asObj(r.old_row),
    newRow: asObj(r.new_row),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));

  if (!mapped.length) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  // If the 600-row slice hits the middle of a tx/microsecond group at the oldest row, drop that trailing partial group
  // unless we already reached the very beginning of history.
  let safeRows = mapped;
  if (mapped.length === 600) {
    const oldest = mapped[mapped.length - 1];
    const boundaryKey = oldest.txId ? `tx:${oldest.txId}` : `legacy:${oldest.createdAt}|${oldest.actor}`;
    const trimmed = mapped.filter(r => (r.txId ? `tx:${r.txId}` : `legacy:${r.createdAt}|${r.actor}`) !== boundaryKey);
    if (trimmed.length > 0) safeRows = trimmed;
  }

  const lookups = await loadLookups(safeRows);
  const groups = new Map<string, RawAuditRow[]>();
  const groupOrder: string[] = [];

  for (const row of safeRows) {
    const key = row.txId ? `tx:${row.txId}` : `legacy:${row.createdAt}|${row.actor}`;
    if (!groups.has(key)) {
      groups.set(key, []);
      groupOrder.push(key);
    }
    groups.get(key)!.push(row);
  }

  const presentedAll: Array<{ event: ReadableAuditEvent; minGroupRowId: number }> = [];
  for (const key of groupOrder) {
    const group = groups.get(key)!;
    const minGroupRowId = group.reduce((min, r) => Math.min(min, r.id), group[0].id);
    for (const event of presentGroup(group, lookups)) {
      presentedAll.push({ event, minGroupRowId });
    }
  }
  presentedAll.sort((a, b) => b.event.eventNumber - a.event.eventNumber);

  const filtered = presentedAll.filter(({ event: item }) => {
    if (options?.category && item.category !== options.category) return false;
    if (!needle) return true;
    const haystack = normalizeSearch([
      item.actorName,
      item.actorRoleName ?? '',
      item.summary,
      item.targetLabel ?? '',
      item.reason ?? '',
      ...item.changes.flatMap(c => [c.label, c.before ?? '', c.after ?? '']),
    ].join(' '));
    return haystack.includes(needle);
  });

  const sliced = filtered.slice(0, limit);
  const items = sliced.map(entry => entry.event);
  const reachedSliceLimit = rawRows.length === 600;
  const hasMore = filtered.length > limit || safeRows.length < rawRows.length || reachedSliceLimit;
  const nextCursor = !hasMore
    ? null
    : filtered.length > limit && sliced.length > 0
      ? sliced[sliced.length - 1].minGroupRowId
      : safeRows[safeRows.length - 1].id;

  return { items, nextCursor, hasMore };
}
