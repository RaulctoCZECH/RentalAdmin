import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { hasPermission, type Access } from './access.service.js';
import { permissionLabel } from '../shared/access.js';
import { cents } from '../shared/money.js';

export type AuditCategory = 'accounts' | 'payments' | 'adjustments' | 'organization';
export type AuditDetailKind = 'payment' | 'adjustment' | 'cancellation' | 'diff' | 'info';
export type AuditBadgeTone = 'success' | 'neutral' | 'warning' | 'danger';
export type AuditTargetKind = 'payment' | 'schedule' | 'customer' | 'accounts' | 'organization';

export interface AuditChangeDiff {
  label: string;
  before: string | null;
  after: string | null;
}

export interface AuditDetailItem {
  label: string;
  value?: string | null;
  before?: string | null;
  after?: string | null;
}

export interface AuditAdjustmentComparison {
  originalAmount: string;
  resultingAmount: string;
}

export interface AuditSubjectPart {
  label: string;
  targetKind?: AuditTargetKind;
}

export type AuditResolvedTarget =
  | { kind: 'payment'; transactionId: string; searchQuery: string }
  | { kind: 'schedule'; scheduleId: string; customerId: string }
  | { kind: 'customer'; customerId: string; tab?: 'credit' | 'schedules' }
  | { kind: 'accounts' }
  | { kind: 'organization' };

export interface ReadableAuditEvent {
  id: number;
  eventNumber: number;
  category: AuditCategory;
  categoryLabel: string;
  badgeLabel: string;
  badgeTone: AuditBadgeTone;
  createdAt: string;
  actorName: string;
  actorRoleName: string | null;
  title: string;
  subtitle: string | null;
  subjectParts: AuditSubjectPart[];
  detailLabel: string;
  detailKind: AuditDetailKind;
  detailSummary: string | null;
  adjustmentAmounts: AuditAdjustmentComparison | null;
  details: AuditDetailItem[];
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
  legacyKey: string;
}

interface Lookups {
  users: Map<string, { fullName: string; email: string; disabled: boolean }>;
  roles: Map<string, string>;
  activeRoleIds: Set<string>;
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
const MONTHS_LOWER = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function safeCents(value: unknown): bigint | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      return cents(value.toFixed(2));
    }
    const text = String(value).trim();
    if (!text) return null;
    return cents(text);
  } catch {
    return null;
  }
}

function formatCzkFromCents(amountCents: bigint): string {
  const abs = amountCents < 0n ? -amountCents : amountCents;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return frac === 0n ? `${grouped} Kč` : `${grouped},${String(frac).padStart(2, '0')} Kč`;
}

function formatCzkOptional(value: unknown): string | null {
  const parsed = safeCents(value);
  return parsed === null ? null : formatCzkFromCents(parsed);
}

function formatCzk(value: unknown): string {
  return formatCzkOptional(value) ?? '0 Kč';
}

function formatPeriodCs(period: string | null | undefined): string {
  if (!period) return '';
  if (period === 'ODKUP') return 'Odkup';
  const [year, month] = period.split('-');
  const idx = Number(month) - 1;
  return year && idx >= 0 && idx < 12 ? `${MONTHS[idx]} ${year}` : period;
}

function formatPeriodCsLower(period: string | null | undefined): string {
  if (!period) return '';
  if (period === 'ODKUP') return 'odkup';
  const [year, month] = period.split('-');
  const idx = Number(month) - 1;
  return year && idx >= 0 && idx < 12 ? `${MONTHS_LOWER[idx]} ${year}` : period;
}

function czechPaymentsWord(count: number): string {
  if (count === 1) return 'platba';
  if (count >= 2 && count <= 4) return 'platby';
  return 'plateb';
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
    .replace(/(?<!\.)\.\.(?!\.)(?=\s|$)/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeNullable(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = sanitizeAuditText(text);
  return cleaned || null;
}

function finalizeAuditEvent(event: ReadableAuditEvent): ReadableAuditEvent {
  return {
    ...event,
    badgeLabel: sanitizeAuditText(event.badgeLabel),
    actorName: sanitizeAuditText(event.actorName),
    actorRoleName: sanitizeNullable(event.actorRoleName),
    title: sanitizeAuditText(event.title),
    subtitle: sanitizeNullable(event.subtitle),
    subjectParts: event.subjectParts
      .map(part => ({
        label: sanitizeAuditText(part.label),
        ...(part.targetKind ? { targetKind: part.targetKind } : {}),
      }))
      .filter(part => part.label.length > 0),
    detailLabel: sanitizeAuditText(event.detailLabel),
    detailSummary: sanitizeNullable(event.detailSummary),
    adjustmentAmounts: event.adjustmentAmounts
      ? {
          originalAmount: sanitizeAuditText(event.adjustmentAmounts.originalAmount),
          resultingAmount: sanitizeAuditText(event.adjustmentAmounts.resultingAmount),
        }
      : null,
    details: event.details.map(d => ({
      label: sanitizeAuditText(d.label),
      ...(d.value !== undefined ? { value: sanitizeNullable(d.value) } : {}),
      ...(d.before !== undefined ? { before: sanitizeNullable(d.before) } : {}),
      ...(d.after !== undefined ? { after: sanitizeNullable(d.after) } : {}),
    })),
    summary: sanitizeAuditText(event.summary),
    targetLabel: sanitizeNullable(event.targetLabel),
    reason: sanitizeNullable(event.reason),
    changes: event.changes.map(c => ({
      label: sanitizeAuditText(c.label),
      before: sanitizeNullable(c.before),
      after: sanitizeNullable(c.after),
    })),
  };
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
  const activeRoleIds = new Set<string>(['admin', 'user']);
  if (roleIds.size) {
    const rRows = await db.execute(sql`
      SELECT id, name, retired_at FROM access_roles
      WHERE id::text IN (${sql.join([...roleIds].map(id => sql`${id}`), sql`,`)})
    `);
    for (const r of rRows) {
      const id = String(r.id);
      rolesMap.set(id, String(r.name));
      if (r.retired_at === null || r.retired_at === undefined) {
        activeRoleIds.add(id);
      }
    }
  }

  const schedulesMap = new Map<string, { period: string; customerId: string; equipmentName: string | null }>();
  if (scheduleIds.size) {
    const sRows = await db.execute(sql`
      SELECT s.id, s.period, s.customer_id, e.name AS equipment_name
      FROM payment_schedules s
      LEFT JOIN rentals r ON r.id = s.rental_id
      LEFT JOIN equipment e ON e.id = COALESCE(s.sale_equipment_id, r.equipment_id)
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

  return { users: usersMap, roles: rolesMap, activeRoleIds, customers: customersMap, schedules: schedulesMap, rentals: rentalsMap, transactions: transactionsMap };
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
    null;
  const nextRoleName =
    str(after.roleName) ||
    (after.roleId ? lookups.roles.get(str(after.roleId)) : '') ||
    (after.role === 'admin' ? 'Správce' : after.access_role_id ? lookups.roles.get(str(after.access_role_id)) : '') ||
    'Neznámá role';

  const targetEmail = str(after.email) || str(before.email) || targetUser?.email || '';
  const accountSubject = targetEmail && targetEmail !== targetName ? `${targetName} (${targetEmail})` : targetName;
  const userTargetKind: AuditTargetKind | undefined = targetUser ? 'accounts' : undefined;

  let title = 'Úprava přístupových práv';
  let subtitle: string | null = accountSubject;
  let subjectParts: AuditSubjectPart[] = accountSubject
    ? [{ label: accountSubject, ...(userTargetKind ? { targetKind: userTargetKind } : {}) }]
    : [];
  let badgeLabel = 'Systém';
  let badgeTone: AuditBadgeTone = 'neutral';
  let detailLabel = 'Detail záznamu';
  let detailKind: AuditDetailKind = 'info';
  const details: AuditDetailItem[] = [];

  let summary = `${actorName} provedl správu přístupu.`;
  let targetLabel: string | null = targetName;
  let reason: string | null = null;
  const changes: AuditChangeDiff[] = [];

  switch (row.operation) {
    case 'BACKUP_DOWNLOAD': {
      const kindLabel = after.kind === 'manual' ? 'Ruční' : 'Automatická';
      title = 'Stažení zálohy';
      subtitle = str(after.originalFilename) || str(after.filename) || null;
      subjectParts = subtitle ? [{ label: subtitle }] : [];
      badgeLabel = 'Záloha';
      detailLabel = 'Detail zálohy';
      detailKind = 'info';
      if (str(after.filename)) details.push({ label: 'Archiv', value: str(after.filename) });
      details.push({ label: 'Typ kopie', value: kindLabel });
      summary = `${actorName} zahájil stažení zálohy.`;
      targetLabel = subtitle;
      break;
    }
    case 'BACKUP_CREATE': {
      const outcome = str(after.outcome) || 'success';
      const succeeded = outcome === 'success';
      title = succeeded ? 'Ruční vytvoření zálohy' : 'Neúspěšné ruční vytvoření zálohy';
      subtitle = str(after.filename) || null;
      subjectParts = subtitle ? [{ label: subtitle }] : [];
      badgeLabel = 'Záloha';
      badgeTone = succeeded ? 'success' : 'danger';
      detailLabel = 'Detail zálohy';
      detailKind = 'info';
      details.push({ label: 'Typ kopie', value: 'Ruční' });
      if (subtitle) details.push({ label: 'Archiv', value: subtitle });
      if (after.managedAttachments != null || after.embeddedAttachments != null) {
        details.push({
          label: 'Přílohy v archivu',
          value: `Mimo databázi: ${Number(after.managedAttachments ?? 0)} · Uvnitř databáze: ${Number(after.embeddedAttachments ?? 0)}`,
        });
      }
      if (str(after.reason)) {
        reason = str(after.reason);
        details.push({ label: 'Důvod', value: reason });
      }
      summary = succeeded
        ? `${actorName} ručně vytvořil úplnou zálohu aplikace.`
        : `${actorName} spustil ruční zálohu, která skončila chybou.`;
      targetLabel = subtitle ?? 'Ruční záloha';
      break;
    }
    case 'BACKUP_UPLOAD': {
      const displayName = str(after.originalFilename) || str(after.filename) || null;
      title = 'Načtení zálohy ke kontrole';
      subtitle = displayName;
      subjectParts = displayName ? [{ label: displayName }] : [];
      badgeLabel = 'Záloha';
      badgeTone = 'neutral';
      detailLabel = 'Detail načtení';
      detailKind = 'info';
      if (displayName) details.push({ label: 'Soubor', value: displayName });
      const issuesCount = Number(after.issuesCount ?? 0);
      if (issuesCount > 0) {
        details.push({ label: 'Upozornění při kontrole', value: String(issuesCount) });
      }
      summary = displayName
        ? `${actorName} načetl a zkontroloval archiv zálohy „${displayName}“.`
        : `${actorName} načetl a zkontroloval archiv zálohy.`;
      targetLabel = displayName;
      break;
    }
    case 'BACKUP_RESTORE_VERIFY': {
      const outcome = str(after.outcome) || 'success';
      const succeeded = outcome === 'success';
      const displayName = str(after.originalFilename) || str(after.filename) || null;
      title = succeeded ? 'Zkušební obnova zálohy' : 'Neúspěšná zkušební obnova zálohy';
      subtitle = displayName;
      subjectParts = displayName ? [{ label: displayName }] : [];
      badgeLabel = 'Záloha';
      badgeTone = succeeded ? 'success' : 'danger';
      detailLabel = 'Detail zkušební obnovy';
      detailKind = 'info';
      if (displayName) details.push({ label: 'Soubor', value: displayName });
      details.push({ label: 'Výsledek', value: succeeded ? 'Zkušební obnova dokončena' : 'Zkušební obnova selhala' });
      if (str(after.reason)) {
        reason = str(after.reason);
        details.push({ label: 'Důvod', value: reason });
      }
      summary = succeeded
        ? (displayName
          ? `${actorName} dokončil zkušební obnovu zálohy „${displayName}“ v izolovaném prostředí.`
          : `${actorName} dokončil zkušební obnovu zálohy v izolovaném prostředí.`)
        : (displayName
          ? `${actorName} spustil zkušební obnovu zálohy „${displayName}“, která selhala.`
          : `${actorName} spustil zkušební obnovu zálohy, která selhala.`);
      targetLabel = displayName;
      break;
    }
    case 'BACKUP_RESTORE': {
      const outcome = str(after.outcome) || 'success';
      const succeeded = outcome === 'success';
      const displayName = str(after.originalFilename) || str(after.filename) || null;
      const safetyFilename = str(after.safetyBackupFilename);
      title = succeeded ? 'Obnova aplikace ze zálohy' : 'Neúspěšná obnova ze zálohy';
      subtitle = displayName;
      subjectParts = displayName ? [{ label: displayName }] : [];
      badgeLabel = 'Záloha';
      badgeTone = succeeded ? 'warning' : 'danger';
      detailLabel = 'Detail obnovy';
      detailKind = 'info';
      if (displayName) details.push({ label: 'Archiv', value: displayName });
      if (safetyFilename) details.push({ label: 'Záchranná záloha před obnovou', value: safetyFilename });
      if (after.restoredAttachmentsCount != null) {
        details.push({ label: 'Obnovené přílohy', value: String(Number(after.restoredAttachmentsCount)) });
      }
      if (str(after.reason)) {
        reason = str(after.reason);
        details.push({ label: 'Důvod', value: reason });
      }
      summary = succeeded
        ? (displayName
          ? `${actorName} obnovil data aplikace i přílohy ze zálohy „${displayName}“.`
          : `${actorName} obnovil data aplikace i přílohy ze zálohy.`)
        : (displayName
          ? `${actorName} spustil obnovu ze zálohy „${displayName}“, která selhala.`
          : `${actorName} spustil obnovu ze zálohy, která selhala.`);
      targetLabel = displayName;
      break;
    }
    case 'BACKUP_DELIVERY_UPDATED': {
      const folder = str(after.googleDriveFolder);
      const webhookHost = str(after.webhookHost);
      title = 'Změna nastavení vzdálených záloh a upozornění';
      subtitle = [
        after.googleDriveEnabled ? `Google Disk${folder ? ` (${folder})` : ''}` : null,
        after.webhookEnabled ? `Webhook${webhookHost ? ` (${webhookHost})` : ''}` : null,
      ].filter(Boolean).join(' · ') || null;
      badgeLabel = 'Záloha';
      badgeTone = 'neutral';
      detailLabel = 'Detail nastavení';
      detailKind = 'info';
      details.push({ label: 'Google Disk (automatika)', value: after.googleDriveEnabled ? 'Zapnuto' : 'Vypnuto' });
      if (folder) details.push({ label: 'Složka na Google Disku', value: folder });
      details.push({ label: 'Webhook upozornění', value: after.webhookEnabled ? 'Zapnuto' : 'Vypnuto' });
      if (webhookHost) details.push({ label: 'Cílová doména webhooku', value: webhookHost });
      summary = `${actorName} upravil nastavení vzdáleného ukládání záloh a webhook upozornění.`;
      targetLabel = subtitle ?? 'Vzdálené zálohy';
      break;
    }
    case 'BACKUP_GOOGLE_CONNECTED': {
      const email = str(after.email);
      const folder = str(after.folderName);
      title = 'Propojení záloh s Google Diskem';
      subtitle = email;
      subjectParts = email ? [{ label: email }] : [];
      badgeLabel = 'Záloha';
      badgeTone = 'success';
      detailLabel = 'Detail propojení';
      detailKind = 'info';
      if (email) details.push({ label: 'Účet Google', value: email });
      if (folder) details.push({ label: 'Cílová složka', value: folder });
      summary = email
        ? `${actorName} propojil vzdálené zálohy s účtem Google Disku (${email}).`
        : `${actorName} propojil vzdálené zálohy s účtem Google Disku.`;
      targetLabel = email ?? 'Google Disk';
      break;
    }
    case 'BACKUP_GOOGLE_DISCONNECTED': {
      const email = str(after.email);
      title = 'Odpojení Google Disku od záloh';
      subtitle = email;
      subjectParts = email ? [{ label: email }] : [];
      badgeLabel = 'Záloha';
      badgeTone = 'warning';
      detailLabel = 'Detail odpojení';
      detailKind = 'info';
      if (email) details.push({ label: 'Odpojený účet', value: email });
      summary = `${actorName} odpojil účet Google Disku od vzdálených záloh.`;
      targetLabel = email ?? 'Google Disk';
      break;
    }
    case 'BACKUP_GOOGLE_SYNC': {
      const outcome = str(after.outcome) || 'success';
      const succeeded = outcome === 'success';
      const filename = str(after.filename);
      title = succeeded ? 'Nahrání zálohy na Google Disk' : 'Neúspěšné nahrání zálohy na Google Disk';
      subtitle = filename;
      subjectParts = filename ? [{ label: filename }] : [];
      badgeLabel = 'Záloha';
      badgeTone = succeeded ? 'success' : 'danger';
      detailLabel = 'Detail přenosu';
      detailKind = 'info';
      if (filename) details.push({ label: 'Archiv', value: filename });
      if (str(after.reason)) {
        reason = str(after.reason);
        details.push({ label: 'Důvod', value: reason });
      }
      summary = succeeded
        ? `${actorName} nahrál zálohu${filename ? ` „${filename}“` : ''} na Google Disk.`
        : `${actorName} spustil nahrání zálohy${filename ? ` „${filename}“` : ''} na Google Disk, které selhalo.`;
      targetLabel = filename ?? 'Google Disk';
      break;
    }
    case 'BACKUP_WEBHOOK_TEST': {
      const outcome = str(after.outcome) || 'success';
      const succeeded = outcome === 'success';
      const webhookHost = str(after.webhookHost);
      title = succeeded ? 'Testovací webhook upozornění' : 'Neúspěšný test webhook upozornění';
      subtitle = webhookHost;
      badgeLabel = 'Záloha';
      badgeTone = succeeded ? 'success' : 'danger';
      detailLabel = 'Detail testu';
      detailKind = 'info';
      if (webhookHost) details.push({ label: 'Cílová doména', value: webhookHost });
      if (str(after.reason)) {
        reason = str(after.reason);
        details.push({ label: 'Důvod', value: reason });
      }
      summary = succeeded
        ? `${actorName} úspěšně otestoval odeslání webhook upozornění pro zálohy.`
        : `${actorName} spustil test webhook upozornění pro zálohy, který selhal.`;
      targetLabel = webhookHost ?? 'Webhook';
      break;
    }
    case 'ACCOUNT_CREATE': {
      title = `Založen účet s rolí ${nextRoleName}`;
      subtitle = accountSubject;
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'info';
      details.push({ label: 'Počáteční heslo', value: 'Vydáno jednorázově (platnost 24 h)' });
      summary = `${actorName} založil účet „${targetName}“ s rolí „${nextRoleName}“.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Role účtu', before: null, after: nextRoleName });
      changes.push({ label: 'Počáteční heslo', before: null, after: 'Vydáno jednorázově (platnost 24 h)' });
      break;
    }
    case 'ACCOUNT_ACTIVATE': {
      title = `Aktivován účet s rolí ${nextRoleName}`;
      subtitle = accountSubject;
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'diff';
      if (prevRoleName && prevRoleName !== nextRoleName) {
        details.push({ label: 'Role účtu', before: prevRoleName, after: nextRoleName });
      }
      details.push({ label: 'Stav účtu', before: 'Neaktivní', after: 'Čeká na první přihlášení' });
      summary = `${actorName} aktivoval účet „${targetName}“ s rolí „${nextRoleName}“.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Role účtu', before: prevRoleName ?? 'Původní hodnota není zaznamenána', after: nextRoleName });
      changes.push({ label: 'Stav účtu', before: 'Neaktivní', after: 'Čeká na první přihlášení' });
      break;
    }
    case 'PASSWORD_RESET': {
      title = 'Vydáno nové počáteční heslo';
      subtitle = accountSubject;
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'info';
      details.push({ label: 'Nové heslo', value: 'Jednorázové počáteční heslo (platnost 24 h)' });
      summary = `${actorName} vydal nové počáteční heslo pro účet „${targetName}“.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Přístupové heslo', before: 'Dosavadní heslo', after: 'Nové jednorázové heslo (24 h)' });
      break;
    }
    case 'PASSWORD_ACTIVATED': {
      title = 'Dokončeno první přihlášení účtu';
      subtitle = accountSubject;
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'diff';
      details.push({ label: 'Stav účtu', before: 'Čeká na první přihlášení', after: 'Aktivní' });
      summary = `${actorName} dokončil první přihlášení a nastavil vlastní heslo.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Stav účtu', before: 'Čeká na první přihlášení', after: 'Aktivní' });
      break;
    }
    case 'ASSIGN':
    case 'ACCOUNT_ROLE_CHANGE': {
      title = `Změněna role účtu na ${nextRoleName}`;
      subtitle = accountSubject;
      badgeLabel = 'Role';
      badgeTone = 'neutral';
      detailLabel = 'Detail změny role';
      detailKind = prevRoleName ? 'diff' : 'info';
      if (prevRoleName) {
        details.push({ label: 'Role účtu', before: prevRoleName, after: nextRoleName });
      } else {
        details.push({ label: 'Role účtu', value: nextRoleName });
      }
      summary = `${actorName} změnil roli účtu „${targetName}“ z „${prevRoleName ?? 'Původní hodnota není zaznamenána'}“ na „${nextRoleName}“.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Role účtu', before: prevRoleName ?? 'Původní hodnota není zaznamenána', after: nextRoleName });
      break;
    }
    case 'DEACTIVATE': {
      title = 'Deaktivován účet';
      subtitle = accountSubject;
      badgeLabel = 'Účet';
      badgeTone = 'danger';
      detailLabel = 'Detail účtu';
      detailKind = 'diff';
      details.push({ label: 'Stav účtu', before: 'Aktivní', after: 'Neaktivní' });
      summary = `${actorName} deaktivoval účet „${targetName}“.`;
      targetLabel = accountSubject;
      changes.push({ label: 'Stav účtu', before: 'Aktivní', after: 'Neaktivní' });
      break;
    }
    case 'INVITE': {
      title = `Připravena historická pozvánka (${nextRoleName})`;
      subtitle = targetName;
      subjectParts = targetName ? [{ label: targetName }] : [];
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'info';
      details.push({ label: 'Role pozvánky', value: nextRoleName });
      summary = `${actorName} připravil historickou pozvánku k účtu s rolí „${nextRoleName}“.`;
      targetLabel = targetName;
      changes.push({ label: 'Role pozvánky', before: null, after: nextRoleName });
      break;
    }
    case 'ACCEPT': {
      title = 'Přijata pozvánka a aktivován účet';
      subtitle = targetName;
      subjectParts = targetName ? [{ label: targetName }] : [];
      badgeLabel = 'Účet';
      badgeTone = 'neutral';
      detailLabel = 'Detail účtu';
      detailKind = 'diff';
      details.push({ label: 'Stav účtu', before: 'Pozván', after: 'Aktivní' });
      summary = `${actorName} přijal pozvánku a aktivoval účet.`;
      targetLabel = targetName;
      changes.push({ label: 'Stav účtu', before: 'Pozván', after: 'Aktivní' });
      break;
    }
    case 'ROLE_NEW': {
      const rId = str(after.id);
      const rName = str(after.name) || 'Nová role';
      const roleExists = Boolean(rId && (rId === 'user' || lookups.activeRoleIds.has(rId)));
      title = `Vytvořena role „${rName}“`;
      subtitle = null;
      subjectParts = [{ label: rName, ...(roleExists ? { targetKind: 'accounts' as const } : {}) }];
      badgeLabel = 'Role';
      badgeTone = 'neutral';
      detailLabel = 'Detail role';
      detailKind = 'info';
      details.push({ label: 'Oprávnění', value: formatRolePermissionList(after.permissions) });
      summary = `${actorName} vytvořil roli „${rName}“.`;
      targetLabel = rName;
      changes.push({ label: 'Oprávnění', before: null, after: formatRolePermissionList(after.permissions) });
      break;
    }
    case 'ROLE_RESET': {
      const rName = str(after.name) || 'Uživatel';
      const rId = str(after.id) || str(before.id);
      const roleExists = rId === 'user' || lookups.activeRoleIds.has(rId);
      const count = typeof after.affectedCount === 'number'
        ? after.affectedCount
        : Array.isArray(after.affected) ? after.affected.length : 0;
      const added = Array.isArray(after.addedPermissions) ? after.addedPermissions : [];
      const removed = Array.isArray(after.removedPermissions) ? after.removedPermissions : [];
      title = 'Obnovena výchozí oprávnění role';
      subtitle = `${rName} · ${czechAccountCount(count)}`;
      subjectParts = [
        { label: rName, ...(roleExists ? { targetKind: 'accounts' as const } : {}) },
        { label: czechAccountCount(count) },
      ];
      badgeLabel = 'Role';
      badgeTone = 'neutral';
      detailLabel = 'Detail role';
      detailKind = 'info';
      if (added.length) {
        details.push({ label: 'Přidaná oprávnění', value: formatRolePermissionList(added) });
        changes.push({ label: 'Přidaná oprávnění', before: null, after: formatRolePermissionList(added) });
      }
      if (removed.length) {
        details.push({ label: 'Odebraná oprávnění', value: formatRolePermissionList(removed) });
        changes.push({ label: 'Odebraná oprávnění', before: formatRolePermissionList(removed), after: null });
      }
      summary = `${actorName} obnovil výchozí oprávnění role „${rName}“. Změna se týká ${czechAccountCount(count)}.`;
      targetLabel = rName;
      changes.push({ label: 'Dotčené účty', before: null, after: czechAccountCount(count) });
      break;
    }
    case 'ROLE_EDIT': {
      const rId = str(after.id) || str(before.id);
      const rName = str(after.name) || str(before.name) || lookups.roles.get(rId) || 'Role';
      const roleExists = rId === 'user' || lookups.activeRoleIds.has(rId);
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
        title = `Přidáno oprávnění „${permissionLabel(added[0])}“`;
        summary = `${actorName} přidal roli „${rName}“ oprávnění „${permissionLabel(added[0])}“. Změna se týká ${czechAccountCount(count)}.`;
      } else if (removed.length === 1 && added.length === 0) {
        title = `Odebráno oprávnění „${permissionLabel(removed[0])}“`;
        summary = `${actorName} odebral roli „${rName}“ oprávnění „${permissionLabel(removed[0])}“. Změna se týká ${czechAccountCount(count)}.`;
      } else {
        title = 'Upravena oprávnění role';
        summary = `${actorName} upravil roli „${rName}“. Změna se týká ${czechAccountCount(count)}.`;
      }
      subtitle = `${rName} · ${czechAccountCount(count)}`;
      subjectParts = [
        { label: rName, ...(roleExists ? { targetKind: 'accounts' as const } : {}) },
        { label: czechAccountCount(count) },
      ];
      badgeLabel = 'Role';
      badgeTone = 'neutral';
      detailLabel = 'Detail role';
      detailKind = oldName && oldName !== rName ? 'diff' : 'info';
      targetLabel = rName;
      if (oldName && oldName !== rName) {
        details.push({ label: 'Název role', before: oldName, after: rName });
        changes.push({ label: 'Název role', before: oldName, after: rName });
      }
      if (added.length) {
        details.push({ label: 'Přidaná oprávnění', value: formatRolePermissionList(added) });
        changes.push({ label: 'Přidaná oprávnění', before: null, after: formatRolePermissionList(added) });
      }
      if (removed.length) {
        details.push({ label: 'Odebraná oprávnění', value: formatRolePermissionList(removed) });
        changes.push({ label: 'Odebraná oprávnění', before: formatRolePermissionList(removed), after: null });
      }
      changes.push({ label: 'Dotčené účty', before: null, after: czechAccountCount(count) });
      break;
    }
    case 'ROLE_DROP': {
      const rName = str(before.name) || lookups.roles.get(str(before.id)) || 'Role';
      title = `Smazána role „${rName}“`;
      subtitle = null;
      subjectParts = [];
      badgeLabel = 'Role';
      badgeTone = 'danger';
      detailLabel = 'Detail role';
      detailKind = 'diff';
      details.push({ label: 'Stav role', before: 'Aktivní', after: 'Smazaná' });
      summary = `${actorName} smazal roli „${rName}“.`;
      targetLabel = rName;
      changes.push({ label: 'Stav role', before: 'Aktivní', after: 'Smazaná' });
      break;
    }
    case 'UNPAIR': {
      const txId = str(after.id);
      const txInfo = txId ? lookups.transactions.get(txId) : undefined;
      const custId = txInfo?.customerId ?? '';
      const cust = custId ? lookups.customers.get(custId) : null;
      const cleaned = cleanUserNote(str(after.reason), lookups);
      const amt = txInfo?.amount ? formatCzk(txInfo.amount) : '';
      title = amt ? `Odpárována platba ${amt}` : 'Odpárována platba';
      subtitle = [cust, txInfo?.vs ? `VS ${txInfo.vs}` : ''].filter(Boolean).join(' · ') || null;
      subjectParts = [];
      if (cust) subjectParts.push({ label: cust, ...(lookups.customers.has(custId) ? { targetKind: 'customer' as const } : {}) });
      if (txInfo?.vs) subjectParts.push({ label: `VS ${txInfo.vs}`, ...(txInfo ? { targetKind: 'payment' as const } : {}) });
      badgeLabel = 'Odpárování';
      badgeTone = 'warning';
      detailLabel = 'Detail odpárování';
      detailKind = 'info';
      reason = cleaned.reason;
      if (reason) details.push({ label: 'Důvod', value: reason });
      summary = `${actorName} odpároval ${paymentLabel(txId, null, lookups)}${amt ? ` (${amt})` : ''}.`;
      targetLabel = cust || (txInfo?.vs ? `VS ${txInfo.vs}` : null);
      break;
    }
    case 'GPC_COMMIT': {
      const committed = Number(after.committed ?? 0);
      const matched = Number(after.matched ?? 0);
      const unmatched = Number(after.unmatched ?? 0);
      const duplicates = Number(after.duplicates ?? 0);
      title = `Zaúčtován bankovní výpis GPC (${committed} ${czechPaymentsWord(committed)})`;
      subtitle = `Spárováno: ${matched} · K vyřízení: ${unmatched}`;
      subjectParts = [{ label: `Spárováno: ${matched}` }, { label: `K vyřízení: ${unmatched}` }];
      badgeLabel = 'Import';
      badgeTone = 'success';
      detailLabel = 'Detail importu';
      detailKind = 'info';
      if (duplicates > 0) details.push({ label: 'Přeskočené duplicity', value: String(duplicates) });
      summary = `${actorName} zaúčtoval bankovní výpis GPC (${committed} ${czechPaymentsWord(committed)}).`;
      targetLabel = `Spárováno: ${matched}, k vyřízení: ${unmatched}`;
      changes.push({ label: 'Zaúčtované platby', before: null, after: String(committed) });
      changes.push({ label: 'Spárováno / K vyřízení', before: null, after: `${matched} / ${unmatched}` });
      if (duplicates > 0) changes.push({ label: 'Přeskočené duplicity', before: null, after: String(duplicates) });
      break;
    }
  }

  const category: AuditCategory =
    row.operation.startsWith('BACKUP_')
      ? 'organization'
      : row.operation === 'UNPAIR' || row.operation === 'GPC_COMMIT'
        ? 'payments'
        : 'accounts';
  return finalizeAuditEvent({
    id: eventNumber,
    eventNumber,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    badgeLabel,
    badgeTone,
    createdAt: row.createdAt,
    actorName,
    actorRoleName,
    title,
    subtitle,
    subjectParts,
    detailLabel,
    detailKind,
    detailSummary: null,
    adjustmentAmounts: null,
    details,
    summary,
    targetLabel,
    reason,
    changes,
  });
}

const APP_SETTINGS_FIELDS: Array<[string, string, (val: unknown) => string]> = [
  ['company_name', 'Název společnosti', v => str(v) || 'Nevyplněno'],
  ['ico', 'IČO', v => str(v) || 'Nevyplněno'],
  ['dic', 'DIČ', v => str(v) || 'Nevyplněno'],
  ['address', 'Adresa společnosti', v => str(v) || 'Nevyplněno'],
  ['contact_email', 'Kontaktní e-mail', v => str(v) || 'Nevyplněno'],
  ['contact_phone', 'Kontaktní telefon', v => str(v) || 'Nevyplněno'],
  ['bank_account', 'Bankovní účet', v => str(v) || 'Nevyplněno'],
  ['bank_code', 'Kód banky', v => str(v) || 'Nevyplněno'],
  ['receipt_prefix', 'Prefix dokladů', v => str(v) || 'Nevyplněno'],
  ['default_due_days', 'Výchozí splatnost (dny)', v => (v == null ? 'Nevyplněno' : String(v))],
  ['overdue_grace_days', 'Tolerance po splatnosti (dny)', v => (v == null ? 'Nevyplněno' : String(v))],
  ['auto_pair_by_name', 'Automatické párování dle jména', v => (v ? 'Zapnuto' : 'Vypnuto')],
  ['allow_partial_payments', 'Povolit částečné úhrady', v => (v ? 'Zapnuto' : 'Vypnuto')],
];

function presentAppSettings(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const oldRow = row.oldRow ?? {};
  const newRow = row.newRow ?? {};
  const changes: AuditChangeDiff[] = [];
  const details: AuditDetailItem[] = [];
  const isInsert = row.operation === 'INSERT';

  for (const [col, label, format] of APP_SETTINGS_FIELDS) {
    const prev = oldRow[col];
    const next = newRow[col];
    if (isInsert) {
      if (next !== null && next !== undefined && str(next) !== '') {
        const formatted = format(next);
        changes.push({ label, before: 'Nenastaveno', after: formatted });
        details.push({ label, value: formatted });
      }
    } else if (JSON.stringify(prev ?? null) !== JSON.stringify(next ?? null)) {
      const prevFmt = format(prev);
      const nextFmt = format(next);
      changes.push({ label, before: prevFmt, after: nextFmt });
      details.push({ label, before: prevFmt, after: nextFmt });
    }
  }

  const company = str(newRow.company_name) || 'Organizace';
  return finalizeAuditEvent({
    id: row.id,
    eventNumber: row.id,
    category: 'organization',
    categoryLabel: CATEGORY_LABELS.organization,
    badgeLabel: 'Nastavení',
    badgeTone: 'neutral',
    createdAt: row.createdAt,
    actorName,
    actorRoleName,
    title: isInsert ? 'Nastaveny údaje společnosti a dokladů' : 'Upraveny údaje společnosti a dokladů',
    subtitle: company,
    subjectParts: [{ label: company, targetKind: 'organization' }],
    detailLabel: 'Detail nastavení',
    detailKind: isInsert ? 'info' : 'diff',
    detailSummary: null,
    adjustmentAmounts: null,
    details,
    summary: `${actorName} ${isInsert ? 'nastavil' : 'upravil'} údaje společnosti a dokladů.`,
    targetLabel: company,
    reason: null,
    changes,
  });
}

function presentScheduleAdjustment(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const data = row.newRow ?? {};
  const kind = str(data.kind);
  const isDiscount = kind === 'discount';
  const scheduleId = str(data.schedule_id);
  const schedule = lookups.schedules.get(scheduleId);
  const custId = schedule?.customerId ?? '';
  const customer = custId ? lookups.customers.get(custId) : null;
  const hasCustomer = Boolean(custId && lookups.customers.has(custId));
  const hasSchedule = Boolean(schedule && hasCustomer);
  const periodLabel = formatPeriodCs(schedule?.period);
  const amountText = formatCzkOptional(data.amount);
  const amount = amountText ?? '0 Kč';
  const verb = isDiscount ? 'uplatnil slevu' : 'odepsal nedoplatek';
  const targetParts = [periodLabel || 'předpis', schedule?.equipmentName, customer].filter(Boolean);
  const cleanedReason = cleanUserNote(str(data.reason), lookups);

  const origAmount = formatCzkOptional(data.scheduled_before);
  const resAmount = formatCzkOptional(data.scheduled_after);
  const adjustmentAmounts: AuditAdjustmentComparison | null = origAmount && resAmount
    ? { originalAmount: origAmount, resultingAmount: resAmount }
    : null;

  const details: AuditDetailItem[] = [];
  if (origAmount && resAmount) {
    details.push({ label: 'Předepsaná částka', before: origAmount, after: resAmount });
  }
  if (cleanedReason.reason) details.push({ label: 'Důvod', value: cleanedReason.reason });
  if (schedule?.equipmentName) details.push({ label: 'Zařízení', value: schedule.equipmentName });

  const subjectParts: AuditSubjectPart[] = [];
  if (customer) subjectParts.push({ label: customer, ...(hasCustomer ? { targetKind: 'customer' as const } : {}) });
  if (periodLabel) subjectParts.push({ label: periodLabel, ...(hasSchedule ? { targetKind: 'schedule' as const } : {}) });

  return finalizeAuditEvent({
    id: row.id,
    eventNumber: row.id,
    category: 'adjustments',
    categoryLabel: CATEGORY_LABELS.adjustments,
    badgeLabel: isDiscount ? 'Sleva' : 'Odpis',
    badgeTone: 'warning',
    createdAt: row.createdAt,
    actorName,
    actorRoleName,
    title: amountText
      ? `${isDiscount ? 'Uplatněna sleva' : 'Odepsán nedoplatek'} ${amountText}`
      : isDiscount
        ? 'Uplatněna sleva'
        : 'Odepsán nedoplatek',
    subtitle: [customer, periodLabel].filter(Boolean).join(' · ') || null,
    subjectParts,
    detailLabel: isDiscount ? 'Detail slevy' : 'Detail odpisu',
    detailKind: 'adjustment',
    detailSummary: null,
    adjustmentAmounts,
    details,
    summary: `${actorName} ${verb} ${amount} u předpisu ${periodLabel || 'předpis'}${customer ? ` (${customer})` : ''}.`,
    targetLabel: targetParts.join(' · '),
    reason: cleanedReason.reason,
    changes: [
      { label: 'Druh úpravy', before: null, after: isDiscount ? 'Jednorázová sleva' : 'Úplný odpis' },
      { label: 'Předepsaná částka', before: origAmount ?? '—', after: resAmount ?? '—' },
    ],
  });
}

function presentCreditLedger(row: RawAuditRow, lookups: Lookups): ReadableAuditEvent {
  const { actorName, actorRoleName } = resolveActor(row, lookups);
  const data = row.newRow ?? row.oldRow ?? {};
  const entryType = str(data.entry_type);
  const custId = str(data.customer_id);
  const hasCustomer = Boolean(custId && lookups.customers.has(custId));
  const customer = customerNameFor(custId, data, lookups) || 'zákazník';
  const amount = formatCzk(data.amount);
  const receipt = str(data.receipt_number);
  const scheduleId = str(data.schedule_id);
  const schedule = lookups.schedules.get(scheduleId);
  const hasSchedule = Boolean(schedule && hasCustomer);
  const cleaned = cleanUserNote(str(data.note), lookups);

  let title = `Upraven kredit ${amount}`;
  let subtitle: string | null = customer;
  const subjectParts: AuditSubjectPart[] = [{ label: customer, ...(hasCustomer ? { targetKind: 'customer' as const } : {}) }];
  let badgeLabel = 'Kredit';
  let badgeTone: AuditBadgeTone = 'success';
  let detailLabel = 'Detail kreditu';
  let detailKind: AuditDetailKind = 'info';
  const details: AuditDetailItem[] = [];

  let summary = `${actorName} upravil kredit zákazníka ${customer} (${amount}).`;
  let targetLabel: string | null = customer;
  const changes: AuditChangeDiff[] = [];

  if (row.operation === 'DELETE') {
    title = `Zrušen pohyb kreditu ${amount}`;
    badgeTone = 'danger';
    detailKind = 'diff';
    details.push({ label: 'Stav pohybu', before: 'Aktivní', after: 'Odstraněno' });
    summary = `${actorName} zrušil dřívější pohyb kreditu ${amount} u zákazníka ${customer}.`;
    changes.push({ label: 'Zrušený pohyb', before: amount, after: 'Odstraněno' });
  } else if (entryType === 'refund') {
    title = `Vrácen kredit ${amount}`;
    subtitle = [customer, receipt].filter(Boolean).join(' · ');
    if (receipt) subjectParts.push({ label: receipt });
    badgeLabel = 'Vratka';
    badgeTone = 'warning';
    detailLabel = 'Detail vratky';
    summary = `${actorName} vrátil zákazníkovi ${customer} kredit ${amount}${receipt ? ` (${receipt})` : ''}.`;
    if (receipt) targetLabel = `${receipt} · ${customer}`;
    changes.push({ label: 'Vrácená částka', before: null, after: amount });
  } else if (entryType === 'credit_applied') {
    const period = formatPeriodCs(schedule?.period);
    title = `Započten kredit ${amount}`;
    subtitle = [customer, period].filter(Boolean).join(' · ');
    if (period) subjectParts.push({ label: period, ...(hasSchedule ? { targetKind: 'schedule' as const } : {}) });
    summary = `${actorName} započetl kredit ${amount} na předpis ${period || ''}${period ? ' ' : ''}(${customer}).`.replace(/\s+\(/, ' (');
    if (period) targetLabel = `${customer} · ${period}`;
    changes.push({ label: 'Započtený kredit', before: null, after: amount });
  } else if (entryType === 'overpayment' || entryType === 'bank_payment') {
    title = `Připsán kredit ${amount}`;
    summary = `${actorName} připsal kredit ${amount} zákazníkovi ${customer}.`;
    changes.push({ label: 'Připsaný kredit', before: null, after: amount });
  }

  if (cleaned.reason) {
    details.push({ label: 'Důvod', value: cleaned.reason });
  }

  const category: AuditCategory = entryType === 'refund' ? 'adjustments' : 'payments';
  return finalizeAuditEvent({
    id: row.id,
    eventNumber: row.id,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    badgeLabel,
    badgeTone,
    createdAt: row.createdAt,
    actorName,
    actorRoleName,
    title,
    subtitle,
    subjectParts,
    detailLabel,
    detailKind,
    detailSummary: null,
    adjustmentAmounts: null,
    details,
    summary,
    targetLabel,
    reason: cleaned.reason,
    changes,
  });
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
  const txCents = safeCents(refData.amount ?? txMeta?.amount);
  const amountText = txCents !== null ? formatCzkFromCents(txCents) : null;
  const amount = amountText ?? '0 Kč';
  const custId = str(refData.customer_id) || txMeta?.customerId || str((allocRows[0]?.newRow ?? allocRows[0]?.oldRow)?.customer_id);
  const customerName = customerNameFor(custId, refData, lookups);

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

  // Never fall back to original payment message on cancellation or unpair.
  const rawNoteSource = isCancel
    ? str(refData.pairing_reason)
    : isUnpair
      ? str(unpairRow?.newRow?.reason) || str(refData.pairing_reason)
      : str(unpairRow?.newRow?.reason) || str(refData.pairing_reason) || str(refData.message);
  const noteData = cleanUserNote(rawNoteSource, lookups);
  const { actorName, actorRoleName } = resolveActor(primaryRow, lookups, noteData.embeddedActorId);

  const insertAllocs = allocRows.filter(r => r.operation === 'INSERT');
  const overpaymentCredits = creditRows.filter(r => r.operation === 'INSERT' && str((r.newRow ?? {}).entry_type) === 'overpayment');
  const allocatedCents = insertAllocs.reduce((sum, r) => sum + (safeCents((r.newRow ?? {}).amount) ?? 0n), 0n);
  const creditCents = overpaymentCredits.reduce((sum, r) => sum + (safeCents((r.newRow ?? {}).amount) ?? 0n), 0n);

  let category: AuditCategory = 'payments';
  let badgeLabel = 'Platba';
  let badgeTone: AuditBadgeTone = 'success';
  let title = amountText ? `Upravena vazba platby ${amountText}` : 'Upravena vazba platby';
  const docOrVs = receipt || (vs ? `VS ${vs}` : '');
  const subtitle = [customerName, docOrVs].filter(Boolean).join(' · ') || (paymentType === 'cash' ? 'Hotovost' : null);
  let detailLabel = 'Detail platby';
  let detailKind: AuditDetailKind = 'payment';
  let detailSummary: string | null = null;
  const details: AuditDetailItem[] = [];

  let summary = `${actorName} upravil ${paymentLabel(txId, refData, lookups)}.`;
  let reason: string | null = null;
  const changes: AuditChangeDiff[] = [];

  if (isCancel) {
    category = 'adjustments';
    badgeLabel = 'Storno';
    badgeTone = 'danger';
    title = amountText ? `Stornována hotovostní platba ${amountText}` : 'Stornována hotovostní platba';
    detailLabel = 'Detail storna';
    detailKind = 'cancellation';
    reason = noteData.reason;
    const receiptAlreadyInHeader = Boolean(receipt && subtitle?.includes(receipt));
    const amountAlreadyInHeader = Boolean(amountText && title.includes(amountText));
    if (receipt && !receiptAlreadyInHeader) details.push({ label: 'Doklad', value: receipt });
    if (amountText && !amountAlreadyInHeader) details.push({ label: 'Částka stornovaného dokladu', value: amountText });
    if (firstStatus && firstStatus !== 'cancelled') {
      details.push({ label: 'Stav dokladu', before: paymentStatusCs(firstStatus), after: 'Stornováno' });
    } else {
      details.push({ label: 'Stav dokladu', value: 'Stornováno' });
    }
    if (reason) details.push({ label: 'Důvod', value: reason });

    summary = `${actorName} stornoval ${receipt ? `PPD č. ${receipt}` : 'hotovostní doklad'} (${amount})${customerName ? ` u zákazníka ${customerName}` : ''}.`;
    changes.push({ label: 'Stav dokladu', before: paymentStatusCs(firstStatus), after: 'Stornováno' });
    if (amountText) changes.push({ label: 'Částka stornovaného dokladu', before: null, after: amountText });
  } else if (isUnpair) {
    category = 'adjustments';
    badgeLabel = 'Odpárování';
    badgeTone = 'warning';
    title = amountText ? `Odpárována platba ${amountText}` : 'Odpárována platba';
    detailLabel = 'Detail odpárování';
    detailKind = firstStatus && finalStatus && firstStatus !== finalStatus ? 'diff' : 'info';
    reason = noteData.reason;
    if (firstStatus && finalStatus && firstStatus !== finalStatus) {
      details.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
    }
    const detachedCents = allocRows
      .filter(r => r.operation === 'DELETE')
      .reduce((sum, r) => sum + (safeCents((r.oldRow ?? {}).amount) ?? 0n), 0n);
    if (detachedCents > 0n && (txCents === null || detachedCents !== txCents)) {
      details.push({ label: 'Odpárovaná částka', value: formatCzkFromCents(detachedCents) });
    }
    if (reason) details.push({ label: 'Důvod', value: reason });

    summary = `${actorName} odpároval ${paymentLabel(txId, refData, lookups)} (${amount})${customerName ? ` od zákazníka ${customerName}` : ''}.`;
    changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
    if (detachedCents > 0n) changes.push({ label: 'Odpárovaná částka', before: formatCzkFromCents(detachedCents), after: 'Vráceno k vyřízení' });
  } else {
    if (isCashInsert) {
      title = amountText ? `Přijata hotovost ${amountText}` : 'Přijata hotovost';
      reason = cleanUserNote(str(refData.message), lookups).reason;
      summary = `${actorName} přijal hotovost ${amount}${receipt ? ` (${receipt})` : ''}${customerName ? ` od zákazníka ${customerName}` : ''}.`;
      changes.push({ label: 'Přijatá částka', before: null, after: amount });
    } else if (isManualPair) {
      title = amountText ? `Ručně spárována platba ${amountText}` : 'Ručně spárována platba';
      reason = cleanUserNote(str((allocRows[0]?.newRow ?? {}).note), lookups).reason;
      summary = `${actorName} ručně spároval ${paymentLabel(txId, refData, lookups)} (${amount})${customerName ? ` se zákazníkem ${customerName}` : ''}.`;
      if (firstStatus && finalStatus && firstStatus !== finalStatus) {
        details.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
        changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
      }
    } else if (isBankInsert) {
      title = amountText ? `Zaevidována bankovní platba ${amountText}` : 'Zaevidována bankovní platba';
      summary = `${actorName} zaevidoval bankovní platbu ${amount}${vs ? ` (VS ${vs})` : ''}${customerName ? ` – ${customerName}` : ''}.`;
      changes.push({ label: 'Stav platby', before: null, after: paymentStatusCs(finalStatus) });
    } else if (bankRows.some(r => r.operation === 'UPDATE') && creditRows.some(r => r.operation === 'DELETE')) {
      title = amountText ? `Upravena vazba platby ${amountText}` : 'Upravena vazba platby';
      summary = `${actorName} provedl korekci vazby platby ${amount}${vs ? ` (VS ${vs})` : ''}.`;
      if (firstStatus && finalStatus && firstStatus !== finalStatus) {
        details.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
      }
      changes.push({ label: 'Stav platby', before: paymentStatusCs(firstStatus), after: paymentStatusCs(finalStatus) });
    }

    const isFullSinglePrescription =
      insertAllocs.length === 1 &&
      overpaymentCredits.length === 0 &&
      txCents !== null &&
      txCents > 0n &&
      allocatedCents === txCents &&
      (finalStatus === 'paired' || finalStatus === null);

    if (isFullSinglePrescription) {
      const aData = (insertAllocs[0].newRow ?? {}) as Record<string, unknown>;
      const sch = lookups.schedules.get(str(aData.payment_schedule_id));
      if (sch?.period === 'ODKUP') {
        detailSummary = 'Úhrada odkupu v plné výši';
      } else if (sch?.period) {
        detailSummary = `Úhrada předpisu za ${formatPeriodCsLower(sch.period)} v plné výši`;
      } else {
        detailSummary = 'Úhrada předpisu v plné výši';
      }
      const period = formatPeriodCs(sch?.period) || 'předpis';
      changes.push({ label: `Úhrada předpisu (${period})`, before: null, after: formatCzk(aData.amount) });
    } else {
      const periodCounts = new Map<string, number>();
      for (const alloc of insertAllocs) {
        const aData = (alloc.newRow ?? {}) as Record<string, unknown>;
        const periodKey = lookups.schedules.get(str(aData.payment_schedule_id))?.period ?? '';
        periodCounts.set(periodKey, (periodCounts.get(periodKey) ?? 0) + 1);
      }

      for (const alloc of insertAllocs) {
        const aData = (alloc.newRow ?? {}) as Record<string, unknown>;
        const sch = lookups.schedules.get(str(aData.payment_schedule_id));
        const periodKey = sch?.period ?? '';
        const periodLower = formatPeriodCsLower(periodKey);
        const periodTitle = formatPeriodCs(periodKey) || 'předpis';
        const equipSuffix = (periodCounts.get(periodKey) ?? 0) > 1 && sch?.equipmentName ? ` (${sch.equipmentName})` : '';
        const allocLabel = periodKey === 'ODKUP'
          ? `Úhrada odkupu${equipSuffix}`
          : periodLower
            ? `Předpis za ${periodLower}${equipSuffix}`
            : `Úhrada předpisu${equipSuffix}`;
        const allocAmount = formatCzk(aData.amount);
        details.push({ label: allocLabel, value: allocAmount });
        changes.push({ label: `Úhrada předpisu (${periodTitle})`, before: null, after: allocAmount });
      }

      for (const credit of overpaymentCredits) {
        const cData = (credit.newRow ?? {}) as Record<string, unknown>;
        const creditAmount = formatCzk(cData.amount);
        details.push({ label: 'Přeplatek do kreditu', value: creditAmount });
        changes.push({ label: 'Přeplatek převedený do kreditu', before: null, after: creditAmount });
      }

      const isFreshPayment = isCashInsert || isBankInsert || firstStatus === 'unassigned' || firstStatus === 'requires_confirmation';
      if (txCents !== null && isFreshPayment && (insertAllocs.length > 0 || overpaymentCredits.length > 0)) {
        const remainderCents = txCents - allocatedCents - creditCents;
        if (remainderCents > 0n && (finalStatus === 'partially_allocated' || finalStatus === 'unassigned' || finalStatus === 'requires_confirmation')) {
          details.push({ label: 'Nepřiřazeno', value: formatCzkFromCents(remainderCents) });
        }
      }

      if (isBankInsert && insertAllocs.length === 0 && overpaymentCredits.length === 0 && finalStatus) {
        details.push({ label: 'Stav platby', value: paymentStatusCs(finalStatus) });
      }
    }

    if (reason) {
      details.push({ label: 'Poznámka', value: reason });
    }
  }

  const targetParts = [docOrVs, customerName].filter(Boolean);
  const txExists = lookups.transactions.has(txId);
  const hasCustomer = Boolean(custId && lookups.customers.has(custId));
  const subjectParts: AuditSubjectPart[] = [];
  if (customerName) {
    subjectParts.push({ label: customerName, ...(hasCustomer ? { targetKind: 'customer' as const } : {}) });
  }
  if (docOrVs) {
    subjectParts.push({ label: docOrVs, ...(txExists ? { targetKind: 'payment' as const } : {}) });
  } else if (!customerName && paymentType === 'cash') {
    subjectParts.push({ label: 'Hotovost', ...(txExists ? { targetKind: 'payment' as const } : {}) });
  }

  return finalizeAuditEvent({
    id: primaryRow.id,
    eventNumber: primaryRow.id,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    badgeLabel,
    badgeTone,
    createdAt: primaryRow.createdAt,
    actorName,
    actorRoleName,
    title,
    subtitle,
    subjectParts,
    detailLabel,
    detailKind,
    detailSummary,
    adjustmentAmounts: null,
    details,
    summary,
    targetLabel: targetParts.join(' · ') || (paymentType === 'cash' ? 'Hotovost' : 'Bankovní převod'),
    reason,
    changes,
  });
}

function presentGroup(groupRows: RawAuditRow[], lookups: Lookups): ReadableAuditEvent[] {
  const ordered = [...groupRows].sort((a, b) => a.id - b.id);
  const events: ReadableAuditEvent[] = [];
  const consumed = new Set<number>();

  // 1. Legacy system bulk cleanup deletes
  if (ordered.every(r => r.actor === 'system' && r.operation === 'DELETE')) {
    const first = ordered[0];
    const { actorName } = resolveActor(first, lookups);
    return [finalizeAuditEvent({
      id: first.id,
      eventNumber: first.id,
      category: 'adjustments',
      categoryLabel: CATEGORY_LABELS.adjustments,
      badgeLabel: 'Systém',
      badgeTone: 'neutral',
      createdAt: first.createdAt,
      actorName,
      actorRoleName: null,
      title: `Odstraněny historické záznamy (${ordered.length})`,
      subtitle: 'Historický hromadný úklid dat',
      subjectParts: [{ label: 'Historický hromadný úklid dat' }],
      detailLabel: 'Detail záznamu',
      detailKind: 'diff',
      detailSummary: null,
      adjustmentAmounts: null,
      details: [{ label: 'Odstraněné položky', before: String(ordered.length), after: '0' }],
      summary: `Systém odstranil sadu historických testovacích nebo resetovaných záznamů (počet položek: ${ordered.length}).`,
      targetLabel: 'Historický hromadný úklid dat',
      reason: null,
      changes: [{ label: 'Odstraněné položky', before: String(ordered.length), after: '0' }],
    })];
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
    const duplicates = gpcControl ? Number(stats.duplicates ?? 0) : 0;
    changes.push({ label: 'Zaúčtované platby', before: null, after: String(committed) });
    changes.push({ label: 'Spárováno / K vyřízení', before: null, after: `${matched} / ${unmatched}` });
    if (duplicates > 0) changes.push({ label: 'Přeskočené duplicity', before: null, after: String(duplicates) });

    const details: AuditDetailItem[] = [];
    if (duplicates > 0) details.push({ label: 'Přeskočené duplicity', value: String(duplicates) });

    events.push(finalizeAuditEvent({
      id: anchor.id,
      eventNumber: anchor.id,
      category: 'payments',
      categoryLabel: CATEGORY_LABELS.payments,
      badgeLabel: 'Import',
      badgeTone: 'success',
      createdAt: anchor.createdAt,
      actorName,
      actorRoleName,
      title: `Zaúčtován bankovní výpis GPC (${committed} ${czechPaymentsWord(committed)})`,
      subtitle: `Spárováno: ${matched} · K vyřízení: ${unmatched}`,
      subjectParts: [{ label: `Spárováno: ${matched}` }, { label: `K vyřízení: ${unmatched}` }],
      detailLabel: 'Detail importu',
      detailKind: 'info',
      detailSummary: null,
      adjustmentAmounts: null,
      details,
      summary: `${actorName} zaúčtoval bankovní výpis GPC (${committed} ${czechPaymentsWord(committed)}).`,
      targetLabel: `Spárováno: ${matched}, k vyřízení: ${unmatched}`,
      reason: null,
      changes,
    }));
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
    const totalReleasedCents = overpayments.reduce((sum, r) => sum + (safeCents((r.newRow ?? {}).amount) ?? 0n), 0n);
    const custId = str((anchor.newRow ?? {}).customer_id);
    const cust = customerNameFor(custId, anchor.newRow, lookups);
    const hasCust = Boolean(custId && lookups.customers.has(custId));
    const cleaned = cleanUserNote(str((anchor.newRow ?? {}).note), lookups);
    const releasedFormatted = formatCzkFromCents(totalReleasedCents);
    for (const r of [...allocUpdates, ...overpayments]) consumed.add(r.id);
    const details: AuditDetailItem[] = [];
    if (cleaned.reason) details.push({ label: 'Důvod', value: cleaned.reason });
    events.push(finalizeAuditEvent({
      id: anchor.id,
      eventNumber: anchor.id,
      category: 'adjustments',
      categoryLabel: CATEGORY_LABELS.adjustments,
      badgeLabel: 'Vyúčtování',
      badgeTone: 'warning',
      createdAt: anchor.createdAt,
      actorName,
      actorRoleName,
      title: `Převedeno při vyúčtování ${releasedFormatted} do kreditu`,
      subtitle: cust,
      subjectParts: cust ? [{ label: cust, ...(hasCust ? { targetKind: 'customer' as const } : {}) }] : [],
      detailLabel: 'Detail vyúčtování',
      detailKind: 'info',
      detailSummary: null,
      adjustmentAmounts: null,
      details,
      summary: `${actorName} upravil alokaci při vyúčtování a převedl ${releasedFormatted} do kreditu${cust ? ` zákazníka ${cust}` : ''}.`,
      targetLabel: cust,
      reason: cleaned.reason,
      changes: [{ label: 'Připsaný kredit', before: null, after: releasedFormatted }],
    }));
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
      const custId = str(data.customer_id);
      const cust = customerNameFor(custId, data, lookups);
      const hasCust = Boolean(custId && lookups.customers.has(custId));
      const schId = str(data.payment_schedule_id);
      const sch = lookups.schedules.get(schId);
      const hasSch = Boolean(sch && hasCust);
      const period = formatPeriodCs(sch?.period);
      const allocAmount = formatCzk(data.amount);
      const reason = cleanUserNote(str(data.note), lookups).reason;
      const details: AuditDetailItem[] = [];
      if (reason) details.push({ label: 'Poznámka', value: reason });
      const subjectParts: AuditSubjectPart[] = [];
      if (cust) subjectParts.push({ label: cust, ...(hasCust ? { targetKind: 'customer' as const } : {}) });
      if (period) subjectParts.push({ label: period, ...(hasSch ? { targetKind: 'schedule' as const } : {}) });
      events.push(finalizeAuditEvent({
        id: r.id,
        eventNumber: r.id,
        category: 'payments',
        categoryLabel: CATEGORY_LABELS.payments,
        badgeLabel: 'Platba',
        badgeTone: 'success',
        createdAt: r.createdAt,
        actorName,
        actorRoleName,
        title: `Upraveno přiřazení platby ${allocAmount}`,
        subtitle: [cust, period].filter(Boolean).join(' · ') || null,
        subjectParts,
        detailLabel: 'Detail platby',
        detailKind: 'payment',
        detailSummary: null,
        adjustmentAmounts: null,
        details,
        summary: `${actorName} upravil přiřazení platby (${allocAmount})${period ? ` na předpis ${period}` : ''}${cust ? ` – ${cust}` : ''}.`,
        targetLabel: [period, cust].filter(Boolean).join(' · '),
        reason,
        changes: [{ label: 'Přiřazená částka', before: null, after: allocAmount }],
      }));
    } else {
      const { actorName, actorRoleName } = resolveActor(r, lookups);
      events.push(finalizeAuditEvent({
        id: r.id,
        eventNumber: r.id,
        category: 'organization',
        categoryLabel: CATEGORY_LABELS.organization,
        badgeLabel: 'Systém',
        badgeTone: 'neutral',
        createdAt: r.createdAt,
        actorName,
        actorRoleName,
        title: 'Systémová změna záznamu',
        subtitle: null,
        subjectParts: [],
        detailLabel: 'Detail záznamu',
        detailKind: 'info',
        detailSummary: null,
        adjustmentAmounts: null,
        details: [],
        summary: `${actorName} provedl systémovou změnu záznamu.`,
        targetLabel: null,
        reason: null,
        changes: [],
      }));
    }
  }

  return events.sort((a, b) => b.eventNumber - a.eventNumber);
}

function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function canAccessAuditTargetKind(access: Access | undefined, kind: AuditTargetKind): boolean {
  if (!access) return true;
  switch (kind) {
    case 'payment':
      return hasPermission(access, 'payments.read');
    case 'schedule':
      return hasPermission(access, 'schedules.read') && hasPermission(access, 'customers.read');
    case 'customer':
      return hasPermission(access, 'customers.read');
    case 'accounts':
      return hasPermission(access, 'accounts.manage');
    case 'organization':
      return hasPermission(access, 'organization.manage');
  }
}

function redactEventTargets(event: ReadableAuditEvent, access?: Access): ReadableAuditEvent {
  if (!access || event.subjectParts.length === 0) return event;
  return {
    ...event,
    subjectParts: event.subjectParts.map(part =>
      part.targetKind && !canAccessAuditTargetKind(access, part.targetKind)
        ? { label: part.label }
        : part,
    ),
  };
}

function mapRawAuditRow(r: Record<string, unknown>): RawAuditRow {
  const actor = String(r.actor);
  const createdAt = new Date(String(r.created_at)).toISOString();
  const createdAtKey = r.created_at_key ? String(r.created_at_key) : createdAt;
  return {
    id: Number(r.id),
    tableName: String(r.table_name),
    operation: String(r.operation),
    actor,
    actorRole: r.actor_role ? String(r.actor_role) : null,
    actorName: r.actor_name ? String(r.actor_name) : null,
    actorRoleName: r.actor_role_name ? String(r.actor_role_name) : null,
    txId: r.tx_id ? String(r.tx_id) : null,
    oldRow: asObj(r.old_row),
    newRow: asObj(r.new_row),
    createdAt,
    legacyKey: `${createdAtKey}|${actor}`,
  };
}

function groupKeyOf(row: RawAuditRow): string {
  return row.txId ? `tx:${row.txId}` : `legacy:${row.legacyKey}`;
}

export async function listReadableAuditEvents(options?: {
  cursor?: number;
  limit?: number;
  category?: AuditCategory;
  query?: string;
  access?: Access;
}): Promise<AuditFeedResponse> {
  const limit = Math.min(Math.max(options?.limit ?? 30, 1), 100);
  const needle = options?.query ? normalizeSearch(options.query.trim()) : '';
  const CHUNK_SIZE = 600;
  const MAX_BATCHES = 40;
  const auditedTablesSql = sql`table_name IN ('access_control', 'app_settings', 'bank_transactions', 'schedule_adjustments', 'customer_credit_ledger', 'payment_allocations')`;

  let scanBeforeId: number | undefined = options?.cursor;
  const seenGroups = new Set<string>();
  let pending: ReadableAuditEvent[] = [];
  const finalized: ReadableAuditEvent[] = [];
  let eof = false;
  let batches = 0;

  while (batches < MAX_BATCHES) {
    batches += 1;
    const cursorClause = scanBeforeId !== undefined ? sql`AND id < ${scanBeforeId}` : sql``;
    const rawRows = await db.execute(sql`
      SELECT id, table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id::text AS tx_id,
             old_row, new_row, created_at,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_key
      FROM audit_events
      WHERE ${auditedTablesSql}
        ${cursorClause}
      ORDER BY id DESC
      LIMIT ${CHUNK_SIZE}
    `);

    const mapped = rawRows.map(r => mapRawAuditRow(r as Record<string, unknown>));
    if (!mapped.length) {
      eof = true;
      break;
    }

    const chunkMinId = mapped[mapped.length - 1].id;
    const reachedEnd = mapped.length < CHUNK_SIZE;

    const unseenTxIds = new Set<string>();
    const unseenLegacySeedIds: number[] = [];
    const queuedLegacyKeys = new Set<string>();

    for (const row of mapped) {
      const key = groupKeyOf(row);
      if (seenGroups.has(key)) continue;
      if (row.txId) {
        unseenTxIds.add(row.txId);
      } else if (!queuedLegacyKeys.has(row.legacyKey)) {
        queuedLegacyKeys.add(row.legacyKey);
        unseenLegacySeedIds.push(row.id);
      }
    }

    const expandedRows: RawAuditRow[] = [];
    if (unseenTxIds.size > 0) {
      const txExpanded = await db.execute(sql`
        SELECT id, table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id::text AS tx_id,
               old_row, new_row, created_at,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_key
        FROM audit_events
        WHERE ${auditedTablesSql}
          AND tx_id IN (${sql.join([...unseenTxIds].map(id => sql`${id}::uuid`), sql`,`)})
        ORDER BY id DESC
      `);
      for (const r of txExpanded) expandedRows.push(mapRawAuditRow(r as Record<string, unknown>));
    }

    if (unseenLegacySeedIds.length > 0) {
      const legacyExpanded = await db.execute(sql`
        SELECT id, table_name, operation, actor, actor_role, actor_name, actor_role_name, tx_id::text AS tx_id,
               old_row, new_row, created_at,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_key
        FROM audit_events
        WHERE ${auditedTablesSql}
          AND tx_id IS NULL
          AND (created_at, actor) IN (
            SELECT created_at, actor
            FROM audit_events
            WHERE id IN (${sql.join(unseenLegacySeedIds.map(id => sql`${id}`), sql`,`)})
          )
        ORDER BY id DESC
      `);
      for (const r of legacyExpanded) expandedRows.push(mapRawAuditRow(r as Record<string, unknown>));
    }

    const groups = new Map<string, RawAuditRow[]>();
    const groupOrder: string[] = [];
    for (const row of expandedRows) {
      const key = groupKeyOf(row);
      if (seenGroups.has(key)) continue;
      if (!groups.has(key)) {
        groups.set(key, []);
        groupOrder.push(key);
      }
      groups.get(key)!.push(row);
    }

    if (expandedRows.length > 0) {
      const lookups = await loadLookups(expandedRows);
      for (const key of groupOrder) {
        seenGroups.add(key);
        const group = groups.get(key)!;
        for (const rawEvent of presentGroup(group, lookups)) {
          if (options?.cursor !== undefined && rawEvent.eventNumber >= options.cursor) continue;
          const event = redactEventTargets(rawEvent, options?.access);
          if (options?.category && event.category !== options.category) continue;
          if (needle) {
            const haystack = normalizeSearch([
              event.actorName,
              event.actorRoleName ?? '',
              event.badgeLabel,
              event.title,
              event.subtitle ?? '',
              event.detailLabel,
              event.detailSummary ?? '',
              event.adjustmentAmounts?.originalAmount ?? '',
              event.adjustmentAmounts?.resultingAmount ?? '',
              ...event.details.flatMap(d => [d.label, d.value ?? '', d.before ?? '', d.after ?? '']),
              event.summary,
              event.targetLabel ?? '',
              event.reason ?? '',
              ...event.changes.flatMap(c => [c.label, c.before ?? '', c.after ?? '']),
            ].join(' '));
            if (!haystack.includes(needle)) continue;
          }
          pending.push(event);
        }
      }
    }

    const stillPending: ReadableAuditEvent[] = [];
    for (const ev of pending) {
      if (reachedEnd || ev.eventNumber >= chunkMinId) {
        finalized.push(ev);
      } else {
        stillPending.push(ev);
      }
    }
    pending = stillPending;
    finalized.sort((a, b) => b.eventNumber - a.eventNumber);

    scanBeforeId = chunkMinId;
    if (finalized.length > limit || reachedEnd) {
      eof = reachedEnd;
      break;
    }
  }

  if (eof && pending.length > 0) {
    finalized.push(...pending);
    pending = [];
  }

  finalized.sort((a, b) => b.eventNumber - a.eventNumber);
  const items = finalized.slice(0, limit);
  const hasMore = finalized.length > limit || (!eof && batches >= MAX_BATCHES);
  const nextCursor = !hasMore
    ? null
    : items.length > 0
      ? items[items.length - 1].eventNumber
      : (scanBeforeId ?? null);

  return { items, nextCursor, hasMore };
}

export async function resolveAuditEventTarget(
  eventNumber: number,
  kind: AuditTargetKind,
  access?: Access,
): Promise<AuditResolvedTarget | { forbidden: true } | null> {
  if (access && !canAccessAuditTargetKind(access, kind)) {
    return { forbidden: true };
  }

  const anchorRows = await db.execute(sql`
    SELECT id, table_name, operation, actor, tx_id::text AS tx_id, old_row, new_row
    FROM audit_events
    WHERE id = ${eventNumber}
      AND table_name IN ('access_control', 'app_settings', 'bank_transactions', 'schedule_adjustments', 'customer_credit_ledger', 'payment_allocations')
    LIMIT 1
  `);
  if (!anchorRows.length) return null;

  const anchor = anchorRows[0];
  const txIdGroup = anchor.tx_id ? String(anchor.tx_id) : null;
  const siblingRows = txIdGroup
    ? await db.execute(sql`
        SELECT id, table_name, operation, tx_id::text AS tx_id, old_row, new_row
        FROM audit_events
        WHERE tx_id::text = ${txIdGroup}
          AND table_name IN ('access_control', 'app_settings', 'bank_transactions', 'schedule_adjustments', 'customer_credit_ledger', 'payment_allocations')
        ORDER BY id ASC
      `)
    : await db.execute(sql`
        SELECT id, table_name, operation, tx_id::text AS tx_id, old_row, new_row
        FROM audit_events
        WHERE tx_id IS NULL
          AND created_at = (SELECT created_at FROM audit_events WHERE id = ${eventNumber})
          AND actor = ${String(anchor.actor)}
          AND table_name IN ('access_control', 'app_settings', 'bank_transactions', 'schedule_adjustments', 'customer_credit_ledger', 'payment_allocations')
        ORDER BY id ASC
      `);

  const payloads = siblingRows.flatMap(r => [asObj(r.new_row), asObj(r.old_row)].filter((p): p is Record<string, unknown> => Boolean(p)));

  if (kind === 'organization') {
    return String(anchor.table_name) === 'app_settings' ? { kind: 'organization' } : null;
  }

  if (kind === 'accounts') {
    if (String(anchor.table_name) !== 'access_control') return null;
    const op = String(anchor.operation);
    const data = asObj(anchor.new_row) ?? asObj(anchor.old_row) ?? {};
    if (op === 'ROLE_EDIT' || op === 'ROLE_RESET' || op === 'ROLE_NEW') {
      const roleId = str(data.id);
      if (!roleId) return null;
      if (roleId === 'user') return { kind: 'accounts' };
      const rRows = await db.execute(sql`SELECT id FROM access_roles WHERE id::text = ${roleId} AND retired_at IS NULL LIMIT 1`);
      return rRows.length ? { kind: 'accounts' } : null;
    }
    const userId = str(data.id) || str(data.user_id);
    if (!userId) return null;
    const uRows = await db.execute(sql`SELECT id FROM users WHERE id::text = ${userId} LIMIT 1`);
    return uRows.length ? { kind: 'accounts' } : null;
  }

  if (kind === 'payment') {
    let bankTxId = '';
    for (const r of siblingRows) {
      const tbl = String(r.table_name);
      const data = asObj(r.new_row) ?? asObj(r.old_row) ?? {};
      if (tbl === 'bank_transactions' && str(data.id)) { bankTxId = str(data.id); break; }
      if (tbl === 'payment_allocations' && str(data.bank_transaction_id)) { bankTxId = str(data.bank_transaction_id); break; }
      if (tbl === 'customer_credit_ledger' && str(data.payment_id)) { bankTxId = str(data.payment_id); break; }
      if (tbl === 'access_control' && String(r.operation) === 'UNPAIR' && str(data.id)) { bankTxId = str(data.id); break; }
    }
    if (!bankTxId) return null;
    const txRows = await db.execute(sql`SELECT id, receipt_number, vs FROM bank_transactions WHERE id = ${bankTxId} LIMIT 1`);
    if (!txRows.length) return null;
    const tx = txRows[0];
    return {
      kind: 'payment',
      transactionId: String(tx.id),
      searchQuery: String(tx.receipt_number || tx.vs || ''),
    };
  }

  if (kind === 'schedule') {
    let scheduleId = '';
    const anchorNew = asObj(anchor.new_row) ?? {};
    const anchorTable = String(anchor.table_name);
    if (anchorTable === 'schedule_adjustments' || anchorTable === 'customer_credit_ledger') {
      scheduleId = str(anchorNew.schedule_id);
    } else if (anchorTable === 'payment_allocations') {
      scheduleId = str(anchorNew.payment_schedule_id) || str(asObj(anchor.old_row)?.payment_schedule_id);
    } else {
      const allocSchedules = new Set<string>();
      for (const r of siblingRows) {
        if (String(r.table_name) !== 'payment_allocations') continue;
        const d = asObj(r.new_row) ?? asObj(r.old_row) ?? {};
        const sid = str(d.payment_schedule_id);
        if (sid) allocSchedules.add(sid);
      }
      if (allocSchedules.size === 1) scheduleId = [...allocSchedules][0];
    }
    if (!scheduleId) return null;
    const schRows = await db.execute(sql`
      SELECT s.id, s.customer_id
      FROM payment_schedules s
      INNER JOIN customers c ON c.id = s.customer_id
      WHERE s.id::text = ${scheduleId}
      LIMIT 1
    `);
    if (!schRows.length) return null;
    return {
      kind: 'schedule',
      scheduleId: String(schRows[0].id),
      customerId: String(schRows[0].customer_id),
    };
  }

  // kind === 'customer'
  let customerId = '';
  for (const p of payloads) {
    const cid = str(p.customer_id);
    if (cid) { customerId = cid; break; }
  }
  if (!customerId) {
    for (const p of payloads) {
      const sid = str(p.schedule_id) || str(p.payment_schedule_id);
      if (sid) {
        const sRows = await db.execute(sql`SELECT customer_id FROM payment_schedules WHERE id::text = ${sid} LIMIT 1`);
        if (sRows.length && sRows[0].customer_id) {
          customerId = String(sRows[0].customer_id);
          break;
        }
      }
    }
  }
  if (!customerId) return null;
  const custRows = await db.execute(sql`SELECT id FROM customers WHERE id = ${customerId} LIMIT 1`);
  if (!custRows.length) return null;
  return {
    kind: 'customer',
    customerId: String(custRows[0].id),
    ...(String(anchor.table_name) === 'customer_credit_ledger' ? { tab: 'credit' as const } : {}),
  };
}
