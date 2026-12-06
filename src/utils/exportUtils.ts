import { todayInPrague } from '../../server/src/shared/dates';
import { formatRealIco } from '../../server/src/shared/ico';
import { getScheduleAccountingPeriod, isCurrentDebtSchedule, isPayableSchedule } from './financeUtils';
import { formatDate, formatPeriod } from './formatters';
import { hideInternalIds, paymentConfirmationNumber, storedPaymentDocumentNumber } from './paymentPresentation';
import { getPaymentDisplayNote } from './paymentUtils';
import { statusPresentation } from './statusPresentation';
import { BankTransaction, Customer, Device, PaymentSchedule } from '../types';

function parseCalendarDateUtc(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    !Number.isFinite(utc) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

function formatWholeCrownsCsv(amount: number): string {
  return String(Math.round(Number.isFinite(amount) ? amount : 0));
}

function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Calculates days overdue relative to a calendar reference date (default: today in Europe/Prague).
 */
export function getDaysOverdue(dueDateStr: string, referenceDateStr?: string): number {
  const dueUtc = parseCalendarDateUtc(dueDateStr);
  const refUtc = parseCalendarDateUtc(referenceDateStr ?? todayInPrague());
  if (dueUtc === null || refUtc === null) return 0;
  const diffDays = Math.floor((refUtc - dueUtc) / 86_400_000);
  return Math.max(0, diffDays);
}

/**
 * Formats a Czech date YYYY-MM-DD -> DD. MM. YYYY
 */
export const formatCzechDate = (value?: string) => formatDate(value, '');

/**
 * Formats a period string YYYY-MM -> Month Year
 */
export const formatPeriodName = formatPeriod;

/**
 * Calculates next or previous period string (e.g. '2026-09' + 1 -> '2026-10')
 */
export function getNextPeriod(period: string, step = 1): string {
  const [yearStr, monthStr] = period.split('-');
  let year = parseInt(yearStr, 10) || 2026;
  let month = parseInt(monthStr, 10) || 9;

  month += step;
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export interface DebtorExportRow {
  customerName: string;
  ic: string;
  contactPerson: string;
  phone: string;
  email: string;
  device: string;
  period: string;
  remainingAmount: number;
  dueDate: string;
  daysOverdue: number;
  vs: string;
  bankAccount: string;
}

/**
 * Generates an array of debtor rows from schedules, customers (including archived), and devices.
 */
export function generateDebtorRows(
  schedules: PaymentSchedule[],
  customers: Customer[],
  devices: Device[],
  options?: {
    minDaysOverdue?: number;
    customerId?: string;
    referenceDate?: string;
  }
): DebtorExportRow[] {
  const minDays = options?.minDaysOverdue ?? 0;
  const targetCustId = options?.customerId;
  const referenceDate = options?.referenceDate ?? todayInPrague();
  const maxPeriod = referenceDate.slice(0, 7);

  // Filter only schedules with payable debt within the billing horizon and overdue condition
  const overdueSchedules = schedules.filter((s) => {
    if (!isPayableSchedule(s)) return false;
    if (options?.referenceDate) {
      if (getScheduleAccountingPeriod(s) > maxPeriod) return false;
    } else if (!isCurrentDebtSchedule(s)) {
      return false;
    }
    if (targetCustId && s.customerId !== targetCustId) return false;

    const days = getDaysOverdue(s.dueDate, referenceDate);
    if (minDays > 0) {
      return days >= minDays;
    }
    return days > 0;
  });

  return overdueSchedules
    .map((sch) => {
      const cust = customers.find((c) => c.id === sch.customerId);
      const dev = devices.find((d) => d.id === sch.deviceId);
      const days = getDaysOverdue(sch.dueDate, referenceDate);

      const deviceLabel = dev
        ? `${dev.code ? `[${dev.code}] ` : ''}${dev.name}`
        : sch.deviceCode || sch.deviceName
          ? `${sch.deviceCode ? `[${sch.deviceCode}] ` : ''}${sch.deviceName || ''}`.trim()
          : 'Neuvedeno';

      const mainAccRaw = cust
        ? (cust.bankAccounts && cust.bankAccounts[0]) || cust.bankAccount || ''
        : '';
      const mainAccount = typeof mainAccRaw === 'string' ? mainAccRaw : (mainAccRaw?.account || '');

      return {
        customerName: cust?.name || sch.customerName || 'Neznámý zákazník',
        ic: formatRealIco(cust?.ic || cust?.ico) || '',
        contactPerson: cust?.contactPerson || '',
        phone: cust?.phone || '',
        email: cust?.email || '',
        device: deviceLabel,
        period: formatPeriodName(sch.period),
        remainingAmount: Math.round(sch.remainingAmount),
        dueDate: formatCzechDate(sch.dueDate),
        daysOverdue: days,
        vs: sch.vs,
        bankAccount: mainAccount,
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);
}

/**
 * Escapes a cell value for CSV with Excel/spreadsheet formula-injection protection.
 */
export function escapeCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '""';
  const str = String(val);
  const safe = /^[=+\-@\t\r]|^\s+[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildDebtorsCsvContent(
  schedules: PaymentSchedule[],
  customers: Customer[],
  devices: Device[],
  options?: {
    minDaysOverdue?: number;
    customerId?: string;
    filenamePrefix?: string;
    referenceDate?: string;
  }
): { content: string; rows: DebtorExportRow[]; rowCount: number; totalDebt: number; filename: string } {
  const rows = generateDebtorRows(schedules, customers, devices, options);

  const headers = [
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
  ];

  const csvLines: string[] = [headers.map(escapeCsvCell).join(';')];
  let totalDebt = 0;

  rows.forEach((r) => {
    totalDebt += r.remainingAmount;
    const line = [
      escapeCsvCell(r.customerName),
      escapeCsvCell(r.ic),
      escapeCsvCell(r.contactPerson),
      escapeCsvCell(r.phone),
      escapeCsvCell(r.email),
      escapeCsvCell(r.device),
      escapeCsvCell(r.period),
      formatWholeCrownsCsv(r.remainingAmount),
      escapeCsvCell(r.dueDate),
      String(Math.max(0, Math.trunc(r.daysOverdue))),
      escapeCsvCell(r.vs),
      escapeCsvCell(r.bankAccount),
    ].join(';');
    csvLines.push(line);
  });

  const dateStamp = options?.referenceDate || todayInPrague();
  const prefix = options?.filenamePrefix || 'prehled_dluzniku';
  const filename = `${prefix}_${dateStamp}.csv`;

  return {
    content: `\uFEFF${csvLines.join('\r\n')}`,
    rows,
    rowCount: rows.length,
    totalDebt,
    filename,
  };
}

/**
 * Generates and triggers download of a CSV file for debtors / reminders.
 */
export function downloadDebtorsCsv(
  schedules: PaymentSchedule[],
  customers: Customer[],
  devices: Device[],
  options?: {
    minDaysOverdue?: number;
    customerId?: string;
    filenamePrefix?: string;
    referenceDate?: string;
  }
): { rowCount: number; totalDebt: number; filename: string } {
  const { content, rowCount, totalDebt, filename } = buildDebtorsCsvContent(schedules, customers, devices, options);
  triggerCsvDownload(content, filename);
  return { rowCount, totalDebt, filename };
}

export interface PaymentExportRow {
  date: string;
  documentNumber: string;
  paymentMethod: string;
  payerName: string;
  ic: string;
  vs: string;
  amount: number;
  allocatedAmount: number;
  creditedAmount: number;
  status: string;
  note: string;
}

/**
 * Generates accounting export rows from transactions and customers (including archived).
 */
export function generatePaymentExportRows(
  transactions: BankTransaction[],
  customers: Customer[]
): PaymentExportRow[] {
  return transactions.map((tx) => {
    const activeAllocs = (tx.allocations || []).filter((a) => Boolean(a) && !a.cancelledAt);
    const hasConfirmedCustomerLink =
      activeAllocs.length > 0
      || (tx.creditAmount ?? 0) > 0
      || (tx.status !== 'unassigned' && tx.status !== 'requires_confirmation');
    const customerIds: string[] = [];
    if (hasConfirmedCustomerLink && tx.customerId) customerIds.push(tx.customerId);
    for (const alloc of activeAllocs) {
      if (alloc?.customerId && !customerIds.includes(alloc.customerId)) {
        customerIds.push(alloc.customerId);
      }
    }

    const linkedCustomers = customerIds
      .map((id) => customers.find((c) => c.id === id))
      .filter((c): c is Customer => Boolean(c));
    const primaryCust = linkedCustomers[0];
    const isCash = tx.paymentType === 'cash';

    const documentNumber = isCash
      ? (storedPaymentDocumentNumber(tx) || '')
      : (storedPaymentDocumentNumber(tx) || paymentConfirmationNumber(tx) || '');

    const paymentMethod = isCash ? 'Hotovost' : 'Bankovní převod';

    const uniqueCustomerNames = [...new Set(linkedCustomers.map((c) => c.name).filter(Boolean))];
    const payerName = isCash
      ? (tx.receiptSnapshot?.payerName || primaryCust?.name || tx.payerDisplayName || 'Hotovostní úhrada')
      : (uniqueCustomerNames.length > 0
        ? uniqueCustomerNames.join(', ')
        : (tx.payerDisplayName || tx.counterAccountName || tx.counterAccount || ''));

    const uniqueCustomerIcos = [...new Set(linkedCustomers.map((c) => formatRealIco(c.ic || c.ico)).filter(Boolean))];
    const ic = formatRealIco(tx.receiptSnapshot?.payerIc) || uniqueCustomerIcos.join(', ') || '';

    const isCancelled = tx.status === 'cancelled';
    const allocatedAmount = isCancelled
      ? 0
      : Math.round(
          (tx.allocations || [])
            .filter((a) => Boolean(a) && !a.cancelledAt)
            .reduce((sum, a) => sum + a.amount, 0),
        );
    const creditedAmount = isCancelled ? 0 : Math.round(tx.creditAmount ?? 0);

    const baseStatus = statusPresentation.transaction[tx.status]?.label || tx.status;
    const cleanReason = tx.cancellationNote?.trim() ? hideInternalIds(tx.cancellationNote.trim()) : '';
    const status = isCancelled
      ? (cleanReason ? `Stornováno – ${cleanReason}` : 'Stornováno')
      : baseStatus;

    let note = '';
    if (isCancelled) {
      const rawClientNote = tx.clientNote?.trim() || tx.message?.trim() || '';
      note = rawClientNote ? hideInternalIds(rawClientNote) : '';
    } else {
      const rawDisplay = getPaymentDisplayNote(tx);
      note = rawDisplay === '—' ? '' : rawDisplay;
    }

    return {
      date: formatCzechDate(tx.date),
      documentNumber,
      paymentMethod,
      payerName,
      ic,
      vs: tx.vs || '',
      amount: Math.round(tx.amount),
      allocatedAmount,
      creditedAmount,
      status,
      note,
    };
  });
}

export function buildPaymentsCsvContent(
  transactions: BankTransaction[],
  customers: Customer[],
  options?: {
    periodLabel?: string;
    filenamePrefix?: string;
    referenceDate?: string;
  }
): { content: string; rows: PaymentExportRow[]; rowCount: number; totalAmount: number; filename: string } {
  const rows = generatePaymentExportRows(transactions, customers);

  const headers = [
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
  ];

  const csvLines: string[] = [headers.map(escapeCsvCell).join(';')];
  let totalAmount = 0;

  rows.forEach((r, index) => {
    if (transactions[index]?.status !== 'cancelled') {
      totalAmount += r.amount;
    }
    const line = [
      escapeCsvCell(r.date),
      escapeCsvCell(r.documentNumber),
      escapeCsvCell(r.paymentMethod),
      escapeCsvCell(r.payerName),
      escapeCsvCell(r.ic),
      escapeCsvCell(r.vs),
      formatWholeCrownsCsv(r.amount),
      formatWholeCrownsCsv(r.allocatedAmount),
      formatWholeCrownsCsv(r.creditedAmount),
      escapeCsvCell(r.status),
      escapeCsvCell(r.note),
    ].join(';');
    csvLines.push(line);
  });

  const rawPeriod = options?.periodLabel?.trim() || 'vse';
  const periodSlug = rawPeriod.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'vse';
  const dateStamp = options?.referenceDate || todayInPrague();
  const prefix = options?.filenamePrefix || 'prehled_plateb';
  const filename = `${prefix}_${periodSlug}_${dateStamp}.csv`;

  return {
    content: `\uFEFF${csvLines.join('\r\n')}`,
    rows,
    rowCount: rows.length,
    totalAmount,
    filename,
  };
}

export function downloadPaymentsCsv(
  transactions: BankTransaction[],
  customers: Customer[],
  options?: {
    periodLabel?: string;
    filenamePrefix?: string;
    referenceDate?: string;
  }
): { rowCount: number; totalAmount: number; filename: string } {
  const { content, rowCount, totalAmount, filename } = buildPaymentsCsvContent(transactions, customers, options);
  triggerCsvDownload(content, filename);
  return { rowCount, totalAmount, filename };
}
