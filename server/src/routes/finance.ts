import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { bankTransactions, customerCreditLedger, paymentAllocations, paymentSchedules, rentals, customers, customerBankAccounts } from '../db/schema.js';
import { eq, sql, and, ne } from 'drizzle-orm';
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

const pairPaymentSchema = z.object({
  customerId: z.string().min(1).optional(),
  allocations: z.array(z.object({
    scheduleId: z.string().min(1),
    amount: z.coerce.number().positive(),
  })).default([]),
  note: z.string().max(1000).optional(),
  rememberAccount: z.object({
    customerId: z.string().min(1),
    payerName: z.string().max(255).optional(),
    relationship: z.string().max(255).optional(),
    note: z.string().max(1000).optional(),
  }).optional(),
});

type PairPaymentBody = z.infer<typeof pairPaymentSchema>;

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
): Promise<void> {
  const allocationsToRemove = await tx
    .select()
    .from(paymentAllocations)
    .where(eq(paymentAllocations.bankTransactionId, transactionId));

  const removedBySchedule = new Map<string, number>();
  for (const allocation of allocationsToRemove) {
    removedBySchedule.set(
      allocation.paymentScheduleId,
      (removedBySchedule.get(allocation.paymentScheduleId) ?? 0) + Number(allocation.amount || 0),
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  for (const [scheduleId, removedAmount] of removedBySchedule) {
    const [schedule] = await tx
      .select()
      .from(paymentSchedules)
      .where(eq(paymentSchedules.id, scheduleId))
      .limit(1);
    if (!schedule) continue;

    const paidAmount = Math.max(0, Number(schedule.paidAmount || 0) - removedAmount);
    const remainingAmount = Math.max(0, Number(schedule.scheduledAmount || 0) - paidAmount);
    const isOverdue = schedule.dueDate < today || schedule.period < currentMonth;
    const status: ScheduleStatus = remainingAmount <= 0
      ? (schedule.isPrepaid || schedule.period > currentMonth ? 'prepaid' : 'paid')
      : paidAmount > 0
        ? 'partially_paid'
        : isOverdue ? 'overdue' : 'unpaid';

    await tx.update(paymentSchedules).set({
      paidAmount: paidAmount.toFixed(2),
      remainingAmount: remainingAmount.toFixed(2),
      status,
      updatedAt: new Date(),
    }).where(eq(paymentSchedules.id, scheduleId));
  }

  const ledgerRows = await tx
    .select()
    .from(customerCreditLedger)
    .where(eq(customerCreditLedger.paymentId, transactionId));
  const creditByCustomer = new Map<string, number>();
  for (const entry of ledgerRows) {
    creditByCustomer.set(
      entry.customerId,
      (creditByCustomer.get(entry.customerId) ?? 0) + Number(entry.amount || 0),
    );
  }
  for (const [customerId, creditDelta] of creditByCustomer) {
    if (creditDelta <= 0) continue;
    await tx.update(customers).set({
      creditBalance: sql`GREATEST(0, ${customers.creditBalance} - ${creditDelta})`,
      updatedAt: new Date(),
    }).where(eq(customers.id, customerId));
  }

  await tx.delete(customerCreditLedger).where(eq(customerCreditLedger.paymentId, transactionId));
  await tx.delete(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, transactionId));
}

export default async function financeRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Params: { id: string }, Body: PairPaymentBody }>('/payments/:id/pair', async (request, reply) => {
    try {
      const { id } = request.params;
      const parsed = pairPaymentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Invalid pairing payload' });
      }
      const { customerId, allocations, note, rememberAccount } = parsed.data;

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bank_transactions WHERE id = ${id} FOR UPDATE`);
        const txRecords = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id));
        if (txRecords.length === 0) throw new Error('Transaction not found');
        const bankTx = txRecords[0];
        if (bankTx.status === 'cancelled') throw new Error('Cancelled cash payment cannot be paired');

        const existingAllocations = await tx
          .select({ amount: paymentAllocations.amount })
          .from(paymentAllocations)
          .where(eq(paymentAllocations.bankTransactionId, id));
        const previouslyAllocated = existingAllocations.reduce((sum, item) => sum + Number(item.amount), 0);
        let totalAllocated = 0;
        const newAllocations: Array<typeof paymentAllocations.$inferInsert> = [];

        for (const alloc of allocations) {
          const amt = alloc.amount;
          totalAllocated += amt;

          if (previouslyAllocated + totalAllocated > Number(bankTx.amount) + 0.001) {
            throw new Error('Allocated amount exceeds transaction amount');
          }

          const schRecords = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, alloc.scheduleId));
          if (schRecords.length === 0) throw new Error('Schedule not found');

          const schedule = schRecords[0];
          if (customerId && schedule.customerId !== customerId) {
            throw new Error('Schedule does not belong to selected customer');
          }
          if (amt > Number(schedule.remainingAmount) + 0.001) {
            throw new Error('Allocated amount exceeds schedule balance');
          }

          const newPaid = Number(schedule.paidAmount) + amt;
          const newRemaining = Math.max(0, Number(schedule.scheduledAmount) - newPaid);
          const newStatus: ScheduleStatus = newRemaining === 0 ? 'paid' : 'partially_paid';

          await tx.update(paymentSchedules)
            .set({ paidAmount: String(newPaid), remainingAmount: String(newRemaining), status: newStatus })
            .where(eq(paymentSchedules.id, schedule.id));

          newAllocations.push({
            id: `ALLOC-${randomUUID()}`,
            bankTransactionId: bankTx.id,
            paymentScheduleId: schedule.id,
            customerId: schedule.customerId,
            rentalId: schedule.rentalId,
            amount: String(amt),
            allocatedAt: new Date(`${bankTx.date}T00:00:00.000Z`),
            note: note || 'Ruční párování',
            paymentType: bankTx.paymentType || 'bank',
          });
        }

        await tx.insert(paymentAllocations).values(newAllocations);

        const delta = Number(bankTx.amount) - previouslyAllocated - totalAllocated;
        if (delta > 0 && customerId) {
          const existingCredit = await tx.select({ id: customerCreditLedger.id })
            .from(customerCreditLedger)
            .where(eq(customerCreditLedger.paymentId, bankTx.id))
            .limit(1);
          if (!existingCredit.length) {
            await tx.update(customers)
              .set({ creditBalance: sql`${customers.creditBalance} + ${delta}` })
              .where(eq(customers.id, customerId));

            await tx.insert(customerCreditLedger).values({
              customerId,
              paymentId: bankTx.id,
              amount: String(delta),
              entryType: 'overpayment',
              note: note || `Přeplatek z platby ${bankTx.id}`,
            });
          }
        }

        if (rememberAccount && customerId && bankTx.counterAccount) {
          const known = await tx.select({ id: customerBankAccounts.id }).from(customerBankAccounts).where(and(
            eq(customerBankAccounts.customerId, customerId),
            eq(customerBankAccounts.account, bankTx.counterAccount),
          )).limit(1);
          if (!known.length) {
            await tx.insert(customerBankAccounts).values({
              customerId,
              account: bankTx.counterAccount,
              note: bankTx.counterAccountName || null,
              verificationSource: 'automatic',
            });
          }
        }
        
        await tx.update(bankTransactions).set({ status: 'paired' }).where(eq(bankTransactions.id, bankTx.id));

        return { success: true };
      });

      return reply.status(200).send(result);
    } catch (error: unknown) {
      request.log.error(error);
      const message = getErrorMessage(error);
      if (message === 'Transaction not found' || message === 'Schedule not found') {
        return reply.status(404).send({ error: message });
      }
      const validationErrors = [
        'Allocated amount exceeds transaction amount',
        'Allocated amount exceeds schedule balance',
        'Schedule does not belong to selected customer',
        'Cancelled cash payment cannot be paired',
      ];
      if (validationErrors.includes(message)) return reply.status(409).send({ error: message });
      return reply.status(500).send({ error: 'Failed to pair payment' });
    }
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

        await detachPaymentAllocations(tx, id);
        const [updated] = await tx.update(bankTransactions).set({
          status: 'unassigned',
          pairingReason: 'Odpárováno uživatelem; transakce čeká na nové přiřazení',
          pairingPriority: null,
          updatedAt: new Date(),
        }).where(eq(bankTransactions.id, id)).returning();
        return { ...updated, clientNote: updated.message, systemNote: updated.pairingReason, allocations: [] };
      });
      if (!result) return reply.status(404).send({ error: 'Transaction not found' });
      return reply.status(200).send(result);
    } catch (error: unknown) {
      const message = getErrorMessage(error);
      if (message === 'Only bank payments can be unpaired') return reply.status(409).send({ error: message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to unpair bank payment' });
    }
  });

  // Hotovostní PPD zůstává v auditní stopě, ale jeho alokace jsou reverzovány.
  fastify.post<{ Params: { id: string }; Body: { cancelledBy?: string } }>('/payments/:id/cancel', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bank_transactions WHERE id = ${id} FOR UPDATE`);
        const [payment] = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id)).limit(1);
        if (!payment) return null;
        if (payment.paymentType !== 'cash') throw new Error('Only cash payments can be cancelled');
        if (payment.status === 'cancelled') return { ...payment, clientNote: payment.message, systemNote: payment.pairingReason, allocations: [] };

        await detachPaymentAllocations(tx, id);
        const actor = request.body?.cancelledBy?.trim() || 'neznámý uživatel';
        const [updated] = await tx.update(bankTransactions).set({
          status: 'cancelled',
          pairingReason: `PPD stornováno uživatelem ${actor}`,
          updatedAt: new Date(),
        }).where(eq(bankTransactions.id, id)).returning();
        return { ...updated, clientNote: updated.message, systemNote: updated.pairingReason, allocations: [] };
      });
      if (!result) return reply.status(404).send({ error: 'Transaction not found' });
      return reply.status(200).send(result);
    } catch (error: unknown) {
      const message = getErrorMessage(error);
      if (message === 'Only cash payments can be cancelled') return reply.status(409).send({ error: message });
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
          allocatedAt: paymentAllocations.allocatedAt,
          paymentType: paymentAllocations.paymentType,
          receiptNumber: paymentAllocations.receiptNumber,
          note: paymentAllocations.note,
          createdAt: paymentAllocations.createdAt,
          deviceId: rentals.equipmentId,
        })
        .from(paymentAllocations)
        .leftJoin(rentals, eq(paymentAllocations.rentalId, rentals.id));

      // Fetch active customers and their bank accounts for the matching engine
      const allCustomers = await db.select().from(customers);
      const allAccounts = await db.select().from(customerBankAccounts);
      const openSchedules = await db.select().from(paymentSchedules).where(ne(paymentSchedules.status, 'paid'));

      const txsWithAllocations = allTransactions.map(tx => {
        const txAllocs = allAllocations.filter(a => a.bankTransactionId === tx.id);
        
        let matchSuggestion: MatchSuggestion | null = null;
        const totalAllocated = txAllocs.reduce((sum, a) => sum + Number(a.amount || 0), 0);
        
        if (totalAllocated === 0 && tx.status !== 'paired') {
          // Matching Engine Logic
          let bestMatch: MatchSuggestion | null = null;
          
          // 1. EXACT_VS: Variable Symbol
          if (!bestMatch && tx.vs) {
            const vsStr = tx.vs.toString().trim();
            const cust = allCustomers.find((customer) => customer.variableSymbol.trim() === vsStr);
            if (cust) {
              bestMatch = {
                customerId: cust.id,
                customerName: cust.name,
                confidence: 'HIGH',
                matchType: 'EXACT_VS',
                matchDetails: {
                  field: 'vs',
                  matchedValue: vsStr,
                  explanation: `Přesná shoda variabilního symbolu (${vsStr})`
                }
              };
            }
          }
          
          // 2. SAVED_ACCOUNT: Bank Account
          if (!bestMatch && tx.counterAccount) {
            const acc = allAccounts.find(a => a.account === tx.counterAccount);
            if (acc) {
              const cust = allCustomers.find(c => c.id === acc.customerId);
              if (cust) {
                bestMatch = {
                  customerId: cust.id,
                  customerName: cust.name,
                  confidence: 'HIGH',
                  matchType: 'SAVED_ACCOUNT',
                  matchDetails: {
                    field: 'account_number',
                    matchedValue: tx.counterAccount,
                    explanation: `Účet (${tx.counterAccount}) je trvale svázán s tímto klientem`
                  }
                };
              }
            }
          }
          
          // 3. EXACT_VS from open schedules (if VS is not on customer, but on the schedule)
          if (!bestMatch && tx.vs) {
             const vsStr = tx.vs.toString().trim();
             const sch = openSchedules.find((schedule) => schedule.variableSymbol?.trim() === vsStr);
             if (sch) {
               const cust = allCustomers.find(c => c.id === sch.customerId);
               if (cust) {
                 bestMatch = {
                    customerId: cust.id,
                    customerName: cust.name,
                    confidence: 'HIGH',
                    matchType: 'EXACT_VS',
                    matchDetails: {
                      field: 'vs',
                      matchedValue: vsStr,
                      explanation: `Shoda variabilního symbolu předpisu (${vsStr})`
                    }
                 };
               }
             }
          }
          
          // 4. TEXT_SUBSTRING: Message or counterAccountName
          if (!bestMatch) {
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
            const txAmt = Number(tx.amount);
            const exactSchedules = openSchedules.filter(s => Number(s.remainingAmount) === txAmt);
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
                    matchedValue: txAmt.toString(),
                    explanation: `Jediný klient s přesně odpovídajícím dluhem ve výši ${txAmt} Kč`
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
        
        return {
          ...tx,
          clientNote: tx.message,
          systemNote: tx.pairingReason,
          allocations: txAllocs,
          matchSuggestion
        };
      });

      return txsWithAllocations;
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch transactions' });
    }
  });

  // POST /api/finance/transactions
  fastify.post<{ Body: TransactionWriteBody }>('/transactions', async (request, reply) => {
    try {
      const body = request.body || {};
      if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
        return reply.status(400).send({ error: 'date must use YYYY-MM-DD format' });
      }
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return reply.status(400).send({ error: 'amount must be greater than zero' });
      }
      const status: BankTransactionStatus = BANK_TRANSACTION_STATUSES.includes(body.status as BankTransactionStatus)
        ? body.status as BankTransactionStatus
        : 'unassigned';
      const paymentType: PaymentType = PAYMENT_TYPES.includes(body.paymentType as PaymentType)
        ? body.paymentType as PaymentType
        : 'bank';

      const newTransaction: typeof bankTransactions.$inferInsert = {
        id: body.id?.trim() || `TXN-${randomUUID()}`,
        importFingerprint: body.importFingerprint ?? null,
        date: body.date,
        amount: amount.toFixed(2),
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
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create transaction' });
    }
  });

  // PUT /api/finance/transactions/:id
  fastify.put<{ Params: { id: string }; Body: TransactionWriteBody }>('/transactions/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const body = request.body || {};
      const updates: Partial<typeof bankTransactions.$inferInsert> = { updatedAt: new Date() };
      if (body.date !== undefined) updates.date = body.date;
      if (body.amount !== undefined) {
        const amount = Number(body.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return reply.status(400).send({ error: 'amount must be greater than zero' });
        }
        updates.amount = amount.toFixed(2);
      }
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
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update transaction' });
    }
  });

  // DELETE /api/finance/transactions/:id
  fastify.delete<{ Params: { id: string } }>('/transactions/:id', async (request, reply) => {
    try {
      const { id } = request.params;

      const result = await db.transaction(async (tx) => {
        const txRecords = await tx
          .select()
          .from(bankTransactions)
          .where(eq(bankTransactions.id, id))
          .limit(1);

        if (txRecords.length === 0) return null;

        const allocs = await tx
          .select()
          .from(paymentAllocations)
          .where(eq(paymentAllocations.bankTransactionId, id));

        const today = new Date().toISOString().slice(0, 10);
        const currentMonth = today.slice(0, 7);

        for (const alloc of allocs) {
          if (alloc.paymentScheduleId) {
            const schRecords = await tx
              .select()
              .from(paymentSchedules)
              .where(eq(paymentSchedules.id, alloc.paymentScheduleId))
              .limit(1);

            if (schRecords.length > 0) {
              const sch = schRecords[0];
              const allocAmount = Number(alloc.amount || 0);
              const currentPaid = Number(sch.paidAmount || 0);
              const scheduled = Number(sch.scheduledAmount || 0);
              const newPaid = Math.max(0, currentPaid - allocAmount);
              const newRemaining = Math.max(0, scheduled - newPaid);
              const isOverdue = sch.dueDate < today || sch.period < currentMonth;

              let newStatus = 'unpaid';
              if (newRemaining <= 0) {
                newStatus = sch.isPrepaid || sch.period > currentMonth ? 'prepaid' : 'paid';
              } else if (newPaid > 0) {
                newStatus = isOverdue ? 'overdue' : 'partially_paid';
              } else {
                newStatus = 'unpaid';
              }

              await tx
                .update(paymentSchedules)
                .set({
                  paidAmount: String(newPaid),
                  remainingAmount: String(newRemaining),
                  status: newStatus as ScheduleStatus,
                  updatedAt: new Date(),
                })
                .where(eq(paymentSchedules.id, sch.id));
            }
          }
        }

        await tx.delete(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, id));
        await tx.delete(bankTransactions).where(eq(bankTransactions.id, id));

        return { success: true, deletedTxId: id, deletedAllocCount: allocs.length };
      });

      if (!result) {
        return reply.status(404).send({ error: 'Transaction not found' });
      }

      return reply.status(200).send(result);
    } catch (error: unknown) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete transaction' });
    }
  });

  // GET /api/finance/customer-summary/:customerId
  fastify.get<{ Params: { customerId: string } }>(
    '/customer-summary/:customerId',
    async (request, reply) => {
      try {
        const { customerId } = request.params;
        const today = new Date().toISOString().slice(0, 10);
        
        const result = await db.select({
          overdue: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} != 'paid' AND ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.dueDate} < ${today} THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
          unpaid: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} != 'paid' AND ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.dueDate} >= ${today} THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
        })
        .from(paymentSchedules)
        .where(eq(paymentSchedules.customerId, customerId));

        const overdue = Number(result[0]?.overdue || 0);
        const unpaid = Number(result[0]?.unpaid || 0);

        return {
          customerId,
          totalOverdue: overdue,
          totalUnpaid: unpaid,
          totalDebt: overdue + unpaid,
        };
      } catch (error) {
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
        const today = new Date().toISOString().slice(0, 10);

        const result = await db.select({
          scheduledAmount: sql<number>`SUM(${paymentSchedules.scheduledAmount})`,
          // ZAPLACENO = sum(scheduledAmount) where status = 'paid'
          paidAmount: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} = 'paid' THEN ${paymentSchedules.scheduledAmount} ELSE 0 END)`,
          remainingAmount: sql<number>`SUM(${paymentSchedules.remainingAmount})`,
          unpaidAmount: sql<number>`SUM(CASE WHEN ${paymentSchedules.remainingAmount} > 0 THEN ${paymentSchedules.remainingAmount} ELSE 0 END)`,
          paidCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} = 'paid' OR ${paymentSchedules.remainingAmount} <= 0 THEN 1 ELSE 0 END)`,
          partialCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.status} = 'partially_paid' AND ${paymentSchedules.remainingAmount} > 0 THEN 1 ELSE 0 END)`,
          unpaidCount: sql<number>`SUM(CASE WHEN ${paymentSchedules.remainingAmount} > 0 AND ${paymentSchedules.paidAmount} = 0 THEN 1 ELSE 0 END)`,
        })
        .from(paymentSchedules)
        .where(eq(paymentSchedules.period, period));

        const overdueResult = await db.select({
          overdueAmount: sql<number>`SUM(${paymentSchedules.remainingAmount})`,
          overdueCount: sql<number>`COUNT(*)`,
        })
        .from(paymentSchedules)
        .where(
          and(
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
          totalSchedules: await db.select({ count: sql<number>`COUNT(*)` }).from(paymentSchedules).where(eq(paymentSchedules.period, period)).then(r => Number(r[0].count) || 0),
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
          deviceId: rentals.equipmentId,
        })
        .from(paymentSchedules)
        .leftJoin(rentals, eq(paymentSchedules.rentalId, rentals.id));
      // Nedotčené předpisy za vzdálená období (starší data) se do plateb ani dluhů netáhnou.
      return allSchedules.filter((schedule) =>
        !(isPeriodBeyondHorizon(schedule.period)
          && (schedule.status === 'unpaid' || schedule.status === 'overdue')
          && Number(schedule.paidAmount) === 0));
    } catch (error: unknown) {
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
          if (!item.period || !/^\d{4}-\d{2}$/.test(item.period)) {
            throw new Error('Schedule period must use YYYY-MM format');
          }
          if (isPeriodBeyondHorizon(item.period)) {
            throw new Error(`Schedule period must not be later than ${maxBillingPeriod()}`);
          }
          const scheduledAmount = Number(item.scheduledAmount);
          if (!Number.isFinite(scheduledAmount) || scheduledAmount < 0) {
            throw new Error('Schedule amount must be a non-negative number');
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

          const [yearText, monthText] = item.period.split('-');
          const periodYear = Number(yearText);
          const periodMonth = Number(monthText);
          const daysInMonth = new Date(periodYear, periodMonth, 0).getDate();
          const paidAmount = Number(item.paidAmount ?? 0);
          const remainingAmount = Number(item.remainingAmount ?? scheduledAmount - paidAmount);
          const status: ScheduleStatus = SCHEDULE_STATUSES.includes(item.status as ScheduleStatus)
            ? item.status as ScheduleStatus
            : 'unpaid';
          const suppliedId = item.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)
            ? item.id
            : undefined;

          normalized.push({
            ...(suppliedId ? { id: suppliedId } : {}),
            rentalId,
            customerId: item.customerId || '',
            period: item.period,
            periodMonth,
            periodYear,
            variableSymbol: item.variableSymbol ?? item.vs ?? null,
            periodStartDate: item.periodStartDate || `${item.period}-01`,
            periodEndDate: item.periodEndDate || `${item.period}-${String(daysInMonth).padStart(2, '0')}`,
            dueDate: item.dueDate || `${item.period}-15`,
            scheduledAmount: scheduledAmount.toFixed(2),
            paidAmount: paidAmount.toFixed(2),
            remainingAmount: Math.max(0, remainingAmount).toFixed(2),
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
      request.log.error(error);
      const message = getErrorMessage(error);
      const isValidationError = message.includes('must') || message.includes('required');
      return reply.status(isValidationError ? 400 : 500).send({ error: isValidationError ? message : 'Failed to create schedules' });
    }
  });

  // PUT /api/finance/schedules/:id
  fastify.put<{ Params: { id: string }; Body: ScheduleWriteBody }>('/schedules/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const body = request.body || {};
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
        updates.status = body.status as ScheduleStatus;
      }
      if (body.isPrepaid !== undefined) updates.isPrepaid = body.isPrepaid;
      if (body.lastPaymentDate !== undefined) updates.lastPaymentDate = body.lastPaymentDate;
      if (body.invoiceNumber !== undefined) updates.invoiceNumber = body.invoiceNumber;
      if (body.note !== undefined) updates.note = body.note;
      if (body.cancelledBy !== undefined) updates.cancelledBy = body.cancelledBy;
      if (body.cancelledAt !== undefined) updates.cancelledAt = body.cancelledAt ? new Date(body.cancelledAt) : null;

      const result = await db
        .update(paymentSchedules)
        .set(updates)
        .where(eq(paymentSchedules.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Schedule not found' });
      }
      return result[0];
    } catch (error) {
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
          allocatedAt: paymentAllocations.allocatedAt,
          paymentType: paymentAllocations.paymentType,
          receiptNumber: paymentAllocations.receiptNumber,
          note: paymentAllocations.note,
          createdAt: paymentAllocations.createdAt,
          deviceId: rentals.equipmentId,
        })
        .from(paymentAllocations)
        .leftJoin(rentals, eq(paymentAllocations.rentalId, rentals.id));
      return allAllocations;
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch allocations' });
    }
  });

  // POST /api/finance/allocations  (accepts single object or array)
  fastify.post<{ Body: AllocationWriteBody | AllocationWriteBody[] }>('/allocations', async (request, reply) => {
    try {
      const body = request.body;
      const rawItems = Array.isArray(body) ? body : [body];

      if (rawItems.length === 0) {
        return reply.status(400).send({ error: 'No allocations provided' });
      }

      const result = await db.transaction(async (tx) => {
        const normalizedItems: Array<typeof paymentAllocations.$inferInsert> = [];

        for (let i = 0; i < rawItems.length; i++) {
          const item = rawItems[i];

          const bankTxId = String(
            item.bankTransactionId ||
            item.transactionId ||
            item.bank_transaction_id ||
            item.transaction_id ||
            ''
          );

          let schId = String(
            item.paymentScheduleId ||
            item.scheduleId ||
            item.payment_schedule_id ||
            item.schedule_id ||
            ''
          );


          let customerId = String(item.customerId || item.customer_id || '');


          // a) Ověření, zda cílový payment_schedules záznam existuje
          let schRecord = schId
            ? await tx
                .select()
                .from(paymentSchedules)
                .where(eq(paymentSchedules.id, schId))
                .limit(1)
            : [];

          // b) Pokud neexistuje, backend nejprve daný payment_schedule vytvoří z dat dodaných v requestu
          if (schRecord.length === 0) {
            let period = String(item.period || '');
            if (!period) {
              period = new Date().toISOString().slice(0, 7);
            }
            if (isPeriodBeyondHorizon(period)) {
              throw new Error(`Platbu nelze přiřadit na období později než ${maxBillingPeriod()}.`);
            }

            const periodParts = period.split('-');
            const periodMonth = parseInt(periodParts[1] ?? '1', 10);
            const periodYear = parseInt(periodParts[0] ?? String(new Date().getFullYear()), 10);

            const dueDay = Number(item.billingDayInMonth ?? item.dueDay ?? 15);
            const daysInMonth = new Date(periodYear, periodMonth, 0).getDate();
            const effectiveDueDay = Math.min(dueDay, daysInMonth);
            const dueDate =
              item.dueDate ||
              `${period}-${String(effectiveDueDay).padStart(2, '0')}`;

            const periodStartDate =
              item.periodStartDate || `${period}-01`;
            const periodEndDate =
              item.periodEndDate ||
              `${period}-${String(daysInMonth).padStart(2, '0')}`;

            const rentAmount = String(item.scheduledAmount ?? item.amount ?? '0');
            const invNumber = `FV-${period.replace('-', '')}-${customerId.slice(-4)}`;
            const isPrepaid = period > new Date().toISOString().slice(0, 7);

            const rentalIdForSchedule: string | null =
              String(item.rentalId || '').trim() !== ''
                ? String(item.rentalId).trim()
                : null;

            if (!rentalIdForSchedule) {
              throw new Error(
                `Cannot create payment_schedule without rentalId for schedule "${schId}". Provide rentalId in the allocation payload.`,
              );
            }

            const insertedSch = await tx
              .insert(paymentSchedules)
              .values({
                rentalId: rentalIdForSchedule,
                customerId: customerId || 'CUST-UNKNOWN',
                period,
                periodMonth,
                periodYear,
                variableSymbol: item.variableSymbol || item.vs || null,
                periodStartDate,
                periodEndDate,
                dueDate,
                scheduledAmount: rentAmount,
                paidAmount: '0',
                remainingAmount: rentAmount,
                status: 'unpaid',
                isPrepaid,
                invoiceNumber: invNumber,
              })
              .returning();

            schRecord = insertedSch;
            schId = insertedSch[0].id;
          }

          if (schRecord.length > 0) {
            customerId = customerId || schRecord[0].customerId;
          }

          // Ověření a případné vytvoření transakce v téže DB transakci
          if (bankTxId) {
            const txExists = await tx
              .select()
              .from(bankTransactions)
              .where(eq(bankTransactions.id, bankTxId))
              .limit(1);

            if (txExists.length === 0) {
              await tx.insert(bankTransactions).values({
                id: bankTxId,
                date: item.allocatedAt
                  ? new Date(item.allocatedAt).toISOString().slice(0, 10)
                  : new Date().toISOString().slice(0, 10),
                amount: String(item.amount || '0'),
                status: 'paired',
                paymentType: PAYMENT_TYPES.includes((item.paymentType || item.payment_type) as PaymentType)
                  ? (item.paymentType || item.payment_type) as PaymentType
                  : 'bank',
                receiptNumber: item.receiptNumber || item.receipt_number || null,
                message: item.note || 'Automaticky vytvořená transakce k alokaci',
              });
            }
          }

          let allocatedAtDate: Date;
          const rawDate = item.allocatedAt || item.allocated_at;
          if (rawDate instanceof Date) {
            allocatedAtDate = rawDate;
          } else if (rawDate && !isNaN(new Date(rawDate).getTime())) {
            allocatedAtDate = new Date(rawDate);
          } else {
            allocatedAtDate = new Date();
          }

          const idStr = String(
            item.id || `ALLOC-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          );

          const rentalIdForAlloc: string | null =
            String(item.rentalId || schRecord[0]?.rentalId || '').trim() !== ''
              ? String(item.rentalId || schRecord[0]?.rentalId).trim()
              : null;

          normalizedItems.push({
            id: idStr,
            bankTransactionId: bankTxId,
            paymentScheduleId: schId,
            customerId: String(customerId || ''),
            rentalId: rentalIdForAlloc,
            amount: String(item.amount ?? '0'),
            allocatedAt: allocatedAtDate,
            paymentType: PAYMENT_TYPES.includes((item.paymentType || item.payment_type) as PaymentType)
              ? (item.paymentType || item.payment_type) as PaymentType
              : 'bank',
            receiptNumber: item.receiptNumber || item.receipt_number || null,
            note: item.note || null,
          });
        }

        const insertedAllocs = await tx.insert(paymentAllocations).values(normalizedItems).returning();
        return insertedAllocs;
      });

      return reply.status(201).send(result);
    } catch (error: unknown) {
      request.log.error(error);
      const message = getErrorMessage(error);
      if (message.startsWith('Platbu nelze přiřadit')) return reply.status(400).send({ error: message });
      return reply.status(500).send({ error: 'Failed to create allocations' });
    }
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
              const allocAmount = Number(targetAlloc.amount || 0);
              const currentPaid = Number(sch.paidAmount || 0);
              const scheduled = Number(sch.scheduledAmount || 0);
              const newPaid = Math.max(0, currentPaid - allocAmount);
              const newRemaining = Math.max(0, scheduled - newPaid);
              const today = new Date().toISOString().slice(0, 10);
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
                  paidAmount: String(newPaid),
                  remainingAmount: String(newRemaining),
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
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete allocation' });
    }
  });
}
