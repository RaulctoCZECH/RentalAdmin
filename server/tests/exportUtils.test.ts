import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDebtorsCsvContent,
  buildPaymentsCsvContent,
  escapeCsvCell,
  generateDebtorRows,
  generatePaymentExportRows,
  getDaysOverdue,
} from '../../src/utils/exportUtils.js';
import { evaluateTransactionPairing } from '../../src/utils/pairingEngine.js';
import { todayInPrague } from '../src/shared/dates.js';
import type { BankTransaction, Customer, Device, PaymentSchedule } from '../../src/types.js';

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      i += 1;
      let val = '';
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          val += '"';
          i += 2;
        } else if (line[i] === '"') {
          i += 1;
          break;
        } else {
          val += line[i];
          i += 1;
        }
      }
      cells.push(val);
      if (line[i] === ';') i += 1;
    } else {
      const next = line.indexOf(';', i);
      if (next === -1) {
        cells.push(line.slice(i));
        break;
      }
      cells.push(line.slice(i, next));
      i = next + 1;
    }
  }
  return cells;
}

test('escapeCsvCell neutralizes CSV/Excel formula injection and preserves special characters safely', () => {
  assert.equal(escapeCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(escapeCsvCell('+420 777 123 456'), `"'+420 777 123 456"`);
  assert.equal(escapeCsvCell('-cmd'), `"'-cmd"`);
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('\tcmd'), `"'\tcmd"`);
  assert.equal(escapeCsvCell('\rcmd'), `"'\rcmd"`);
  assert.equal(escapeCsvCell('  =HYPERLINK("x")'), `"'  =HYPERLINK(""x"")"`);

  assert.equal(escapeCsvCell('Jan Novák'), '"Jan Novák"');
  assert.equal(escapeCsvCell('Firma "Alfa"; s.r.o.'), '"Firma ""Alfa""; s.r.o."');
  assert.equal(escapeCsvCell('Řádek 1\nŘádek 2'), '"Řádek 1\nŘádek 2"');
  assert.equal(escapeCsvCell(null), '""');
  assert.equal(escapeCsvCell(undefined), '""');
});

test('getDaysOverdue computes calendar day differences cleanly across DST boundaries and defaults to Prague date', () => {
  assert.equal(getDaysOverdue('2026-03-28', '2026-03-30'), 2);
  assert.equal(getDaysOverdue('2026-10-24', '2026-10-26'), 2);
  assert.equal(getDaysOverdue('2026-10-15', '2026-10-15'), 0);
  assert.equal(getDaysOverdue('2026-10-20', '2026-10-15'), 0);
  assert.equal(getDaysOverdue('', '2026-10-15'), 0);

  const today = todayInPrague();
  assert.equal(getDaysOverdue(today), 0);
});

test('buildDebtorsCsvContent includes IČO, archived customers, whole crowns, UTF-8 BOM and neutral filename', () => {
  const customers: Customer[] = [
    {
      id: 'cust-arch',
      name: 'Archivovaná Firma s.r.o.',
      ico: '12345678',
      ic: '12345678',
      dic: '',
      phone: '+420 777 123 456',
      email: 'dluh@example.cz',
      address: 'Hlavní 1',
      note: '',
      createdDate: '2025-01-01',
      variableSymbol: '880011',
      bankAccounts: [{ id: 'acc-1', account: '19-123456/0800' }],
      documents: [],
      contactPerson: '=Jan Správce',
      isArchived: true,
    },
  ];
  const devices: Device[] = [
    {
      id: 'dev-1',
      name: 'Tiskárna X1',
      type: 'Tiskárna',
      code: 'PRN-01',
      status: 'rented',
      customerId: 'cust-arch',
      customerName: 'Archivovaná Firma s.r.o.',
      variableSymbol: '880011',
      monthlyPrice: 1500,
      paymentDay: 15,
      rentStartDate: '2026-01-01',
      rentEndDate: null,
      installationAddress: null,
      protocolFile: null,
    },
  ];
  const schedules: PaymentSchedule[] = [
    {
      id: 'sch-1',
      customerId: 'cust-arch',
      deviceId: 'dev-1',
      period: '2026-10',
      dueDate: '2026-10-15',
      scheduledAmount: 1500,
      paidAmount: 0,
      remainingAmount: 1500.4,
      status: 'overdue',
      vs: '880011',
    },
    {
      id: 'sch-future',
      customerId: 'cust-arch',
      deviceId: 'dev-1',
      period: '2026-12',
      dueDate: '2026-12-15',
      scheduledAmount: 1500,
      paidAmount: 0,
      remainingAmount: 1500,
      status: 'unpaid',
      vs: '880011',
    },
  ];

  const rows = generateDebtorRows(schedules, customers, devices, { referenceDate: '2026-11-20' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].customerName, 'Archivovaná Firma s.r.o.');
  assert.equal(rows[0].ic, '12345678');
  assert.equal(rows[0].remainingAmount, 1500);
  assert.equal(rows[0].daysOverdue, 36);

  const csv = buildDebtorsCsvContent(schedules, customers, devices, { referenceDate: '2026-11-20' });
  assert.equal(csv.filename, 'prehled_dluzniku_2026-11-20.csv');
  assert.doesNotMatch(csv.filename, /TECH_RENT/);
  assert.ok(csv.content.startsWith('\uFEFF'));

  const lines = csv.content.slice(1).split('\r\n');
  assert.equal(lines.length, 2);
  const headers = parseCsvLine(lines[0]);
  assert.deepEqual(headers, [
    'Název zákazníka',
    'IČO',
    'Kontaktní osoba',
    'Telefon',
    'E-mail',
    'Zařízení',
    'Dlužné období',
    'Částka k doplacení (Kč)',
    'Splatnost',
    'Počet dní po splatnosti',
    'Variabilní symbol',
    'Hlavní bankovní účet',
  ]);

  const dataCells = parseCsvLine(lines[1]);
  assert.equal(dataCells[0], 'Archivovaná Firma s.r.o.');
  assert.equal(dataCells[1], '12345678');
  assert.equal(dataCells[2], `'=Jan Správce`);
  assert.equal(dataCells[3], `'+420 777 123 456`);
  assert.equal(dataCells[7], '1500');
  assert.equal(dataCells[9], '36');
});

test('buildPaymentsCsvContent exports accounting payment columns, archived customers, whole Kč, and zeroed cancelled allocations', () => {
  const customers: Customer[] = [
    {
      id: 'cust-1',
      name: 'Beta Servis s.r.o.',
      ico: '87654321',
      phone: '',
      email: '',
      address: '',
      note: '',
      createdDate: '2026-01-01',
      variableSymbol: '900100',
      bankAccounts: [],
      documents: [],
      isArchived: true,
    },
  ];

  const transactions: BankTransaction[] = [
    {
      id: 'tx-bank-1',
      date: '2026-11-10',
      amount: 2500,
      counterAccount: '19-555555/0100',
      counterAccountName: '=ExcelPayload',
      vs: '900100',
      message: 'Úhrada pronájmu; listopad',
      clientNote: 'Úhrada pronájmu; listopad',
      status: 'paired',
      paymentType: 'bank',
      customerId: 'cust-1',
      creditAmount: 500,
      allocations: [
        {
          id: 'alloc-1',
          bankTransactionId: 'tx-bank-1',
          paymentScheduleId: 'sch-1',
          customerId: 'cust-1',
          deviceId: 'dev-1',
          amount: 2000,
          allocatedAt: '2026-11-10',
          paymentType: 'bank',
        },
      ],
    },
    {
      id: 'tx-cash-cancelled',
      date: '2026-11-12',
      amount: 1200,
      counterAccount: 'POKLADNA',
      counterAccountName: 'Hotovost',
      vs: '',
      message: 'Původní pokladní příjem',
      clientNote: 'Původní pokladní příjem',
      status: 'cancelled',
      paymentType: 'cash',
      receiptNumber: 'PPD-2026-000012',
      customerId: 'cust-1',
      creditAmount: 200,
      cancellationNote: 'Chybně zadáno místo převodu (36a40bbc-8a25-47c0-ad1c-b833522ce56d)',
      allocations: [
        {
          id: 'alloc-2',
          bankTransactionId: 'tx-cash-cancelled',
          paymentScheduleId: 'sch-2',
          customerId: 'cust-1',
          deviceId: 'dev-1',
          amount: 1000,
          originalAmount: 1000,
          allocatedAt: '2026-11-12',
          paymentType: 'cash',
          receiptNumber: 'PPD-2026-000012',
        },
      ],
    },
  ];

  const rows = generatePaymentExportRows(transactions, customers);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].payerName, 'Beta Servis s.r.o.');
  assert.equal(rows[0].ic, '87654321');
  assert.equal(rows[0].paymentMethod, 'Bankovní převod');
  assert.equal(rows[0].allocatedAmount, 2000);
  assert.equal(rows[0].creditedAmount, 500);
  assert.equal(rows[0].status, 'Spárováno');

  assert.equal(rows[1].documentNumber, 'PPD-2026-000012');
  assert.equal(rows[1].paymentMethod, 'Hotovost');
  assert.equal(rows[1].amount, 1200);
  assert.equal(rows[1].allocatedAmount, 0);
  assert.equal(rows[1].creditedAmount, 0);
  assert.equal(rows[1].status, 'Stornováno – Chybně zadáno místo převodu (interní záznam)');
  assert.equal(rows[1].note, 'Původní pokladní příjem');

  const csv = buildPaymentsCsvContent(transactions, customers, {
    periodLabel: '2026-11',
    referenceDate: '2026-11-20',
  });
  assert.equal(csv.filename, 'prehled_plateb_2026-11_2026-11-20.csv');
  assert.ok(csv.content.startsWith('\uFEFF'));

  const lines = csv.content.slice(1).split('\r\n');
  assert.equal(lines.length, 3);
  assert.deepEqual(parseCsvLine(lines[0]), [
    'Datum platby',
    'Číslo dokladu',
    'Způsob úhrady',
    'Plátce / zákazník',
    'IČO',
    'VS',
    'Částka (Kč)',
    'Připsáno na předpisy (Kč)',
    'Připsáno na kredit (Kč)',
    'Stav',
    'Poznámka',
  ]);

  const cancelledCells = parseCsvLine(lines[2]);
  assert.equal(cancelledCells[6], '1200');
  assert.equal(cancelledCells[7], '0');
  assert.equal(cancelledCells[8], '0');
  assert.match(cancelledCells[9], /^Stornováno – Chybně zadáno místo převodu/);
});

test('evaluateTransactionPairing respects autoPairByName option for text matching', () => {
  const customer = {
    id: 'cust-name',
    name: 'Karel Dvořák',
    variableSymbol: '555666',
    bankAccounts: [],
    associatedAccounts: [],
  } as unknown as Customer;
  const schedule: PaymentSchedule = {
    id: 'sch-name',
    customerId: 'cust-name',
    deviceId: 'dev-name',
    period: '2026-11',
    dueDate: '2026-11-15',
    vs: '555666',
    scheduledAmount: 2000,
    paidAmount: 0,
    remainingAmount: 2000,
    status: 'unpaid',
  };
  const tx: BankTransaction = {
    id: 'tx-name',
    date: '2026-11-16',
    amount: 2000,
    counterAccount: '99-111222/0800',
    counterAccountName: 'Karel Dvořák',
    vs: '',
    message: 'Pronájem Karel Dvořák',
    status: 'unassigned',
    allocations: [],
  };

  const withName = evaluateTransactionPairing(tx, [customer], [], [schedule], { autoPairByName: true });
  assert.equal(withName.status, 'requires_confirmation');
  assert.equal(withName.candidates.length, 1);

  const withoutName = evaluateTransactionPairing(tx, [customer], [], [schedule], { autoPairByName: false });
  assert.equal(withoutName.status, 'unassigned');
  assert.equal(withoutName.candidates[0]?.suggestedAction, 'manual_review');
});
