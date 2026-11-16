import { documentValidationError } from './documentPolicy.js';
import { z } from 'zod';
import { cents, money } from './money.js';
export const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Zadejte datum ve formátu RRRR-MM-DD.').refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= '1900-01-01';
}, 'Zadejte platné kalendářní datum.');
export const sourceMoneySchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  try {
    if (cents(value) < 0n) throw new Error();
    return money(value);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Zadejte nezápornou částku s nejvýše dvěma desetinnými místy.' });
    return z.NEVER;
  }
});
/** All operator-entered amounts are whole crowns. Only bank source data may contain fractions. */
export const moneySchema = sourceMoneySchema.refine(value => cents(value) % 100n === 0n, 'Zadejte částku v celých korunách.');
export const scheduleAdjustmentSchema = z.object({
  kind: z.enum(['discount', 'writeoff']),
  amount: moneySchema.refine(value => cents(value) > 0n, 'Zadejte částku vyšší než nula.'),
  expectedRemainingAmount: moneySchema,
  reason: z.string().trim().min(1, 'Uveďte důvod slevy nebo odpisu.').max(1000, 'Důvod může mít nejvýše 1000 znaků.'),
}).strict();
export type ScheduleAdjustmentInput = z.infer<typeof scheduleAdjustmentSchema>;
export const rentalAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  fileUrl: z.string().min(1).max(20_000_000).refine(value => /^(data:|https?:\/\/|\/)/i.test(value), 'Neplatný odkaz na dokument.'),
  documentType: z.enum(['contract', 'handover_protocol', 'return_protocol', 'purchase_agreement', 'identity_document', 'invoice', 'other']).default('handover_protocol'),
}).superRefine((value, ctx) => { const error = documentValidationError(value); if (error) ctx.addIssue({ code: 'custom', message: error }); });
export type RentalAttachment = z.input<typeof rentalAttachmentSchema>;
const rentalFields = z.object({
  customerId: z.string().trim().min(1, 'Vyberte zákazníka.'),
  attachments: z.array(rentalAttachmentSchema).max(20).optional(),
  equipmentId: z.uuid().optional(),
  quantity: z.number().int().min(1).max(10000).default(1),
  monthlyPrice: moneySchema,
  billingDayInMonth: z.number().int().min(1).max(28).default(15),
  variableSymbol: z.string().trim().max(20).optional(),
  installationAddress: z.string().trim().max(2000).optional(),
  startDate: dateOnlySchema,
  endDate: dateOnlySchema.optional(),
  note: z.string().max(10000).optional(),
  firstMonthMode: z.enum(['prorated', 'full', 'free']).default('prorated'),
  /** Potvrzení zpětného doúčtování starším než 12 měsíců (viz `createRental`). */
  allowBackfill: z.boolean().optional(),
});
export const createRentalSchema = rentalFields.refine(v => !v.endDate || v.endDate >= v.startDate, { path: ['endDate'], message: 'Konec pronájmu nesmí předcházet začátku.' }).refine(v => !v.equipmentId || v.quantity === 1, { path: ['quantity'], message: 'Konkrétní zařízení představuje právě jeden kus.' });
export const equipmentSchema = z.object({
  name: z.string().trim().min(1, 'Zadejte název zařízení.').max(255),
  type: z.string().trim().min(1, 'Vyberte typ zařízení.').max(255),
  description: z.string().max(10000).optional(),
  monthlyPrice: moneySchema.default('0.00'),
  status: z.enum(['available']).optional(),
});
export const pairPaymentSchema = z.object({
  customerId: z.string().min(1).optional(),
  allocations: z.array(z.object({ scheduleId: z.uuid(), amount: moneySchema.refine(v => cents(v) > 0n, 'Částka musí být kladná.') })).max(500).default([]),
  note: z.string().max(1000).optional(),
  rememberAccount: z.object({ customerId: z.string().min(1), payerName: z.string().max(255).optional(), relationship: z.string().max(255).optional(), note: z.string().max(1000).optional() }).optional(),
}).refine(v => new Set(v.allocations.map(a => a.scheduleId)).size === v.allocations.length, 'Předpis se v platbě nesmí opakovat.').refine(v => v.allocations.length > 0 || !!v.customerId, 'Vyberte předpis nebo zákazníka pro kredit.');

export type { ZodType } from 'zod';

export const createEquipmentSchema = equipmentSchema.extend({ initialRental: createRentalSchema.optional() });
export type CreateRentalInput = z.input<typeof createRentalSchema>;

export const historicalScheduleSchema = z.object({
  rentalId: z.string().uuid(),
  customerId: z.string().min(1),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Období musí být ve formátu RRRR-MM.'),
  periodStartDate: dateOnlySchema,
  periodEndDate: dateOnlySchema,
  dueDate: dateOnlySchema,
  scheduledAmount: moneySchema,
  paidAmount: moneySchema.default('0.00'),
  remainingAmount: moneySchema,
  variableSymbol: z.string().trim().max(20).optional(),
  status: z.enum(['paid', 'partially_paid', 'unpaid', 'overdue', 'prepaid', 'cancelled']).default('unpaid'),
  note: z.string().max(1000).optional(),
  isImported: z.boolean().default(true),
  importedAt: z.string().optional(),
});
export type HistoricalScheduleInput = z.input<typeof historicalScheduleSchema>;
