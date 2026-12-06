import { hasPermission, type Access } from '../services/access.service.js';
import { logAccess } from '../services/access.service.js';
import { isPeriodBeyondHorizon } from '../utils/billingHorizon.js';
import { todayInPrague } from '../shared/dates.js';
import { canonicalBankAccount, resolveBankMatch } from '../shared/accounts.js';
import { sourceMoneySchema } from '../shared/contracts.js';
import { cents as toCents, decimal as formatCents, minCents, maxCents, wholeCrownCents } from '../shared/money.js';
import { createHash } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  bankTransactions,
  customerCreditLedger,
  customerBankAccounts,
  customers,
  paymentAllocations,
  paymentSchedules,
  rentals,
} from '../db/schema.js';
import {
  GpcParseError,
  normalizeVariableSymbol,
  parseGpcStatement,
} from '../utils/gpcParser.js';

const MAX_IMPORT_ITEMS = 1_000;
const INVALID_GPC = 'Soubor nemá platný formát bankovního výpisu GPC.';
const MAX_LEDGER_BALANCE_CENTS = 999_999_999_999n;

const commitPaymentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const candidate = new Date(Date.UTC(year, month - 1, day));
    return candidate.getUTCFullYear() === year
      && candidate.getUTCMonth() === month - 1
      && candidate.getUTCDate() === day;
  }, 'Datum platby není platné.'),
  amount: z.number().positive()
    .refine(amount => sourceMoneySchema.safeParse(amount).success, 'Částka smí mít nejvýše dvě desetinná místa.')
    .transform(amount => wholeCrownCents(toCents(amount)))
    .refine(amount => amount >= 100n && amount <= MAX_LEDGER_BALANCE_CENTS, 'Částka po zaokrouhlení je mimo povolený rozsah.')
    .transform(amount => Number(amount / 100n)),
  counterAccount: z.string().max(200).default(''),
  counterAccountName: z.string().max(500).nullable().default(null),
  // Prázdný/nulový VS je legitimní důvod pro ruční dohledání platby.
  vs: z.string().regex(/^\d{0,20}$/),
  message: z.string().max(4_000).nullable().default(null),
  rawLine: z.string().max(8_192).optional(),
  customerId: z.string().min(1).max(200).nullable(),
  customerName: z.string().nullable().optional(),
  status: z.enum(['MATCHED', 'UNMATCHED']),
  matchWarning: z.string().max(500).nullable().optional(),
  isDuplicate: z.boolean().optional(),
  sourceAmountHellers: z.number().int().optional(),
  roundingDeltaHellers: z.number().int().optional(),
}).strict().superRefine((payment, context) => {
  if (payment.status === 'MATCHED' && payment.customerId === null) {
    context.addIssue({
      code: 'custom',
      path: ['customerId'],
      message: 'Spárovaná platba musí obsahovat customerId.',
    });
  }
});

const commitBodySchema = z.object({
  payments: z.array(commitPaymentSchema).min(1).max(MAX_IMPORT_ITEMS),
}).strict();

type CommitPayment = z.infer<typeof commitPaymentSchema>;

class BankImportConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankImportConflictError';
  }
}

/** Otisk řádku výpisu: protiúčet odlišuje dvě různé platby téhož dne se stejnou částkou a VS. */
function fingerprint(payment: Pick<CommitPayment, 'date' | 'amount' | 'vs' | 'counterAccount' | 'rawLine'>): string {
  return createHash('sha256')
    .update(JSON.stringify([payment.date, normalizeVariableSymbol(payment.vs), String(toCents(payment.amount)), payment.counterAccount, payment.rawLine ?? '']))
    .digest('hex');
}

function equivalentGpcRows(raw: string): string[] {
  const legacyEnd = raw.search(/\n(?:078|079)/);
  return legacyEnd === -1 ? [raw] : [raw, raw.slice(0, legacyEnd)];
}

function uniqueValues(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function canMatchImport(access: Access | undefined) {
  return hasPermission(access, 'customers.read') && hasPermission(access, 'schedules.read');
}

export default async function bankRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Body: unknown; Querystring: {summary?:string} }>('/parse', async (request, reply) => {
    const content = typeof request.body === 'string'
      ? request.body
      : typeof (request.body as { content?: unknown } | null)?.content === 'string'
        ? (request.body as { content: string }).content
        : null;

    if (content === null) {
      return reply.status(400).send({ error: INVALID_GPC });
    }

    try {
      const { payments: parsed, ...statement } = parseGpcStatement(content);
      if (parsed.length > MAX_IMPORT_ITEMS) {
        return reply.code(400).send({ error: `Výpis může obsahovat nejvýše ${MAX_IMPORT_ITEMS} příchozích plateb.` });
      }
      const canMatch = canMatchImport(request.access);
      const importedSymbols = uniqueValues(parsed.map((payment) => payment.vs));

      const matches = !canMatch || importedSymbols.length === 0
        ? []
        : await db
            .select({
              customerId: customers.id,
              customerName: customers.name,
              vs: rentals.variableSymbol,
            })
            .from(rentals)
            .innerJoin(customers, eq(customers.id, rentals.customerId))
            .where(and(
              eq(rentals.status, 'active'),
              eq(customers.isArchived, false),
              inArray(sql<string>`ltrim(coalesce(${rentals.variableSymbol}, ''), '0')`, importedSymbols),
            ));

      const activeCustomers = canMatch ? await db.select({ id: customers.id, name: customers.name, vs: customers.variableSymbol, account: customers.bankAccount }).from(customers).where(eq(customers.isArchived, false)) : [];
      const accounts = canMatch ? await db.select().from(customerBankAccounts) : [];
      const symbols=[...matches,...activeCustomers.map(c=>({customerId:c.id,vs:c.vs}))];
      const identities=[...accounts,...activeCustomers.map(c=>({customerId:c.id,account:c.account}))].filter(row=>activeCustomers.some(c=>c.id===row.customerId));
      const sourceRows = uniqueValues(parsed.flatMap(payment => equivalentGpcRows(payment.rawLine)));
      const importedRows = sourceRows.length ? await db.select({ raw: bankTransactions.rawCsvRow }).from(bankTransactions)
        .where(and(sql`coalesce(${bankTransactions.paymentType}, 'bank') <> 'cash'`, inArray(bankTransactions.rawCsvRow, sourceRows))) : [];
      const seen = new Set(importedRows.map(row => row.raw));
      const names = new Map(activeCustomers.map(customer => [customer.id, customer.name]));
      const preview = parsed.map(payment => {
        const match = resolveBankMatch(payment, symbols, identities);
        const isDuplicate = equivalentGpcRows(payment.rawLine).some(row => seen.has(row));
        seen.add(payment.rawLine);
        return {
          ...payment, isDuplicate, status: match.customerId ? 'MATCHED' as const : 'UNMATCHED' as const,
          customerId: match.customerId, customerName: match.customerId ? names.get(match.customerId) ?? null : null,
          matchWarning: match.warning,
        };
      });
      return request.query.summary === 'true' ? { ...statement, payments: preview } : preview;
    } catch (error) {
      if (error instanceof GpcParseError) {
        return reply.status(400).send({ error: INVALID_GPC });
      }
      request.log.error(error);
      return reply.status(500).send({ error: 'GPC soubor se nepodařilo zpracovat.' });
    }
  });

  fastify.post<{ Body: unknown }>('/commit', async (request, reply) => {
    // Primárně přijímáme přímo pole; obálku { payments } tolerujeme kvůli API klientům.
    const candidateBody = Array.isArray(request.body) ? { payments: request.body } : request.body;
    const validation = commitBodySchema.safeParse(candidateBody);
    if (!validation.success) {
      return reply.status(400).send({ error: validation.error.issues[0]?.message || 'Neplatná data plateb.' });
    }

    try {
      const today = todayInPrague();
      if (validation.data.payments.some(payment => payment.date > today)) {
        return reply.status(400).send({ error: 'Datum platby nesmí být v budoucnu.' });
      }
      const payments = validation.data.payments.map(payment => {
        const vs = normalizeVariableSymbol(payment.vs);
        const counterAccount = canonicalBankAccount(payment.counterAccount) ?? payment.counterAccount;
        if (!payment.rawLine?.startsWith('075')) return { ...payment, vs, counterAccount };
        const { payments: source } = parseGpcStatement(payment.rawLine);
        const row = source[0];
        if (source.length !== 1 || row.rawLine !== payment.rawLine || row.amount !== payment.amount
          || row.date !== payment.date || row.vs !== vs || row.counterAccount !== counterAccount) {
          throw new GpcParseError(INVALID_GPC);
        }
        return { ...payment, vs, counterAccount };
      });

      const result = await db.transaction(async (tx) => {
        const importedSymbols = uniqueValues(payments.map((payment) => payment.vs));

        // Zámek smluv brání tomu, aby během zaúčtování zanikla ověřená shoda VS.
        const activeRentals = importedSymbols.length === 0
          ? []
          : await tx
              .select({ customerId: rentals.customerId, vs: rentals.variableSymbol })
              .from(rentals)
              .innerJoin(customers, eq(customers.id, rentals.customerId))
              .where(and(
                eq(rentals.status, 'active'),
                eq(customers.isArchived, false),
                inArray(sql<string>`ltrim(coalesce(${rentals.variableSymbol}, ''), '0')`, importedSymbols),
              ))
              .for('share');

        const activeCustomers=await tx.select({id:customers.id,vs:customers.variableSymbol,account:customers.bankAccount}).from(customers).where(eq(customers.isArchived,false));
        const accounts=await tx.select().from(customerBankAccounts);
        const symbols=[...activeRentals,...activeCustomers.map(c=>({customerId:c.id,vs:c.vs}))];
        const identities=[...accounts,...activeCustomers.map(c=>({customerId:c.id,account:c.account}))].filter(row=>activeCustomers.some(c=>c.id===row.customerId));
        const resolvedPayments = payments.map(payment => {
          const match = resolveBankMatch(payment, symbols, identities);
          return {
            ...payment,
            matchConflict: payment.status === 'MATCHED' && match.customerId !== payment.customerId
              ? match.warning || 'Shoda se změnila. Obnovte náhled bankovního výpisu.' : null,
            resolvedCustomerId: payment.status === 'MATCHED' && match.customerId === payment.customerId ? match.customerId : null,
          };
        });

        // Jednotné pořadí zámků zabraňuje deadlocku dvou souběžných importů.
        const customerIds = uniqueValues(resolvedPayments.flatMap((payment) => (
          payment.resolvedCustomerId ? [payment.resolvedCustomerId] : []
        ))).sort();
        const lockedCustomers = customerIds.length === 0
          ? []
          : await tx
              .select({
                id: customers.id,
                creditBalance: customers.creditBalance,
                isArchived: customers.isArchived,
              })
              .from(customers)
              .where(inArray(customers.id, customerIds))
              .orderBy(asc(customers.id))
              .for('update');

        if (lockedCustomers.length !== customerIds.length || lockedCustomers.some((customer) => customer.isArchived)) {
          throw new BankImportConflictError('Některý zákazník již není aktivní. Obnovte náhled importu.');
        }

        const balanceByCustomer = new Map(
          lockedCustomers.map((customer) => [customer.id, toCents(customer.creditBalance)]),
        );
        const results: Array<{
          transactionId: string;
          status: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE';
          allocatedAmount: number;
          creditedAmount: number;
        }> = [];

        for (const payment of resolvedPayments) {
          const paymentFingerprint = fingerprint(payment);
          const amountCents = toCents(payment.amount);
          const amountString = formatCents(amountCents);

          // Zachytí i historické záznamy pořízené před přidáním fingerprintu.
          const [legacyDuplicate] = await tx
            .select({ id: bankTransactions.id })
            .from(bankTransactions)
            .where(and(
              eq(bankTransactions.date, payment.date),
              payment.rawLine ? undefined : eq(bankTransactions.amount, amountString),
              sql`ltrim(coalesce(${bankTransactions.vs}, ''), '0') = ${payment.vs}`,
              // Hotovostní doklady (PPD) nejsou řádky výpisu a nesmějí blokovat import bankovní platby.
              sql`coalesce(${bankTransactions.paymentType}, 'bank') <> 'cash'`,
              payment.rawLine ? sql`true` : sql`coalesce(${bankTransactions.counterAccount}, '') = ${payment.counterAccount ?? ''}`,
              payment.rawLine
                ? inArray(bankTransactions.rawCsvRow, equivalentGpcRows(payment.rawLine))
                : sql`coalesce(${bankTransactions.rawCsvRow}, '') = ''`,
            ))
            .limit(1);

          if (legacyDuplicate) {
            results.push({
              transactionId: legacyDuplicate.id,
              status: 'DUPLICATE',
              allocatedAmount: 0,
              creditedAmount: 0,
            });
            continue;
          }

          if (payment.matchConflict) throw new BankImportConflictError(payment.matchConflict);
          const transactionId = `GPC-${paymentFingerprint}`;
          const isMatched = payment.resolvedCustomerId !== null;
          const matchRef = payment.vs ? `VS ${payment.vs}` : 'protiúčtu';
          const [insertedTransaction] = await tx
            .insert(bankTransactions)
            .values({
              id: transactionId,
              importFingerprint: paymentFingerprint,
              date: payment.date,
              amount: amountString,
              counterAccount: payment.counterAccount || null,
              counterAccountName: payment.counterAccountName,
              vs: payment.vs || null,
              message: payment.message,
              status: isMatched ? 'paired' : 'unassigned',
              paymentType: 'bank',
              customerId: payment.resolvedCustomerId,
              rawCsvRow: payment.rawLine ?? null,
              pairingReason: isMatched
                ? `Jednoznačná shoda aktivní smlouvy podle ${matchRef}; FIFO párování`
                : null,
              pairingPriority: isMatched ? 1 : null,
            })
            .onConflictDoNothing({ target: bankTransactions.importFingerprint })
            .returning({ id: bankTransactions.id });

          // Souběžný request mohl vložit stejný fingerprint po našem legacy checku.
          if (!insertedTransaction) {
            results.push({
              transactionId,
              status: 'DUPLICATE',
              allocatedAmount: 0,
              creditedAmount: 0,
            });
            continue;
          }

          if (!isMatched) {
            results.push({
              transactionId,
              status: 'UNMATCHED',
              allocatedAmount: 0,
              creditedAmount: 0,
            });
            continue;
          }

          const customerId = payment.resolvedCustomerId;
          if (customerId === null) {
            throw new BankImportConflictError('Spárované platbě chybí zákazník. Obnovte náhled importu.');
          }

          let remainingCents = amountCents;
          let allocationIndex = 0;
          const schedules = await tx
            .select()
            .from(paymentSchedules)
            .where(and(
              eq(paymentSchedules.customerId, customerId),
              inArray(paymentSchedules.status, ['unpaid', 'overdue', 'partially_paid']),
              gt(paymentSchedules.remainingAmount, '0'),
            ))
            .orderBy(
              asc(paymentSchedules.dueDate),
              asc(paymentSchedules.createdAt),
              asc(paymentSchedules.id),
            )
            .for('update');

          for (const schedule of schedules) {
            if (isPeriodBeyondHorizon(schedule.period)) continue;
            if (remainingCents <= 0) break;
            const scheduleRemainingCents = toCents(schedule.remainingAmount);
            const appliedCents = minCents(remainingCents, scheduleRemainingCents);
            if (appliedCents <= 0) continue;

            const newPaidCents = toCents(schedule.paidAmount) + appliedCents;
            const newRemainingCents = maxCents(0n, scheduleRemainingCents - appliedCents);
            await tx
              .update(paymentSchedules)
              .set({
                paidAmount: formatCents(newPaidCents),
                remainingAmount: formatCents(newRemainingCents),
                status: newRemainingCents === 0n ? 'paid' : 'partially_paid',
                lastPaymentDate: !schedule.lastPaymentDate || schedule.lastPaymentDate < payment.date
                  ? payment.date
                  : schedule.lastPaymentDate,
                updatedAt: new Date(),
              })
              .where(eq(paymentSchedules.id, schedule.id));

            allocationIndex += 1;
            await tx.insert(paymentAllocations).values({
              id: `ALLOC-GPC-${paymentFingerprint.slice(0, 20)}-${allocationIndex}`,
              bankTransactionId: transactionId,
              paymentScheduleId: schedule.id,
              customerId,
              rentalId: schedule.rentalId,
              amount: formatCents(appliedCents),
              allocatedAt: new Date(`${payment.date}T00:00:00.000Z`),
              paymentType: 'bank',
              note: `Automatické FIFO párování podle ${matchRef}`,
            });

            remainingCents -= appliedCents;
          }

          // A bank receipt pays either a schedule (allocation) or the wallet.
          // Applying the same receipt as wallet credit as well would duplicate it
          // when a later settlement returns those allocations to the wallet.
          if (remainingCents > 0n) await tx.insert(customerCreditLedger).values({
            customerId,
            paymentId: transactionId,
            amount: formatCents(remainingCents),
            entryType: 'bank_payment',
            note: `Přeplatek z GPC platby (${matchRef})`,
          });

          const newBalanceCents = (balanceByCustomer.get(customerId) ?? 0n) + remainingCents;
          if (newBalanceCents > MAX_LEDGER_BALANCE_CENTS) {
            throw new BankImportConflictError(
              'Kredit zákazníka by překročil povolený limit.',
            );
          }
          balanceByCustomer.set(customerId, newBalanceCents);
          results.push({
            transactionId,
            status: 'MATCHED',
            allocatedAmount: Number(formatCents(amountCents - remainingCents)),
            creditedAmount: Number(formatCents(remainingCents)),
          });
        }

        for (const [customerId, balanceCents] of balanceByCustomer) {
          await tx
            .update(customers)
            .set({ creditBalance: formatCents(balanceCents), updatedAt: new Date() })
            .where(eq(customers.id, customerId));
        }

        const summary = {
          committed: results.filter((item) => item.status !== 'DUPLICATE').length,
          matched: results.filter((item) => item.status === 'MATCHED').length,
          unmatched: results.filter((item) => item.status === 'UNMATCHED').length,
          duplicates: results.filter((item) => item.status === 'DUPLICATE').length,
          results,
        };
        await logAccess(tx, request.user.userId, 'GPC_COMMIT', null, {
          ...summary,
          results: summary.results.map(item => ({ id: item.transactionId, status: item.status })),
        });
        return summary;
      });

      return result;
    } catch (error) {
      if (error instanceof GpcParseError) return reply.status(400).send({ error: INVALID_GPC });
      if (error instanceof BankImportConflictError) {
        return reply.status(409).send({ error: error.message });
      }
      request.log.error(error);
      return reply.status(500).send({ error: 'Platby se nepodařilo atomicky zaúčtovat.' });
    }
  });
}
