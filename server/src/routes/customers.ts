import { randomUUID } from 'node:crypto';
import { hasPermission } from '../services/access.service.js';
import { documentReadScope, presentDocument, presentRental, presentReceipt } from '../services/accessPresentation.service.js';
import { moneySchema, dateOnlySchema } from '../shared/contracts.js';
import { cents, decimal } from '../shared/money.js';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { customers, customerBankAccounts, customerCreditLedger, rentals, documents, paymentSchedules } from '../db/schema.js';
import { eq, and, sql, getTableColumns, desc, gte } from 'drizzle-orm';
import { getErrorMessage } from '../utils/errors.js';
import { assertVariableSymbolAvailable, VARIABLE_SYMBOL_PATTERN } from '../services/variableSymbol.service.js';
import { PaymentError } from '../services/payment.service.js';
import { reserveCashDocument } from '../services/cashDocument.service.js';
import { todayInPrague } from '../shared/dates.js';
import { canonicalBankAccount } from '../shared/accounts.js';
import { resolveCustomerStatus } from '../shared/customerStatus.js';

function isCustomerIcoConflict(error: unknown): boolean {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505'
    && 'constraint_name' in cause && cause.constraint_name === 'customers_ico_unique';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Společná validace vstupu zákazníka pro POST i PUT; vrací českou hlášku nebo null. */
function customerInputError(raw: { name?: unknown; firstName?: unknown; lastName?: unknown; email?: unknown; variableSymbol?: unknown; vs?: unknown }, mode: 'create' | 'update'): string | null {
  const composed = String(raw.name ?? '').trim() || `${String(raw.firstName ?? '').trim()} ${String(raw.lastName ?? '').trim()}`.trim();
  if ((mode === 'create' || raw.name !== undefined) && composed === '') return 'Vyplňte jméno zákazníka.';
  if (composed.length > 200) return 'Jméno zákazníka může mít nejvýše 200 znaků.';
  const email = raw.email === undefined || raw.email === null ? '' : String(raw.email).trim();
  if (email !== '' && (email.length > 254 || !EMAIL_PATTERN.test(email))) return 'Zadejte platnou e-mailovou adresu.';
  const vs = String(raw.variableSymbol || raw.vs || '').trim();
  if (vs !== '' && !VARIABLE_SYMBOL_PATTERN.test(vs)) return 'Variabilní symbol musí obsahovat 1 až 10 číslic.';
  return null;
}

interface BankAccountBody {
  id?: string;
  account?: string;
  accountNumber?: string;
  note?: string;
  payerName?: string;
}

// Účet se ukládá jako "číslo/kód banky" (stejný formát používá párovací motor a seed).
type ParsedAccount = { account: string; note: string } | { error: string };

function parseBankAccountInput(body: { account?: string; bankCode?: string; note?: string } | undefined): ParsedAccount {
  const rawAccount = String(body?.account || '').replace(/\s+/g, '');
  const [numberPart, codeFromAccount] = rawAccount.split('/');
  const bankCode = String(body?.bankCode ?? codeFromAccount ?? '').replace(/\s+/g, '');
  const owner = String(body?.note || '').trim();

  if (!numberPart) return { error: 'Číslo účtu je povinné.' };
  if (!/^(\d{1,6}-)?\d{2,10}$/.test(numberPart)) return { error: 'Číslo účtu má neplatný formát (např. 123456789 nebo 19-123456789).' };
  if (!bankCode) return { error: 'Kód banky je povinný.' };
  if (!/^\d{4}$/.test(bankCode) || bankCode === '0000') return { error: 'Kód banky musí mít 4 číslice (mimo 0000).' };
  if (!owner) return { error: 'Majitel účtu je povinný.' };

  return { account: `${numberPart}/${bankCode}`, note: owner };
}

interface CustomerWriteBody {
  id?: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  ico?: string;
  ic?: string;
  dic?: string;
  phone?: string;
  email?: string;
  address?: string;
  street?: string;
  city?: string;
  zip?: string;
  note?: string;
  contactPerson?: string;
  variableSymbol?: string;
  vs?: string;
  status?: string;
  createdDate?: string;
  importedAt?: string;
  bankAccount?: string;
  bankAccounts?: Array<string | BankAccountBody>;
  associatedAccounts?: Array<string | BankAccountBody>;
}

export default async function customersRoutes(fastify: FastifyInstance): Promise<void> {

  // ---------------------------------------------------------------------------
  // GET /api/customers
  //
  // Query params:
  //   includeArchived=true  – zahrne archivované zákazníky (default: false)
  // ---------------------------------------------------------------------------
  fastify.get<{ Querystring: { includeArchived?: string } }>(
    '/',
    async (request, reply) => {
      try {
        const includeArchived = request.query.includeArchived === 'true';

        const allCustomers = includeArchived
          ? await db.select({
              ...getTableColumns(customers),
              activeDevicesCount: sql<number>`(SELECT COUNT(*)::int FROM rentals WHERE rentals.customer_id = customers.id AND rentals.status = 'active')`,
            }).from(customers)
          : await db.select({
              ...getTableColumns(customers),
              activeDevicesCount: sql<number>`(SELECT COUNT(*)::int FROM rentals WHERE rentals.customer_id = customers.id AND rentals.status = 'active')`,
            }).from(customers).where(eq(customers.isArchived, false));

        const allBankAccounts = await db.select().from(customerBankAccounts);

        const formatted = allCustomers.map((c) => {
          const activeDevicesCount = Number(c.activeDevicesCount ?? 0);
          return {
            ...c,
            activeDevicesCount,
            status: resolveCustomerStatus(c, activeDevicesCount),
            bankAccounts: allBankAccounts.filter((b) => b.customerId === c.id),
          };
        });

        return formatted;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch customers' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // GET /api/customers/:id – detail zákazníka (včetně archivovaných)
  //
  // Zákazník musí být dohledatelný i po archivaci, proto zde nefiltrujeme.
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;

      // Case-insensitive lookup: CUST-010 and cust-010 resolve to the same record.
      const customerResults = await db
        .select()
        .from(customers)
        .where(sql`LOWER(${customers.id}) = LOWER(${id})`)
        .limit(1);

      if (customerResults.length === 0) {
        return reply.status(404).send({ error: 'Customer not found', notFound: true });
      }

      // Use the canonical (DB) ID for all subsequent queries.
      const canonicalId = customerResults[0].id;

      const bankAccounts = await db
        .select()
        .from(customerBankAccounts)
        .where(eq(customerBankAccounts.customerId, canonicalId));

      const customerRentals = await db
        .select()
        .from(rentals)
        .where(eq(rentals.customerId, canonicalId));

      const customerDocuments = await db
        .select()
        .from(documents)
        .where(and(eq(documents.customerId, canonicalId), documentReadScope(request.access)));

      const activeDevicesCount = customerRentals.filter((r) => r.status === 'active').length;

      return {
        ...customerResults[0],
        activeDevicesCount,
        status: resolveCustomerStatus(customerResults[0], activeDevicesCount),
        bankAccounts,
        rentals: hasPermission(request.access, 'rentals.read') ? customerRentals.map(row => presentRental(row, request.access)) : [],
        documents: customerDocuments.map(doc => presentDocument(doc, request.access)),
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch customer' });
    }
  });

  // Bankovní účty používané párovacím motorem. Smazání ruší pouze asociaci,
  // nikdy nemaže historické bankovní transakce.
  fastify.post<{ Params: { id: string }; Body: { account?: string; bankCode?: string; note?: string } }>(
    '/:id/accounts',
    async (request, reply) => {
      const [owner] = await db.select({ isArchived: customers.isArchived }).from(customers)
        .where(eq(customers.id, request.params.id)).limit(1);
      if (!owner) return reply.code(404).send({ error: 'Zákazník nebyl nalezen.' });
      if (owner.isArchived) return reply.code(409).send({ error: 'Účty archivovaného zákazníka nelze měnit.' });
      const parsed = parseBankAccountInput(request.body);
      if ('error' in parsed) return reply.status(400).send({ error: parsed.error });

      const customer = await db.select({ id: customers.id }).from(customers).where(eq(customers.id, request.params.id)).limit(1);
      if (!customer.length) return reply.status(404).send({ error: 'Customer not found' });

      const existingAccounts = await db.select({ id: customerBankAccounts.id, account: customerBankAccounts.account })
        .from(customerBankAccounts)
        .where(eq(customerBankAccounts.customerId, request.params.id));
      const nextCanonical = canonicalBankAccount(parsed.account) || parsed.account;
      if (existingAccounts.some(row => (canonicalBankAccount(row.account) || row.account) === nextCanonical)) {
        return reply.status(409).send({ error: 'Tento účet je již u zákazníka evidován.' });
      }

      const [created] = await db.insert(customerBankAccounts).values({
        customerId: request.params.id,
        account: parsed.account,
        note: parsed.note,
        verificationSource: 'manual',
      }).returning();
      return reply.status(201).send(created);
    },
  );

  fastify.patch<{ Params: { id: string; accId: string }; Body: { account?: string; bankCode?: string; note?: string } }>(
    '/:id/accounts/:accId',
    async (request, reply) => {
      const [owner] = await db.select({ isArchived: customers.isArchived }).from(customers)
        .where(eq(customers.id, request.params.id)).limit(1);
      if (!owner) return reply.code(404).send({ error: 'Zákazník nebyl nalezen.' });
      if (owner.isArchived) return reply.code(409).send({ error: 'Účty archivovaného zákazníka nelze měnit.' });
      const parsed = parseBankAccountInput(request.body);
      if ('error' in parsed) return reply.status(400).send({ error: parsed.error });

      if (request.params.accId === 'legacy-primary') {
        return db.transaction(async tx => {
          const [customer] = await tx.select().from(customers).where(eq(customers.id, request.params.id)).for('update');
          if (!customer?.bankAccount) return reply.code(404).send({ error: 'Bankovní účet nebyl nalezen.' });
          const [account] = await tx.insert(customerBankAccounts).values({ customerId: customer.id, account: parsed.account, note: parsed.note, verificationSource: 'manual' }).returning();
          await tx.update(customers).set({ bankAccount: null, updatedAt: new Date() }).where(eq(customers.id, customer.id));
          return account;
        });
      }
      const existing = await db.select().from(customerBankAccounts).where(and(
        eq(customerBankAccounts.id, request.params.accId),
        eq(customerBankAccounts.customerId, request.params.id),
      )).limit(1);
      if (!existing.length) return reply.status(404).send({ error: 'Bankovní účet nebyl nalezen.' });

      const sameAccounts = await db.select({ id: customerBankAccounts.id, account: customerBankAccounts.account }).from(customerBankAccounts)
        .where(eq(customerBankAccounts.customerId, request.params.id));
      const nextCanonical = canonicalBankAccount(parsed.account) || parsed.account;
      if (sameAccounts.some((row) => row.id !== request.params.accId && (canonicalBankAccount(row.account) || row.account) === nextCanonical)) {
        return reply.status(409).send({ error: 'Tento účet je již u zákazníka evidován.' });
      }

      const updated = await db.transaction(async tx => {
        const [row] = await tx.update(customerBankAccounts).set({ account: parsed.account, note: parsed.note })
          .where(and(eq(customerBankAccounts.id, request.params.accId), eq(customerBankAccounts.customerId, request.params.id))).returning();
        await tx.update(customers).set({ bankAccount: parsed.account, updatedAt: new Date() })
          .where(and(eq(customers.id, request.params.id), eq(customers.bankAccount, existing[0].account)));
        return row;
      });
      return updated;
    },
  );

  fastify.delete<{ Params: { id: string; accId: string } }>(
    '/:id/accounts/:accId',
    async (request, reply) => {
      const [owner] = await db.select({ isArchived: customers.isArchived }).from(customers)
        .where(eq(customers.id, request.params.id)).limit(1);
      if (!owner) return reply.code(404).send({ error: 'Zákazník nebyl nalezen.' });
      if (owner.isArchived) return reply.code(409).send({ error: 'Účty archivovaného zákazníka nelze měnit.' });
      if (request.params.accId === 'legacy-primary') {
        const cleared = await db.update(customers).set({ bankAccount: null, updatedAt: new Date() })
          .where(eq(customers.id, request.params.id)).returning();
        if (!cleared.length) return reply.code(404).send({ error: 'Zákazník nebyl nalezen.' });
        return { success: true };
      }
      const deleted = await db.transaction(async tx => {
        const rows = await tx.delete(customerBankAccounts).where(and(
          eq(customerBankAccounts.id, request.params.accId),
          eq(customerBankAccounts.customerId, request.params.id),
        )).returning();
        if (rows.length) await tx.update(customers).set({ bankAccount: null, updatedAt: new Date() })
          .where(and(eq(customers.id, request.params.id), sql`regexp_replace(${customers.bankAccount}, '[[:space:]]', '', 'g') = ${rows[0].account}`));
        return rows;
      });
      if (!deleted.length) return reply.status(404).send({ error: 'Bankovní účet nebyl nalezen.' });
      return { success: true };
    },
  );

  fastify.get<{ Params: { id: string } }>('/:id/credit-ledger', async (request) => {
    const rows = await db.select().from(customerCreditLedger)
      .where(eq(customerCreditLedger.customerId, request.params.id))
      .orderBy(desc(customerCreditLedger.createdAt), desc(customerCreditLedger.id));
    return rows.map(row => ({
      ...row,
      scheduleId: hasPermission(request.access, 'schedules.read') ? row.scheduleId : null,
      receiptSnapshot: presentReceipt(row.receiptSnapshot, request.access),
    }));
  });

  fastify.post<{ Params: { id: string }; Body: { amount?: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string } }>(
    '/:id/credit/refund',
    async (request, reply) => {
      const parsedAmount = moneySchema.safeParse(request.body?.amount);
      if (!parsedAmount.success || cents(parsedAmount.data) <= 0n) return reply.status(400).send({ error: 'Zadejte kladnou částku v celých korunách.' });
      const amount = parsedAmount.data;
      if (request.body?.paymentMethod !== undefined && !['cash', 'bank'].includes(request.body.paymentMethod)) return reply.code(400).send({ error: 'Neplatný způsob vrácení kreditu.' });
      
      if (request.body?.paymentMethod === 'bank') return reply.code(400).send({error:'Bankovní vratky nejsou podporovány. Použijte hotovostní vratku s VPD.'});

      try {
        const result = await db.transaction(async (tx) => {
          const [cust] = await tx.select({
            id: customers.id,
            isArchived: customers.isArchived,
          }).from(customers).where(eq(customers.id, request.params.id)).for('update');
          if (!cust) throw new PaymentError('Zákazník nebyl nalezen.', 404);
          if (cust.isArchived) throw new PaymentError('Archivovanému zákazníkovi nelze vrátit přeplatek.', 409);

          const updated = await tx.update(customers)
            .set({ creditBalance: sql`${customers.creditBalance} - ${amount}`, updatedAt: new Date() })
            .where(and(eq(customers.id, request.params.id), gte(customers.creditBalance, String(amount))))
            .returning({ creditBalance: customers.creditBalance });
          if (!updated.length) throw new Error('INSUFFICIENT_CREDIT');

          if (typeof request.body?.note !== 'string' || !request.body.note.trim() || request.body.note.length > 1000) {
            throw new PaymentError('Vyplňte důvod vratky (nejvýše 1000 znaků).',400);
          }
          const noteText = ['Vráceno hotově', request.body?.note].filter(Boolean).join('; ');
          const document = await reserveCashDocument(tx, 'VPD', todayInPrague(), request.body?.receiptNumber, request.params.id, { purpose: noteText });

          const [ledgerEntry] = await tx.insert(customerCreditLedger).values({
            customerId: request.params.id,
            amount: decimal(-cents(amount)),
            entryType: 'refund',
            ...document,
            note: noteText,
          }).returning();
          return { creditBalance: updated[0].creditBalance, ledgerEntry };
        });
        return result;
      } catch (error: unknown) {
        if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
        const message = getErrorMessage(error);
                if (message === 'INSUFFICIENT_CREDIT') return reply.status(409).send({ error: 'Nedostatečný zůstatek kreditu.' });
        request.log.error(error);
        return reply.status(500).send({ error: 'Vrácení přeplatku se nepodařilo.' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // POST /api/customers – vytvoření nového zákazníka
  // ---------------------------------------------------------------------------
  fastify.post<{ Body: CustomerWriteBody }>('/', async (request, reply) => {
    try {
      const raw = request.body || {};
      
      const phoneDigits = String(raw.phone || '').replace(/\D/g, '');
      if (raw.phone && phoneDigits.length < 9) {
        return reply.status(400).send({ error: 'Telefon musí obsahovat alespoň 9 číslic.' });
      }
      const inputError = customerInputError(raw, 'create');
      if (inputError) return reply.status(400).send({ error: inputError });

      // 1. Safe ID generation (CUST-XXX format)
      let id = raw.id ? String(raw.id).trim() : '';
      if (!id) {
        const allCustIds = await db.select({ id: customers.id }).from(customers);
        let maxNum = 0;
        for (const row of allCustIds) {
          const match = row.id.match(/^CUST-(\d+)$/i);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxNum) {
              maxNum = num;
            }
          }
        }
        const nextNum = maxNum > 0 ? maxNum + 1 : 1;
        id = `CUST-${String(nextNum).padStart(3, '0')}`;
      } else {
        const existing = await db
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.id, id))
          .limit(1);
        if (existing.length > 0) {
          id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
        }
      }

      // 2. Safe Name
      const firstNamePart = String(raw.firstName ?? '').trim();
      const lastNamePart = String(raw.lastName ?? '').trim();
      const structuredName = [firstNamePart, lastNamePart].filter(Boolean).join(' ');
      const suppliedName = raw.name === undefined ? '' : String(raw.name ?? '').trim();
      if (structuredName && raw.name !== undefined && suppliedName !== '' && suppliedName !== structuredName) {
        return reply.code(400).send({ error: 'Jméno osoby zadejte pomocí polí Jméno a Příjmení. Celé jméno musí odpovídat jejich spojení.' });
      }
      const name = structuredName || suppliedName;
      if (name.length > 200) return reply.code(400).send({ error: 'Jméno zákazníka může mít nejvýše 200 znaků.' });

      // 3. Safe unique IČO (varchar(20).notNull().unique())
      const safeIco =
        raw.ico && String(raw.ico).trim() !== ''
          ? String(raw.ico).trim().slice(0, 20)
          : raw.ic && String(raw.ic).trim() !== ''
          ? String(raw.ic).trim().slice(0, 20)
          : '';

      // 4. Safe Variable Symbol (varchar(20).notNull())
      const vsVal =
        raw.variableSymbol && String(raw.variableSymbol).trim() !== ''
          ? String(raw.variableSymbol).trim().slice(0, 20)
          : raw.vs && String(raw.vs).trim() !== ''
          ? String(raw.vs).trim().slice(0, 20)
          : String(Math.floor(1000000000 + Math.random() * 9000000000));
      await assertVariableSymbolAvailable(db, vsVal);

      // 5. Status (odvozeno od aktivních pronájmů; nový zákazník bez pronájmu je vždy neaktivní)
      const status = 'inactive' as const;

      // 6. Dates and optional fields
      const rawCreatedDate = raw.createdDate !== undefined && raw.createdDate !== null && String(raw.createdDate).trim() !== ''
        ? String(raw.createdDate).trim()
        : null;
      if (rawCreatedDate !== null && !dateOnlySchema.safeParse(rawCreatedDate).success) {
        return reply.status(400).send({ error: 'Zadejte platné datum založení ve formátu RRRR-MM-DD.' });
      }
      const createdDate = rawCreatedDate ?? todayInPrague();

      let importedAt: Date | null = null;
      if (raw.importedAt !== undefined && raw.importedAt !== null && String(raw.importedAt).trim() !== '') {
        importedAt = new Date(String(raw.importedAt).trim());
        if (Number.isNaN(importedAt.getTime())) {
          return reply.status(400).send({ error: 'Neplatné datum importu.' });
        }
      }

      const primaryBankAccount =
        raw.bankAccount !== undefined && raw.bankAccount !== null && String(raw.bankAccount).trim() !== ''
          ? String(raw.bankAccount).trim()
          : null;
      if (primaryBankAccount !== null) {
        const [, primaryCode] = primaryBankAccount.replace(/\s+/g, '').split('/');
        if (!canonicalBankAccount(primaryBankAccount) || primaryCode === '0000') {
          return reply.status(400).send({ error: 'Zadejte platný bankovní účet včetně kódu banky.' });
        }
      }

      const customerRecord = {
        id,
        firstName: raw.firstName ? String(raw.firstName).trim() : null,
        lastName: raw.lastName ? String(raw.lastName).trim() : null,
        name,
        ico: safeIco || `FO-${randomUUID().replaceAll('-', '').slice(0, 17)}`,
        dic:
          raw.dic && String(raw.dic).trim() !== ''
            ? String(raw.dic).trim().slice(0, 20)
            : null,
        phone:
          raw.phone && String(raw.phone).trim() !== '' ? String(raw.phone).trim() : null,
        email:
          raw.email && String(raw.email).trim() !== '' ? String(raw.email).trim() : null,
        address:
          raw.address && String(raw.address).trim() !== ''
            ? String(raw.address).trim()
            : raw.street
            ? String(raw.street).trim()
            : null,
        note:
          raw.note && String(raw.note).trim() !== '' ? String(raw.note).trim() : null,
        createdDate,
        importedAt,
        variableSymbol: vsVal,
        status,
        contactPerson:
          raw.contactPerson && String(raw.contactPerson).trim() !== ''
            ? String(raw.contactPerson).trim()
            : null,
        street:
          raw.street && String(raw.street).trim() !== ''
            ? String(raw.street).trim()
            : null,
        city:
          raw.city && String(raw.city).trim() !== '' ? String(raw.city).trim() : null,
        zip:
          raw.zip && String(raw.zip).trim() !== ''
            ? String(raw.zip).trim().slice(0, 10)
            : null,
        bankAccount: primaryBankAccount,
        isArchived: false,
        archivedAt: null,
      };

      const rawAccounts = raw.bankAccounts || raw.associatedAccounts;
      const { createdCustomer, insertedBankAccounts } = await db.transaction(async (tx) => {
        const [createdCustomer] = await tx.insert(customers).values(customerRecord).returning();

        if (rawAccounts?.length) {
          const seenCanonical = new Set<string>();
          for (const item of rawAccounts) {
            const account = typeof item === 'string'
              ? item.trim()
              : (item.account || item.accountNumber || '').trim();
            if (account) {
              const [numberPart, bankCode] = account.replace(/\s+/g, '').split('/');
              if (!numberPart || !/^(\d{1,6}-)?\d{2,10}$/.test(numberPart) || !bankCode || !/^\d{4}$/.test(bankCode) || bankCode === '0000') {
                throw new Error('INVALID_BANK_ACCOUNT');
              }
              const canonical = canonicalBankAccount(account) || account.replace(/\s+/g, '');
              if (seenCanonical.has(canonical)) continue;
              seenCanonical.add(canonical);
              await tx.insert(customerBankAccounts).values({
                customerId: id,
                account,
                note: typeof item === 'string' ? null : item.note || item.payerName || null,
              });
            }
          }
        }

        const insertedBankAccounts = await tx
          .select()
          .from(customerBankAccounts)
          .where(eq(customerBankAccounts.customerId, id));
        return { createdCustomer, insertedBankAccounts };
      });

      return reply.status(201).send({
        ...createdCustomer,
        activeDevicesCount: 0,
        status: 'inactive' as const,
        bankAccounts: insertedBankAccounts,
        rentals: [],
        documents: [],
      });
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.status(error.statusCode).send({ error: error.message });
      if (error instanceof Error && error.message === 'INVALID_BANK_ACCOUNT') {
        return reply.status(400).send({ error: 'Jeden nebo více bankovních účtů má neplatný formát.' });
      }
      if (isCustomerIcoConflict(error)) return reply.code(409).send({ error: 'Zákazník s tímto IČO již existuje.' });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create customer' });
    }
  });

  // ---------------------------------------------------------------------------
  // PUT /api/customers/:id – obecná aktualizace metadat zákazníka
  //
  // Nelze měnit: id, isArchived, archivedAt (mají vlastní endpoint PATCH /archive)
  // ---------------------------------------------------------------------------
  fastify.put<{ Params: { id: string }; Body: CustomerWriteBody }>(
    '/:id',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const raw = request.body || {};

        const phoneDigits = String(raw.phone || '').replace(/\D/g, '');
        if (raw.phone && phoneDigits.length < 9) {
          return reply.status(400).send({ error: 'Telefon musí obsahovat alespoň 9 číslic.' });
        }
        const inputError = customerInputError(raw, 'update');
        if (inputError) return reply.status(400).send({ error: inputError });
        if (request.access?.roleId !== 'admin' &&
          (raw.bankAccount !== undefined || raw.bankAccounts !== undefined || raw.associatedAccounts !== undefined ||
            raw.variableSymbol !== undefined || raw.vs !== undefined)) {
          return reply.code(403).send({error:'Údaje pro párování může měnit jen Správce.'});
        }
        const [existingCustomer] = await db
          .select({
            id: customers.id,
            isArchived: customers.isArchived,
            variableSymbol: customers.variableSymbol,
          })
          .from(customers)
          .where(eq(customers.id, id))
          .limit(1);

        if (!existingCustomer) {
          return reply.status(404).send({ error: 'Customer not found' });
        }
        if (existingCustomer.isArchived) {
          return reply.status(409).send({ error: 'Archivovaného zákazníka nelze upravovat. Nejprve jej obnovte.' });
        }

        const changedVs = String(raw.variableSymbol || raw.vs || '').trim();
        const previousVariableSymbol = existingCustomer.variableSymbol.trim();
        if (changedVs !== '' && previousVariableSymbol !== changedVs) {
          try { await assertVariableSymbolAvailable(db, changedVs, id); }
          catch (error) { if (error instanceof PaymentError) return reply.status(error.statusCode).send({ error: error.message }); throw error; }
        }

        const updates: Partial<typeof customers.$inferInsert> = {};
        if (raw.name !== undefined || raw.firstName !== undefined || raw.lastName !== undefined) {
          const [current] = await db.select().from(customers).where(eq(customers.id, id)).for('update');
          if (!current) return reply.code(404).send({ error: 'Zákazník nebyl nalezen.' });
          const firstName = raw.firstName === undefined ? current.firstName : String(raw.firstName ?? '').trim() || null;
          const lastName = raw.lastName === undefined ? current.lastName : String(raw.lastName ?? '').trim() || null;
          const structured = [firstName, lastName].filter(Boolean).join(' ');
          const supplied = raw.name === undefined ? undefined : String(raw.name).trim();
          if (structured && supplied !== undefined && supplied !== structured) {
            return reply.code(400).send({ error: 'Jméno osoby upravte pomocí polí Jméno a Příjmení. Celé jméno musí odpovídat jejich spojení.' });
          }
          const name = structured || supplied || current.name;
          if (!name || name.length > 200) return reply.code(400).send({ error: 'Jméno zákazníka musí mít 1 až 200 znaků.' });
          updates.name = name;
          updates.firstName = firstName;
          updates.lastName = lastName;
        }
        if (raw.dic !== undefined) {
          updates.dic =
            raw.dic && String(raw.dic).trim() !== ''
              ? String(raw.dic).trim().slice(0, 20)
              : null;
        }
        if (raw.phone !== undefined) {
          updates.phone =
            raw.phone && String(raw.phone).trim() !== ''
              ? String(raw.phone).trim()
              : null;
        }
        if (raw.email !== undefined) {
          updates.email =
            raw.email && String(raw.email).trim() !== ''
              ? String(raw.email).trim()
              : null;
        }
        if (raw.address !== undefined) {
          updates.address =
            raw.address && String(raw.address).trim() !== ''
              ? String(raw.address).trim()
              : null;
          if (raw.street === undefined && raw.city === undefined && raw.zip === undefined) {
            updates.street = null;
            updates.city = null;
            updates.zip = null;
          }
        }
        if (raw.street !== undefined) {
          updates.street =
            raw.street && String(raw.street).trim() !== ''
              ? String(raw.street).trim()
              : null;
        }
        if (raw.city !== undefined) {
          updates.city =
            raw.city && String(raw.city).trim() !== ''
              ? String(raw.city).trim()
              : null;
        }
        if (raw.zip !== undefined) {
          updates.zip =
            raw.zip && String(raw.zip).trim() !== ''
              ? String(raw.zip).trim().slice(0, 10)
              : null;
        }
        if (raw.note !== undefined) {
          updates.note =
            raw.note && String(raw.note).trim() !== ''
              ? String(raw.note).trim()
              : null;
        }
        if (raw.contactPerson !== undefined) {
          updates.contactPerson =
            raw.contactPerson && String(raw.contactPerson).trim() !== ''
              ? String(raw.contactPerson).trim()
              : null;
        }
        if (raw.variableSymbol !== undefined || raw.vs !== undefined) {
          const v = raw.variableSymbol || raw.vs;
          if (v && String(v).trim() !== '') {
            updates.variableSymbol = String(v).trim().slice(0, 20);
          }
        }
        if (raw.bankAccount !== undefined) {
          const nextPrimary = raw.bankAccount && String(raw.bankAccount).trim() !== ''
            ? String(raw.bankAccount).trim()
            : null;
          if (nextPrimary !== null) {
            const [, primaryCode] = nextPrimary.replace(/\s+/g, '').split('/');
            if (!canonicalBankAccount(nextPrimary) || primaryCode === '0000') {
              return reply.status(400).send({ error: 'Zadejte platný bankovní účet včetně kódu banky.' });
            }
          }
          updates.bankAccount = nextPrimary;
        }
        if (raw.ico !== undefined || raw.ic !== undefined) {
          const iVal = raw.ico || raw.ic;
          if (iVal && String(iVal).trim() !== '') {
            updates.ico = String(iVal).trim().slice(0, 20);
          }
        }
        if (raw.createdDate !== undefined) {
          const trimmedCreatedDate = raw.createdDate && String(raw.createdDate).trim() !== ''
            ? String(raw.createdDate).trim()
            : null;
          if (trimmedCreatedDate !== null && !dateOnlySchema.safeParse(trimmedCreatedDate).success) {
            return reply.status(400).send({ error: 'Zadejte platné datum založení ve formátu RRRR-MM-DD.' });
          }
          updates.createdDate = trimmedCreatedDate;
        }
        if (raw.importedAt !== undefined) {
          if (raw.importedAt && String(raw.importedAt).trim() !== '') {
            const parsedImportedAt = new Date(String(raw.importedAt).trim());
            if (Number.isNaN(parsedImportedAt.getTime())) {
              return reply.status(400).send({ error: 'Neplatné datum importu.' });
            }
            updates.importedAt = parsedImportedAt;
          } else {
            updates.importedAt = null;
          }
        }

        updates.updatedAt = new Date();

        const rawAccounts = raw.bankAccounts || raw.associatedAccounts;
        if (rawAccounts) {
          const first = rawAccounts[0];
          updates.bankAccount = first ? (typeof first === 'string' ? first : first.account || first.accountNumber || '').trim() || null : null;
        }
        const updatedCustomer = await db.transaction(async (tx) => {
          const [locked] = await tx
            .select({ id: customers.id, isArchived: customers.isArchived })
            .from(customers)
            .where(eq(customers.id, id))
            .for('update')
            .limit(1);

          if (!locked) return null;
          if (locked.isArchived) {
            throw new PaymentError('Archivovaného zákazníka nelze upravovat. Nejprve jej obnovte.', 409);
          }

          const result = await tx
            .update(customers)
            .set(updates)
            .where(eq(customers.id, id))
            .returning();

          if (result.length === 0) return null;

          if (updates.variableSymbol && updates.variableSymbol !== previousVariableSymbol) {
            await tx.update(rentals).set({
              variableSymbol: updates.variableSymbol,
              updatedAt: new Date(),
            }).where(and(eq(rentals.customerId, id), eq(rentals.status, 'active')));
          }

          if (rawAccounts) {
            const previousAccounts = await tx
              .select({ account: customerBankAccounts.account, verificationSource: customerBankAccounts.verificationSource })
              .from(customerBankAccounts)
              .where(eq(customerBankAccounts.customerId, id));
            const automaticAccounts = new Set(previousAccounts
              .filter((row) => row.verificationSource === 'automatic')
              .map((row) => canonicalBankAccount(row.account) || row.account.replace(/\s+/g, '')));
            await tx.delete(customerBankAccounts).where(eq(customerBankAccounts.customerId, id));
            const seenCanonical = new Set<string>();
            for (const item of rawAccounts) {
              const account = typeof item === 'string'
                ? item.trim()
                : (item.account || item.accountNumber || '').trim();
              if (account) {
                const [numberPart, bankCode] = account.replace(/\s+/g, '').split('/');
                if (!numberPart || !/^(\d{1,6}-)?\d{2,10}$/.test(numberPart) || !bankCode || !/^\d{4}$/.test(bankCode) || bankCode === '0000') {
                  throw new Error('INVALID_BANK_ACCOUNT');
                }
                const accountKey = canonicalBankAccount(account) || account.replace(/\s+/g, '');
                if (seenCanonical.has(accountKey)) continue;
                seenCanonical.add(accountKey);
                await tx.insert(customerBankAccounts).values({
                  customerId: id,
                  account,
                  note: typeof item === 'string' ? null : item.note || item.payerName || null,
                  verificationSource: automaticAccounts.has(accountKey) ? 'automatic' : 'manual',
                });
              }
            }
          }

          const [bankAccounts, customerRentals, customerDocuments] = await Promise.all([
            tx.select().from(customerBankAccounts).where(eq(customerBankAccounts.customerId, id)),
            tx.select().from(rentals).where(eq(rentals.customerId, id)),
            tx.select().from(documents).where(and(eq(documents.customerId, id), documentReadScope(request.access))),
          ]);

          const activeDevicesCount = customerRentals.filter((r) => r.status === 'active').length;

          return {
            ...result[0],
            activeDevicesCount,
            status: resolveCustomerStatus(result[0], activeDevicesCount),
            bankAccounts,
            rentals: hasPermission(request.access, 'rentals.read') ? customerRentals.map(row => presentRental(row, request.access)) : [],
            documents: customerDocuments.map(doc => presentDocument(doc, request.access)),
          };
        });

        if (!updatedCustomer) {
          return reply.status(404).send({ error: 'Customer not found' });
        }
        return updatedCustomer;
      } catch (error: unknown) {
        if (error instanceof PaymentError) {
          return reply.status(error.statusCode).send({ error: error.message });
        }
        if (error instanceof Error && error.message === 'INVALID_BANK_ACCOUNT') {
          return reply.status(400).send({ error: 'Jeden nebo více bankovních účtů má neplatný formát.' });
        }
        if (isCustomerIcoConflict(error)) return reply.code(409).send({ error: 'Zákazník s tímto IČO již existuje.' });
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to update customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/customers/:id/archive – soft-delete zákazníka
  //
  // Nastaví isArchived = true, archivedAt = NOW().
  // Fyzický DELETE je ZAKÁZÁN.
  // Zákazníka nelze archivovat, pokud má aktivní pronájmy.
  // Dokumenty ZŮSTANOU a budou nadále dohledatelné.
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string } }>(
    '/:id/archive',
    async (request, reply) => {
      try {
        const { id } = request.params;

        const result = await db.transaction(async (tx) => {
          const custRows = await tx
            .select()
            .from(customers)
            .where(eq(customers.id, id))
            .limit(1);

          if (custRows.length === 0) {
            return null;
          }

          if (custRows[0].isArchived) {
            throw new PaymentError('Zákazník je již archivován.', 409);
          }

          // Blokace archivace při existenci aktivních pronájmů
          const activeRentals = await tx
            .select({ id: rentals.id })
            .from(rentals)
            .where(and(eq(rentals.customerId, id), eq(rentals.status, 'active')))
            .limit(1);

          if (activeRentals.length > 0) {
            throw new Error(
              'Zákazník má aktivní pronájmy. Nejprve je ukončete v detailu zařízení.',
            );
          }

          // Kredit ani neuhrazené předpisy nesmí po archivaci zmizet z dohledu.
          const credit = cents(custRows[0].creditBalance);
          if (credit > 0n) {
            throw new PaymentError(`Zákazník má kredit ${decimal(credit)} Kč. Nejprve jej vraťte nebo vyrovnejte.`, 409);
          }
          const [openDebt] = await tx
            .select({ total: sql<string>`coalesce(sum(${paymentSchedules.remainingAmount}), 0)` })
            .from(paymentSchedules)
            .where(and(
              eq(paymentSchedules.customerId, id),
              sql`${paymentSchedules.status} <> 'cancelled'`,
              sql`${paymentSchedules.remainingAmount} > 0`,
            ));
          if (cents(openDebt?.total ?? '0') > 0n) {
            throw new PaymentError(`Zákazník má neuhrazené předpisy ve výši ${decimal(cents(openDebt.total))} Kč. Nejprve je uhraďte nebo stornujte.`, 409);
          }

          const updated = await tx
            .update(customers)
            .set({
              isArchived: true,
              archivedAt: new Date(),
              status: 'inactive',
              updatedAt: new Date(),
            })
            .where(eq(customers.id, id))
            .returning();

          return updated[0];
        });

        if (!result) {
          return reply.status(404).send({ error: 'Customer not found' });
        }

        return {
          ...result,
          activeDevicesCount: 0,
          status: 'archived' as const,
        };
      } catch (error: unknown) {
        if (error instanceof PaymentError) return reply.status(error.statusCode).send({ error: error.message });
        request.log.error(error);
        const message = getErrorMessage(error);
        const isConflict = message.includes('already archived') || message.includes('aktivní pronájmy');
        return reply.status(isConflict ? 400 : 500).send({
          error: isConflict ? message : 'Failed to archive customer',
        });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/customers/:id/restore – obnovení archivovaného zákazníka
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string } }>(
    '/:id/restore',
    async (request, reply) => {
      try {
        const { id } = request.params;

        const custRows = await db
          .select()
          .from(customers)
          .where(eq(customers.id, id))
          .limit(1);

        if (custRows.length === 0) {
          return reply.status(404).send({ error: 'Customer not found' });
        }
        if (!custRows[0].isArchived) {
          return reply.status(409).send({ error: 'Zákazník není archivován.' });
        }

        const restoredResult = await db.transaction(async (tx) => {
          const activeRentals = await tx
            .select({ id: rentals.id })
            .from(rentals)
            .where(and(eq(rentals.customerId, id), eq(rentals.status, 'active')));
          const activeDevicesCount = activeRentals.length;
          const nextStatus = activeDevicesCount > 0 ? 'active' : 'inactive';
          const updated = await tx
            .update(customers)
            .set({
              isArchived: false,
              archivedAt: null,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(customers.id, id))
            .returning();
          return updated[0] ? {
            ...updated[0],
            activeDevicesCount,
            status: resolveCustomerStatus(updated[0], activeDevicesCount),
          } : null;
        });

        if (!restoredResult) {
          return reply.status(404).send({ error: 'Customer not found' });
        }
        return restoredResult;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to restore customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // DELETE /api/customers/:id
  //
  // ZAKÁZANO – vrátí 405 Method Not Allowed.
  // Pro vyřazení použij PATCH /:id/archive.
  // ---------------------------------------------------------------------------
  fastify.delete<{ Params: { id: string } }>('/:id', async (_request, reply) => {
    return reply.status(405).send({
      error: 'Physical deletion of customers is not allowed.',
      hint: 'Use PATCH /api/customers/:id/archive to soft-delete a customer.',
    });
  });
}
