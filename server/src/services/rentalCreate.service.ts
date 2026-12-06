import { storeRentalAttachments } from './rentalDocuments.service.js';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { appSettings, customers, equipment, rentals, paymentSchedules } from '../db/schema.js';
import { createRentalSchema } from '../shared/contracts.js';
import { multiplyMoney } from '../shared/money.js';
import { generateBillingSchedule } from './billing.service.js';
import { PaymentError } from './payment.service.js';
import { monthsBetween, todayInPrague } from '../utils/dates.js';
import { assertVariableSymbolFormat, normalizeVariableSymbolValue } from './variableSymbol.service.js';
export async function createRental(body: unknown) {
  const raw = createRentalSchema.parse(body);
  const { customerId, startDate, monthlyPrice, firstMonthMode, quantity } = raw;
  const equipmentId = raw.equipmentId ?? null;
  const endDate = raw.endDate ?? null;
  const requestedSymbol = raw.variableSymbol?.trim() || '';
  const installationAddress = raw.installationAddress || null;
  const note = raw.note || null;

  // Zpětné doúčtování starší než 12 měsíců je s velkou pravděpodobností překlep v roce.
  const monthsBack = monthsBetween(startDate, todayInPrague());
  if (monthsBack > 12 && raw.allowBackfill !== true) {
    const total = multiplyMoney(monthlyPrice, raw.quantity);
    throw new PaymentError(
      `Začátek pronájmu je o ${monthsBack} měsíců v minulosti, vznikne asi ${monthsBack + 1} předpisů po ${total} Kč. Zpětné doúčtování je nutné výslovně potvrdit.`,
      409,
    );
  }

  return db.transaction(async (tx) => {
    // 1. Ověření zákazníka
    const custRows = await tx
      .select({ id: customers.id, isArchived: customers.isArchived, variableSymbol: customers.variableSymbol })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for('update')
      .limit(1);

    if (custRows.length === 0) {
      throw new PaymentError('Zákazník nebyl nalezen.', 404);
    }
    if (custRows[0].isArchived) {
      throw new PaymentError('Archivovaný zákazník nemůže mít nový pronájem.');
    }
    const variableSymbol = custRows[0].variableSymbol;
    if (requestedSymbol) {
      assertVariableSymbolFormat(requestedSymbol);
      if (normalizeVariableSymbolValue(requestedSymbol) !== normalizeVariableSymbolValue(variableSymbol)) {
        throw new PaymentError('Variabilní symbol patří zákazníkovi a platí pro všechny jeho pronájmy.', 409);
      }
    }

    // 2. Ověření zařízení (pokud je zadáno)
    if (equipmentId !== null) {
      const eqRows = await tx
        .select({ id: equipment.id, status: equipment.status, isArchived: equipment.isArchived })
        .from(equipment)
        .where(eq(equipment.id, equipmentId))
        .for('update')
        .limit(1);

      if (eqRows.length === 0) {
        throw new PaymentError('Zařízení nebylo nalezeno.', 404);
      }
      if (eqRows[0].isArchived) {
        throw new PaymentError('Zařízení je archivované.');
      }
      if (eqRows[0].status !== 'available') {
        throw new PaymentError(
          'Zařízení není dostupné k pronájmu.',
        );
      }
    }

    let billingDayInMonth = raw.billingDayInMonth;
    if (billingDayInMonth === undefined) {
      const [settingsRow] = await tx
        .select({ defaultDueDays: appSettings.defaultDueDays })
        .from(appSettings)
        .where(eq(appSettings.id, 1))
        .limit(1);
      billingDayInMonth = Math.min(28, Math.max(1, settingsRow?.defaultDueDays ?? 15));
    }

    // 3. Vložení záznamu pronájmu
    const insertedRentals = await tx
      .insert(rentals)
      .values({
        customerId,
        firstMonthMode,
        equipmentId,
        quantity,
        monthlyPrice,
        billingDayInMonth,
        variableSymbol,
        installationAddress,
        startDate,
        endDate,
        note,
        status: 'active',
      })
      .returning();

    const rental = insertedRentals[0];

    await tx
      .update(customers)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(customers.id, customerId));

    // 4. Přepnutí statusu zařízení na 'rented'
    if (equipmentId !== null) {
      await tx
        .update(equipment)
        .set({ status: 'rented', updatedAt: new Date() })
        .where(eq(equipment.id, equipmentId));
    }

    // 5. Generování platebního plánu od startDate do dnes (včetně aktuálního měsíce)
    const billingRows = generateBillingSchedule({
      rentalId: rental.id,
      customerId,
      startDate,
      monthlyPrice: multiplyMoney(monthlyPrice, quantity),
      billingDayInMonth,
      variableSymbol: variableSymbol ?? undefined,
      endDate: endDate ?? undefined,
      firstMonthMode,
    });

    let insertedSchedules: typeof paymentSchedules.$inferSelect[] = [];
    if (billingRows.length > 0) {
      insertedSchedules = await tx
        .insert(paymentSchedules)
        .values(
          billingRows.map((row) => ({
            rentalId: row.rentalId,
            customerId: row.customerId,
            period: row.period,
            periodMonth: row.periodMonth,
            periodYear: row.periodYear,
            variableSymbol: row.variableSymbol,
            periodStartDate: row.periodStartDate,
            periodEndDate: row.periodEndDate,
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: row.paidAmount,
            remainingAmount: row.remainingAmount,
            status: row.status,
            isPrepaid: row.isPrepaid,
          })),
        )
        .onConflictDoNothing()
        .returning();
    }

    const documents = await storeRentalAttachments(customerId, rental.id, raw.attachments ?? []);
    return {
      documents,
      rental,
      schedules: insertedSchedules.map(s => ({
        ...s,
        deviceId: equipmentId || rental.id
      }))
    };
  });

}
