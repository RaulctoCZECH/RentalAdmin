import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { bankTransactions, customerCreditLedger, paymentAllocations, paymentSchedules, rentals, customers, customerBankAccounts } from '../db/schema.js';
import { eq, sql, and, ne } from 'drizzle-orm';

export default async function financeRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string }, Body: any }>('/payments/:id/pair', async (request, reply) => {
    try {
      const { id } = request.params;
      const { customerId, allocations, note, rememberAccount } = request.body as any;

      const result = await db.transaction(async (tx) => {
        // 1. Get bank transaction
        const txRecords = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id));
        if (txRecords.length === 0) throw new Error('Transaction not found');
        const bankTx = txRecords[0];
        
        let totalAllocated = 0;
        const newAllocations = [];
        
        // 2. Process prescribed allocations
        for (const alloc of allocations) {
          const amt = Number(alloc.amount);
          if (amt <= 0) continue;
          
          totalAllocated += amt;
          
          const schRecords = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, alloc.scheduleId));
          if (schRecords.length > 0) {
            const sch = schRecords[0];
            const newPaid = Number(sch.paidAmount || 0) + amt;
            const newRemaining = Math.max(0, Number(sch.scheduledAmount || 0) - newPaid);
            
            let newStatus = 'partially_paid';
            if (newRemaining === 0) newStatus = 'paid';
            else if (newPaid === 0) newStatus = 'unpaid';
            
            await tx.update(paymentSchedules)
              .set({ paidAmount: String(newPaid), remainingAmount: String(newRemaining), status: newStatus as any })
              .where(eq(paymentSchedules.id, sch.id));
              
            newAllocations.push({
              id: `ALLOC-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              bankTransactionId: bankTx.id,
              paymentScheduleId: sch.id,
              customerId: sch.customerId,
              amount: String(amt),
              allocatedAt: new Date(bankTx.date),
              note: note || 'Manual pair',
              paymentType: 'bank',
            });
          }
        }

        if (newAllocations.length > 0) {
          await tx.insert(paymentAllocations).values(newAllocations as any);
        }

        const delta = Number(bankTx.amount) - totalAllocated;
        
        // 3. Handle overpayment via Customer Credit Ledger
        if (delta > 0 && customerId) {
          await tx.update(customers)
            .set({ creditBalance: sql`${customers.creditBalance} + ${delta}` })
            .where(eq(customers.id, customerId));
            
          await tx.insert(customerCreditLedger).values({
            customerId,
            paymentId: bankTx.id,
            amount: String(delta),
            note: `Přeplatek z platby ${bankTx.id}`,
          });
        }
        
        // 4. Update bank transaction status
        const newTxStatus = 'paired';
        await tx.update(bankTransactions).set({ status: newTxStatus }).where(eq(bankTransactions.id, bankTx.id));

        return { success: true };
      });

      return reply.status(200).send(result);
    } catch (err: any) {
      request.log.error(err);
      return reply.status(500).send({ error: err.message });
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
        
        let matchSuggestion = null;
        const totalAllocated = txAllocs.reduce((sum, a) => sum + Number(a.amount || 0), 0);
        
        if (totalAllocated === 0 && tx.status !== 'paired') {
          // Matching Engine Logic
          let bestMatch = null;
          
          // 1. EXACT_VS: Variable Symbol
          if (!bestMatch && tx.vs) {
            const vsStr = tx.vs.toString().trim();
            const cust = allCustomers.find(c => (c as any).vs && (c as any).vs.toString().trim() === vsStr);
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
             const sch = openSchedules.find(s => (s as any).variableSymbol && (s as any).variableSymbol.toString().trim() === vsStr);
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
              const words = nameLower.split(/[s,]+/);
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
            (bestMatch as any).suggestedPrescriptionIds = customerSchedules.map(s => s.id);
            matchSuggestion = bestMatch;
          }
        }
        
        return {
          ...tx,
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
  fastify.post<{ Body: any }>('/transactions', async (request, reply) => {
    try {
      const newTransaction: any = { ...(request.body as any) };
      if (!newTransaction.id) {
        newTransaction.id = `TXN-${Date.now()}`;
      }
      // Strip frontend-only fields not in DB schema
      delete newTransaction.allocations;
      delete newTransaction.suggestedCandidate;
      delete newTransaction.suggestedCandidates;

      const result = await db.insert(bankTransactions).values(newTransaction).returning();
      return reply.status(201).send({ ...result[0], allocations: [] });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create transaction' });
    }
  });

  // PUT /api/finance/transactions/:id
  fastify.put<{ Params: { id: string }; Body: any }>('/transactions/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const updates: any = { ...(request.body as any) };
      // Strip fields that should not be updated
      delete updates.id;
      delete updates.createdAt;
      delete updates.allocations;
      delete updates.suggestedCandidate;
      delete updates.suggestedCandidates;

      const result = await db
        .update(bankTransactions)
        .set({ ...updates, updatedAt: new Date() })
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
                newStatus = isOverdue ? 'overdue' : 'unpaid';
              }

              await tx
                .update(paymentSchedules)
                .set({
                  paidAmount: String(newPaid),
                  remainingAmount: String(newRemaining),
                  status: newStatus as any,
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
    } catch (error: any) {
      request.log.error(error);
      return reply.status(500).send({
        error: 'Failed to delete transaction',
        message: error?.message || String(error),
      });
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
            eq(paymentSchedules.status, 'overdue'),
            sql`${paymentSchedules.period} <= ${period}`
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
          createdAt: paymentSchedules.createdAt,
          updatedAt: paymentSchedules.updatedAt,
          deviceId: rentals.equipmentId,
        })
        .from(paymentSchedules)
        .leftJoin(rentals, eq(paymentSchedules.rentalId, rentals.id));
      return allSchedules;
    } catch (error: any) {
      console.error('ERROR IN GET /finance/schedules:', error);
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch schedules', details: error?.message || String(error) });
    }
  });

  // POST /api/finance/schedules  (accepts single object or array)
  fastify.post<{ Body: any }>('/schedules', async (request, reply) => {
    try {
      const body = request.body;
      const items: any[] = Array.isArray(body) ? body : [body];

      if (items.length === 0) {
        return reply.status(400).send({ error: 'No schedules provided' });
      }

      const result = await db.insert(paymentSchedules).values(items).returning();
      return reply.status(201).send(result);
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create schedules' });
    }
  });

  // PUT /api/finance/schedules/:id
  fastify.put<{ Params: { id: string }; Body: any }>('/schedules/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const updates: any = { ...(request.body as any) };
      // Strip immutable / relational fields
      delete updates.id;
      delete updates.createdAt;
      delete updates.deviceId;
      delete updates.customerId;
      delete updates.vs;
      delete updates.period;

      const result = await db
        .update(paymentSchedules)
        .set({ ...updates, updatedAt: new Date() })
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
  fastify.post<{ Body: any }>('/allocations', async (request, reply) => {
    try {
      const body = request.body;
      const rawItems: any[] = Array.isArray(body) ? body : [body];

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
                paymentType: (item.paymentType || item.payment_type === 'cash' ? 'cash' : 'bank') as any,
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
            paymentType: (item.paymentType || item.payment_type || 'bank') as any,
            receiptNumber: item.receiptNumber || item.receipt_number || null,
            note: item.note || null,
          });
        }

        const insertedAllocs = await tx.insert(paymentAllocations).values(normalizedItems).returning();
        return insertedAllocs;
      });

      return reply.status(201).send(result);
    } catch (err: any) {
      console.error('ALLOCATIONS ERROR:', err);
      request.log.error(err);
      return reply.status(500).send({
        error: 'Failed to create allocations',
        message: err?.message || String(err),
      });
    }
  });

  // DELETE /api/finance/allocations/:id
  fastify.delete<{ Params: { id: string } }>('/allocations/:id', async (request, reply) => {
    try {
      console.log('DELETE ALLOCATION PARAMS:', request.params, (request as any).body);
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

        const updatedSchedules: any[] = [];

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
                  status: newStatus as any,
                  updatedAt: new Date(),
                })
                .where(eq(paymentSchedules.id, sch.id))
                .returning();

              updatedSchedules.push(updated[0]);
            }
          }

          // 3. Kontrola navázané transakce (pokud již nemá žádné další alokace, smaže se)
          if (targetAlloc.bankTransactionId) {
            const remainingAllocs = await tx
              .select()
              .from(paymentAllocations)
              .where(eq(paymentAllocations.bankTransactionId, targetAlloc.bankTransactionId));

            if (remainingAllocs.length === 0) {
              await tx
                .delete(bankTransactions)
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
    } catch (error: any) {
      request.log.error(error);
      return reply.status(500).send({
        error: 'Failed to delete allocation',
        message: error?.message || String(error),
      });
    }
  });
}
