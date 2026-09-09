import { FastifyInstance } from 'fastify';
import { db } from '../db';
import { bankTransactions, paymentSchedules, paymentAllocations, customers, customerCreditLedger } from '../db/schema';
import { eq, sql } from 'drizzle-orm';

export default async function pairRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string }, Body: any }>('/api/payments/:id/pair', async (request, reply) => {
    try {
      const { id } = request.params;
      const { customerId, allocations, note, rememberAccount } = request.body;

      const result = await db.transaction(async (tx) => {
        // Load transaction
        const txs = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id));
        if (txs.length === 0) throw new Error('Transaction not found');
        const bankTx = txs[0];

        // Sum requested allocations
        let totalAllocated = 0;
        const insertAllocs = [];

        for (const alloc of allocations) {
          const amt = Number(alloc.amount);
          totalAllocated += amt;
          
          // Verify and update schedule
          const schs = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, alloc.scheduleId));
          if (schs.length > 0) {
            const sch = schs[0];
            const newPaid = Number(sch.paidAmount) + amt;
            const newRemaining = Math.max(0, Number(sch.scheduledAmount) - newPaid);
            
            let newStatus = 'partially_paid';
            if (newRemaining === 0) newStatus = 'paid'; // Simple logic
            else if (newPaid === 0) newStatus = 'unpaid';
            
            await tx.update(paymentSchedules)
              .set({ paidAmount: String(newPaid), remainingAmount: String(newRemaining), status: newStatus as any })
              .where(eq(paymentSchedules.id, sch.id));
              
            insertAllocs.push({
              id: `ALLOC-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              bankTransactionId: bankTx.id,
              paymentScheduleId: sch.id,
              customerId: sch.customerId,
              amount: String(amt),
              allocatedAt: new Date(bankTx.date),
              note: note || `Manual pair`,
            });
          }
        }
        
        if (insertAllocs.length > 0) {
          await tx.insert(paymentAllocations).values(insertAllocs);
        }

        const delta = Number(bankTx.amount) - totalAllocated;
        
        // Handle overpayment (delta > 0)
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
        
        // Update transaction status
        const newTxStatus = delta <= 0 ? 'paired' : 'paired'; // Paired because the rest went to credit!
        await tx.update(bankTransactions).set({ status: newTxStatus }).where(eq(bankTransactions.id, bankTx.id));

        return { success: true };
      });

      return reply.send(result);
    } catch (err: any) {
      request.log.error(err);
      return reply.status(500).send({ error: err.message });
    }
  });
}
