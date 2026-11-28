import assert from 'node:assert/strict';
import test from 'node:test';
import type Stream from 'node:stream';
import type { Blob as NodeBlob } from 'node:buffer';
import writeXlsxFile from '../../node_modules/write-excel-file/node/index.js';
import {
  buildDebtorExportModel,
  buildDebtorsWorkbook,
  CURRENCY_EXCEL_FORMAT,
  DATE_EXCEL_FORMAT,
  daysOverdueAsOf,
  formatOverduePeriodsCompact,
  formatSchedulePeriodOrType,
  TEXT_EXCEL_FORMAT,
} from '../../src/utils/debtorsXlsx.js';
import { calculateCustomerDebt } from '../../src/utils/financeUtils.js';
import type { Customer, Device, PaymentSchedule } from '../../src/types.js';
import { parseWorkbook } from './xlsxTestHelper.mjs';

type NodeFileContent = Stream | Buffer | NodeBlob;

function makeSchedule(overrides: Partial<PaymentSchedule>): PaymentSchedule {
  return {
    id: 'sch-1',
    period: '2026-10',
    deviceId: 'dev-1',
    customerId: 'cust-1',
    vs: '00123456',
    dueDate: '2026-10-15',
    scheduledAmount: 1000,
    paidAmount: 0,
    remainingAmount: 1000,
    status: 'overdue',
    ...overrides,
  };
}

test('two overdue months with partial payment, discount, and one in-term schedule reconcile across both sheets', async () => {
  const reportDate = '2026-11-28';
  const billingPeriod = '2026-11';
  const customer: Pick<Customer, 'id' | 'name' | 'phone' | 'email' | 'variableSymbol'> = {
    id: 'cust-1',
    name: 'Společnost pro dlouhé názvy a pronájmy s.r.o.',
    phone: '+420 777 123 456',
    email: 'uctarna@example.cz',
    variableSymbol: '00420991',
  };
  const devices: Pick<Device, 'id' | 'name' | 'code' | 'internalCode'>[] = [
    { id: 'dev-1', name: 'Multifunkční tiskárna A3', code: 'EQ-0001', internalCode: 'EQ-0001' },
    { id: 'dev-2', name: 'Kávovar Office Pro', code: 'EQ-0002', internalCode: 'EQ-0002' },
  ];
  const schedules: PaymentSchedule[] = [
    makeSchedule({
      id: 'sch-sep',
      period: '2026-09',
      deviceId: 'dev-1',
      dueDate: '2026-09-15',
      scheduledAmount: 1000,
      paidAmount: 300,
      remainingAmount: 700,
      status: 'partially_paid',
      adjustments: [{ id: 'adj-1', kind: 'discount', amount: 200, occurredAt: '2026-09-20T10:00:00Z', reason: 'Sleva za servis' }],
    }),
    makeSchedule({
      id: 'sch-oct',
      period: '2026-10',
      deviceId: 'dev-1',
      dueDate: '2026-10-15',
      scheduledAmount: 1000,
      paidAmount: 0,
      remainingAmount: 1000,
      status: 'overdue',
    }),
    makeSchedule({
      id: 'sch-nov',
      period: '2026-11',
      deviceId: 'dev-2',
      dueDate: '2026-11-30',
      scheduledAmount: 500,
      paidAmount: 0,
      remainingAmount: 500,
      status: 'unpaid',
    }),
    makeSchedule({
      id: 'sch-paid',
      period: '2026-08',
      dueDate: '2026-08-15',
      scheduledAmount: 1000,
      paidAmount: 1000,
      remainingAmount: 0,
      status: 'paid',
    }),
    makeSchedule({
      id: 'sch-future',
      period: '2026-12',
      dueDate: '2026-12-15',
      scheduledAmount: 1000,
      paidAmount: 0,
      remainingAmount: 1000,
      status: 'unpaid',
    }),
  ];

  const appDebt = calculateCustomerDebt(customer.id, schedules, billingPeriod, reportDate);
  const workbook = buildDebtorsWorkbook<NodeFileContent>({
    customers: [customer],
    schedules,
    devices,
    reportDate,
    billingPeriod,
    filter: 'Po splatnosti · Aktivní',
  });

  assert.equal(workbook.model.debtorRows.length, 1);
  assert.equal(workbook.model.detailRows.length, 3);
  const [summaryRow] = workbook.model.debtorRows;
  assert.equal(summaryRow.overdueDebtAmount, 1700);
  assert.equal(summaryRow.inTermDebtAmount, 500);
  assert.equal(summaryRow.totalDebtAmount, 2200);
  assert.equal(summaryRow.overdueDebtAmount, appDebt.overdueDebtAmount);
  assert.equal(summaryRow.inTermDebtAmount, appDebt.inTermDebtAmount);
  assert.equal(summaryRow.totalDebtAmount, appDebt.totalDebtAmount);
  assert.equal(summaryRow.overduePeriods, 'září 2026, říjen 2026');
  assert.equal(summaryRow.oldestUnpaidDueDate, '2026-09-15');

  for (const detail of workbook.model.detailRows) {
    assert.equal(detail.prescribedAmount - detail.adjustmentAmount - detail.paidAmount, detail.remainingAmount);
  }
  assert.equal(workbook.model.totals.prescribed, 2700);
  assert.equal(workbook.model.totals.adjustment, 200);
  assert.equal(workbook.model.totals.paid, 300);
  assert.equal(workbook.model.totals.remaining, 2200);
  assert.equal(workbook.model.totals.remaining, workbook.model.totals.total);

  const buffer = await writeXlsxFile(workbook.sheets, workbook.options).toBuffer();
  const parsed = parseWorkbook(new Uint8Array(buffer));

  assert.deepEqual(parsed.sheets.map((s) => s.name), ['Dlužníci', 'Rozpis pohledávek']);

  const [sheet1, sheet2] = parsed.sheets;
  assert.equal(sheet1.cells.get('A1')?.value, 'Datum sestavy');
  assert.equal(sheet1.cells.get('B1')?.type, 'n');
  assert.equal(sheet1.cells.get('B1')?.formatCode, DATE_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('A2')?.value, 'Filtr');
  assert.equal(sheet1.cells.get('B2')?.value, 'Po splatnosti · Aktivní');
  assert.deepEqual(
    ['A4', 'B4', 'C4', 'D4', 'E4', 'F4', 'G4', 'H4', 'I4'].map((ref) => sheet1.cells.get(ref)?.value),
    [
      'Zákazník',
      'Telefon',
      'E-mail',
      'Variabilní symbol',
      'Po splatnosti',
      'Ve lhůtě',
      'Celkem k úhradě',
      'Období po splatnosti',
      'Nejstarší neuhrazená splatnost',
    ],
  );
  assert.equal(sheet1.cells.get('A5')?.value, customer.name);
  assert.equal(sheet1.cells.get('B5')?.value, '+420 777 123 456');
  assert.equal(sheet1.cells.get('B5')?.type, 's');
  assert.equal(sheet1.cells.get('B5')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('C5')?.value, 'uctarna@example.cz');
  assert.equal(sheet1.cells.get('D5')?.value, '00420991');
  assert.equal(sheet1.cells.get('D5')?.type, 's');
  assert.equal(sheet1.cells.get('D5')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('E5')?.value, 1700);
  assert.equal(sheet1.cells.get('E5')?.type, 'n');
  assert.equal(sheet1.cells.get('E5')?.formatCode, CURRENCY_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('F5')?.value, 500);
  assert.equal(sheet1.cells.get('F5')?.formatCode, CURRENCY_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('G5')?.value, 2200);
  assert.equal(sheet1.cells.get('H5')?.value, 'září 2026, říjen 2026');
  assert.equal(sheet1.cells.get('I5')?.type, 'n');
  assert.equal(sheet1.cells.get('I5')?.formatCode, DATE_EXCEL_FORMAT);
  assert.equal(sheet1.cells.get('A6')?.value, 'Celkem');
  assert.equal(sheet1.cells.get('E6')?.value, 1700);
  assert.equal(sheet1.cells.get('F6')?.value, 500);
  assert.equal(sheet1.cells.get('G6')?.value, 2200);
  assert.match(sheet1.xml, /<pane[^>]*ySplit="4"[^>]*activePane="bottomLeft"[^>]*state="frozen"\/>/);
  assert.equal(sheet1.autoFilter, 'A4:I5');
  assert.ok(sheet1.cols[0] >= customer.name.length, `Customer column width ${sheet1.cols[0]} must fit ${customer.name.length} chars`);

  assert.deepEqual(
    ['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1', 'H1', 'I1', 'J1', 'K1', 'L1'].map((ref) => sheet2.cells.get(ref)?.value),
    [
      'Zákazník',
      'Variabilní symbol',
      'Období / typ pohledávky',
      'Zařízení',
      'Evidenční kód',
      'Datum splatnosti',
      'Stav',
      'Dní po splatnosti',
      'Předepsaná částka',
      'Sleva / odpis',
      'Započtené úhrady',
      'Zbývá k úhradě',
    ],
  );
  assert.equal(sheet2.cells.get('C2')?.value, 'září 2026');
  assert.equal(sheet2.cells.get('D2')?.value, 'Multifunkční tiskárna A3');
  assert.equal(sheet2.cells.get('E2')?.value, 'EQ-0001');
  assert.equal(sheet2.cells.get('F2')?.type, 'n');
  assert.equal(sheet2.cells.get('F2')?.formatCode, DATE_EXCEL_FORMAT);
  assert.equal(sheet2.cells.get('G2')?.value, 'Po splatnosti');
  assert.equal(sheet2.cells.get('H2')?.value, daysOverdueAsOf('2026-09-15', reportDate));
  assert.equal(sheet2.cells.get('I2')?.value, 1200);
  assert.equal(sheet2.cells.get('J2')?.value, 200);
  assert.equal(sheet2.cells.get('K2')?.value, 300);
  assert.equal(sheet2.cells.get('L2')?.value, 700);
  assert.equal(sheet2.cells.get('C3')?.value, 'říjen 2026');
  assert.equal(sheet2.cells.get('G3')?.value, 'Po splatnosti');
  assert.equal(sheet2.cells.get('H3')?.value, 44);
  assert.equal(sheet2.cells.get('L3')?.value, 1000);
  assert.equal(sheet2.cells.get('C4')?.value, 'listopad 2026');
  assert.equal(sheet2.cells.get('D4')?.value, 'Kávovar Office Pro');
  assert.equal(sheet2.cells.get('E4')?.value, 'EQ-0002');
  assert.equal(sheet2.cells.get('G4')?.value, 'Ve lhůtě');
  assert.equal(sheet2.cells.get('H4')?.value, 0);
  assert.equal(sheet2.cells.get('L4')?.value, 500);
  assert.equal(sheet2.cells.get('A5')?.value, 'Celkem');
  assert.equal(sheet2.cells.get('I5')?.value, 2700);
  assert.equal(sheet2.cells.get('J5')?.value, 200);
  assert.equal(sheet2.cells.get('K5')?.value, 300);
  assert.equal(sheet2.cells.get('L5')?.value, 2200);
  assert.match(sheet2.xml, /<pane[^>]*ySplit="1"[^>]*activePane="bottomLeft"[^>]*state="frozen"\/>/);
  assert.equal(sheet2.autoFilter, 'A1:L4');
});

test('compresses consecutive overdue months within same year, preserves gaps, and adapts wrapped row height', async () => {
  assert.equal(
    formatOverduePeriodsCompact(
      ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((period) => ({ period })),
    ),
    'únor–listopad 2026',
  );
  assert.equal(
    formatOverduePeriodsCompact(
      ['2026-02', '2026-09', '2026-10', '2026-11'].map((period) => ({ period })),
    ),
    'únor 2026, září–listopad 2026',
  );
  assert.equal(
    formatOverduePeriodsCompact(
      ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'].map((period) => ({ period })),
    ),
    'říjen–prosinec 2025, leden–březen 2026',
  );

  const reportDate = '2026-12-20';
  const manyGapPeriods = [
    '2025-01', '2025-03', '2025-05', '2025-07', '2025-09', '2025-11',
    '2026-01', '2026-03', '2026-05', '2026-07', '2026-09', '2026-11',
  ];
  const schedules = manyGapPeriods.map((period, idx) =>
    makeSchedule({
      id: `gap-${idx}`,
      customerId: 'c-gap',
      period,
      dueDate: `${period}-15`,
      scheduledAmount: 400,
      remainingAmount: 400,
    }),
  );

  const workbook = buildDebtorsWorkbook<NodeFileContent>({
    customers: [{ id: 'c-gap', name: '=SUM(1+1) Firma', phone: '+420 777 000 111', email: 'gap@example.cz', variableSymbol: '0077' }],
    devices: [],
    schedules,
    reportDate,
    billingPeriod: '2026-12',
    filter: 'Po splatnosti',
  });

  const buffer = await writeXlsxFile(workbook.sheets, workbook.options).toBuffer();
  const parsed = parseWorkbook(new Uint8Array(buffer));
  const [sheet1] = parsed.sheets;

  // Row 5 has 12 non-consecutive months -> wraps across multiple lines -> row height > 20pt
  const row5Height = sheet1.rowHeights.get(5) ?? 0;
  assert.ok(row5Height >= 45, `Expected wrapped row height >= 45pt for long periods, got ${row5Height}`);

  // Formula-prefixed customer name is stored as plain string with @ text format
  const nameCell = sheet1.cells.get('A5');
  assert.equal(nameCell?.value, '=SUM(1+1) Firma');
  assert.equal(nameCell?.type, 's');
  assert.equal(nameCell?.hasFormula, false);
  assert.equal(nameCell?.formatCode, TEXT_EXCEL_FORMAT);
});

test('deduplicates repeated overdue months, distinguishes one-off types, and leaves missing fields empty', async () => {
  const reportDate = '2026-11-28';
  const model = buildDebtorExportModel({
    customers: [
      { id: 'c1', name: 'Jan Novák', phone: '', email: '', variableSymbol: '' },
      { id: 'c2', name: 'Eva Králová', phone: '+420 601 222 333', email: '', variableSymbol: '0055' },
    ],
    devices: [],
    schedules: [
      makeSchedule({
        id: 's1',
        customerId: 'c1',
        period: '2026-10',
        deviceId: '',
        vs: '',
        dueDate: '2026-10-10',
        scheduledAmount: 800,
        remainingAmount: 800,
      }),
      makeSchedule({
        id: 's2',
        customerId: 'c1',
        period: '2026-10',
        deviceId: 'eq-a',
        deviceName: 'Tiskárna B',
        deviceCode: 'EQ-0099',
        vs: '',
        dueDate: '2026-10-20',
        scheduledAmount: 600,
        remainingAmount: 600,
      }),
      makeSchedule({
        id: 's3',
        customerId: 'c1',
        period: 'ODKUP',
        rentalId: undefined,
        deviceId: 'eq-sale',
        deviceName: 'Kávovar Sklad',
        deviceCode: 'EQ-0105',
        note: 'Přímý prodej zařízení',
        vs: '',
        dueDate: '2026-11-05',
        scheduledAmount: 4500,
        remainingAmount: 4500,
      }),
      makeSchedule({
        id: 's4',
        customerId: 'c1',
        period: 'ODKUP',
        rentalId: 'rental-9',
        deviceId: 'eq-buyout',
        deviceName: 'Plotter X',
        deviceCode: 'EQ-0106',
        note: 'Odkup zařízení',
        vs: '',
        dueDate: '2026-11-10',
        scheduledAmount: 3000,
        remainingAmount: 3000,
      }),
      makeSchedule({
        id: 's5',
        customerId: 'c2',
        period: '2026-11',
        deviceId: '',
        vs: '0055',
        dueDate: '2026-11-28',
        scheduledAmount: 900,
        remainingAmount: 900,
        status: 'unpaid',
      }),
    ],
    reportDate,
    billingPeriod: '2026-11',
    filter: 'Všechny dluhy',
  });

  assert.equal(formatSchedulePeriodOrType({ period: 'ODKUP', note: 'Přímý prodej zařízení', rentalId: undefined }), 'Prodej zařízení');
  assert.equal(formatSchedulePeriodOrType({ period: 'ODKUP', note: 'Odkup zařízení', rentalId: 'r-1' }), 'Odkup zařízení');

  const [c1, c2] = model.debtorRows;
  assert.equal(c1.overduePeriods, 'říjen 2026, Prodej zařízení, Odkup zařízení');
  assert.equal(c1.overdueDebtAmount, 8900);
  assert.equal(c1.inTermDebtAmount, 0);
  assert.equal(c1.phone, '');
  assert.equal(c1.email, '');

  assert.equal(c2.overduePeriods, '');
  assert.equal(c2.overdueDebtAmount, 0);
  assert.equal(c2.inTermDebtAmount, 900);
  assert.equal(c2.oldestUnpaidDueDate, '2026-11-28');

  const workbook = buildDebtorsWorkbook<NodeFileContent>({
    customers: [{ id: 'c1', name: 'Jan Novák', phone: '', email: '', variableSymbol: '' }],
    devices: [],
    schedules: [
      makeSchedule({
        id: 's1',
        customerId: 'c1',
        period: '2026-10',
        deviceId: '',
        vs: '',
        dueDate: '2026-10-10',
        scheduledAmount: 800,
        remainingAmount: 800,
      }),
    ],
    reportDate,
    billingPeriod: '2026-11',
    filter: 'Po splatnosti',
  });
  const parsed = parseWorkbook(new Uint8Array(await writeXlsxFile(workbook.sheets, workbook.options).toBuffer()));
  assert.equal(parsed.sheets[0].cells.get('B5'), undefined);
  assert.equal(parsed.sheets[0].cells.get('C5'), undefined);
  assert.equal(parsed.sheets[0].cells.get('D5'), undefined);
  assert.equal(parsed.sheets[1].cells.get('B2'), undefined);
  assert.equal(parsed.sheets[1].cells.get('D2'), undefined);
  assert.equal(parsed.sheets[1].cells.get('E2'), undefined);
});
