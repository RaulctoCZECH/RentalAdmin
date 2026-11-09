import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { appSettings, customers } from '../db/schema.js';
import { PaymentError } from './payment.service.js';

type Tx = Pick<typeof db, 'execute' | 'select'>;

export async function reserveCashDocument(tx: Tx, kind: 'PPD' | 'VPD', date: string, requested?: string, customerId?: string) {
  let number = requested?.trim();
  if (!number) {
    const year = Number(date.slice(0, 4));
    // Old manually assigned numbers must not permanently block the automatic sequence.
    do {
      const [counter] = await tx.execute(sql`INSERT INTO cash_document_counters(year, kind, next_number)
        VALUES (${year}, ${kind}, 2) ON CONFLICT (year, kind) DO UPDATE
        SET next_number = cash_document_counters.next_number + 1 RETURNING next_number - 1 AS number`);
      number = `${kind}-${year}-${String(counter.number).padStart(6, '0')}`;
      const occupied = await tx.execute(sql`SELECT 1 FROM bank_transactions WHERE receipt_number = ${number}
        UNION ALL SELECT 1 FROM customer_credit_ledger WHERE receipt_number = ${number}
        UNION ALL SELECT 1 FROM cash_document_numbers WHERE number = ${number} LIMIT 1`);
      if (!occupied.length) break;
    } while (true);
  }
  if (number.length > 50) throw new PaymentError('Číslo dokladu je příliš dlouhé.', 400);
  const existing = await tx.execute(sql`SELECT 1 FROM bank_transactions WHERE receipt_number = ${number}
    UNION ALL SELECT 1 FROM customer_credit_ledger WHERE receipt_number = ${number} LIMIT 1`);
  if (existing.length) throw new PaymentError('Číslo pokladního dokladu již existuje.');
  const inserted = await tx.execute(sql`INSERT INTO cash_document_numbers(number, kind) VALUES (${number}, ${kind})
    ON CONFLICT DO NOTHING RETURNING number`);
  if (!inserted.length) throw new PaymentError('Číslo pokladního dokladu již existuje.');
  const [company] = await tx.select().from(appSettings).where(eq(appSettings.id, 1));
  if (!company?.companyName?.trim() || !company?.address?.trim()) throw new PaymentError('Před vystavením dokladu doplňte název a adresu společnosti v Nastavení.');
  const [payer] = customerId ? await tx.select().from(customers).where(eq(customers.id, customerId)) : [];
  const actorRows = await tx.execute(sql`SELECT u.full_name FROM users u WHERE u.id::text = current_setting('app.actor', true)`);
  const cashierName = actorRows[0]?.full_name ? String(actorRows[0].full_name) : 'Správce';
  return { receiptNumber: number, cashierName, receiptSnapshot: { cashierName, payerName: payer?.name, payerIc: payer?.ico,
    payerAddress: payer ? [payer.street, payer.city, payer.zip].filter(Boolean).join(', ') || payer.address : undefined,
    providerDetails: company ? {
    companyName: company.companyName, ico: company.ico, dic: company.dic, address: company.address,
    contactEmail: company.contactEmail, contactPhone: company.contactPhone, bankAccount: company.bankAccount, bankCode: company.bankCode,
  } : {} } };
}
