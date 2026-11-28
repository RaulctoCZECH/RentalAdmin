import assert from 'node:assert/strict';
import test from 'node:test';
import type Stream from 'node:stream';
import type { Blob as NodeBlob } from 'node:buffer';
import writeXlsxFile from '../../node_modules/write-excel-file/node/index.js';
import { buildDevicesWorkbook } from '../../src/utils/devicesXlsx.js';
import { CURRENCY_EXCEL_FORMAT, DATE_EXCEL_FORMAT, TEXT_EXCEL_FORMAT } from '../../src/utils/xlsxCommon.js';
import type { Customer, Device } from '../../src/types.js';
import { parseWorkbook } from './xlsxTestHelper.mjs';

type NodeFileContent = Stream | Buffer | NodeBlob;

const customers: Customer[] = [
  {
    id: 'cust-1',
    name: 'Pronájem Alfa s.r.o.',
    ico: '11111111',
    dic: '',
    phone: '+420 777 000 001',
    email: '',
    address: 'Praha',
    note: '',
    createdDate: '2026-01-01',
    variableSymbol: '0011',
    bankAccounts: [],
    documents: [],
  },
];

const devices: Device[] = [
  {
    id: 'dev-rented',
    name: 'Tiskárna Aktivní',
    type: 'Tiskárna',
    code: 'EQ-0001',
    internalCode: 'EQ-0001',
    serialNumber: '00SN-1234',
    status: 'rented',
    customerId: 'cust-1',
    customerName: 'Pronájem Alfa s.r.o.',
    variableSymbol: '0011',
    monthlyPrice: 1500,
    monthlyRent: 1500,
    paymentDay: 15,
    rentStartDate: '2026-09-01',
    startDate: '2026-09-01',
    rentEndDate: '2027-08-31',
    endDate: '2027-08-31',
    installationAddress: null,
    protocolFile: null,
    vs: '0011',
  },
  // Returned device on stock: has stale startDate/endDate/previousCustomerId from old rental -> MUST stay blank in active rental cols
  {
    id: 'dev-returned',
    name: '=Tiskárna Vrácená',
    type: 'Tiskárna',
    code: 'EQ-0002',
    internalCode: 'EQ-0002',
    serialNumber: '=SN-999',
    status: 'available',
    customerId: null,
    customerName: null,
    previousCustomerId: 'cust-1',
    variableSymbol: null,
    monthlyPrice: 1200,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '2026-05-01',
    rentEndDate: '2026-10-31',
    endDate: '2026-10-31',
    installationAddress: null,
    protocolFile: null,
    vs: '',
  },
  {
    id: 'dev-sold',
    name: 'Kávovar Prodaný',
    type: 'Kávovar',
    code: 'EQ-0003',
    internalCode: 'EQ-0003',
    serialNumber: null,
    status: 'sold',
    customerId: null,
    customerName: null,
    variableSymbol: null,
    monthlyPrice: 0,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '',
    soldAt: '2026-11-10T10:00:00Z',
    soldPrice: 9500,
    soldToCustomerId: 'cust-1',
  },
  {
    id: 'dev-archived',
    name: 'Plotter Vyřazený',
    type: 'Plotter',
    code: 'EQ-0004',
    internalCode: 'EQ-0004',
    serialNumber: 'SN-ARCH-4',
    status: 'archived',
    archivedAt: '2026-11-15T12:00:00Z',
    archiveReason: 'scrapped_damage',
    customerId: null,
    customerName: null,
    variableSymbol: null,
    monthlyPrice: 0,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '',
  },
];

test('devices workbook distinguishes active rental from ended-rental stock, sold, and archived devices', async () => {
  const workbook = buildDevicesWorkbook<NodeFileContent>({
    devices,
    customers,
    reportDate: '2026-11-28',
    stockTab: 'all',
    filterCustomer: '',
    filterType: '',
    searchTerm: '',
    canReadCustomers: true,
    canReadRentals: true,
  });

  assert.equal(workbook.model.totalCount, 4);
  assert.equal(workbook.model.totalActiveMonthlyRent, 1500);

  const [rentedRow, returnedRow, soldRow, archivedRow] = workbook.model.rows;
  assert.equal(rentedRow.statusLabel, 'V pronájmu');
  assert.equal(rentedRow.currentTenant, 'Pronájem Alfa s.r.o.');
  assert.equal(rentedRow.activeRentalStart, '2026-09-01');
  assert.equal(rentedRow.plannedRentalEnd, '2027-08-31');
  assert.equal(rentedRow.monthlyRent, 1500);

  assert.equal(returnedRow.statusLabel, 'Skladem');
  assert.equal(returnedRow.currentTenant, '');
  assert.equal(returnedRow.activeRentalStart, null);
  assert.equal(returnedRow.plannedRentalEnd, null);
  assert.equal(returnedRow.monthlyRent, null);

  assert.equal(soldRow.statusLabel, 'Prodáno');
  assert.equal(soldRow.currentTenant, '');
  assert.equal(soldRow.monthlyRent, null);
  assert.match(soldRow.statusNote, /Prodáno 10\. 11\. 2026 kupujícímu Pronájem Alfa s\.r\.o\. za 9500 Kč/);

  assert.equal(archivedRow.statusLabel, 'Vyřazeno');
  assert.match(archivedRow.statusNote, /Vyřazeno 15\. 11\. 2026 · Poškození \/ vyřazení/);

  const parsed = parseWorkbook(new Uint8Array(await writeXlsxFile(workbook.sheets, workbook.options).toBuffer()));
  assert.deepEqual(parsed.sheets.map((s) => s.name), ['Zařízení']);
  const [sheet] = parsed.sheets;

  // Header row 4, data rows 5..8, Celkem row 9
  assert.equal(sheet.cells.get('A5')?.value, 'EQ-0001');
  assert.equal(sheet.cells.get('A5')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('D5')?.value, '00SN-1234');
  assert.equal(sheet.cells.get('D5')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('G5')?.formatCode, DATE_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('H5')?.formatCode, DATE_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('I5')?.value, 1500);
  assert.equal(sheet.cells.get('I5')?.formatCode, CURRENCY_EXCEL_FORMAT);

  // Returned device row 6: formula-prefixed values stored safely as text, rental columns strictly empty
  assert.equal(sheet.cells.get('B6')?.value, '=Tiskárna Vrácená');
  assert.equal(sheet.cells.get('B6')?.hasFormula, false);
  assert.equal(sheet.cells.get('B6')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('D6')?.value, '=SN-999');
  assert.equal(sheet.cells.get('D6')?.hasFormula, false);
  assert.equal(sheet.cells.get('D6')?.formatCode, TEXT_EXCEL_FORMAT);
  assert.equal(sheet.cells.get('F6'), undefined);
  assert.equal(sheet.cells.get('G6'), undefined);
  assert.equal(sheet.cells.get('H6'), undefined);
  assert.equal(sheet.cells.get('I6'), undefined);

  // Missing S/N on sold device row 7 stays empty
  assert.equal(sheet.cells.get('D7'), undefined);

  // Total row 9
  assert.equal(sheet.cells.get('A9')?.value, 'Celkem');
  assert.equal(sheet.cells.get('B9')?.value, '4 zařízení');
  assert.equal(sheet.cells.get('I9')?.value, 1500);
  assert.equal(sheet.autoFilter, 'A4:J8');
  assert.match(sheet.xml, /<pane[^>]*ySplit="4"[^>]*activePane="bottomLeft"[^>]*state="frozen"\/>/);
});

test('devices workbook omits tenant and rental fields when user lacks customers.read or rentals.read', () => {
  const restrictedEquipmentOnly: Device[] = devices.map((d) => ({
    ...d,
    customerId: null,
    customerName: null,
    rentalId: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    endDate: undefined,
  }));

  const workbook = buildDevicesWorkbook<NodeFileContent>({
    devices: restrictedEquipmentOnly,
    customers: [],
    reportDate: '2026-11-28',
    stockTab: 'all',
    filterCustomer: '',
    filterType: '',
    searchTerm: '',
    canReadCustomers: false,
    canReadRentals: false,
  });

  const [rentedRow, , soldRow] = workbook.model.rows;
  assert.equal(rentedRow.statusLabel, 'V pronájmu');
  assert.equal(rentedRow.currentTenant, '');
  assert.equal(rentedRow.activeRentalStart, null);
  assert.equal(rentedRow.plannedRentalEnd, null);
  assert.equal(rentedRow.monthlyRent, null);
  assert.doesNotMatch(soldRow.statusNote, /Pronájem Alfa/);
});
