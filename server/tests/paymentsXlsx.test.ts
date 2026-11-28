import assert from 'node:assert/strict';
import test from 'node:test';
import type Stream from 'node:stream';
import type { Blob as NodeBlob } from 'node:buffer';
import writeXlsxFile from '../../node_modules/write-excel-file/node/index.js';
import { buildPaymentsWorkbook } from '../../src/utils/paymentsXlsx.js';
import { CURRENCY_EXCEL_FORMAT, DATE_EXCEL_FORMAT, TEXT_EXCEL_FORMAT } from '../../src/utils/xlsxCommon.js';
import { formatPeriod } from '../../src/utils/formatters.js';
import type { BankTransaction, CashRefund, Customer, Device, PaymentSchedule } from '../../src/types.js';
import { parseWorkbook } from './xlsxTestHelper.mjs';

type NodeFileContent = Stream | Buffer | NodeBlob;

const customers: Customer[] = [
  {
    id: 'cust-1',
    name: 'Aktivní Jméno s.r.o.',
    ico: '12345678',
    dic: '',
    phone: '+420 777 111 222',
    email: 'a@example.cz',
    address: 'Praha 1',
    note: '',
    createdDate: '2026-01-01',
    variableSymbol: '001122',
    bankAccounts: [],
    documents: [],
  },
  {
    id: 'cust-2',
    name: '=FORMULA Klient',
    ico: '87654321',
    dic: '',
    phone: '',
    email: '',
    address: 'Brno',
    note: '',
    createdDate: '2026-01-01',
    variableSymbol: '009988',
    bankAccounts: [],
    documents: [],
  },
];

const devices: Device[] = [
  {
    id: 'dev-1',
    name: 'Tiskárna 1',
    type: 'Tiskárna',
    code: 'EQ-0001',
    internalCode: 'EQ-0001',
    status: 'rented',
    customerId: 'cust-1',
    customerName: 'Aktivní Jméno s.r.o.',
    variableSymbol: '001122',
    monthlyPrice: 1000,
    monthlyRent: 1000,
    paymentDay: 15,
    rentStartDate: '2026-09-01',
    startDate: '2026-09-01',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '001122',
  },
];

const schedules: PaymentSchedule[] = [
  {
    id: 'sch-1',
    period: '2026-10',
    deviceId: 'dev-1',
    customerId: 'cust-1',
    vs: '001122',
    dueDate: '2026-10-15',
    scheduledAmount: 1000,
    paidAmount: 1000,
    remainingAmount: 0,
    status: 'paid',
  },
  {
    id: 'sch-2',
    period: '2026-11',
    deviceId: 'dev-1',
    customerId: 'cust-1',
    vs: '001122',
    dueDate: '2026-11-15',
    scheduledAmount: 1000,
    paidAmount: 1000,
    remainingAmount: 0,
    status: 'paid',
  },
];

const transactions: BankTransaction[] = [
  // Split bank transfer in 2026-11 across 2 schedules -> MUST appear as 1 row (2000 Kč)
  {
    id: 'TX-BANK-SPLIT',
    date: '2026-11-10',
    amount: 2000,
    counterAccount: '123456/0800',
    counterAccountName: 'Aktivní Jméno s.r.o.',
    vs: '001122',
    message: 'Úhrada 2 měsíců',
    clientNote: 'Úhrada 2 měsíců',
    status: 'paired',
    paymentType: 'bank',
    customerId: 'cust-1',
    allocations: [
      { id: 'a-1', bankTransactionId: 'TX-BANK-SPLIT', paymentScheduleId: 'sch-1', customerId: 'cust-1', deviceId: 'dev-1', amount: 1000, allocatedAt: '2026-11-10' },
      { id: 'a-2', bankTransactionId: 'TX-BANK-SPLIT', paymentScheduleId: 'sch-2', customerId: 'cust-1', deviceId: 'dev-1', amount: 1000, allocatedAt: '2026-11-10' },
    ],
  },
  // Valid cash PPD in 2026-11 with frozen snapshot payerName (different from current customer name)
  {
    id: 'TX-CASH-NOV',
    date: '2026-11-12',
    amount: 1200,
    counterAccount: 'POKLADNA',
    counterAccountName: 'Hotovost',
    vs: '',
    message: 'Pokladna listopad',
    clientNote: 'Pokladna listopad',
    status: 'paired',
    paymentType: 'cash',
    receiptNumber: 'PPD-2026-000101',
    customerId: 'cust-1',
    receiptSnapshot: { payerName: 'Původní Název s.r.o.' },
    allocations: [
      { id: 'a-3', bankTransactionId: 'TX-CASH-NOV', paymentScheduleId: 'sch-2', customerId: 'cust-1', deviceId: 'dev-1', amount: 1200, allocatedAt: '2026-11-12' },
    ],
  },
  // Cash PPD issued in 2026-10, cancelled across month boundary in 2026-11
  {
    id: 'TX-CASH-CROSS',
    date: '2026-10-18',
    amount: 950,
    counterAccount: 'POKLADNA',
    counterAccountName: 'Hotovost',
    vs: '',
    message: 'Platba říjen',
    clientNote: 'Platba říjen',
    cancellationNote: 'Chybná částka v dokladu',
    cancelledAt: '2026-11-05T14:20:00Z',
    status: 'cancelled',
    paymentType: 'cash',
    receiptNumber: 'PPD-2026-000088',
    customerId: 'cust-2',
    receiptSnapshot: { payerName: '=FORMULA Klient' },
    allocations: [],
  },
];

const refunds: CashRefund[] = [
  {
    id: 77,
    customerId: 'cust-1',
    date: '2026-11-20',
    createdAt: '2026-11-20T09:15:00Z',
    amount: 350,
    receiptNumber: 'VPD-2026-000012',
    receiptSnapshot: { payerName: 'Původní Název s.r.o.' },
    note: 'Vráceno hotově; Přeplatek po ukončení',
    payerDisplayName: 'Původní Název s.r.o.',
  },
];

test('payments workbook reconciles split bank payment, cash PPD, VPD refund, and cross-month cancellation in cancellation month', async () => {
  const workbook = buildPaymentsWorkbook<NodeFileContent>({
    transactions,
    refunds,
    customers,
    devices,
    schedules,
    reportDate: '2026-11-28',
    selectedMonth: '2026-11',
    activeTab: 'all',
    filterMethod: 'all',
    searchTerm: '',
    paymentSort: { key: 'date', direction: 'desc' },
    formatPeriod,
  });

  // Movements in 2026-11: VPD (-350), PPD (+1200), Split Bank (+2000) -> 3 movements, net total = 2850
  assert.equal(workbook.model.movementRows.length, 3);
  assert.equal(workbook.model.totals.validBankCount, 1);
  assert.equal(workbook.model.totals.validBankAmount, 2000);
  assert.equal(workbook.model.totals.validCashInCount, 1);
  assert.equal(workbook.model.totals.validCashInAmount, 1200);
  assert.equal(workbook.model.totals.validCashOutCount, 1);
  assert.equal(workbook.model.totals.validCashOutAmount, 350);
  assert.equal(workbook.model.totals.netCashAmount, 850);
  assert.equal(workbook.model.totals.validTotalAmount, 2850);
  assert.equal(workbook.model.totals.cancelledCashCount, 0);
  assert.equal(workbook.model.totals.cancelledCashAmount, 0);

  // Documents in 2026-11: VPD-000012 (Platný, 350), PPD-000101 (Platný, 1200), AND cross-month cancelled PPD-000088 (Stornováno, 950)
  assert.equal(workbook.model.documentRows.length, 3);
  assert.equal(workbook.model.totals.docValidPpdCount, 1);
  assert.equal(workbook.model.totals.docValidPpdAmount, 1200);
  assert.equal(workbook.model.totals.docValidVpdCount, 1);
  assert.equal(workbook.model.totals.docValidVpdAmount, 350);
  assert.equal(workbook.model.totals.docCancelledPpdCount, 1);
  assert.equal(workbook.model.totals.docCancelledPpdAmount, 950);

  const parsed = parseWorkbook(new Uint8Array(await writeXlsxFile(workbook.sheets, workbook.options).toBuffer()));
  assert.deepEqual(parsed.sheets.map((s) => s.name), ['Platby', 'Doklady']);

  const [platby, doklady] = parsed.sheets;
  // Split payment appears once, has no fake bank doc number, mentions 2 schedules in note
  const bankRow = [6, 7, 8].find((row) => platby.cells.get(`D${row}`)?.value === 'Příjem – bankovní platba');
  assert.ok(bankRow);
  assert.equal(platby.cells.get(`F${bankRow}`)?.value, 2000);
  assert.equal(platby.cells.get(`F${bankRow}`)?.formatCode, CURRENCY_EXCEL_FORMAT);
  assert.equal(platby.cells.get(`H${bankRow}`), undefined);
  assert.match(String(platby.cells.get(`I${bankRow}`)?.value), /Rozděleno na 2 předpisů/);

  // VPD row has negative amount & @ text doc number
  const vpdRow = [6, 7, 8].find((row) => platby.cells.get(`D${row}`)?.value === 'Výdej – vrácení kreditu (VPD)');
  assert.ok(vpdRow);
  assert.equal(platby.cells.get(`F${vpdRow}`)?.value, -350);
  assert.equal(platby.cells.get(`H${vpdRow}`)?.value, 'VPD-2026-000012');
  assert.equal(platby.cells.get(`H${vpdRow}`)?.formatCode, TEXT_EXCEL_FORMAT);

  // Sheet 2 Doklady checks: frozen payer name, cross-month cancellation link, formula-prefixed customer stored safely
  const crossRow = [6, 7, 8].find((row) => doklady.cells.get(`A${row}`)?.value === 'PPD-2026-000088');
  assert.ok(crossRow);
  assert.equal(doklady.cells.get(`D${crossRow}`)?.value, '=FORMULA Klient');
  assert.equal(doklady.cells.get(`D${crossRow}`)?.hasFormula, false);
  assert.equal(doklady.cells.get(`D${crossRow}`)?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(doklady.cells.get(`E${crossRow}`)?.value, 950);
  assert.equal(doklady.cells.get(`F${crossRow}`)?.value, 'Stornováno');
  assert.equal(doklady.cells.get(`G${crossRow}`)?.formatCode, DATE_EXCEL_FORMAT);
  assert.match(String(doklady.cells.get(`H${crossRow}`)?.value), /Storno dokladu PPD-2026-000088 z 18\. 10\. 2026 provedeno dne 5\. 11\. 2026 – Chybná částka v dokladu/);

  // Frozen snapshot payerName used on Doklady for PPD-2026-000101
  const novPpdRow = [6, 7, 8].find((row) => doklady.cells.get(`A${row}`)?.value === 'PPD-2026-000101');
  assert.ok(novPpdRow);
  assert.equal(doklady.cells.get(`D${novPpdRow}`)?.value, 'Původní Název s.r.o.');

  assert.equal(platby.autoFilter, 'A5:I8');
  assert.equal(doklady.autoFilter, 'A5:H8');
  assert.match(platby.xml, /<pane[^>]*ySplit="5"[^>]*activePane="bottomLeft"[^>]*state="frozen"\/>/);
  assert.match(doklady.xml, /<pane[^>]*ySplit="5"[^>]*activePane="bottomLeft"[^>]*state="frozen"\/>/);
});

test('original issue month and all-periods exclude cancelled PPD from valid totals and never double-count', () => {
  const octModel = buildPaymentsWorkbook<NodeFileContent>({
    transactions,
    refunds,
    customers,
    devices,
    schedules,
    reportDate: '2026-11-28',
    selectedMonth: '2026-10',
    activeTab: 'all',
    filterMethod: 'all',
    searchTerm: '',
    paymentSort: { key: 'date', direction: 'desc' },
    formatPeriod,
  }).model;

  assert.equal(octModel.movementRows.length, 1);
  assert.equal(octModel.totals.validCashInAmount, 0);
  assert.equal(octModel.totals.validTotalAmount, 0);
  assert.equal(octModel.totals.cancelledCashCount, 1);
  assert.equal(octModel.totals.cancelledCashAmount, 950);
  assert.equal(octModel.totals.docValidPpdAmount, 0);
  assert.equal(octModel.totals.docCancelledPpdAmount, 950);

  const allModel = buildPaymentsWorkbook<NodeFileContent>({
    transactions,
    refunds,
    customers,
    devices,
    schedules,
    reportDate: '2026-11-28',
    selectedMonth: 'all',
    activeTab: 'all',
    filterMethod: 'all',
    searchTerm: '',
    paymentSort: { key: 'date', direction: 'desc' },
    formatPeriod,
  }).model;

  assert.equal(allModel.movementRows.length, 4);
  assert.equal(allModel.documentRows.length, 3);
  assert.equal(allModel.totals.validBankAmount, 2000);
  assert.equal(allModel.totals.validCashInAmount, 1200);
  assert.equal(allModel.totals.validCashOutAmount, 350);
  assert.equal(allModel.totals.validTotalAmount, 2850);
  assert.equal(allModel.totals.cancelledCashAmount, 950);
  assert.equal(allModel.totals.docCancelledPpdAmount, 950);
});
