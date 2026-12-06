import { storeRentalAttachments } from './rentalDocuments.service.js';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { customers, equipment, rentals } from '../db/schema.js';
import { dateOnlySchema, moneySchema, rentalAttachmentSchema } from '../shared/contracts.js';
import { multiplyMoney } from '../shared/money.js';
import { currentBillingPeriod } from '../utils/billingHorizon.js';
import { reconcileBillingDay, reconcileRentalEndDate, repriceUntouchedSchedules } from './scheduleReconcile.service.js';
import { PaymentError } from './payment.service.js';
import { assertVariableSymbolFormat, normalizeVariableSymbolValue } from './variableSymbol.service.js';
const updateSchema = z.object({
  attachments: z.array(rentalAttachmentSchema).max(20).optional(),
  monthlyPrice: moneySchema.optional(),
  billingDayInMonth: z.number().int().min(1).max(28).optional(),
  installationAddress: z.string().max(2000).nullable().optional(),
  variableSymbol: z.string().trim().max(20).nullable().optional(),
  note: z.string().max(10000).nullable().optional(),
  endDate: z.union([dateOnlySchema, z.literal(''), z.null()]).optional(),
  startDate: dateOnlySchema.optional(),
}).strict();
export async function updateRental(id: string, body: unknown, equipmentId?: string) {
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) throw new PaymentError('Zkontrolujte údaje pronájmu.', 400);
  const { attachments, ...input } = parsed.data;
  return db.transaction(async tx => {
    const [existing] = await tx.select().from(rentals).where(eq(rentals.id, id)).for('update');
    if (!existing) throw new PaymentError('Pronájem nebyl nalezen.', 404);
    if (existing.status !== 'active') throw new PaymentError('Ukončený pronájem již nelze upravovat.');
    if (equipmentId && existing.equipmentId !== equipmentId) throw new PaymentError('Pronájem patří jinému zařízení.');
    const [owner] = await tx.select({ isArchived: customers.isArchived, variableSymbol: customers.variableSymbol })
      .from(customers).where(eq(customers.id, existing.customerId)).limit(1);
    if (!owner || owner.isArchived) throw new PaymentError('Pronájem archivovaného zákazníka nelze upravovat.');
    if (existing.equipmentId) {
      const [device] = await tx.select({ isArchived: equipment.isArchived, status: equipment.status })
        .from(equipment).where(eq(equipment.id, existing.equipmentId)).limit(1);
      if (device && (device.isArchived || ['archived', 'sold'].includes(device.status))) {
        throw new PaymentError('Pronájem archivovaného nebo prodaného zařízení nelze upravovat.');
      }
    }
    if (input.startDate && input.startDate !== existing.startDate) throw new PaymentError('Začátek existujícího pronájmu nelze změnit bez opravy historických předpisů.');
    if (input.variableSymbol?.trim()) {
      assertVariableSymbolFormat(input.variableSymbol);
      if (normalizeVariableSymbolValue(input.variableSymbol) !== normalizeVariableSymbolValue(owner.variableSymbol)) {
        throw new PaymentError('Variabilní symbol patří zákazníkovi. Změna se provádí na kartě zákazníka a platí pro všechny jeho pronájmy.', 409);
      }
      input.variableSymbol = owner.variableSymbol;
    } else if (input.variableSymbol !== undefined) {
      delete input.variableSymbol;
    }
    if (input.endDate && input.endDate < existing.startDate) throw new PaymentError('Konec pronájmu nesmí předcházet začátku.', 400);
    const [rental] = await tx.update(rentals).set({ ...input, ...(input.endDate !== undefined ? { endDate: input.endDate || null } : {}), updatedAt: new Date() }).where(eq(rentals.id, id)).returning();
    if (input.endDate !== undefined && rental.endDate !== existing.endDate) await reconcileRentalEndDate(tx, rental, existing.endDate);
    if (input.billingDayInMonth !== undefined && rental.billingDayInMonth !== existing.billingDayInMonth) await reconcileBillingDay(tx, rental);
    if (input.monthlyPrice !== undefined) await repriceUntouchedSchedules(tx, id, currentBillingPeriod(), multiplyMoney(rental.monthlyPrice, rental.quantity));
    if (attachments) await storeRentalAttachments(rental.customerId, rental.id, attachments);
    return rental;
  });
}
