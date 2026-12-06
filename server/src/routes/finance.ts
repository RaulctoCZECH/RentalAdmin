import { logAccess } from '../services/access.service.js';
import { adjustSchedule, getScheduleAdjustments } from '../services/scheduleAdjustment.service.js';
import { canonicalBankAccount, resolveBankMatch } from '../shared/accounts.js';
import { todayInPrague, pragueDateFromTimestamp } from '../utils/dates.js';
import { reconcileSettlementAllocations } from '../services/settlementAllocation.service.js';
import { reserveCashDocument, snapshotCashItems } from '../services/cashDocument.service.js';
import { pairPaymentSchema, moneySchema, dateOnlySchema, scheduleAdjustmentSchema } from '../shared/contracts.js';
import { cents, decimal, multiplyMoney, maxCents, minCents } from '../shared/money.js';
import { pairPayment, PaymentError } from '../services/payment.service.js';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { appSettings, bankTransactions, customerCreditLedger, equipment, paymentAllocations, paymentSchedules, rentals, customers, customerBankAccounts, users } from '../db/schema.js';
import { eq, sql, and, ne, gt, inArray, asc, desc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getErrorMessage } from '../utils/errors.js';
import { isPeriodBeyondHorizon, maxBillingPeriod } from '../utils/billingHorizon.js';

const SCHEDULE_STATUSES = ['paid', 'partially_paid', 'unpaid', 'overdue', 'prepaid', 'cancelled'] as const;
type ScheduleStatus = typeof SCHEDULE_STATUSES[number];
const PAYMENT_TYPES = ['bank', 'cash'] as const;
type PaymentType = typeof PAYMENT_TYPES[number];
const BANK_TRANSACTION_STATUSES = ['paired', 'partially_allocated', 'requires_confirmation', 'unassigned', 'cancelled'] as const;
type BankTransactionStatus = typeof BANK_TRANSACTION_STATUSES[number];

interface MatchSuggestion {
  customerId: string;
  customerName: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  matchType: 'EXACT_VS' | 'SAVED_ACCOUNT' | 'TEXT_SUBSTRING' | 'AMOUNT_MATCH';
  matchDetails: {
    field: string;
    matchedValue: string;
    explanation: string;
  };
  suggestedPrescriptionIds?: string[];
}

interface TransactionWriteBody {
  id?: string;
  importFingerprint?: string | null;
  date?: string;
  amount?: string | number;
  counterAccount?: string | null;
  counterAccountName?: string | null;
  vs?: string | null;
  message?: string | null;
  clientNote?: string | null;
  systemNote?: string | null;
  status?: string;
  paymentType?: string;
  receiptNumber?: string | null;
  cashierName?: string | null;
  isSuspiciousDuplicate?: boolean;
  rawCsvRow?: string | null;
  pairingReason?: string | null;
  pairingPriority?: number | null;
}

interface ScheduleWriteBody extends Partial<typeof paymentSchedules.$inferInsert> {
  deviceId?: string;
  vs?: string;
}

interface AllocationWriteBody {
  id?: string;
  bankTransactionId?: string;
  transactionId?: string;
  bank_transaction_id?: string;
  transaction_id?: string;
  paymentScheduleId?: string;
  scheduleId?: string;
  payment_schedule_id?: string;
  schedule_id?: string;
  customerId?: string;
  customer_id?: string;
  rentalId?: string | null;
  amount?: string | number;
  allocatedAt?: string | Date;
  allocated_at?: string | Date;
  paymentType?: string;
  payment_type?: string;
  receiptNumber?: string | null;
  receipt_number?: string | null;
  note?: string | null;
  period?: string;
  billingDayInMonth?: number;
  dueDay?: number;
  dueDate?: string;
  periodStartDate?: string;
  periodEndDate?: string;
  scheduledAmount?: string | number;
  variableSymbol?: string;
  vs?: string;
}

type FinanceDbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function detachPaymentAllocations(
  tx: FinanceDbTransaction,
  transactionId: string,
  preserveHistory = false,
): Promise<void> {
  const linked = await tx.select({ id: paymentAllocations.paymentScheduleId }).from(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, transactionId));
  for (const id of new Set(linked.map(row => row.id))) await reconcileSettlementAllocations(tx, id);
  const allocationsToRemove = await tx
    .select()
    .from(paymentAllocations)
    .where(eq(paymentAllocations.bankTransactionId, transactionId));

  const removedBySchedule = new Map<string, bigint>();
  for (const allocation of allocationsToRemove) {
    removedBySchedule.set(
      allocation.paymentScheduleId,
      (removedBySchedule.get(allocation.paymentScheduleId) ?? 0n) + cents(allocation.amount || '0'),
    );
  }

  const today = todayInPrague();
  const currentMonth = today.slice(0, 7);
  for (const [scheduleId, removedAmount] of removedBySchedule) {
    const [schedule] = await tx
      .select()
      .from(paymentSchedules)
      .where(eq(paymentSchedules.id, scheduleId))
      .limit(1);
    if (!schedule) continue;
    if (removedAmount === 0n) continue;
    if (schedule.status === 'cancelled' || cents(schedule.paidAmount) < removedAmount) throw new PaymentError('Historické vazby úhrady vyžadují kontrolu správce.');

    const paidAmount = cents(schedule.paidAmount) - removedAmount;
    const remainingAmount = cents(schedule.scheduledAmount) - paidAmount;
    const isOverdue = schedule.dueDate < today || schedule.period < currentMonth;
    const status: ScheduleStatus = remainingAmount <= 0
      ? (schedule.isPrepaid || schedule.period > currentMonth ? 'prepaid' : 'paid')
      : paidAmount > 0
        ? 'partially_paid'
        : isOverdue ? 'overdue' : 'unpaid';

    await tx.update(paymentSchedules).set({
      paidAmount: decimal(paidAmount),
      remainingAmount: decimal(remainingAmount),
      status,
      updatedAt: new Date(),
    }).where(eq(paymentSchedules.id, scheduleId));
  }

  const ledgerRows = await tx
    .select()
    .from(customerCreditLedger)
    .where(eq(customerCreditLedger.paymentId, transactionId));
  const creditByCustomer = new Map<string, bigint>();
  for (const entry of ledgerRows) {
    creditByCustomer.set(
      entry.customerId,
      (creditByCustomer.get(entry.customerId) ?? 0n) + cents(entry.amount || '0'),
    );
  }
  for (const [customerId, creditDelta] of creditByCustomer) {
    if (creditDelta <= 0) continue;
    const [customer] = await tx.select().from(customers).where(eq(customers.id, customerId)).for('update');
    if (!customer || cents(customer.creditBalance) < creditDelta) throw new PaymentError('Kredit z této platby již byl použit nebo vrácen. Nejprve vyrovnejte kredit.');
    await tx.update(customers).set({
      creditBalance: decimal(cents(customer.creditBalance) - creditDelta),
      updatedAt: new Date(),
    }).where(eq(customers.id, customerId));
  }

  await tx.delete(customerCreditLedger).where(eq(customerCreditLedger.paymentId, transactionId));
  if (!preserveHistory) await tx.delete(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, transactionId));
}

const operationReason = z.object({ note: z.string().trim().min(1).max(1000) });

export default async function financeRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Params: { id: string } }>('/payments/:id/pair', async (request, reply) => {
    const parsed = pairPaymentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    await pairPayment(request.params.id, parsed.data, request.access?.roleId !== 'admin');
    return { success: true };
  });

  fastify.post('/cash-payments', async (request, reply) => {
    const schema = z.object({
      customerId: z.string().min(1).optional(),
      items: pairPaymentSchema.shape.allocations,
      paymentDate: dateOnlySchema,
      receiptNumber: z.string().trim().max(50).optional(),
      note: z.string().max(1000).optional(),
      cashierName: z.string().max(255).optional(),
      directAmount: moneySchema.optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    const data = parsed.data;
    if (data.paymentDate > todayInPrague()) return reply.code(400).send({ error: 'Datum přijetí hotovosti nesmí být v budoucnu.' });
    const [firstSchedule] = data.items[0] ? await db.select({ customerId: paymentSchedules.customerId }).from(paymentSchedules).where(eq(paymentSchedules.id, data.items[0].scheduleId)) : [];
    const customerId = data.customerId || firstSchedule?.customerId;
    const pairing = pairPaymentSchema.parse({ customerId, allocations: data.items, note: data.note });
    const allocated = data.items.reduce((sum,item)=>sum+cents(item.amount),0n);
    const total = data.directAmount !== undefined ? cents(data.directAmount) : allocated;
    if (total < allocated) return reply.code(400).send({error:'Přijatá hotovost nesmí být nižší než součet úhrad předpisů.'});
    if (total <= 0n) return reply.code(400).send({ error: 'Částka musí být kladná.' });
    const id = `TX-CASH-${randomUUID()}`;
    const document = await reserveCashDocument(db, 'PPD', data.paymentDate, data.receiptNumber, customerId);
    await db.insert(bankTransactions).values({ id, date: data.paymentDate, amount: decimal(total), counterAccount: 'POKLADNA', counterAccountName: 'Hotovost', vs: '', paymentType: 'cash', ...document, message: data.note });
    await pairPayment(id, pairing);
    await snapshotCashItems(db, id);
    const [payment] = await db.select().from(bankTransactions).where(eq(bankTransactions.id, id));
    return reply.code(201).send(payment);
  });

  fastify.post('/settlements', async (request, reply) => {
    const parsed = z.object({ scheduleIds: z.array(z.uuid()).min(1).max(500), note: z.string().max(1000).optional(), useAvailableCredit: z.boolean().optional() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Vyberte platné předpisy k vyrovnání.' });
    const ordered = await db.select({id:paymentSchedules.id}).from(paymentSchedules).where(inArray(paymentSchedules.id,parsed.data.scheduleIds)).orderBy(asc(paymentSchedules.dueDate),asc(paymentSchedules.id));
    if (ordered.length !== new Set(parsed.data.scheduleIds).size) throw new PaymentError('Některý předpis nebyl nalezen.',404);
    for (const {id:scheduleId} of ordered) {
      const [schedule] = await db.select().from(paymentSchedules).where(eq(paymentSchedules.id, scheduleId)).for('update');
      if (!schedule || schedule.status === 'cancelled') throw new PaymentError('Předpis neexistuje nebo je stornovaný.');
      if (isPeriodBeyondHorizon(schedule.period)) throw new PaymentError('Kredit lze čerpat nejvýše na aktuální měsíc.');
      if (cents(schedule.remainingAmount) <= 0n) continue;
      const [payer] = await db.select().from(customers).where(eq(customers.id, schedule.customerId)).for('update');
      const applied = parsed.data.useAvailableCredit ? minCents(cents(schedule.remainingAmount), cents(payer?.creditBalance ?? '0')) : cents(schedule.remainingAmount);
      if (parsed.data.useAvailableCredit && applied === 0n) continue;
      if (!payer || cents(payer.creditBalance) < applied) throw new PaymentError('K vyrovnání není dostatek kreditu. Zaúčtujte skutečnou platbu nebo použijte odpis pohledávky.');
      await db.update(customers).set({ creditBalance: decimal(cents(payer.creditBalance) - applied), updatedAt: new Date() }).where(eq(customers.id, payer.id));
      await db.insert(customerCreditLedger).values({ customerId: payer.id, scheduleId, amount: decimal(-applied), entryType: 'credit_applied', note: parsed.data.note || 'Vyrovnáno zápočtem kreditu' });
      const remaining = cents(schedule.remainingAmount)-applied;
      await db.update(paymentSchedules).set({ paidAmount: decimal(cents(schedule.paidAmount)+applied), remainingAmount: decimal(remaining), status: remaining===0n?'paid':'partially_paid', lastPaymentDate: todayInPrague(), updatedAt: new Date() }).where(eq(paymentSchedules.id, scheduleId));
    }
    return { success: true };
  });

  // Bankovní pohyb se nemaže; pouze se odstraní účetní vazby a vrátí se do poolu.
  fastify.post<{ Params: { id: string } }>('/payments/:id/unpair', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bank_transactions WHERE id = ${id} FOR UPDATE`);
        const [payment] = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id)).limit(1);
        if (!payment) return null;
        if (payment.paymentType !== 'bank') throw new Error('Only bank payments can be unpaired');

        const reason = operationReason.safeParse(request.body);
        if (!reason.success) throw new PaymentError('Vyplňte důvod odpárování.',400);
        await detachPaymentAllocations(tx, id);
        await logAccess(tx,request.user.userId,'UNPAIR',null,{id,reason:reason.data.note});
        const [updated] = await tx.update(bankTransactions).set({
          status: 'unassigned',
          pairingReason: 'Odpárováno uživatelem: '+reason.data.note,
          pairingPriority: null,
          updatedAt: new Date(),
        }).where(eq(bankTransactions.id, id)).returning();
        return { ...updated, clientNote: updated.message, systemNote: updated.pairingReason, allocations: [] };
      });
      if (!result) return reply.status(404).send({ error: 'Transaction not found' });
      return reply.status(200).send(result);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      const message = getErrorMessage(error);
      if (message === 'Only bank payments can be unpaired') return reply.status(409).send({ error: 'Odpárovat lze pouze bankovní platbu. Hotovostní platbu stornujte.' });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to unpair bank payment' });
    }
  });

  const cancellationNotePrefix = 'Poznámka ke stornu: ';
  const readCancellationNote = (reason: unknown) =>
    typeof reason === 'string' && reason.startsWith(cancellationNotePrefix)
      ? reason.slice(cancellationNotePrefix.length)
      : null;
  const cancellationInput = z.object({ note: z.string().trim().max(1000).optional() });

  // Hotovostní PPD zůstává v auditní stopě, ale jeho alokace jsou reverzovány.
  fastify.post<{ Params: { id: string } }>('/payments/:id/cancel', async (request, reply) => {
    const parsed = cancellationInput.safeParse(request.body === undefined ? {} : request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Poznámka ke stornu musí být text o délce nejvýše 1000 znaků.' });
    const note = parsed.data.note || null;
    try {
      const { id } = request.params;
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bank_transactions WHERE id = ${id} FOR UPDATE`);
        const [payment] = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id)).limit(1);
        if (!payment) return null;
        if (payment.paymentType !== 'cash') throw new Error('Only cash payments can be cancelled');
        if (payment.status === 'cancelled') return { ...payment, pairingReason: null, clientNote: payment.message, systemNote: null, cancellationNote: readCancellationNote(payment.pairingReason), allocations: await tx.select().from(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, id)) };

        if (!note) throw new PaymentError('Vyplňte důvod storna.',400);
        await detachPaymentAllocations(tx, id, true);
        const [updated] = await tx.update(bankTransactions).set({
          status: 'cancelled',
          pairingReason: note ? cancellationNotePrefix + note : null,
          updatedAt: new Date(),
        }).where(eq(bankTransactions.id, id)).returning();
        return { ...updated, pairingReason: null, clientNote: updated.message, systemNote: null, cancellationNote: note, allocations: await tx.select().from(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, id)) };
      });
      if (!result) return reply.status(404).send({ error: 'Transaction not found' });
      return reply.status(200).send(result);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      const message = getErrorMessage(error);
      if (message === 'Only cash payments can be cancelled') return reply.status(409).send({ error: 'Stornovat lze pouze hotovostní platbu (PPD). Bankovní platbu odpárujte.' });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to cancel cash payment' });
    }
  });

  // -------------------------------------------------------------------------
  // Transactions
  // -------------------------------------------------------------------------

  // GET /api/finance/transactions – returns all transactions with embedded allocations
  fastify.get('/transactions', async (request, reply) => {
    try {
      const allTransactions = await db.select().from(bankTransactions);
      const allAllocations = await db
        .select({
          id: paymentAllocations.id,
          bankTransactionId: paymentAllocations.bankTransactionId,
          paymentScheduleId: paymentAllocations.paymentScheduleId,
          customerId: paymentAllocations.customerId,
          rentalId: paymentAllocations.rentalId,
          amount: paymentAllocations.amount,
          originalAmount: paymentAllocations.originalAmount,
          allocatedAt: paymentAllocations.allocatedAt,
          paymentType: paymentAllocations.paymentType,
          receiptNumber: paymentAllocations.receiptNumber,
          note: paymentAllocations.note,
          createdAt: paymentAllocations.createdAt,
          deviceId: sql<string | null>`coalesce(${paymentSchedules.saleEquipmentId}, ${rentals.equipmentId})`,
        })
        .from(paymentAllocations)
        .leftJoin(paymentSchedules, eq(paymentAllocations.paymentScheduleId, paymentSchedules.id))
        .leftJoin(rentals, eq(paymentAllocations.rentalId, rentals.id));

      // Older builds deleted cash allocations on cancellation. Recover the audit
      // snapshot from that same transaction, never from an earlier unpairing.
      const archived = await db.execute(sql`
        SELECT DISTINCT ON (a.old_row->>'id') a.old_row AS allocation, r.equipment_id AS device_id
        FROM audit_events a
        JOIN bank_transactions b ON b.id = a.old_row->>'bank_transaction_id' AND b.status = 'cancelled'
        LEFT JOIN rentals r ON r.id::text = a.old_row->>'rental_id'
        WHERE a.table_name = 'payment_allocations' AND a.operation = 'DELETE'
          AND EXISTS (SELECT 1 FROM audit_events c WHERE c.table_name = 'bank_transactions'
            AND c.new_row->>'id' = b.id AND c.new_row->>'status' = 'cancelled'
            AND c.old_row->>'status' <> 'cancelled' AND c.created_at = a.created_at)
        ORDER BY a.old_row->>'id', a.id DESC
      `);
      for (const row of archived) {
        const a = row.allocation as Record<string, string>;
        if (allAllocations.some(item => item.id === a.id)) continue;
        allAllocations.push({ id: a.id, bankTransactionId: a.bank_transaction_id,
          paymentScheduleId: a.payment_schedule_id, customerId: a.customer_id,
          rentalId: a.rental_id, amount: a.amount, originalAmount: a.original_amount ?? null, allocatedAt: new Date(a.allocated_at),
          paymentType: a.payment_type as 'cash' | 'bank', receiptNumber: a.receipt_number,
          note: a.note, createdAt: new Date(a.created_at), deviceId: row.device_id as string | null });
      }

      // Fetch active customers and their bank accounts for the matching engine
      const allCustomers = await db.select().from(customers).where(eq(customers.isArchived, false));
      const allAccounts = await db.select().from(customerBankAccounts);
      const openSchedules = (await db.select().from(paymentSchedules).where(and(ne(paymentSchedules.status, 'paid'), ne(paymentSchedules.status, 'cancelled'), gt(paymentSchedules.remainingAmount, '0')))).filter(schedule => !isPeriodBeyondHorizon(schedule.period));

      const actors = await db.select({ id: users.id, email: users.email, name: users.fullName }).from(users);
      const actorEvents = await db.execute(sql`
        SELECT DISTINCT ON (new_row->>'id', operation, new_row->>'status')
          new_row->>'id' AS payment_id, operation, new_row->>'status' AS status, actor,
          new_row->>'pairing_reason' AS pairing_reason,
          created_at AS occurred_at
        FROM audit_events WHERE table_name = 'bank_transactions'
          AND (operation = 'INSERT' OR (operation = 'UPDATE' AND new_row->>'status' = 'cancelled' AND old_row->>'status' <> 'cancelled'))
        ORDER BY new_row->>'id', operation, new_row->>'status', created_at, id
      `);
      const username = (identity: unknown) => actors.find(user => user.id === identity || user.email === identity || (user.name && user.name === identity))?.name.trim() || 'Neznámý uživatel';
      const receivedBy = new Map(actorEvents.filter(row => row.operation === 'INSERT').map(row => [String(row.payment_id), username(row.actor)]));
      const cancelledBy = new Map(actorEvents.filter(row => row.operation === 'UPDATE' && row.status === 'cancelled').map(row => [String(row.payment_id), row]));

      const [settingsRow] = await db.select({ autoPairByName: appSettings.autoPairByName }).from(appSettings).where(eq(appSettings.id, 1)).limit(1);
      const autoPairByName = settingsRow?.autoPairByName ?? true;

      const sourceCredits = await db.select().from(customerCreditLedger).where(sql`${customerCreditLedger.entryType} IN ('bank_payment','overpayment')`);
      const txsWithAllocations = allTransactions.map(tx => {
        const txAllocs = allAllocations.filter(a => a.bankTransactionId === tx.id);
        const txCredits = sourceCredits.filter(entry => entry.paymentId === tx.id);
        
        let matchSuggestion: MatchSuggestion | null = null;
        const identity = resolveBankMatch({vs:tx.vs || '',counterAccount:tx.counterAccount || ''},
          [...allCustomers.map(c=>({customerId:c.id,vs:c.variableSymbol})),...openSchedules.map(s=>({customerId:s.customerId,vs:s.variableSymbol}))],
          [...allAccounts,...allCustomers.map(c=>({customerId:c.id,account:c.bankAccount}))].filter(row=>allCustomers.some(c=>c.id===row.customerId)));
        const totalAllocated = txAllocs.reduce((sum, a) => sum + cents(a.amount || '0'), 0n);
        
        if (totalAllocated === 0n && tx.status !== 'paired' && tx.status !== 'cancelled' && !identity.warning) {
          // Matching Engine Logic
          let bestMatch: MatchSuggestion | null = null;
          
          const identityCustomer = allCustomers.find(c=>c.id===identity.customerId);
          if(identityCustomer) {
            const vsMatched = Boolean(tx.vs) && [identityCustomer.variableSymbol,...openSchedules.filter(s=>s.customerId===identityCustomer.id).map(s=>s.variableSymbol)].some(v=>v && v.replace(/^0+/,'')===tx.vs?.replace(/^0+/,''));
            bestMatch={customerId:identityCustomer.id,customerName:identityCustomer.name,confidence:'HIGH',matchType:vsMatched?'EXACT_VS':'SAVED_ACCOUNT',matchDetails:{field:vsMatched?'vs':'account_number',matchedValue:(vsMatched?tx.vs:canonicalBankAccount(tx.counterAccount)) || '',explanation:vsMatched?'Jednoznačná shoda variabilního symbolu':'Jednoznačná shoda úplného účtu včetně banky'}};
          }

          // 4. TEXT_SUBSTRING: Message or counterAccountName
          if (!bestMatch && autoPairByName) {
            for (const cust of allCustomers) {
              const nameLower = cust.name.toLowerCase();
              const words = nameLower.split(/[\s,]+/);
              const searchTexts = [
                tx.message?.toLowerCase() || '',
                tx.counterAccountName?.toLowerCase() || ''
              ];
              
              for (let i = 0; i < searchTexts.length; i++) {
                const text = searchTexts[i];
                if (!text) continue;
                
                let matchedWord = null;
                if (text.includes(nameLower)) {
                  matchedWord = nameLower;
                } else {
                  const foundWord = words.find(w => w.length > 4 && text.includes(w));
                  if (foundWord) matchedWord = foundWord;
                }
                
                if (matchedWord) {
                  const fieldName = i === 0 ? 'message' : 'account_number';
                  const fieldDesc = i === 0 ? 've zprávě pro příjemce' : 'v názvu protiúčtu';
                  bestMatch = {
                    customerId: cust.id,
                    customerName: cust.name,
                    confidence: 'MEDIUM',
                    matchType: 'TEXT_SUBSTRING',
                    matchDetails: {
                      field: fieldName,
                      matchedValue: matchedWord,
                      explanation: `Výraz "${matchedWord}" ${fieldDesc} odpovídá zástupci firmy.`
                    }
                  };
                  break;
                }
              }
              if (bestMatch) break;
            }
          }
          
          // 5. AMOUNT_MATCH: Exact amount match on an open schedule
          if (!bestMatch && tx.amount) {
            const txAmt = cents(tx.amount);
            const exactSchedules = openSchedules.filter(s => cents(s.remainingAmount) === txAmt);
            // Only if there is exactly 1 schedule matching this amount to avoid collisions
            if (exactSchedules.length === 1) {
              const sch = exactSchedules[0];
              const cust = allCustomers.find(c => c.id === sch.customerId);
              if (cust) {
                bestMatch = {
                  customerId: cust.id,
                  customerName: cust.name,
                  confidence: 'LOW',
                  matchType: 'AMOUNT_MATCH',
                  matchDetails: {
                    field: 'amount',
                    matchedValue: decimal(txAmt),
                    explanation: `Jediný klient s přesně odpovídajícím dluhem ve výši ${decimal(txAmt)} Kč`
                  }
                };
              }
            }
          }
          
          if (bestMatch) {
            const customerSchedules = openSchedules.filter(s => s.customerId === bestMatch.customerId);
            bestMatch.suggestedPrescriptionIds = customerSchedules.map((schedule) => schedule.id);
            matchSuggestion = bestMatch;
          }
        }
        
        const cancelEvent = cancelledBy.get(tx.id);
        const cancelledAtRaw = cancelEvent?.occurred_at;
        const cancelledAtValue = cancelledAtRaw
          ? new Date(String(cancelledAtRaw))
          : tx.updatedAt;
        return {
          ...tx,
          receivedByUsername: receivedBy.get(tx.id) || username(tx.cashierName),
          cancelledByUsername: username(cancelEvent?.actor),
          pairingReason: tx.status === 'cancelled' ? null : tx.pairingReason,
          cancellationNote: tx.status === 'cancelled' ? readCancellationNote(cancelEvent?.pairing_reason) : null,
          customerId: tx.customerId ?? txAllocs[0]?.customerId ?? txCredits[0]?.customerId ?? null,
          creditAmount: Number(decimal(txCredits.reduce((sum, entry) => sum + cents(entry.amount), 0n))),
          clientNote: tx.message,
          systemNote: tx.status === 'cancelled' ? null : tx.pairingReason,
          cancelledAt: tx.status === 'cancelled' ? (Number.isNaN(cancelledAtValue.getTime()) ? tx.updatedAt : cancelledAtValue) : null,
          allocations: txAllocs,
          matchSuggestion
        };
      });

      if (request.access?.roleId === 'admin') return txsWithAllocations;
      const linkedCustomers = new Map((await db.select({ id:customers.id, name:customers.name }).from(customers)).map(row => [row.id,row.name]));
      const canPair = request.access?.permissions.includes('payments.pair');
      return txsWithAllocations.map(tx => ({
        id: tx.id, date: tx.date, amount: tx.amount, status: tx.status, paymentType: tx.paymentType,
        receiptNumber: tx.receiptNumber, receiptSnapshot: tx.receiptSnapshot,
        receivedByUsername: tx.receivedByUsername, cancelledByUsername: tx.cancelledByUsername,
        cancelledAt: tx.cancelledAt, cancellationNote: tx.cancellationNote, creditAmount: tx.creditAmount,
        counterAccount: tx.counterAccount, counterAccountName: tx.counterAccountName, vs: tx.vs, message: tx.message,
        customerId: tx.customerId, payerDisplayName: tx.customerId ? linkedCustomers.get(tx.customerId) : null,
        matchSuggestion: canPair ? tx.matchSuggestion : undefined,
        allocations: tx.allocations.map(a => ({
          id:a.id, bankTransactionId:a.bankTransactionId, paymentScheduleId:a.paymentScheduleId,
          customerId:a.customerId, deviceId:a.deviceId, amount:a.amount, originalAmount:a.originalAmount,
          allocatedAt:a.allocatedAt, paymentType:a.paymentType, receiptNumber:a.receiptNumber,
        })),
      }));
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch transactions' });
    }
  });

  // GET /api/finance/refunds – returns issued cash credit refunds (VPD)
  fastify.get('/refunds', async (request, reply) => {
    try {
      const rows = await db
        .select({
          id: customerCreditLedger.id,
          customerId: customerCreditLedger.customerId,
          amount: customerCreditLedger.amount,
          receiptNumber: customerCreditLedger.receiptNumber,
          receiptSnapshot: customerCreditLedger.receiptSnapshot,
          note: customerCreditLedger.note,
          createdAt: customerCreditLedger.createdAt,
          customerName: customers.name,
        })
        .from(customerCreditLedger)
        .leftJoin(customers, eq(customerCreditLedger.customerId, customers.id))
        .where(eq(customerCreditLedger.entryType, 'refund'))
        .orderBy(desc(customerCreditLedger.createdAt), desc(customerCreditLedger.id));

      return rows.map((row) => {
        const rawCents = cents(row.amount || '0');
        const absCents = rawCents < 0n ? -rawCents : rawCents;
        const snapshot = row.receiptSnapshot as { payerName?: string } | null;
        const snapshotPayerName = typeof snapshot?.payerName === 'string' && snapshot.payerName.trim()
          ? snapshot.payerName.trim()
          : null;
        return {
          id: row.id,
          customerId: row.customerId,
          date: pragueDateFromTimestamp(row.createdAt),
          createdAt: row.createdAt.toISOString(),
          amount: Number(decimal(absCents)),
          receiptNumber: row.receiptNumber ?? null,
          receiptSnapshot: row.receiptSnapshot ?? null,
          note: row.note ?? null,
          payerDisplayName: snapshotPayerName || row.customerName || null,
        };
      });
    } catch (error: unknown) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch cash refunds' });
    }
  });

  // POST /api/finance/transactions
  fastify.post<{ Body: TransactionWriteBody }>('/transactions', async (request, reply) => {
    try {
      const body = request.body || {};
      if (body.paymentType !== undefined && !PAYMENT_TYPES.includes(body.paymentType as PaymentType)) return reply.code(400).send({ error: 'Neplatný způsob platby.' });
      if (body.paymentType === 'cash' || body.receiptNumber) return reply.code(409).send({ error: 'Hotovost zaúčtujte formulářem Příjem hotovosti s přidělením čísla dokladu.' });
      if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
        return reply.status(400).send({ error: 'date must use YYYY-MM-DD format' });
      }
      const parsedAmount = moneySchema.safeParse(body.amount);
      if (!parsedAmount.success || cents(parsedAmount.data) <= 0n) {
        return reply.status(400).send({ error: 'Zadejte kladnou částku s nejvýše dvěma desetinnými místy.' });
      }
      const amount = parsedAmount.data;
      const status: BankTransactionStatus = 'unassigned';
      const paymentType: PaymentType = PAYMENT_TYPES.includes(body.paymentType as PaymentType)
        ? body.paymentType as PaymentType
        : 'bank';

      const newTransaction: typeof bankTransactions.$inferInsert = {
        id: body.id?.trim() || `TXN-${randomUUID()}`,
        importFingerprint: body.importFingerprint ?? null,
        date: body.date,
        amount,
        counterAccount: body.counterAccount ?? null,
        counterAccountName: body.counterAccountName ?? null,
        vs: body.vs ?? null,
        message: body.clientNote ?? body.message ?? null,
        status,
        paymentType,
        receiptNumber: body.receiptNumber ?? null,
        cashierName: body.cashierName ?? null,
        isSuspiciousDuplicate: body.isSuspiciousDuplicate ?? false,
        rawCsvRow: body.rawCsvRow ?? null,
        pairingReason: body.systemNote ?? body.pairingReason ?? null,
        pairingPriority: body.pairingPriority ?? null,
      };

      const result = await db.insert(bankTransactions).values(newTransaction).returning();
      return reply.status(201).send({ ...result[0], allocations: [] });
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create transaction' });
    }
  });

  // PUT /api/finance/transactions/:id
  fastify.put<{ Params: { id: string }; Body: TransactionWriteBody }>('/transactions/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const body = request.body || {};
      const [existing] = await db.select().from(bankTransactions).where(eq(bankTransactions.id, id)).for('update');
      if (!existing) return reply.code(404).send({ error: 'Platba nebyla nalezena.' });
      if (existing.paymentType === 'cash' && body.cashierName !== undefined && body.cashierName !== existing.cashierName) throw new PaymentError('Pokladníka vystaveného dokladu nelze přepsat.');
      for (const field of ['amount', 'date', 'paymentType', 'receiptNumber'] as const) {
        if (body[field] !== undefined && String(body[field]) !== String(existing[field])) throw new PaymentError('Účetní údaje platby nelze přepsat. Použijte storno.');
      }
      if (body.status !== undefined && body.status !== existing.status) throw new PaymentError('Stav platby určuje její přiřazení.');
      const updates: Partial<typeof bankTransactions.$inferInsert> = { updatedAt: new Date() };
      if (body.date !== undefined) updates.date = body.date;
      if (body.counterAccount !== undefined) updates.counterAccount = body.counterAccount;
      if (body.counterAccountName !== undefined) updates.counterAccountName = body.counterAccountName;
      if (body.vs !== undefined) updates.vs = body.vs;
      if (body.clientNote !== undefined) updates.message = body.clientNote;
      else if (body.message !== undefined) updates.message = body.message;
      if (body.status !== undefined) {
        if (!BANK_TRANSACTION_STATUSES.includes(body.status as BankTransactionStatus)) {
          return reply.status(400).send({ error: 'Invalid transaction status' });
        }
        updates.status = body.status as BankTransactionStatus;
      }
      if (body.paymentType !== undefined) {
        if (!PAYMENT_TYPES.includes(body.paymentType as PaymentType)) {
          return reply.status(400).send({ error: 'Invalid payment type' });
        }
        updates.paymentType = body.paymentType as PaymentType;
      }
      if (body.receiptNumber !== undefined) updates.receiptNumber = body.receiptNumber;
      if (body.cashierName !== undefined) updates.cashierName = body.cashierName;
      if (body.isSuspiciousDuplicate !== undefined) updates.isSuspiciousDuplicate = body.isSuspiciousDuplicate;
      if (body.rawCsvRow !== undefined) updates.rawCsvRow = body.rawCsvRow;
      if (body.systemNote !== undefined) updates.pairingReason = body.systemNote;
      else if (body.pairingReason !== undefined) updates.pairingReason = body.pairingReason;
      if (body.pairingPriority !== undefined) updates.pairingPriority = body.pairingPriority;

      const result = await db
        .update(bankTransactions)
        .set(updates)
        .where(eq(bankTransactions.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Transaction not found' });
      }
      const allocs = await db.select().from(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, id));
      return { ...result[0], allocations: allocs };
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update transaction' });
    }
  });

  // DELETE /api/finance/transactions/:id
  fastify.delete<{ Params: { id: string } }>('/transactions/:id', async (_request, reply) => {
    return reply.code(405).send({ error: 'Platby nelze smazat. Použijte storno hotovosti nebo odpárování bankovní platby.' });
  });

  // GET /api/finance/customer-summary/:customerId
  fastify.get<{ Params: { customerId: string } }>(
    '/customer-summary/:customerId',
    async (request, reply) => {
      try {
        const { customerId } = request.params;
        const today = todayInPrague();
        
        const result = await db.select({
          overdue: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} != 'paid' AND ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.dueDate} < ${today} THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
          unpaid: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} != 'paid' AND ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.dueDate} >= ${today} THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
        })
        .from(paymentSchedules)
        .where(and(eq(paymentSchedules.customerId, customerId), ne(paymentSchedules.status, 'cancelled'), sql`(${paymentSchedules.period} <= ${today.slice(0, 7)} OR ${paymentSchedules.dueDate} < ${today} OR (${paymentSchedules.period} = 'ODKUP' AND ${paymentSchedules.dueDate} <= ${today}))`));

        const overdue = Number(result[0]?.overdue || 0);
        const unpaid = Number(result[0]?.unpaid || 0);

        return {
          customerId,
          totalOverdue: overdue,
          totalUnpaid: unpaid,
          totalDebt: overdue + unpaid,
        };
      } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to compute customer summary' });
      }
    }
  );

  // GET /api/finance/period-summary/:period
  fastify.get<{ Params: { period: string } }>(
    '/period-summary/:period',
    async (request, reply) => {
      try {
        const { period } = request.params;
        const today = todayInPrague();

        const result = await db.select({
          scheduledAmount: sql<number>`SUM(${paymentSchedules.scheduledAmount})`,
          // ZAPLACENO = skutečně uhrazeno (včetně částečných plateb); platí zaplaceno + zbývá = předepsáno.
          paidAmount: sql<number>`SUM(${paymentSchedules.paidAmount})`,
          remainingAmount: sql<number>`SUM(${paymentSchedules.remainingAmount})`,
          unpaidAmount: sql<number>`SUM(CASE WHEN ${paymentSchedules.remainingAmount} > 0 THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
          paidCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.scheduledAmount} > 0 AND ${paymentSchedules.paidAmount} > 0 AND ${paymentSchedules.remainingAmount} <= 0 THEN 1 ELSE 0 END)`,
          partialCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} = 'partially_paid' AND ${paymentSchedules.remainingAmount} > 0 THEN 1 ELSE 0 END)`,
          unpaidCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.paidAmount} = 0 THEN 1 ELSE 0 END)`,
        })
        .from(paymentSchedules)
        .where(and(eq(paymentSchedules.period, period), ne(paymentSchedules.status, 'cancelled')));

        const overdueResult = await db.select({
          overdueAmount: sql<number>`SUM(${paymentSchedules.remainingAmount})`,
          overdueCount: sql<number>`COUNT(*)`,
        })
        .from(paymentSchedules)
        .where(
          and(
            ne(paymentSchedules.status, 'cancelled'),
            sql`${paymentSchedules.period} < ${period}`,
            sql`${paymentSchedules.remainingAmount} > 0`,
            sql`${paymentSchedules.dueDate} < ${today}`
          )
        );

        const unassignedTx = await db.select({
          count: sql<number>`COUNT(*)`,
          amount: sql<number>`SUM(${bankTransactions.amount})`,
        })
        .from(bankTransactions)
        .where(sql`${bankTransactions.status} IN ('unassigned', 'requires_confirmation')`);

        return {
          totalSchedules: await db.select({ count: sql<number>`COUNT(*)` }).from(paymentSchedules).where(and(eq(paymentSchedules.period, period), ne(paymentSchedules.status, 'cancelled'))).then(r => Number(r[0].count) || 0),
          scheduledAmount: Number(result[0]?.scheduledAmount) || 0,
          paidAmount: Number(result[0]?.paidAmount) || 0,
          remainingAmount: Number(result[0]?.remainingAmount) || 0,
          unpaidAmount: Number(result[0]?.unpaidAmount) || 0,
          paidCount: Number(result[0]?.paidCount) || 0,
          partialCount: Number(result[0]?.partialCount) || 0,
          unpaidCount: Number(result[0]?.unpaidCount) || 0,
          overdueAmount: Number(overdueResult[0]?.overdueAmount) || 0,
          overdueCount: Number(overdueResult[0]?.overdueCount) || 0,
          unassignedTransactionsCount: Number(unassignedTx[0]?.count) || 0,
          unassignedTransactionsAmount: Number(unassignedTx[0]?.amount) || 0,
        };
      } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to compute period summary' });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Payment Schedules
  // -------------------------------------------------------------------------

  // GET /api/finance/schedules
  fastify.get('/schedules', async (request, reply) => {
    try {
      const allSchedules = await db
        .select({
          id: paymentSchedules.id,
          rentalId: paymentSchedules.rentalId,
          customerId: paymentSchedules.customerId,
          period: paymentSchedules.period,
          periodMonth: paymentSchedules.periodMonth,
          periodYear: paymentSchedules.periodYear,
          variableSymbol: paymentSchedules.variableSymbol,
          periodStartDate: paymentSchedules.periodStartDate,
          periodEndDate: paymentSchedules.periodEndDate,
          dueDate: paymentSchedules.dueDate,
          scheduledAmount: paymentSchedules.scheduledAmount,
          paidAmount: paymentSchedules.paidAmount,
          remainingAmount: paymentSchedules.remainingAmount,
          status: paymentSchedules.status,
          isPrepaid: paymentSchedules.isPrepaid,
          lastPaymentDate: paymentSchedules.lastPaymentDate,
          invoiceNumber: paymentSchedules.invoiceNumber,
          note: paymentSchedules.note,
          cancelledBy: paymentSchedules.cancelledBy,
          cancelledAt: paymentSchedules.cancelledAt,
          createdAt: paymentSchedules.createdAt,
          updatedAt: paymentSchedules.updatedAt,
          deviceId: sql<string | null>`coalesce(${paymentSchedules.saleEquipmentId}, ${rentals.equipmentId})`,
          deviceName: equipment.name,
          deviceCode: equipment.internalCode,
        })
        .from(paymentSchedules)
        .leftJoin(rentals, eq(paymentSchedules.rentalId, rentals.id))
        .leftJoin(equipment, eq(equipment.id, sql`coalesce(${paymentSchedules.saleEquipmentId}, ${rentals.equipmentId})`));
      const adjustments = await getScheduleAdjustments();
      // A manual write-off is a schedule cancellation, not an incoming payment.
      // Read its original outstanding amount from the immutable audit record.
      const cancelledIds = allSchedules.filter(schedule => schedule.status === 'cancelled' && schedule.cancelledBy).map(schedule => schedule.id);
      const writeOffRows = cancelledIds.length ? await db.execute(sql`
        SELECT DISTINCT ON (new_row->>'id') new_row->>'id' AS schedule_id,
          old_row->>'remaining_amount' AS amount,
          COALESCE(new_row->>'cancelled_at', created_at::text) AS occurred_at,
          new_row->>'note' AS reason
        FROM audit_events
        WHERE table_name = 'payment_schedules' AND operation = 'UPDATE'
          AND new_row->>'status' = 'cancelled' AND old_row->>'status' <> 'cancelled'
          AND NULLIF(new_row->>'cancelled_by', '') IS NOT NULL
          AND new_row->>'id' IN (${sql.join(cancelledIds.map(id => sql`${id}`), sql`, `)})
        ORDER BY new_row->>'id', created_at, id
      `) : [];
      const writeOffs = new Map(writeOffRows.filter(row => cents(String(row.amount ?? '0')) > 0n).map(row => [String(row.schedule_id), {
        amount: Number(decimal(cents(String(row.amount)))),
        occurredAt: new Date(String(row.occurred_at)).toISOString(),
        reason: String(row.reason ?? ''),
      }]));
      // Preserve existing historical rows, but do not offer untouched future rent.
      return allSchedules.filter((schedule) =>
        !(isPeriodBeyondHorizon(schedule.period)
          && (schedule.status === 'unpaid' || schedule.status === 'overdue')
          && cents(schedule.paidAmount) === 0n))
        .map(schedule => ({ ...schedule, writeOff: writeOffs.get(schedule.id), adjustments: adjustments.get(schedule.id) ?? [] }));
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch schedules' });
    }
  });

  // POST /api/finance/schedules  (accepts single object or array)
  fastify.post<{ Body: ScheduleWriteBody | ScheduleWriteBody[] }>('/schedules', async (request, reply) => {
    try {
      const body = request.body;
      const items = Array.isArray(body) ? body : [body];

      if (items.length === 0) {
        return reply.status(400).send({ error: 'No schedules provided' });
      }

      const result = await db.transaction(async (tx) => {
        const normalized: Array<typeof paymentSchedules.$inferInsert> = [];
        for (const item of items) {
          if (!item.period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.period)) {
            throw new Error('Schedule period must use YYYY-MM format');
          }
          if (isPeriodBeyondHorizon(item.period)) {
            throw new Error(`Schedule period must not be later than ${maxBillingPeriod()}`);
          }
          let rentalId = item.rentalId;
          if (!rentalId && item.deviceId) {
            const [activeRental] = await tx.select({ id: rentals.id })
              .from(rentals)
              .where(and(eq(rentals.equipmentId, item.deviceId), eq(rentals.status, 'active')))
              .limit(1);
            rentalId = activeRental?.id;
          }
          if (!rentalId) throw new Error('rentalId is required for every schedule');
          const [rental] = await tx.select().from(rentals).where(eq(rentals.id, rentalId));
          if (!rental || (item.customerId && item.customerId !== rental.customerId)) throw new PaymentError('Předpis musí patřit zákazníkovi pronájmu.');
          const scheduledAmount = multiplyMoney(rental.monthlyPrice, rental.quantity);
          if (item.paidAmount && cents(item.paidAmount) !== 0n) throw new PaymentError('Úhrada vzniká pouze přiřazením platby.');

          const [yearText, monthText] = item.period.split('-');
          const periodYear = Number(yearText);
          const periodMonth = Number(monthText);
          const daysInMonth = new Date(periodYear, periodMonth, 0).getDate();
          const status: ScheduleStatus = 'unpaid';
          const suppliedId = item.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)
            ? item.id
            : undefined;

          normalized.push({
            ...(suppliedId ? { id: suppliedId } : {}),
            rentalId,
            customerId: rental.customerId,
            period: item.period,
            periodMonth,
            periodYear,
            variableSymbol: item.variableSymbol ?? item.vs ?? null,
            periodStartDate: item.periodStartDate || `${item.period}-01`,
            periodEndDate: item.periodEndDate || `${item.period}-${String(daysInMonth).padStart(2, '0')}`,
            dueDate: item.dueDate || `${item.period}-15`,
            scheduledAmount,
            paidAmount: '0.00',
            remainingAmount: scheduledAmount,
            status,
            isPrepaid: item.isPrepaid ?? false,
            lastPaymentDate: item.lastPaymentDate ?? null,
            invoiceNumber: item.invoiceNumber ?? null,
          });
        }
        return tx.insert(paymentSchedules).values(normalized).onConflictDoNothing().returning();
      });
      return reply.status(201).send(result);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      const message = getErrorMessage(error);
      const isValidationError = message.includes('must') || message.includes('required');
      return reply.status(isValidationError ? 400 : 500).send({ error: isValidationError ? message : 'Failed to create schedules' });
    }
  });

  fastify.post<{ Params: { id: string } }>('/schedules/:id/adjustments', async (request, reply) => {
    const input = scheduleAdjustmentSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: input.error.issues[0].message });
    if (!z.uuid().safeParse(request.params.id).success) return reply.code(400).send({ error: 'Neplatný předpis.' });
    try {
      const schedule = await adjustSchedule(request.params.id, input.data, request.user.userId);
      const adjustments = await getScheduleAdjustments();
      return { ...schedule, adjustments: adjustments.get(schedule.id) ?? [] };
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.code(500).send({ error: 'Slevu nebo odpis se nepodařilo uložit.' });
    }
  });

  // PUT /api/finance/schedules/:id
  fastify.put<{ Params: { id: string }; Body: ScheduleWriteBody }>('/schedules/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const body = request.body || {};
      const [existing] = await db.select().from(paymentSchedules).where(eq(paymentSchedules.id, id)).for('update');
      if (!existing) return reply.code(404).send({ error: 'Předpis nebyl nalezen.' });
      if (body.paidAmount !== undefined && cents(body.paidAmount) !== cents(existing.paidAmount)) throw new PaymentError('Uhrazenou částku lze změnit pouze přiřazením platby.');
      if (body.scheduledAmount !== undefined && cents(body.scheduledAmount) !== cents(existing.scheduledAmount)) throw new PaymentError('Cenu předpisu lze změnit úpravou pronájmu nebo vyúčtováním.');
      if (body.remainingAmount !== undefined && body.status !== 'cancelled' && cents(body.remainingAmount) !== cents(existing.remainingAmount)) throw new PaymentError('Zůstatek předpisu vypočítává server.');
      const updates: Partial<typeof paymentSchedules.$inferInsert> = { updatedAt: new Date() };
      if (body.scheduledAmount !== undefined) updates.scheduledAmount = String(body.scheduledAmount);
      if (body.paidAmount !== undefined) updates.paidAmount = String(body.paidAmount);
      if (body.remainingAmount !== undefined) updates.remainingAmount = String(body.remainingAmount);
      if (body.dueDate !== undefined) updates.dueDate = body.dueDate;
      if (body.periodStartDate !== undefined) updates.periodStartDate = body.periodStartDate;
      if (body.periodEndDate !== undefined) updates.periodEndDate = body.periodEndDate;
      if (body.variableSymbol !== undefined) updates.variableSymbol = body.variableSymbol;
      if (body.status !== undefined) {
        if (!SCHEDULE_STATUSES.includes(body.status as ScheduleStatus)) {
          return reply.status(400).send({ error: 'Invalid schedule status' });
        }
        if (body.status !== 'cancelled' && body.status !== existing.status) throw new PaymentError('Stav platby vypočítává server.');
        updates.status = body.status as ScheduleStatus;
        if (body.status === 'cancelled') { updates.paidAmount = '0.00'; updates.remainingAmount = '0.00'; updates.cancelledAt = new Date(); updates.cancelledBy = request.user.userId; }
      }
      if (body.isPrepaid !== undefined) updates.isPrepaid = body.isPrepaid;
      if (body.lastPaymentDate !== undefined) updates.lastPaymentDate = body.lastPaymentDate;
      if (body.invoiceNumber !== undefined) updates.invoiceNumber = body.invoiceNumber;
      if (body.note !== undefined) updates.note = body.note;

      const result = await db
        .update(paymentSchedules)
        .set(updates)
        .where(eq(paymentSchedules.id, id))
        .returning();

      if (body.status === 'cancelled') await db.transaction(tx => reconcileSettlementAllocations(tx, id));

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Schedule not found' });
      }
      return result[0];
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update schedule' });
    }
  });

  // -------------------------------------------------------------------------
  // Payment Allocations
  // -------------------------------------------------------------------------

  // GET /api/finance/allocations
  fastify.get('/allocations', async (request, reply) => {
    try {
      const allAllocations = await db
        .select({
          id: paymentAllocations.id,
          bankTransactionId: paymentAllocations.bankTransactionId,
          paymentScheduleId: paymentAllocations.paymentScheduleId,
          customerId: paymentAllocations.customerId,
          rentalId: paymentAllocations.rentalId,
          amount: paymentAllocations.amount,
          originalAmount: paymentAllocations.originalAmount,
          allocatedAt: paymentAllocations.allocatedAt,
          paymentType: paymentAllocations.paymentType,
          receiptNumber: paymentAllocations.receiptNumber,
          note: paymentAllocations.note,
          createdAt: paymentAllocations.createdAt,
          deviceId: sql<string | null>`coalesce(${paymentSchedules.saleEquipmentId}, ${rentals.equipmentId})`,
        })
        .from(paymentAllocations)
        .leftJoin(paymentSchedules, eq(paymentAllocations.paymentScheduleId, paymentSchedules.id))
        .leftJoin(rentals, eq(paymentAllocations.rentalId, rentals.id))
        .innerJoin(bankTransactions, eq(paymentAllocations.bankTransactionId, bankTransactions.id))
        .where(ne(bankTransactions.status, 'cancelled'));
      return allAllocations;
    } catch (error) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch allocations' });
    }
  });

  fastify.post<{ Body: AllocationWriteBody | AllocationWriteBody[] }>('/allocations', async (request, reply) => {
    const items = Array.isArray(request.body) ? request.body : [request.body];
    if (!items.length || items.some(item => !item?.bankTransactionId || !item.paymentScheduleId)) return reply.code(400).send({ error: 'Vyberte existující platbu a předpis.' });
    const groups = new Map<string, AllocationWriteBody[]>();
    for (const item of items) groups.set(item.bankTransactionId!, [...(groups.get(item.bankTransactionId!) ?? []), item]);
    for (const item of items) groups.set(item.bankTransactionId!, [...(groups.get(item.bankTransactionId!) ?? []), item]);
    const result: typeof paymentAllocations.$inferSelect[] = [];
    for (const [id, group] of groups) {
      const parsed = pairPaymentSchema.safeParse({ allocations: group.map(item => ({ scheduleId: item.paymentScheduleId, amount: item.amount })) });
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
      result.push(...await pairPayment(id, parsed.data));
    }
    return reply.code(201).send(result);
  });

  // DELETE /api/finance/allocations/:id
  fastify.delete<{ Params: { id: string } }>('/allocations/:id', async (request, reply) => {
    try {
      const { id } = request.params;

      const result = await db.transaction(async (tx) => {
        // Vyhledání podle id alokace, bankTransactionId nebo čísla dokladu (receiptNumber)
        let allocRecords = await tx
          .select()
          .from(paymentAllocations)
          .where(eq(paymentAllocations.id, id));

        if (allocRecords.length === 0) {
          allocRecords = await tx
            .select()
            .from(paymentAllocations)
            .where(eq(paymentAllocations.bankTransactionId, id));
        }

        if (allocRecords.length === 0) {
          allocRecords = await tx
            .select()
            .from(paymentAllocations)
            .where(eq(paymentAllocations.receiptNumber, id));
        }

        if (allocRecords.length === 0) {
          return null;
        }

        const updatedSchedules: Array<typeof paymentSchedules.$inferSelect> = [];

        for (const targetAlloc of allocRecords) {
          const [payment] = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, targetAlloc.bankTransactionId)).for('update');
          if (payment?.paymentType === 'cash') throw new PaymentError('Hotovostní doklad stornujte jako celek v detailu platby.');
          if (payment?.status === 'cancelled') throw new PaymentError('Historické položky stornovaného dokladu nelze odpárovat.');
          const linkedCredit = await tx.select().from(customerCreditLedger).where(eq(customerCreditLedger.paymentId, targetAlloc.bankTransactionId));
          if (linkedCredit.length) throw new PaymentError('Platba obsahuje kreditní vazby. Použijte odpárování celé platby.');
          const reason = operationReason.safeParse(request.body);
          if (!reason.success) throw new PaymentError('Vyplňte důvod změny párování.',400);
          await logAccess(tx,request.user.userId,'UNPAIR',null,{id:targetAlloc.bankTransactionId,allocationId:targetAlloc.id,reason:reason.data.note});
          // 1. Smazání alokace
          await tx.delete(paymentAllocations).where(eq(paymentAllocations.id, targetAlloc.id));

          // 2. Přepočet a vrácení stavu dotčeného předpisu
          if (targetAlloc.paymentScheduleId) {
            const schRecords = await tx
              .select()
              .from(paymentSchedules)
              .where(eq(paymentSchedules.id, targetAlloc.paymentScheduleId))
              .limit(1);

            if (schRecords.length > 0) {
              const sch = schRecords[0];
              const allocAmount = cents(targetAlloc.amount || '0');
              const currentPaid = cents(sch.paidAmount || '0');
              if (sch.status === 'cancelled' || currentPaid < allocAmount) throw new PaymentError('Alokace je navázána na uzavřené vyúčtování.');
              const scheduled = cents(sch.scheduledAmount || '0');
              const newPaid = maxCents(0n, currentPaid - allocAmount);
              const newRemaining = maxCents(0n, scheduled - newPaid);
              const today = todayInPrague();
              const currentMonth = today.slice(0, 7);
              const isOverdue = sch.dueDate < today || sch.period < currentMonth;

              let newStatus = 'unpaid';
              if (newRemaining <= 0) {
                newStatus = sch.isPrepaid || sch.period > currentMonth ? 'prepaid' : 'paid';
              } else if (newPaid > 0) {
                newStatus = isOverdue ? 'overdue' : 'partially_paid';
              } else {
                newStatus = isOverdue ? 'overdue' : 'unpaid';
              }

              const updated = await tx
                .update(paymentSchedules)
                .set({
                  paidAmount: decimal(newPaid),
                  remainingAmount: decimal(newRemaining),
                  status: newStatus as ScheduleStatus,
                  updatedAt: new Date(),
                })
                .where(eq(paymentSchedules.id, sch.id))
                .returning();

              updatedSchedules.push(updated[0]);
            }
          }

          // 3. Bankovní transakce je účetní záznam a nikdy se při odpárování nemaže.
          // Bez alokací se vrací do fronty „K vyřešení“, jinak zůstává částečně alokovaná.
          if (targetAlloc.bankTransactionId) {
            const remainingAllocs = await tx
              .select()
              .from(paymentAllocations)
              .where(eq(paymentAllocations.bankTransactionId, targetAlloc.bankTransactionId));

            if (remainingAllocs.length === 0) {
              await tx
                .update(bankTransactions)
                .set({
                  status: 'unassigned',
                  updatedAt: new Date(),
                })
                .where(eq(bankTransactions.id, targetAlloc.bankTransactionId));
            } else {
              await tx
                .update(bankTransactions)
                .set({
                  status: 'partially_allocated',
                  updatedAt: new Date(),
                })
                .where(eq(bankTransactions.id, targetAlloc.bankTransactionId));
            }
          }
        }

        return {
          deletedAllocations: allocRecords,
          updatedSchedules,
        };
      });

      if (!result) {
        return reply.status(404).send({ error: 'Allocation not found' });
      }

      return reply.status(200).send({
        success: true,
        deleted: result.deletedAllocations[0],
        allDeleted: result.deletedAllocations,
        schedule: result.updatedSchedules[0],
      });
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete allocation' });
    }
  });
}
