/** Read-only release gate. Reports aggregate counts, never account or customer records. */
import 'dotenv/config';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { isValidBackupZipName, normalizeBackupState, readBackupState, staleBackupStages } from './backup-status.mjs';

export async function financialIntegrity(query) {
  const [counts] = await query`SELECT
    (SELECT count(*)::int FROM payment_schedules s WHERE s.paid_amount <> coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN bank_transactions b ON b.id = a.bank_transaction_id WHERE a.payment_schedule_id = s.id AND b.status <> 'cancelled'),0)
      - coalesce((SELECT sum(l.amount) FROM customer_credit_ledger l WHERE l.schedule_id = s.id AND l.entry_type IN ('credit_applied','credit_released')),0)) AS allocation_mismatches,
    (SELECT count(*)::int FROM payment_schedules WHERE paid_amount < 0 OR remaining_amount < 0 OR (status <> 'cancelled' AND scheduled_amount <> paid_amount + remaining_amount)) AS invalid_schedules,
    (SELECT count(*)::int FROM customers c WHERE credit_balance < 0 OR credit_balance <> coalesce((SELECT sum(amount) FROM customer_credit_ledger l WHERE l.customer_id = c.id),0)) AS credit_mismatches,
    (SELECT count(*)::int FROM (SELECT receipt_number FROM bank_transactions WHERE receipt_number IS NOT NULL UNION ALL SELECT receipt_number FROM customer_credit_ledger WHERE receipt_number IS NOT NULL) d GROUP BY receipt_number HAVING count(*) > 1 LIMIT 1) AS duplicate_documents,
    (SELECT count(*)::int FROM bank_transactions b WHERE b.status <> 'cancelled' AND (b.amount < coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.bank_transaction_id=b.id),0)+coalesce((SELECT sum(l.amount) FROM customer_credit_ledger l WHERE l.payment_id=b.id AND l.entry_type IN ('bank_payment','overpayment')),0) OR (b.status='paired' AND b.amount <> coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.bank_transaction_id=b.id),0)+coalesce((SELECT sum(l.amount) FROM customer_credit_ledger l WHERE l.payment_id=b.id AND l.entry_type IN ('bank_payment','overpayment')),0)))) AS payment_mismatches,
    (SELECT count(*)::int FROM (SELECT vs FROM (SELECT id AS owner,ltrim(variable_symbol,'0') AS vs FROM customers UNION SELECT customer_id,ltrim(variable_symbol,'0') FROM rentals WHERE status='active') v WHERE vs IS NOT NULL AND vs<>'' GROUP BY vs HAVING count(DISTINCT owner)>1) d) AS ambiguous_symbols,
    (SELECT count(*)::int FROM users WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND (credentials_verified_at IS NULL OR length(trim(full_name)) < 2)) AS unqualified_admins,
    (SELECT count(*)::int FROM users WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND credentials_verified_at IS NOT NULL AND length(trim(full_name)) >= 2) AS administrators,
    (SELECT count(*)::int FROM app_settings WHERE id = 1 AND length(trim(company_name)) > 0 AND length(trim(address)) > 0) AS configured_company`;
  counts.duplicate_documents ||= 0;
  return counts;
}

export async function backupIsRecent(directory, now = Date.now()) {
  try {
    const raw = await readBackupState(directory);
    const state = normalizeBackupState(raw, now);
    if (state.failure || staleBackupStages(state, now).length) return false;
    if (!isValidBackupZipName(state.filename) || !state.createdAt) return false;
    // Integrity verification alone does not satisfy restore verification.
    if (!state.restoreVerifiedAt) return false;
    const file = path.join(directory, state.filename);
    const zip = await stat(file);
    if (!zip.isFile() || zip.size <= 0 || zip.size !== state.size) return false;
    const autoHistory = state.history.filter((item) => item.kind === 'automatic');
    const latestAuto = autoHistory.find((item) => item.filename === state.filename);
    if (latestAuto && !latestAuto.restoreVerifiedAt) return false;
    if (!latestAuto && state.verifiedBackupAt !== state.createdAt) return false;
    for (const item of autoHistory) {
      const entryStat = await stat(path.join(directory, item.filename));
      if (!entryStat.isFile() || entryStat.size !== item.size) return false;
    }
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const query = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    const counts = await financialIntegrity(query);
    const backupVerified = await backupIsRecent(process.env.BACKUP_DIR || '/var/lib/rental/backups');
    const passed =
      !counts.allocation_mismatches &&
      !counts.invalid_schedules &&
      !counts.credit_mismatches &&
      !counts.duplicate_documents &&
      !counts.payment_mismatches &&
      !counts.ambiguous_symbols &&
      !counts.unqualified_admins &&
      counts.administrators > 0 &&
      counts.configured_company === 1 &&
      backupVerified;
    console.log(JSON.stringify({ passed, ...counts, backupVerified }));
    process.exitCode = passed ? 0 : 1;
  } catch {
    console.error('Readiness check failed; no data was changed.');
    process.exitCode = 1;
  } finally {
    await query.end();
  }
}
