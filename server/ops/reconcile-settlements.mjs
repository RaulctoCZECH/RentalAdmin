/** Default is read-only. --apply requires the exact reviewed plan hash and a recent verified backup. */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { backupIsRecent } from './readiness.mjs';
const { db, closeDatabase } = await import('../dist/db/index.js');
const { cents } = await import('../dist/shared/money.js');
const { sql } = await import('drizzle-orm');
const { reconcileSettlementAllocations } = await import('../dist/services/settlementAllocation.service.js');
try {
  await db.transaction(async tx => {
    const apply = process.argv.includes('--apply');
    if (apply) await tx.execute(sql`SELECT pg_advisory_xact_lock(73190421)`);
    const rows = await tx.execute(sql`SELECT s.id, s.paid_amount, s.scheduled_amount,
      (SELECT sum(a.amount)::text FROM payment_allocations a JOIN bank_transactions b ON b.id=a.bank_transaction_id WHERE a.payment_schedule_id=s.id AND b.status<>'cancelled') AS allocated,
      (SELECT sum(l.amount)::text FROM customer_credit_ledger l WHERE l.schedule_id=s.id AND l.payment_id IS NULL AND l.entry_type='overpayment') AS legacy_credit
      FROM payment_schedules s WHERE s.paid_amount < (SELECT sum(a.amount) FROM payment_allocations a JOIN bank_transactions b ON b.id=a.bank_transaction_id WHERE a.payment_schedule_id=s.id AND b.status<>'cancelled')
      ORDER BY s.id`);
    const candidates = rows.filter(row => row.legacy_credit !== null && cents(String(row.allocated)) - cents(String(row.paid_amount)) === cents(String(row.legacy_credit)));
    const planHash = createHash('sha256').update(JSON.stringify(candidates)).digest('hex');
    console.log(JSON.stringify({ operation: 'Link existing settlement credit to source payments; preserve gross receipts and wallet balances', candidates: candidates.length, unmatched: rows.length-candidates.length, walletBalanceChange: 0, planHash, applyRequested: apply }));
    if (!apply) return;
    if (!process.env.RECONCILE_PLAN_HASH || process.env.RECONCILE_PLAN_HASH !== planHash) throw new Error('Plan changed or was not reviewed.');
    if (!await backupIsRecent(process.env.BACKUP_DIR || '/var/lib/rental/backups')) throw new Error('A recent verified backup is required.');
    await tx.execute(sql`SELECT set_config('app.actor', 'operator:reviewed-settlement-reconciliation', true)`);
    for (const row of candidates) await reconcileSettlementAllocations(tx, String(row.id));
  });
  if (process.argv.includes('--apply')) console.log('Reviewed settlement reconciliation committed.');
} catch { console.error('Reconciliation failed; transaction rolled back.'); process.exitCode=1; }
finally { await closeDatabase(); }
