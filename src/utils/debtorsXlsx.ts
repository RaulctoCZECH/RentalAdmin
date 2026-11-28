import type { Options, Row, Sheet, SheetData } from 'write-excel-file/browser';
import { cents, decimal } from '../../server/src/shared/money';
import type { Customer, Device, PaymentSchedule } from '../types';
import { getOpenCustomerDebtSchedules, getScheduleAccountingPeriod } from './financeUtils';
import {
  type BrowserFileContent,
  CURRENCY_EXCEL_FORMAT,
  DATE_EXCEL_FORMAT,
  INTEGER_EXCEL_FORMAT,
  META_LABEL_STYLE,
  TEXT_EXCEL_FORMAT,
  computeColumnWidth,
  computeWrappedRowHeight,
  createWorkbookXmlEnhancementFeature,
  currencyCell,
  dateCell,
  explicitTextCell,
  formattedMoneyWidth,
  headerCell,
  integerCell,
  parseIsoDateToUtc,
  textCell,
  totalBlankCell,
  totalCurrencyCell,
  totalLabelCell,
} from './xlsxCommon';

export { CURRENCY_EXCEL_FORMAT, DATE_EXCEL_FORMAT, INTEGER_EXCEL_FORMAT, TEXT_EXCEL_FORMAT, parseIsoDateToUtc };

const CZECH_MONTHS_LOWER = [
  'leden',
  'únor',
  'březen',
  'duben',
  'květen',
  'červen',
  'červenec',
  'srpen',
  'září',
  'říjen',
  'listopad',
  'prosinec',
] as const;

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MS_PER_DAY = 86_400_000;

export interface DebtorSummaryRow {
  customerId: string;
  customerName: string;
  phone: string;
  email: string;
  variableSymbol: string;
  overdueDebtAmount: number;
  inTermDebtAmount: number;
  totalDebtAmount: number;
  overduePeriods: string;
  oldestUnpaidDueDate: string | null;
}

export interface DebtorReceivableDetailRow {
  customerId: string;
  customerName: string;
  variableSymbol: string;
  periodOrType: string;
  deviceName: string;
  deviceCode: string;
  dueDate: string;
  status: 'Po splatnosti' | 'Ve lhůtě';
  daysOverdue: number;
  prescribedAmount: number;
  adjustmentAmount: number;
  paidAmount: number;
  remainingAmount: number;
}

export interface DebtorExportTotals {
  overdue: number;
  inTerm: number;
  total: number;
  prescribed: number;
  adjustment: number;
  paid: number;
  remaining: number;
}

export interface DebtorExportModel {
  reportDate: string;
  filter: string;
  debtorRows: DebtorSummaryRow[];
  detailRows: DebtorReceivableDetailRow[];
  totals: DebtorExportTotals;
}

export interface BuildDebtorsWorkbookInput {
  customers: readonly Pick<Customer, 'id' | 'name' | 'phone' | 'email' | 'variableSymbol'>[];
  schedules: readonly PaymentSchedule[];
  devices: readonly Pick<Device, 'id' | 'name' | 'code' | 'internalCode'>[];
  reportDate: string;
  billingPeriod: string;
  filter: string;
}

export function daysOverdueAsOf(dueDate: string, reportDate: string): number {
  const due = parseIsoDateToUtc(dueDate);
  const ref = parseIsoDateToUtc(reportDate);
  if (!due || !ref) return 0;
  return Math.max(0, Math.round((ref.getTime() - due.getTime()) / MS_PER_DAY));
}

export function formatSchedulePeriodOrType(schedule: Pick<PaymentSchedule, 'period' | 'note' | 'rentalId'>): string {
  const period = (schedule.period || '').trim();
  const match = PERIOD_RE.exec(period);
  if (match) {
    const monthName = CZECH_MONTHS_LOWER[Number(match[2]) - 1];
    return `${monthName} ${match[1]}`;
  }
  const note = (schedule.note || '').trim();
  if (period === 'ODKUP') {
    if (/přímý prodej|prodej/i.test(note)) return 'Prodej zařízení';
    if (/odkup/i.test(note)) return 'Odkup zařízení';
    return schedule.rentalId ? 'Odkup zařízení' : 'Prodej zařízení';
  }
  return note || period;
}

/**
 * Formats deduplicated overdue periods/types: consecutive runs of 3+ months within the same
 * calendar year collapse to e.g. `září–listopad 2026`, while gaps and year boundaries stay separate.
 */
export function formatOverduePeriodsCompact(
  overdueSchedules: readonly Pick<PaymentSchedule, 'period' | 'note' | 'rentalId'>[],
): string {
  const monthlyPeriods = new Set<string>();
  const oneOffLabels = new Set<string>();

  for (const schedule of overdueSchedules) {
    const period = (schedule.period || '').trim();
    if (PERIOD_RE.test(period)) {
      monthlyPeriods.add(period);
    } else {
      const label = formatSchedulePeriodOrType(schedule);
      if (label) oneOffLabels.add(label);
    }
  }

  const sortedMonths = Array.from(monthlyPeriods)
    .sort()
    .map((period) => {
      const match = PERIOD_RE.exec(period)!;
      return { year: Number(match[1]), month: Number(match[2]) };
    });

  const parts: string[] = [];
  let index = 0;
  while (index < sortedMonths.length) {
    const start = sortedMonths[index];
    let end = start;
    let runLength = 1;
    while (
      index + runLength < sortedMonths.length
      && sortedMonths[index + runLength].year === end.year
      && sortedMonths[index + runLength].month === end.month + 1
    ) {
      end = sortedMonths[index + runLength];
      runLength += 1;
    }

    if (runLength === 1) {
      parts.push(`${CZECH_MONTHS_LOWER[start.month - 1]} ${start.year}`);
    } else if (runLength === 2) {
      parts.push(`${CZECH_MONTHS_LOWER[start.month - 1]} ${start.year}`);
      parts.push(`${CZECH_MONTHS_LOWER[end.month - 1]} ${end.year}`);
    } else {
      parts.push(`${CZECH_MONTHS_LOWER[start.month - 1]}–${CZECH_MONTHS_LOWER[end.month - 1]} ${start.year}`);
    }
    index += runLength;
  }

  for (const label of oneOffLabels) {
    parts.push(label);
  }

  return parts.join(', ');
}

function resolveScheduleDevice(
  schedule: PaymentSchedule,
  devicesById: ReadonlyMap<string, Pick<Device, 'id' | 'name' | 'code' | 'internalCode'>>,
): { deviceName: string; deviceCode: string } {
  const device = schedule.deviceId ? devicesById.get(schedule.deviceId) : undefined;
  const isEquipmentlessPseudoDevice = Boolean(device && !device.internalCode && schedule.rentalId && device.id === schedule.rentalId);
  const realDevice = isEquipmentlessPseudoDevice ? undefined : device;
  const deviceName = (schedule.deviceName ?? realDevice?.name ?? '').trim();
  const rawCode = (schedule.deviceCode ?? realDevice?.internalCode ?? '').trim();
  const fallbackCode = !rawCode && realDevice?.code && realDevice.code !== realDevice.id && !realDevice.code.startsWith('R-')
    ? realDevice.code.trim()
    : '';
  return {
    deviceName,
    deviceCode: rawCode || fallbackCode,
  };
}

function toCrowns(amountCents: bigint): number {
  return Number(decimal(amountCents));
}

export function buildDebtorExportModel(input: BuildDebtorsWorkbookInput): DebtorExportModel {
  const { customers, schedules, devices, reportDate, billingPeriod, filter } = input;
  const devicesById = new Map(devices.map((device) => [device.id, device]));
  const schedulesByCustomer = new Map<string, PaymentSchedule[]>();
  for (const schedule of schedules) {
    const list = schedulesByCustomer.get(schedule.customerId);
    if (list) list.push(schedule);
    else schedulesByCustomer.set(schedule.customerId, [schedule]);
  }

  const debtorRows: DebtorSummaryRow[] = [];
  const detailRows: DebtorReceivableDetailRow[] = [];

  let totalOverdueCents = 0n;
  let totalInTermCents = 0n;
  let totalDebtCents = 0n;
  let totalPrescribedCents = 0n;
  let totalAdjustmentCents = 0n;
  let totalPaidCents = 0n;
  let totalRemainingCents = 0n;

  for (const customer of customers) {
    const openSchedules = getOpenCustomerDebtSchedules(
      customer.id,
      schedulesByCustomer.get(customer.id) ?? [],
      billingPeriod,
      reportDate,
    ).sort((a, b) =>
      (a.dueDate || '').localeCompare(b.dueDate || '')
      || getScheduleAccountingPeriod(a).localeCompare(getScheduleAccountingPeriod(b))
      || a.id.localeCompare(b.id),
    );

    if (openSchedules.length === 0) continue;

    let customerOverdueCents = 0n;
    let customerInTermCents = 0n;
    let customerTotalCents = 0n;
    let oldestUnpaidDueDate: string | null = null;
    const overdueSchedulesForSummary: PaymentSchedule[] = [];

    for (const schedule of openSchedules) {
      const remainingCents = cents(schedule.remainingAmount);
      const paidCents = cents(schedule.paidAmount);
      const adjustmentCents = (schedule.adjustments ?? []).reduce((sum, item) => sum + cents(item.amount), 0n);
      const prescribedCents = cents(schedule.scheduledAmount) + adjustmentCents;

      const isOverdue = Boolean(schedule.dueDate) && schedule.dueDate < reportDate;
      const periodOrType = formatSchedulePeriodOrType(schedule);
      const { deviceName, deviceCode } = resolveScheduleDevice(schedule, devicesById);

      customerTotalCents += remainingCents;
      if (isOverdue) {
        customerOverdueCents += remainingCents;
        overdueSchedulesForSummary.push(schedule);
      } else {
        customerInTermCents += remainingCents;
      }

      if (schedule.dueDate && (!oldestUnpaidDueDate || schedule.dueDate < oldestUnpaidDueDate)) {
        oldestUnpaidDueDate = schedule.dueDate;
      }

      totalPrescribedCents += prescribedCents;
      totalAdjustmentCents += adjustmentCents;
      totalPaidCents += paidCents;
      totalRemainingCents += remainingCents;

      detailRows.push({
        customerId: customer.id,
        customerName: customer.name.trim(),
        variableSymbol: (schedule.vs || customer.variableSymbol || '').trim(),
        periodOrType,
        deviceName,
        deviceCode,
        dueDate: schedule.dueDate,
        status: isOverdue ? 'Po splatnosti' : 'Ve lhůtě',
        daysOverdue: isOverdue ? daysOverdueAsOf(schedule.dueDate, reportDate) : 0,
        prescribedAmount: toCrowns(prescribedCents),
        adjustmentAmount: toCrowns(adjustmentCents),
        paidAmount: toCrowns(paidCents),
        remainingAmount: toCrowns(remainingCents),
      });
    }

    totalOverdueCents += customerOverdueCents;
    totalInTermCents += customerInTermCents;
    totalDebtCents += customerTotalCents;

    debtorRows.push({
      customerId: customer.id,
      customerName: customer.name.trim(),
      phone: (customer.phone || '').trim(),
      email: (customer.email || '').trim(),
      variableSymbol: (customer.variableSymbol || '').trim(),
      overdueDebtAmount: toCrowns(customerOverdueCents),
      inTermDebtAmount: toCrowns(customerInTermCents),
      totalDebtAmount: toCrowns(customerTotalCents),
      overduePeriods: formatOverduePeriodsCompact(overdueSchedulesForSummary),
      oldestUnpaidDueDate,
    });
  }

  return {
    reportDate,
    filter: filter.trim(),
    debtorRows,
    detailRows,
    totals: {
      overdue: toCrowns(totalOverdueCents),
      inTerm: toCrowns(totalInTermCents),
      total: toCrowns(totalDebtCents),
      prescribed: toCrowns(totalPrescribedCents),
      adjustment: toCrowns(totalAdjustmentCents),
      paid: toCrowns(totalPaidCents),
      remaining: toCrowns(totalRemainingCents),
    },
  };
}

export function buildDebtorsWorkbook<FileContent = BrowserFileContent>(input: BuildDebtorsWorkbookInput): {
  model: DebtorExportModel;
  sheets: Sheet<FileContent>[];
  options: Options<FileContent>;
} {
  const model = buildDebtorExportModel(input);
  const { debtorRows, detailRows, totals, reportDate, filter } = model;

  const sheet1Columns = [
    { width: computeColumnWidth(['Zákazník', 'Datum sestavy', 'Celkem', ...debtorRows.map((r) => r.customerName)], 28, 60) },
    { width: computeColumnWidth(['Telefon', '28.11.2026', ...debtorRows.map((r) => r.phone)], 18, 28) },
    { width: computeColumnWidth(['E-mail', ...debtorRows.map((r) => r.email)], 24, 42) },
    { width: computeColumnWidth(['Variabilní symbol', ...debtorRows.map((r) => r.variableSymbol)], 19, 26) },
    { width: computeColumnWidth(['Po splatnosti', '0'.repeat(formattedMoneyWidth(totals.overdue)), ...debtorRows.map((r) => '0'.repeat(formattedMoneyWidth(r.overdueDebtAmount)))], 18, 24) },
    { width: computeColumnWidth(['Ve lhůtě', '0'.repeat(formattedMoneyWidth(totals.inTerm)), ...debtorRows.map((r) => '0'.repeat(formattedMoneyWidth(r.inTermDebtAmount)))], 16, 22) },
    { width: computeColumnWidth(['Celkem k úhradě', '0'.repeat(formattedMoneyWidth(totals.total)), ...debtorRows.map((r) => '0'.repeat(formattedMoneyWidth(r.totalDebtAmount)))], 19, 24) },
    { width: computeColumnWidth(['Období po splatnosti', ...debtorRows.map((r) => r.overduePeriods)], 28, 52) },
    { width: 26 },
  ];

  const sheet1Header: Row = [
    headerCell('Zákazník', 'left'),
    headerCell('Telefon', 'left'),
    headerCell('E-mail', 'left'),
    headerCell('Variabilní symbol', 'left'),
    headerCell('Po splatnosti', 'right'),
    headerCell('Ve lhůtě', 'right'),
    headerCell('Celkem k úhradě', 'right'),
    headerCell('Období po splatnosti', 'left'),
    headerCell('Nejstarší neuhrazená splatnost', 'center'),
  ];

  const sheet1FilterWidth = sheet1Columns.slice(1).reduce((sum, col) => sum + col.width, 0);
  const sheet1Data: SheetData = [
    [
      { ...META_LABEL_STYLE, type: String, value: 'Datum sestavy', height: 20 },
      dateCell(reportDate, { align: 'left' }),
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Filtr', height: filter ? computeWrappedRowHeight([{ text: filter, width: sheet1FilterWidth }], 20, 15) : 20 },
      filter ? textCell(filter, { align: 'left', wrap: true, columnSpan: 8 }) : null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [],
    sheet1Header,
    ...debtorRows.map((row): Row => {
      const rowHeight = computeWrappedRowHeight(
        [
          { text: row.customerName, width: sheet1Columns[0].width },
          { text: row.overduePeriods, width: sheet1Columns[7].width },
        ],
        20,
        15,
      );
      return [
        textCell(row.customerName, { wrap: true, height: rowHeight }),
        explicitTextCell(row.phone),
        textCell(row.email),
        explicitTextCell(row.variableSymbol),
        currencyCell(row.overdueDebtAmount),
        currencyCell(row.inTermDebtAmount),
        currencyCell(row.totalDebtAmount, { fontWeight: 'bold' }),
        textCell(row.overduePeriods, { wrap: true }),
        dateCell(row.oldestUnpaidDueDate),
      ];
    }),
    [
      totalLabelCell('Celkem'),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalCurrencyCell(totals.overdue),
      totalCurrencyCell(totals.inTerm),
      totalCurrencyCell(totals.total),
      totalBlankCell(),
      totalBlankCell(),
    ],
  ];

  const sheet2Columns = [
    { width: computeColumnWidth(['Zákazník', 'Celkem', ...detailRows.map((r) => r.customerName)], 28, 60) },
    { width: computeColumnWidth(['Variabilní symbol', ...detailRows.map((r) => r.variableSymbol)], 19, 26) },
    { width: computeColumnWidth(['Období / typ pohledávky', ...detailRows.map((r) => r.periodOrType)], 24, 36) },
    { width: computeColumnWidth(['Zařízení', ...detailRows.map((r) => r.deviceName)], 24, 44) },
    { width: computeColumnWidth(['Evidenční kód', ...detailRows.map((r) => r.deviceCode)], 16, 24) },
    { width: 17 },
    { width: 16 },
    { width: 18 },
    { width: computeColumnWidth(['Předepsaná částka', '0'.repeat(formattedMoneyWidth(totals.prescribed)), ...detailRows.map((r) => '0'.repeat(formattedMoneyWidth(r.prescribedAmount)))], 20, 25) },
    { width: computeColumnWidth(['Sleva / odpis', '0'.repeat(formattedMoneyWidth(totals.adjustment)), ...detailRows.map((r) => '0'.repeat(formattedMoneyWidth(r.adjustmentAmount)))], 17, 22) },
    { width: computeColumnWidth(['Započtené úhrady', '0'.repeat(formattedMoneyWidth(totals.paid)), ...detailRows.map((r) => '0'.repeat(formattedMoneyWidth(r.paidAmount)))], 20, 25) },
    { width: computeColumnWidth(['Zbývá k úhradě', '0'.repeat(formattedMoneyWidth(totals.remaining)), ...detailRows.map((r) => '0'.repeat(formattedMoneyWidth(r.remainingAmount)))], 19, 25) },
  ];

  const sheet2Header: Row = [
    headerCell('Zákazník', 'left'),
    headerCell('Variabilní symbol', 'left'),
    headerCell('Období / typ pohledávky', 'left'),
    headerCell('Zařízení', 'left'),
    headerCell('Evidenční kód', 'left'),
    headerCell('Datum splatnosti', 'center'),
    headerCell('Stav', 'center'),
    headerCell('Dní po splatnosti', 'right'),
    headerCell('Předepsaná částka', 'right'),
    headerCell('Sleva / odpis', 'right'),
    headerCell('Započtené úhrady', 'right'),
    headerCell('Zbývá k úhradě', 'right'),
  ];

  const sheet2Data: SheetData = [
    sheet2Header,
    ...detailRows.map((row): Row => {
      const rowHeight = computeWrappedRowHeight(
        [
          { text: row.customerName, width: sheet2Columns[0].width },
          { text: row.periodOrType, width: sheet2Columns[2].width },
          { text: row.deviceName, width: sheet2Columns[3].width },
        ],
        20,
        15,
      );
      return [
        textCell(row.customerName, { wrap: true, height: rowHeight }),
        explicitTextCell(row.variableSymbol),
        textCell(row.periodOrType, { wrap: true }),
        textCell(row.deviceName, { wrap: true }),
        explicitTextCell(row.deviceCode),
        dateCell(row.dueDate),
        textCell(row.status, {
          align: 'center',
          ...(row.status === 'Po splatnosti'
            ? { textColor: '#B91C1C', fontWeight: 'bold' as const }
            : { textColor: '#334155' }),
        }),
        integerCell(row.daysOverdue),
        currencyCell(row.prescribedAmount),
        currencyCell(row.adjustmentAmount),
        currencyCell(row.paidAmount),
        currencyCell(row.remainingAmount, { fontWeight: 'bold' }),
      ];
    }),
    [
      totalLabelCell('Celkem'),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalCurrencyCell(totals.prescribed),
      totalCurrencyCell(totals.adjustment),
      totalCurrencyCell(totals.paid),
      totalCurrencyCell(totals.remaining),
    ],
  ];

  const sheet1FilterEndRow = Math.max(4, 4 + debtorRows.length);
  const sheet2FilterEndRow = Math.max(1, 1 + detailRows.length);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: 'Dlužníci',
      data: sheet1Data,
      columns: sheet1Columns,
      stickyRowsCount: 4,
      dateFormat: DATE_EXCEL_FORMAT,
    },
    {
      sheet: 'Rozpis pohledávek',
      data: sheet2Data,
      columns: sheet2Columns,
      stickyRowsCount: 1,
      dateFormat: DATE_EXCEL_FORMAT,
    },
  ];

  const options: Options<FileContent> = {
    fontFamily: 'Calibri',
    fontSize: 11,
    features: [
      createWorkbookXmlEnhancementFeature<FileContent>([
        `A4:I${sheet1FilterEndRow}`,
        `A1:L${sheet2FilterEndRow}`,
      ]),
    ],
  };

  return { model, sheets, options };
}
