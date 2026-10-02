import re

with open('server/src/routes/customers.ts', 'r') as f:
    content = f.read()

old_refund = """  fastify.post<{ Params: { id: string }; Body: { amount?: number; accountId?: string } }>(
    '/:id/credit/refund',
    async (request, reply) => {
      const amount = Number(request.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) return reply.status(400).send({ error: 'Částka musí být vyšší než nula.' });
      if (!request.body?.accountId) return reply.status(400).send({ error: 'Vyberte cílový účet.' });

      try {
        const result = await db.transaction(async (tx) => {
          const account = await tx.select().from(customerBankAccounts).where(and(
            eq(customerBankAccounts.id, request.body.accountId!),
            eq(customerBankAccounts.customerId, request.params.id),
          )).limit(1);
          if (!account.length) throw new Error('ACCOUNT_NOT_FOUND');

          const updated = await tx.update(customers)
            .set({ creditBalance: sql`${customers.creditBalance} - ${amount}`, updatedAt: new Date() })
            .where(and(eq(customers.id, request.params.id), gte(customers.creditBalance, String(amount))))
            .returning({ creditBalance: customers.creditBalance });
          if (!updated.length) throw new Error('INSUFFICIENT_CREDIT');

          const [ledgerEntry] = await tx.insert(customerCreditLedger).values({
            customerId: request.params.id,
            amount: String(-amount),
            entryType: 'refund',
            note: `Vráceno na účet ${account[0].account}`,
          }).returning();
          return { creditBalance: updated[0].creditBalance, ledgerEntry };
        });
        return result;"""

new_refund = """  fastify.post<{ Params: { id: string }; Body: { amount?: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string } }>(
    '/:id/credit/refund',
    async (request, reply) => {
      const amount = Number(request.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) return reply.status(400).send({ error: 'Částka musí být vyšší než nula.' });
      
      const isBank = request.body?.paymentMethod === 'bank';
      if (isBank && !request.body?.accountId) return reply.status(400).send({ error: 'Vyberte cílový účet.' });

      try {
        const result = await db.transaction(async (tx) => {
          let accountStr = '';
          if (isBank) {
            const account = await tx.select().from(customerBankAccounts).where(and(
              eq(customerBankAccounts.id, request.body.accountId!),
              eq(customerBankAccounts.customerId, request.params.id),
            )).limit(1);
            if (!account.length) throw new Error('ACCOUNT_NOT_FOUND');
            accountStr = `Vráceno na účet ${account[0].account}`;
          }

          const updated = await tx.update(customers)
            .set({ creditBalance: sql`${customers.creditBalance} - ${amount}`, updatedAt: new Date() })
            .where(and(eq(customers.id, request.params.id), gte(customers.creditBalance, String(amount))))
            .returning({ creditBalance: customers.creditBalance });
          if (!updated.length) throw new Error('INSUFFICIENT_CREDIT');

          const noteText = request.body?.note || (isBank ? accountStr : `Vráceno hotově (${request.body?.receiptNumber || 'VPD'})`);

          const [ledgerEntry] = await tx.insert(customerCreditLedger).values({
            customerId: request.params.id,
            amount: String(-amount),
            entryType: 'refund',
            note: noteText,
          }).returning();
          return { creditBalance: updated[0].creditBalance, ledgerEntry };
        });
        return result;"""

content = content.replace(old_refund, new_refund)

with open('server/src/routes/customers.ts', 'w') as f:
    f.write(content)
