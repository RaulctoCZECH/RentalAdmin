import { createHash } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  bankTransactions,
  customerCreditLedger,
  customers,
  paymentAllocations,
  paymentSchedules,
  rentals,
} from '../db/schema.js';
import {
  GpcParseError,
  normalizeVariableSymbol,
  parseGpc,
} from '../utils/gpcParser.js';

const MAX_IMPORT_ITEMS = 1_000;
const MAX_LEDGER_BALANCE_CENTS = 9_999_999_999;

const commitPaymentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const candidate = new Date(Date.UTC(year, month - 1, day));
    return candidate.getUTCFullYear() === year
      && candidate.getUTCMonth() === month - 1
      && candidate.getUTCDate() === day;
  }, 'Datum platby není platné.'),
  amount: z.number().positive().max(99_999_999.99).refine(
    (amount) => Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-7,
    'Částka smí mít nejvýše dvě desetinná místa.',
  ),
  counterAccount: z.string().max(200).default(''),
  counterAccountName: z.string().max(500).nullable().default(null),
  // Prázdný/nulový VS je legitimní důvod pro ruční dohledání platby.
  vs: z.string().regex(/^\d{0,20}$/),
  message: z.string().max(4_000).nullable().default(null),
  rawLine: z.string().max(8_192).optional(),
  customerId: z.string().min(1).max(200).nullable(),
  customerName: z.string().nullable().optional(),
  status: z.enum(['MATCHED', 'UNMATCHED']),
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

interface ActiveRentalMatch {
  customerId: string;
  customerName?: string;
  vs: string;
}

class BankImportConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankImportConflictError';
  }
}

function toCents(amount: number | string): number {
  return Math.round(Number(amount) * 100);
}

function formatCents(amount: number): string {
  return (amount / 100).toFixed(2);
}

function fingerprint(payment: Pick<CommitPayment, 'date' | 'amount' | 'vs'>): string {
  return createHash('sha256')
    .update(`${payment.date}|${normalizeVariableSymbol(payment.vs)}|${toCents(payment.amount)}`)
    .digest('hex');
}

function buildMatchMap(matches: ActiveRentalMatch[]): Map<string, ActiveRentalMatch[]> {
  const result = new Map<string, ActiveRentalMatch[]>();
  for (const match of matches) {
    const normalizedVs = normalizeVariableSymbol(match.vs);
    if (!normalizedVs) continue;
    const existing = result.get(normalizedVs) ?? [];
    if (!existing.some((item) => item.customerId === match.customerId)) existing.push(match);
    result.set(normalizedVs, existing);
  }
  return result;
}

function uniqueValues(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

export default async function bankRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Body: unknown }>('/parse', async (request, reply) => {
    const content = typeof request.body === 'string'
      ? request.body
      : typeof (request.body as { content?: unknown } | null)?.content === 'string'
        ? (request.body as { content: string }).content
        : null;

    if (content === null) {
      return reply.status(400).send({ error: 'Očekáván je GPC soubor jako text/plain.' });
    }

    try {
      const parsed = parseGpc(content);
      const importedSymbols = uniqueValues(parsed.map((payment) => payment.vs));

      const matches = importedSymbols.length === 0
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

      const matchMap = buildMatchMap(matches.flatMap((match) => (
        match.vs === null ? [] : [{ ...match, vs: match.vs }]
      )));

      return parsed.map((payment) => {
        const candidates = matchMap.get(payment.vs) ?? [];
        // Stejný VS u různých zákazníků není bezpečná automatická shoda.
        const matched = candidates.length === 1 ? candidates[0] : null;
        return {
          ...payment,
          status: matched ? 'MATCHED' as const : 'UNMATCHED' as const,
          customerId: matched?.customerId ?? null,
          customerName: matched?.customerName ?? null,
        };
      });
    } catch (error) {
      if (error instanceof GpcParseError) {
        return reply.status(400).send({ error: error.message });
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

    const payments = validation.data.payments.map((payment) => ({
      ...payment,
      vs: normalizeVariableSymbol(payment.vs),
    }));

    try {
      const result = await db.transaction(async (tx) => {
        const importedSymbols = uniqueValues(payments.map((payment) => payment.vs));

        // Zámek smluv brání tomu, aby během zaúčtování zanikla ověřená shoda VS.
        const activeRentals = importedSymbols.length === 0
          ? []
          : await tx
              .select({ customerId: rentals.customerId, vs: rentals.variableSymbol })
              .from(rentals)
              .where(and(
                eq(rentals.status, 'active'),
                inArray(sql<string>`ltrim(coalesce(${rentals.variableSymbol}, ''), '0')`, importedSymbols),
              ))
              .for('share');

        const matchMap = buildMatchMap(activeRentals.flatMap((match) => (
          match.vs === null ? [] : [{ customerId: match.customerId, vs: match.vs }]
        )));

        const resolvedPayments = payments.map((payment) => {
          const candidates = matchMap.get(payment.vs) ?? [];
          const resolvedCustomerId = candidates.length === 1 ? candidates[0].customerId : null;
          if (payment.status === 'MATCHED' && resolvedCustomerId !== payment.customerId) {
            throw new BankImportConflictError(
              `VS ${payment.vs} již nemá jednoznačnou aktivní smlouvu pro zvoleného zákazníka. Obnovte náhled.`,
            );
          }
          return { ...payment, resolvedCustomerId };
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
              eq(bankTransactions.amount, amountString),
              sql`ltrim(coalesce(${bankTransactions.vs}, ''), '0') = ${payment.vs}`,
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

          const transactionId = `GPC-${paymentFingerprint}`;
          const isMatched = payment.resolvedCustomerId !== null;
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
              rawCsvRow: payment.rawLine ?? null,
              pairingReason: isMatched
                ? `Jednoznačná shoda aktivní smlouvy podle VS ${payment.vs}; FIFO párování`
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

          await tx.insert(customerCreditLedger).values({
            customerId,
            paymentId: transactionId,
            amount: amountString,
            entryType: 'bank_payment',
            note: `Příchozí GPC platba, VS ${payment.vs}`,
          });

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
            if (remainingCents <= 0) break;
            const scheduleRemainingCents = toCents(schedule.remainingAmount);
            const appliedCents = Math.min(remainingCents, scheduleRemainingCents);
            if (appliedCents <= 0) continue;

            const newPaidCents = toCents(schedule.paidAmount) + appliedCents;
            const newRemainingCents = Math.max(0, scheduleRemainingCents - appliedCents);
            await tx
              .update(paymentSchedules)
              .set({
                paidAmount: formatCents(newPaidCents),
                remainingAmount: formatCents(newRemainingCents),
                status: newRemainingCents === 0 ? 'paid' : 'partially_paid',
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
              note: `Automatické FIFO párování podle VS ${payment.vs}`,
            });

            await tx.insert(customerCreditLedger).values({
              customerId,
              paymentId: transactionId,
              scheduleId: schedule.id,
              amount: formatCents(-appliedCents),
              entryType: 'credit_applied',
              note: `Automatický FIFO zápočet na předpis ${schedule.period}`,
            });

            remainingCents -= appliedCents;
          }

          const newBalanceCents = (balanceByCustomer.get(customerId) ?? 0) + remainingCents;
          if (newBalanceCents > MAX_LEDGER_BALANCE_CENTS) {
            throw new BankImportConflictError(
              `Kredit zákazníka ${customerId} by překročil povolený limit.`,
            );
          }
          balanceByCustomer.set(customerId, newBalanceCents);
          results.push({
            transactionId,
            status: 'MATCHED',
            allocatedAmount: (amountCents - remainingCents) / 100,
            creditedAmount: remainingCents / 100,
          });
        }

        for (const [customerId, balanceCents] of balanceByCustomer) {
          await tx
            .update(customers)
            .set({ creditBalance: formatCents(balanceCents), updatedAt: new Date() })
            .where(eq(customers.id, customerId));
        }

        return {
          committed: results.filter((item) => item.status !== 'DUPLICATE').length,
          matched: results.filter((item) => item.status === 'MATCHED').length,
          unmatched: results.filter((item) => item.status === 'UNMATCHED').length,
          duplicates: results.filter((item) => item.status === 'DUPLICATE').length,
          results,
        };
      });

      return result;
    } catch (error) {
      if (error instanceof BankImportConflictError) {
        return reply.status(409).send({ error: error.message });
      }
      request.log.error(error);
      return reply.status(500).send({ error: 'Platby se nepodařilo atomicky zaúčtovat.' });
    }
  });
}
