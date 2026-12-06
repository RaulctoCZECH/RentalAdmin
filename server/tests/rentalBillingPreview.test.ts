import assert from 'node:assert/strict';
import test from 'node:test';
import { rentalBillingPreview, type RentalBillingInput } from '../src/shared/rentalBillingPreview.js';
import { generateBillingSchedule } from '../src/services/billing.service.js';

const base = { startDate: '2024-02-20', monthlyPrice: '2900', billingDayInMonth: 15 };
const cases: { title: string; input: RentalBillingInput; today: string; count: number; expected?: [string, string, string, string] }[] = [
  { title: 'poměrná část při ukončení v přestupném únoru', input: { ...base, endDate: '2024-02-24' }, today: '2024-03-01', count: 1, expected: ['2024-02-20', '2024-02-24', '2024-02-20', '500.00'] },
  { title: 'celý měsíc i při dřívějším konci', input: { ...base, endDate: '2024-02-24', firstMonthMode: 'full' }, today: '2024-03-01', count: 1, expected: ['2024-02-20', '2024-02-24', '2024-02-20', '2900.00'] },
  { title: 'první neúplný měsíc zdarma', input: { ...base, startDate: '2024-12-20', firstMonthMode: 'free' }, today: '2025-01-03', count: 1, expected: ['2025-01-01', '2025-01-31', '2025-01-15', '2900.00'] },
  { title: 'pronájem skončí v bezplatném měsíci', input: { ...base, endDate: '2024-02-22', firstMonthMode: 'free' }, today: '2024-03-01', count: 0 },
  { title: 'začátek prvního dne s režimem zdarma', input: { ...base, startDate: '2024-02-01', firstMonthMode: 'free' }, today: '2024-02-10', count: 1, expected: ['2024-02-01', '2024-02-29', '2024-02-15', '2900.00'] },
  { title: 'zpětné doúčtování', input: base, today: '2024-04-04', count: 3, expected: ['2024-02-20', '2024-02-29', '2024-02-20', '1000.00'] },
  { title: 'budoucí datum ve stejném měsíci', input: base, today: '2024-02-19', count: 0, expected: ['2024-02-20', '2024-02-29', '2024-02-20', '1000.00'] },
  { title: 'budoucí datum v následujícím měsíci', input: base, today: '2024-01-31', count: 0, expected: ['2024-02-20', '2024-02-29', '2024-02-20', '1000.00'] },
  { title: 'zaokrouhlení poměrné částky na celé koruny', input: { ...base, monthlyPrice: '1000', endDate: '2024-02-20' }, today: '2024-02-21', count: 1, expected: ['2024-02-20', '2024-02-20', '2024-02-20', '34.00'] },
];

for (const { title, input, today, count, expected } of cases) {
  test(`Náhled a server shodně účtují: ${title}`, () => {
    const preview = rentalBillingPreview(input, today);
    const params = { ...input, rentalId: 'rent', customerId: 'customer' };
    const generated = generateBillingSchedule({ ...params, throughDate: today });
    assert.equal(preview.createdCount, count);
    assert.equal(generated.length, count);
    const values = (row: Pick<NonNullable<typeof preview.first>, 'periodStartDate' | 'periodEndDate' | 'dueDate' | 'scheduledAmount'> | undefined) =>
      row && [row.periodStartDate, row.periodEndDate, row.dueDate, row.scheduledAmount];
    assert.deepEqual(values(preview.first), expected);
    if (generated.length) assert.deepEqual(values(preview.first), values(generated[0]));
    else if (preview.first) {
      const row = generateBillingSchedule({ ...params, throughDate: preview.first.periodEndDate })[0];
      assert.deepEqual(values(preview.first), values(row));
    }
  });
}
