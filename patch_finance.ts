import fs from 'fs';
const file = 'server/src/routes/finance.ts';
let data = fs.readFileSync(file, 'utf8');

const routeCode = `
  fastify.post<{ Params: { id: string }, Body: any }>('/payments/:id/pair', async (request, reply) => {
    try {
      const { id } = request.params;
      const { customerId, allocations, note, rememberAccount } = request.body;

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
              id: \`ALLOC-\${Date.now()}-\${Math.random().toString(36).substring(2, 7)}\`,
              bankTransactionId: bankTx.id,
              paymentScheduleId: sch.id,
              customerId: sch.customerId,
              amount: String(amt),
              allocatedAt: bankTx.date,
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
            .set({ creditBalance: sql\`\${customers.creditBalance} + \${delta}\` })
            .where(eq(customers.id, customerId));
            
          await tx.insert(customerCreditLedger).values({
            customerId,
            paymentId: bankTx.id,
            amount: String(delta),
            note: \`Přeplatek z platby \${bankTx.id}\`,
          });
        }
        
        // 4. Update bank transaction status
        const newTxStatus = delta < Number(bankTx.amount) ? 'paired' : 'partially_allocated';
        await tx.update(bankTransactions).set({ status: newTxStatus }).where(eq(bankTransactions.id, bankTx.id));
        
        // 5. Update bank account remembering
        if (rememberAccount && rememberAccount.payerName && bankTx.counterAccount) {
          // just ignore for simplicity or implement if needed
          // await tx.update(customers).set({ bankAccount: bankTx.counterAccount }).where(eq(customers.id, customerId));
        }

        return { success: true };
      });

      return reply.status(200).send(result);
    } catch (err: any) {
      request.log.error(err);
      return reply.status(500).send({ error: err.message });
    }
  });
`;

data = data.replace('export default async function financeRoutes(fastify: FastifyInstance) {', 'export default async function financeRoutes(fastify: FastifyInstance) {' + routeCode);

fs.writeFileSync(file, data);
