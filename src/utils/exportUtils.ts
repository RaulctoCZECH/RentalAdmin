import { PaymentSchedule, Customer, Device } from '../types';

/**
 * Calculates days overdue relative to a reference date (default: 2026-09-01)
 */
export function getDaysOverdue(dueDateStr: string, referenceDateStr?: string): number {
  if (!dueDateStr) return 0;
  const due = new Date(dueDateStr);
  const ref = referenceDateStr ? new Date(referenceDateStr) : new Date(new Date().toLocaleDateString('en-CA'));
  const diffTime = ref.getTime() - due.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Formats a Czech date YYYY-MM-DD -> DD.MM.YYYY
 */
export function formatCzechDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

/**
 * Formats a period string YYYY-MM -> Month Year (e.g. '08/2026 (Srpen 2026)')
 */
export function formatPeriodName(periodStr: string): string {
  if (!periodStr) return '';
  if (periodStr === 'ODKUP') return 'Odkup (jednorázově)';
  const [year, month] = periodStr.split('-');
  const monthNames: { [key: string]: string } = {
    '01': 'Leden',
    '02': 'Únor',
    '03': 'Březen',
    '04': 'Duben',
    '05': 'Květen',
    '06': 'Červen',
    '07': 'Červenec',
    '08': 'Srpen',
    '09': 'Září',
    '10': 'Říjen',
    '11': 'Listopad',
    '12': 'Prosinec',
  };
  const name = monthNames[month] || month;
  return `${month}/${year} (${name} ${year})`;
}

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
 * Generates an array of debtor rows from schedules, customers, and devices
 */
export function generateDebtorRows(
  schedules: PaymentSchedule[],
  customers: Customer[],
  devices: Device[],
  options?: {
    minDaysOverdue?: number;
    customerId?: string;
  }
): DebtorExportRow[] {
  const minDays = options?.minDaysOverdue ?? 0;
  const targetCustId = options?.customerId;

  // Filter only schedules with debt and overdue condition
  const overdueSchedules = schedules.filter((s) => {
    if (s.status === 'paid' || s.remainingAmount <= 0) return false;
    if (targetCustId && s.customerId !== targetCustId) return false;

    const days = getDaysOverdue(s.dueDate);
    if (minDays > 0) {
      return days >= minDays;
    }
    return s.status === 'overdue' || days > 0;
  });

  return overdueSchedules
    .map((sch) => {
      const cust = customers.find((c) => c.id === sch.customerId);
      const dev = devices.find((d) => d.id === sch.deviceId);
      const days = getDaysOverdue(sch.dueDate);

      const deviceLabel = dev
        ? `${dev.code ? `[${dev.code}] ` : ''}${dev.name}`
        : sch.deviceId;

      const mainAccRaw = cust
        ? (cust.bankAccounts && cust.bankAccounts[0]) || cust.bankAccount || ''
        : '';
      const mainAccount = typeof mainAccRaw === 'string' ? mainAccRaw : (mainAccRaw?.account || '');

      return {
        customerName: cust?.name || 'Neznámý zákazník',
        ic: cust?.ic || '',
        contactPerson: cust?.contactPerson || '',
        phone: cust?.phone || '',
        email: cust?.email || '',
        device: deviceLabel,
        period: formatPeriodName(sch.period),
        remainingAmount: sch.remainingAmount,
        dueDate: formatCzechDate(sch.dueDate),
        daysOverdue: days,
        vs: sch.vs,
        bankAccount: mainAccount,
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue); // Sorted by most overdue first
}

/**
 * Escapes a cell value for CSV (handles quotes, semicolons, and newlines)
 */
function escapeCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '""';
  const str = String(val);
  if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return `"${str}"`;
}

/**
 * Generates and triggers download of a CSV file for debtors / reminders
 */
export function downloadDebtorsCsv(
  schedules: PaymentSchedule[],
  customers: Customer[],
  devices: Device[],
  options?: {
    minDaysOverdue?: number;
    customerId?: string;
    filenamePrefix?: string;
  }
): { rowCount: number; totalDebt: number } {
  const rows = generateDebtorRows(schedules, customers, devices, options);

  const headers = [
    'Název zákazníka',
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

  const csvLines: string[] = [];
  // Add header line
  csvLines.push(headers.map(escapeCsvCell).join(';'));

  let totalDebt = 0;

  // Add data lines
  rows.forEach((r) => {
    totalDebt += r.remainingAmount;
    const line = [
      escapeCsvCell(r.customerName),
      escapeCsvCell(r.contactPerson),
      escapeCsvCell(r.phone),
      escapeCsvCell(r.email),
      escapeCsvCell(r.device),
      escapeCsvCell(r.period),
      r.remainingAmount.toString(), // numeric without quotes for easy excel calculation
      escapeCsvCell(r.dueDate),
      r.daysOverdue.toString(),
      escapeCsvCell(r.vs),
      escapeCsvCell(r.bankAccount),
    ].join(';');
    csvLines.push(line);
  });

  // UTF-8 BOM for Czech diacritics in Excel
  const bom = '\uFEFF';
  const csvContent = bom + csvLines.join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const now = new Date();
  const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = options?.filenamePrefix || 'Prehled_dluzniku_TECH_RENT';
  const filename = `${prefix}_${dateStamp}.csv`;

  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    rowCount: rows.length,
    totalDebt,
  };
}
