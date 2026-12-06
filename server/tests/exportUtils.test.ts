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
  assert.equal(csv.totalAmount, 2500);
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

test('exportUtils excludes zero-day overdue, synthetic FO- IČO, raw UUID device fallback, and unconfirmed payment links', () => {
  const naturalCustomer: Customer = {
    id: 'cust-fo',
    name: 'Jan Nový',
    ico: 'FO-12345678',
    ic: 'FO-12345678',
    dic: '',
    phone: '777123456',
    email: 'jan@example.invalid',
    address: 'Krátká 1',
    note: '',
    createdDate: '2026-01-01',
    variableSymbol: '123',
    bankAccounts: [],
    documents: [],
  };

  const schedules: PaymentSchedule[] = [
    {
      id: 'sch-due-today',
      customerId: 'cust-fo',
      deviceId: '63a11e61-2f17-41c8-8560-2093f4cc1a99',
      period: '2026-11',
      dueDate: '2026-11-20',
      scheduledAmount: 1000,
      paidAmount: 0,
      remainingAmount: 1000,
      status: 'overdue',
      vs: '123',
    },
    {
      id: 'sch-overdue-past',
      customerId: 'cust-fo',
      deviceId: '63a11e61-2f17-41c8-8560-2093f4cc1a99',
      period: '2026-10',
      dueDate: '2026-10-15',
      scheduledAmount: 1000,
      paidAmount: 0,
      remainingAmount: 1000,
      status: 'overdue',
      vs: '123',
    },
  ];

  const debtorRows = generateDebtorRows(schedules, [naturalCustomer], [], { referenceDate: '2026-11-20' });
  assert.equal(debtorRows.length, 1);
  assert.equal(debtorRows[0].daysOverdue, 36);
  assert.equal(debtorRows[0].ic, '');
  assert.equal(debtorRows[0].device, 'Neuvedeno');

  const paymentRows = generatePaymentExportRows([
    {
      id: 'tx-unconfirmed',
      date: '2026-11-18',
      amount: 1000,
      counterAccount: '11-222333/0800',
      counterAccountName: 'Neznámý Plátce',
      vs: '123',
      status: 'requires_confirmation',
      paymentType: 'bank',
      customerId: 'cust-fo',
      allocations: [],
    },
    {
      id: 'tx-cash-fo',
      date: '2026-11-19',
      amount: 1000,
      counterAccount: 'POKLADNA',
      counterAccountName: 'Hotovost',
      vs: '123',
      status: 'paired',
      paymentType: 'cash',
      receiptNumber: 'PPD-2026-000111',
      receiptSnapshot: {
        payerName: 'Jan Nový',
        payerIc: 'FO-12345678',
      },
      customerId: 'cust-fo',
      allocations: [],
    },
  ], [naturalCustomer]);

  assert.equal(paymentRows[0].payerName, 'Neznámý Plátce');
  assert.equal(paymentRows[0].ic, '');
  assert.equal(paymentRows[0].documentNumber, '');
  assert.equal(paymentRows[1].ic, '');
});

test('evaluateTransactionPairing handles leading zeros, zero VS, ambiguous VS, partial unassigned remainder, contactPerson, and exact amount P2', () => {
  const c1 = {
    id: 'cust-vs-1',
    name: 'Alfa Beta s.r.o.',
    contactPerson: 'Petr Pavelková',
    variableSymbol: '00123',
    bankAccount: '19-100001/0800',
    bankAccounts: [],
    associatedAccounts: [],
  } as unknown as Customer;
  const c2 = {
    id: 'cust-vs-2',
    name: 'Gamma Delta a.s.',
    variableSymbol: '0000',
    bankAccount: '19-200002/0800',
    bankAccounts: [],
    associatedAccounts: [],
  } as unknown as Customer;

  const s1: PaymentSchedule = {
    id: 'sch-1',
    customerId: 'cust-vs-1',
    deviceId: 'dev-1',
    period: '2026-11',
    dueDate: '2026-11-10',
    vs: '123',
    scheduledAmount: 2500,
    paidAmount: 1000,
    remainingAmount: 1500,
    status: 'partially_paid',
  };
  const s2: PaymentSchedule = {
    id: 'sch-2',
    customerId: 'cust-vs-2',
    deviceId: 'dev-2',
    period: '2026-11',
    dueDate: '2026-11-10',
    vs: '0000',
    scheduledAmount: 1200,
    paidAmount: 0,
    remainingAmount: 1200,
    status: 'unpaid',
  };

  // 1) Partial payment evaluates only unassigned remainder (2500 - 1000 = 1500) + leading zero VS match
  const partialTx: BankTransaction = {
    id: 'tx-partial',
    date: '2026-11-12',
    amount: 2500,
    counterAccount: '19-100001/0800',
    counterAccountName: 'Alfa Beta s.r.o.',
    vs: '123',
    status: 'partially_allocated',
    allocations: [
      {
        id: 'alloc-part',
        bankTransactionId: 'tx-partial',
        paymentScheduleId: 'sch-other',
        customerId: 'cust-vs-1',
        deviceId: 'dev-other',
        amount: 1000,
        allocatedAt: '2026-11-12',
      },
    ],
  };
  const partialResult = evaluateTransactionPairing(partialTx, [c1, c2], [], [s1, s2]);
  assert.equal(partialResult.status, 'paired');
  assert.equal(partialResult.candidates[0]?.totalCoveredAmount, 1500);

  // 2) Zero VS ('0000') must NOT auto-pair by VS against another '0000' customer
  const zeroVsTx: BankTransaction = {
    id: 'tx-zero-vs',
    date: '2026-11-12',
    amount: 1200,
    counterAccount: '19-999999/0100',
    counterAccountName: 'Cizí firma',
    vs: '0000',
    status: 'unassigned',
    allocations: [],
  };
  const zeroVsResult = evaluateTransactionPairing(zeroVsTx, [c1, c2], [], [s1, s2]);
  assert.notEqual(zeroVsResult.status, 'paired');

  // 3) Ambiguous VS across two customers with unpaid schedules blocks P1 VS match
  const c2SameVs = { ...c2, variableSymbol: '123' } as Customer;
  const s2SameVs = { ...s2, vs: '0123' };
  const ambiguousTx: BankTransaction = {
    id: 'tx-ambig',
    date: '2026-11-12',
    amount: 1500,
    counterAccount: '19-999999/0100',
    counterAccountName: 'Neznámý',
    vs: '00123',
    status: 'unassigned',
    allocations: [],
  };
  const ambiguousResult = evaluateTransactionPairing(ambiguousTx, [c1, c2SameVs], [], [s1, s2SameVs]);
  assert.equal(ambiguousResult.status, 'requires_confirmation');
  assert.match(ambiguousResult.pairingReason || '', /Konflikt VS/);

  // 4) Contact person match + legal form stripping + 2-char name threshold + P2 requires exact amount
  const shortCustomer = { ...c1, id: 'cust-short', name: 'A s.r.o.', contactPerson: undefined, variableSymbol: '777', bankAccount: '19-777777/0800' } as unknown as Customer;
  const shortSchedule = { ...s1, id: 'sch-short', customerId: 'cust-short', remainingAmount: 500, scheduledAmount: 500, vs: '777' };
  const legalOnlyTx: BankTransaction = {
    id: 'tx-legal',
    date: '2026-11-12',
    amount: 999,
    counterAccount: '19-777777/0800',
    counterAccountName: 'Beta Gamma s.r.o.',
    message: 'Faktura za s.r.o. sluzbu',
    vs: '',
    status: 'unassigned',
    allocations: [],
  };
  const shortResult = evaluateTransactionPairing(legalOnlyTx, [shortCustomer], [], [shortSchedule]);
  assert.notEqual(shortResult.pairingPriority, 2);

  const contactTx: BankTransaction = {
    id: 'tx-contact',
    date: '2026-11-12',
    amount: 1500,
    counterAccount: '19-888888/0100',
    counterAccountName: 'Pavelková',
    vs: '',
    status: 'unassigned',
    allocations: [],
  };
  const contactResult = evaluateTransactionPairing(contactTx, [c1], [], [s1], { autoPairByName: true });
  assert.equal(contactResult.candidates[0]?.customerId, 'cust-vs-1');
});
