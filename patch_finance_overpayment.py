import re

with open('server/src/routes/finance.ts', 'r') as f:
    content = f.read()

old_ledger = """            await tx.insert(customerCreditLedger).values({
              customerId,
              paymentId: bankTx.id,
              amount: String(delta),
              entryType: 'overpayment',
              note: `Přeplatek z platby ${bankTx.id}`,
            });"""

new_ledger = """            await tx.insert(customerCreditLedger).values({
              customerId,
              paymentId: bankTx.id,
              amount: String(delta),
              entryType: 'overpayment',
              note: note || `Přeplatek z platby ${bankTx.id}`,
            });"""

content = content.replace(old_ledger, new_ledger)

with open('server/src/routes/finance.ts', 'w') as f:
    f.write(content)
