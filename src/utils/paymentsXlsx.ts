import type { Options, Row, Sheet, SheetData } from 'write-excel-file/browser';
import { pragueDateFromTimestamp } from '../../server/src/shared/dates';
import { cents, decimal } from '../../server/src/shared/money';
import type { BankTransaction, CashRefund, Customer, Device, PaymentSchedule } from '../types';
import { formatDate } from './formatters';
import { getPaymentDisplayNote } from './paymentUtils';
import { canPairPayment, hideInternalIds, storedPaymentDocumentNumber } from './paymentPresentation';
import { matchesSearch } from './search';
import { statusPresentation } from './statusPresentation';
import { sortRows } from '../hooks/useTableSort';
import {
  type BrowserFileContent,
  DATE_EXCEL_FORMAT,
  HEADER_STYLE,
  META_LABEL_STYLE,
  SUBTOTAL_STYLE,
  SUMMARY_MUTED_STYLE,
  SUMMARY_ROW_STYLE,
  computeColumnWidth,
  computeWrappedRowHeight,
  createWorkbookXmlEnhancementFeature,
  currencyCell,
  dateCell,
  explicitTextCell,
  formattedMoneyWidth,
  headerCell,
  integerCell,
  textCell,
} from './xlsxCommon';

export type PaymentsExportTab = 'all' | 'pending' | 'paired' | 'partial' | 'cancelled';

export interface PaymentsSortSpec {
  key: 'date' | 'amount' | 'payer';
  direction: 'asc' | 'desc';
}

export interface PaymentsFilterInput {
  transactions: readonly BankTransaction[];
  refunds: readonly CashRefund[];
  customers: readonly Customer[];
  devices: readonly Device[];
  schedules: readonly PaymentSchedule[];
  selectedMonth: string; // 'all' or 'YYYY-MM'
  activeTab: PaymentsExportTab;
  filterMethod: string; // 'all' | 'bank' | 'cash'
  searchTerm: string;
  paymentSort: PaymentsSortSpec;
}

export interface BuildPaymentsWorkbookInput extends PaymentsFilterInput {
  reportDate: string;
  formatPeriod: (period: string) => string;
}

export interface PaymentMovementExportRow {
  kind: 'transaction' | 'refund';
  sortAmount: number;
  sortPayer: string;
  date: string;
  customerOrPayer: string;
  variableSymbol: string;
  movementType: string;
  methodLabel: 'Bankovní převod' | 'Hotovost';
  amount: number;
  pairingStatus: string;
  documentNumber: string;
  note: string;
  isCancelled: boolean;
}

export interface PaymentDocumentExportRow {
  key: string;
  documentNumber: string;
  documentType: 'PPD' | 'VPD';
  issueDate: string;
  customerName: string;
  amount: number;
  status: 'Platný' | 'Stornováno';
  cancelledDate: string | null;
  referenceNote: string;
  sortOrderDate: string;
}

export interface PaymentsExportTotals {
  validBankCount: number;
  validBankAmount: number;
  validCashInCount: number;
  validCashInAmount: number;
  validCashOutCount: number;
  validCashOutAmount: number; // positive magnitude
  netCashCount: number;
  netCashAmount: number; // cashIn - cashOut
  validTotalCount: number;
  validTotalAmount: number; // bank + cashIn - cashOut
  cancelledCashCount: number;
  cancelledCashAmount: number;
  docValidPpdCount: number;
  docValidPpdAmount: number;
  docValidVpdCount: number;
  docValidVpdAmount: number;
  docCancelledPpdCount: number;
  docCancelledPpdAmount: number;
}

export interface PaymentsExportModel {
  reportDate: string;
  effectiveMonth: string;
  filterDescription: string;
  movementSelectionRule: string;
  documentSelectionRule: string;
  movementRows: PaymentMovementExportRow[];
  documentRows: PaymentDocumentExportRow[];
  totals: PaymentsExportTotals;
}

function toCrowns(amountCents: bigint): number {
  return Number(decimal(amountCents));
}

export function paymentCustomerRecord(
  tx: Pick<BankTransaction, 'customerId' | 'allocations'>,
  customers: readonly Customer[],
): Customer | undefined {
  return customers.find((customer) => customer.id === (tx.customerId || tx.allocations[0]?.customerId));
}

export function paymentIdentitySortKey(tx: BankTransaction, customers: readonly Customer[]): string {
  const customer = paymentCustomerRecord(tx, customers);
  if (tx.paymentType === 'cash') return tx.receiptSnapshot?.payerName || customer?.name || tx.payerDisplayName || '';
  return tx.counterAccountName || tx.counterAccount || '';
}

function matchesTransactionSearch(
  tx: BankTransaction,
  searchTerm: string,
  customers: readonly Customer[],
  devices: readonly Device[],
  schedules: readonly PaymentSchedule[],
): boolean {
  if (!searchTerm) return true;
  const directCustomer = customers.find((c) => c.id === tCustomerId(tx));
  const allocCustomers = (tx.allocations || []).map((a) => customers.find((c) => c.id === a.customerId)?.name);
  const allocDevices = (tx.allocations || []).flatMap((a) => {
    const dev = devices.find((d) => d.id === a.deviceId);
    return [dev?.name, dev?.code];
  });
  const allocSchedules = (tx.allocations || []).flatMap((a) => {
    const sch = schedules.find((s) => s.id === a.paymentScheduleId);
    return [sch?.period, sch?.vs];
  });
  return matchesSearch(
    searchTerm,
    tx.counterAccount,
    tx.counterAccountName,
    tx.vs,
    tx.clientNote,
    tx.message,
    tx.systemNote,
    tx.cancellationNote,
    tx.pairingReason,
    tx.receiptNumber,
    tx.receiptSnapshot?.payerName,
    tx.payerDisplayName,
    directCustomer?.name,
    ...allocCustomers,
    ...allocDevices,
    ...allocSchedules,
    tx.amount,
  );
}

function tCustomerId(tx: BankTransaction): string | undefined {
  return tx.customerId;
}

function matchesRefundSearch(
  refund: CashRefund,
  searchTerm: string,
  customers: readonly Customer[],
): boolean {
  if (!searchTerm) return true;
  const customer = customers.find((c) => c.id === refund.customerId);
  return matchesSearch(
    searchTerm,
    refund.receiptNumber,
    refund.receiptSnapshot?.payerName,
    refund.payerDisplayName,
    customer?.name,
    customer?.variableSymbol,
    refund.note,
    refund.amount,
    'VPD',
    'Hotovost',
  );
}

function matchesTransactionMethodAndTab(
  tx: BankTransaction,
  activeTab: PaymentsExportTab,
  filterMethod: string,
): boolean {
  if (filterMethod === 'bank' && tx.paymentType === 'cash') return false;
  if (filterMethod === 'cash' && tx.paymentType !== 'cash') return false;
  if (activeTab === 'pending' && !canPairPayment(tx)) return false;
  if (activeTab === 'paired' && tx.status !== 'paired') return false;
  if (activeTab === 'partial' && tx.status !== 'partially_allocated') return false;
  if (activeTab === 'cancelled' && tx.status !== 'cancelled') return false;
  return true;
}

export function filterTransactionsForView(input: Omit<PaymentsFilterInput, 'refunds'>): {
  effectiveMonth: string;
  filteredTransactions: BankTransaction[];
  sortedTransactions: BankTransaction[];
} {
  const { transactions, customers, devices, schedules, selectedMonth, activeTab, filterMethod, searchTerm, paymentSort } = input;
  const effectiveMonth = activeTab === 'pending' ? 'all' : selectedMonth;
  const sourceTransactions = effectiveMonth === 'all'
    ? transactions
    : transactions.filter((transaction) => transaction.date.slice(0, 7) === effectiveMonth);

  const filteredTransactions = sourceTransactions
    .filter((tx) => matchesTransactionMethodAndTab(tx, activeTab, filterMethod))
    .filter((tx) => matchesTransactionSearch(tx, searchTerm, customers, devices, schedules))
    .sort((a, b) => b.date.localeCompare(a.date));

  const sortedTransactions = sortRows(filteredTransactions, paymentSort, {
    date: (t) => t.date,
    amount: (t) => t.amount,
    payer: (t) => paymentIdentitySortKey(t, customers),
  });

  return { effectiveMonth, filteredTransactions, sortedTransactions };
}

function resolveTransactionCustomerLabel(tx: BankTransaction, customers: readonly Customer[]): string {
  const activeAllocs = (tx.allocations || []).filter((a) => !a.cancelledAt);
  const hasConfirmedLink =
    activeAllocs.length > 0
    || (tx.creditAmount ?? 0) > 0
    || (tx.status !== 'unassigned' && tx.status !== 'requires_confirmation');
  const directCustomer = hasConfirmedLink ? customers.find((c) => c.id === tx.customerId) : undefined;
  const allocCustomerNames = Array.from(
    new Set(
      activeAllocs
        .map((a) => customers.find((c) => c.id === a.customerId)?.name?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  );
  if (tx.paymentType === 'cash') {
    return (
      tx.receiptSnapshot?.payerName?.trim()
      || directCustomer?.name?.trim()
      || allocCustomerNames.join(', ')
      || tx.payerDisplayName?.trim()
      || ''
    );
  }
  return (
    directCustomer?.name?.trim()
    || allocCustomerNames.join(', ')
    || tx.payerDisplayName?.trim()
    || tx.counterAccountName?.trim()
    || tx.counterAccount?.trim()
    || ''
  );
}

function resolveTransactionVs(
  tx: BankTransaction,
  customers: readonly Customer[],
  schedules: readonly PaymentSchedule[],
): string {
  const direct = (tx.vs || '').trim();
  if (direct) return direct;
  const snapshotSymbols = Array.from(
    new Set((tx.receiptSnapshot?.items || []).map((item) => (item.vs || '').trim()).filter(Boolean)),
  );
  if (snapshotSymbols.length > 0) return snapshotSymbols.join(', ');
  const scheduleSymbols = Array.from(
    new Set(
      (tx.allocations || [])
        .map((a) => schedules.find((s) => s.id === a.paymentScheduleId)?.vs?.trim() || '')
        .filter(Boolean),
    ),
  );
  if (scheduleSymbols.length > 0) return scheduleSymbols.join(', ');
  const customer = paymentCustomerRecord(tx, customers);
  return (customer?.variableSymbol || '').trim();
}

function resolveTransactionMovementNote(tx: BankTransaction, cancelledDate: string): string {
  if (tx.status === 'cancelled') {
    const dateLabel = cancelledDate ? formatDate(cancelledDate, '') : '';
    const reason = hideInternalIds(tx.cancellationNote || getPaymentDisplayNote(tx));
    const reasonSuffix = reason && reason !== '—' ? ` – ${reason}` : '';
    return dateLabel ? `Storno dne ${dateLabel}${reasonSuffix}` : reason === '—' ? 'Stornováno' : reason;
  }
  const activeAllocs = (tx.allocations || []).filter((a) => Boolean(a) && !a.cancelledAt);
  const splitPrefix = activeAllocs.length > 1 ? `Rozděleno na ${activeAllocs.length} předpisů` : '';
  const rawNote = hideInternalIds(getPaymentDisplayNote(tx));
  const cleanNote = rawNote === '—' ? '' : rawNote;
  const creditSuffix = (tx.creditAmount ?? 0) > 0 && activeAllocs.length > 0
    ? `přeplatek do kreditu ${tx.creditAmount} Kč`
    : '';
  return [splitPrefix, creditSuffix, cleanNote].filter(Boolean).join(' · ');
}

function resolveDocumentCancellationLink(
  tx: BankTransaction,
  documentNumber: string,
  cancelledDate: string,
): string {
  const issueDateText = formatDate(tx.date, '');
  const cancelledDateText = cancelledDate ? formatDate(cancelledDate, '') : '';
  const reason = hideInternalIds(tx.cancellationNote || getPaymentDisplayNote(tx));
  const reasonSuffix = reason && reason !== '—' ? ` – ${reason}` : '';
  const sameMonth = Boolean(cancelledDate) && cancelledDate.slice(0, 7) === tx.date.slice(0, 7);
  if (sameMonth) {
    return `Storno dokladu ${documentNumber} dne ${cancelledDateText}${reasonSuffix}`;
  }
  if (cancelledDateText) {
    return `Storno dokladu ${documentNumber} z ${issueDateText} provedeno dne ${cancelledDateText}${reasonSuffix}`;
  }
  return `Storno dokladu ${documentNumber} z ${issueDateText}${reasonSuffix}`;
}

function matchesExportRefund(refund: CashRefund, month: string, input: PaymentsFilterInput) {
  return input.activeTab === 'all' && input.filterMethod !== 'bank'
    && (month === 'all' || refund.date.slice(0, 7) === month)
    && matchesRefundSearch(refund, input.searchTerm, input.customers);
}

function matchesCrossMonthCancellation(tx: BankTransaction, month: string, input: PaymentsFilterInput) {
  return month !== 'all' && input.filterMethod !== 'bank'
    && (input.activeTab === 'all' || input.activeTab === 'cancelled')
    && tx.paymentType === 'cash' && tx.status === 'cancelled' && Boolean(storedPaymentDocumentNumber(tx))
    && tx.date.slice(0, 7) !== month && pragueDateFromTimestamp(tx.cancelledAt).slice(0, 7) === month
    && matchesTransactionSearch(tx, input.searchTerm, input.customers, input.devices, input.schedules);
}

export function hasSupplementaryPaymentExportRows(input: PaymentsFilterInput, effectiveMonth: string) {
  return input.refunds.some(refund => matchesExportRefund(refund, effectiveMonth, input))
    || input.transactions.some(tx => matchesCrossMonthCancellation(tx, effectiveMonth, input));
}

export function buildPaymentsExportModel(input: BuildPaymentsWorkbookInput): PaymentsExportModel {
  const {
    transactions,
    refunds,
    customers,
    devices,
    schedules,
    reportDate,
    selectedMonth,
    activeTab,
    filterMethod,
    searchTerm,
    paymentSort,
    formatPeriod,
  } = input;

  const { effectiveMonth, filteredTransactions } = filterTransactionsForView({
    transactions,
    customers,
    devices,
    schedules,
    selectedMonth,
    activeTab,
    filterMethod,
    searchTerm,
    paymentSort,
  });

  const filteredRefunds = refunds.filter(refund => matchesExportRefund(refund, effectiveMonth, input));

  const rawMovementEntries: Array<PaymentMovementExportRow & { id: string }> = [];

  let validBankCount = 0;
  let validBankCents = 0n;
  let validCashInCount = 0;
  let validCashInCents = 0n;
  let validCashOutCount = 0;
  let validCashOutCents = 0n;
  let cancelledCashCount = 0;
  let cancelledCashCents = 0n;

  for (const tx of filteredTransactions) {
    const isCash = tx.paymentType === 'cash';
    const isCancelled = tx.status === 'cancelled';
    const amountCents = cents(tx.amount);
    const cancelledDate = isCancelled ? pragueDateFromTimestamp(tx.cancelledAt) : '';

    if (isCancelled) {
      cancelledCashCount += 1;
      cancelledCashCents += amountCents;
    } else if (isCash) {
      validCashInCount += 1;
      validCashInCents += amountCents;
    } else {
      validBankCount += 1;
      validBankCents += amountCents;
    }

    const docNumber = storedPaymentDocumentNumber(tx) || '';
    const statusLabel = statusPresentation.transaction[tx.status]?.label || tx.status;

    rawMovementEntries.push({
      id: tx.id,
      kind: 'transaction',
      sortAmount: tx.amount,
      sortPayer: paymentIdentitySortKey(tx, customers),
      date: tx.date,
      customerOrPayer: resolveTransactionCustomerLabel(tx, customers),
      variableSymbol: resolveTransactionVs(tx, customers, schedules),
      movementType: isCancelled
        ? 'Storno – hotovost (PPD)'
        : isCash
          ? 'Příjem – hotovost (PPD)'
          : 'Příjem – bankovní platba',
      methodLabel: isCash ? 'Hotovost' : 'Bankovní převod',
      amount: tx.amount,
      pairingStatus: statusLabel,
      documentNumber: docNumber,
      note: resolveTransactionMovementNote(tx, cancelledDate),
      isCancelled,
    });
  }

  for (const refund of filteredRefunds) {
    const customer = customers.find((c) => c.id === refund.customerId);
    const customerLabel = (
      refund.receiptSnapshot?.payerName?.trim()
      || customer?.name?.trim()
      || refund.payerDisplayName?.trim()
      || ''
    );
    const amountCents = cents(refund.amount);
    validCashOutCount += 1;
    validCashOutCents += amountCents;

    const cleanNote = hideInternalIds(refund.note || '');
    rawMovementEntries.push({
      id: `refund-${refund.id}`,
      kind: 'refund',
      sortAmount: -refund.amount,
      sortPayer: customerLabel,
      date: refund.date,
      customerOrPayer: customerLabel,
      variableSymbol: (customer?.variableSymbol || '').trim(),
      movementType: 'Výdej – vrácení kreditu (VPD)',
      methodLabel: 'Hotovost',
      amount: -refund.amount,
      pairingStatus: 'Vyplaceno',
      documentNumber: (refund.receiptNumber || '').trim(),
      note: cleanNote === '—' ? '' : cleanNote,
      isCancelled: false,
    });
  }

  const movementRows = sortRows(rawMovementEntries, paymentSort, {
    date: (row) => row.date,
    amount: (row) => row.sortAmount,
    payer: (row) => row.sortPayer,
  }).map(({ id: _id, ...row }) => row);

  // Sheet 2: Doklady (PPD + VPD), including cross-month cancellations whose cancellation date falls in effectiveMonth
  const docsByKey = new Map<string, PaymentDocumentExportRow>();

  const registerPpd = (tx: BankTransaction) => {
    if (tx.paymentType !== 'cash') return;
    const docNumber = storedPaymentDocumentNumber(tx) || '';
    if (!docNumber) return;
    const key = `ppd:${tx.id}`;
    if (docsByKey.has(key)) return;
    const isCancelled = tx.status === 'cancelled';
    const cancelledDate = isCancelled ? pragueDateFromTimestamp(tx.cancelledAt) : '';
    const customer = paymentCustomerRecord(tx, customers);
    const customerName = (
      tx.receiptSnapshot?.payerName?.trim()
      || customer?.name?.trim()
      || tx.payerDisplayName?.trim()
      || ''
    );
    const rawNote = hideInternalIds(getPaymentDisplayNote(tx));
    const cleanNote = rawNote === '—' ? '' : rawNote;

    docsByKey.set(key, {
      key,
      documentNumber: docNumber,
      documentType: 'PPD',
      issueDate: tx.date,
      customerName,
      amount: tx.amount,
      status: isCancelled ? 'Stornováno' : 'Platný',
      cancelledDate: isCancelled ? (cancelledDate || null) : null,
      referenceNote: isCancelled ? resolveDocumentCancellationLink(tx, docNumber, cancelledDate) : cleanNote,
      sortOrderDate: cancelledDate || tx.date,
    });
  };

  for (const tx of filteredTransactions) {
    registerPpd(tx);
  }

  for (const tx of transactions) {
    if (matchesCrossMonthCancellation(tx, effectiveMonth, input)) registerPpd(tx);
  }

  for (const refund of filteredRefunds) {
    const docNumber = (refund.receiptNumber || '').trim();
    if (!docNumber) continue;
    const customer = customers.find((c) => c.id === refund.customerId);
    const customerName = (
      refund.receiptSnapshot?.payerName?.trim()
      || customer?.name?.trim()
      || refund.payerDisplayName?.trim()
      || ''
    );
    const cleanNote = hideInternalIds(refund.note || '');
    const key = `vpd:${refund.id}`;
    docsByKey.set(key, {
      key,
      documentNumber: docNumber,
      documentType: 'VPD',
      issueDate: refund.date,
      customerName,
      amount: refund.amount,
      status: 'Platný',
      cancelledDate: null,
      referenceNote: cleanNote === '—' ? '' : cleanNote,
      sortOrderDate: refund.date,
    });
  }

  const documentRows = Array.from(docsByKey.values()).sort((a, b) =>
    b.issueDate.localeCompare(a.issueDate)
    || b.sortOrderDate.localeCompare(a.sortOrderDate)
    || a.documentNumber.localeCompare(b.documentNumber, 'cs'),
  );

  let docValidPpdCount = 0;
  let docValidPpdCents = 0n;
  let docValidVpdCount = 0;
  let docValidVpdCents = 0n;
  let docCancelledPpdCount = 0;
  let docCancelledPpdCents = 0n;

  for (const doc of documentRows) {
    const docCents = cents(doc.amount);
    if (doc.documentType === 'VPD') {
      docValidVpdCount += 1;
      docValidVpdCents += docCents;
    } else if (doc.status === 'Stornováno') {
      docCancelledPpdCount += 1;
      docCancelledPpdCents += docCents;
    } else {
      docValidPpdCount += 1;
      docValidPpdCents += docCents;
    }
  }

  const netCashCents = validCashInCents - validCashOutCents;
  const validTotalCents = validBankCents + netCashCents;

  const tabLabels: Record<PaymentsExportTab, string> = {
    all: 'Všechny stavy',
    pending: 'K přiřazení (všechna období)',
    paired: 'Spárováno',
    partial: 'Částečně přiřazeno',
    cancelled: 'Stornováno',
  };
  const methodLabels: Record<string, string> = {
    all: 'Všechny způsoby',
    bank: 'Bankovní převod',
    cash: 'Hotovost',
  };
  const periodLabel = activeTab === 'pending'
    ? 'Všechna období (fronta k přiřazení)'
    : effectiveMonth === 'all'
      ? 'Všechna období'
      : formatPeriod(effectiveMonth);

  const filterDescription = [
    periodLabel,
    tabLabels[activeTab],
    methodLabels[filterMethod] || filterMethod,
    searchTerm.trim() ? `Hledání: ${searchTerm.trim()}` : '',
  ].filter(Boolean).join(' · ');

  return {
    reportDate,
    effectiveMonth,
    filterDescription,
    movementSelectionRule: 'Platby vybírá období podle data pohybu (přijetí bankovní platby / hotovosti PPD nebo výdeje VPD); platba rozdělená na více předpisů je uvedena jednou.',
    documentSelectionRule: 'Doklady vybírá období podle data vystavení dokladu; při filtru měsíce zahrnuje i dříve vystavené doklady stornované v tomto měsíci. Částky dokladů se znovu nepřičítají k listu Platby.',
    movementRows,
    documentRows,
    totals: {
      validBankCount,
      validBankAmount: toCrowns(validBankCents),
      validCashInCount,
      validCashInAmount: toCrowns(validCashInCents),
      validCashOutCount,
      validCashOutAmount: toCrowns(validCashOutCents),
      netCashCount: validCashInCount + validCashOutCount,
      netCashAmount: toCrowns(netCashCents),
      validTotalCount: validBankCount + validCashInCount + validCashOutCount,
      validTotalAmount: toCrowns(validTotalCents),
      cancelledCashCount,
      cancelledCashAmount: toCrowns(cancelledCashCents),
      docValidPpdCount,
      docValidPpdAmount: toCrowns(docValidPpdCents),
      docValidVpdCount,
      docValidVpdAmount: toCrowns(docValidVpdCents),
      docCancelledPpdCount,
      docCancelledPpdAmount: toCrowns(docCancelledPpdCents),
    },
  };
}

export function buildPaymentsWorkbook<FileContent = BrowserFileContent>(input: BuildPaymentsWorkbookInput): {
  model: PaymentsExportModel;
  sheets: Sheet<FileContent>[];
  options: Options<FileContent>;
} {
  const model = buildPaymentsExportModel(input);
  const { movementRows, documentRows, totals, reportDate, filterDescription, movementSelectionRule, documentSelectionRule } = model;

  const sheet1Columns = [
    { width: 15 },
    { width: computeColumnWidth(['Zákazník / plátce', 'Souhrn za období a filtry', 'Stornované hotovostní příjmy (informativně)', ...movementRows.map((r) => r.customerOrPayer)], 26, 46) },
    { width: computeColumnWidth(['Variabilní symbol', ...movementRows.map((r) => r.variableSymbol)], 18, 24) },
    { width: computeColumnWidth(['Typ pohybu', ...movementRows.map((r) => r.movementType)], 24, 32) },
    { width: 18 },
    {
      width: computeColumnWidth(
        [
          'Částka',
          ...[
            totals.validBankAmount,
            totals.validCashInAmount,
            totals.validCashOutAmount > 0 ? -totals.validCashOutAmount : 0,
            totals.netCashAmount,
            totals.validTotalAmount,
            totals.cancelledCashAmount,
            ...movementRows.map((r) => r.amount),
          ].map((amount) => '0'.repeat(formattedMoneyWidth(amount))),
        ],
        16,
        22,
      ),
    },
    { width: computeColumnWidth(['Stav párování', ...movementRows.map((r) => r.pairingStatus)], 18, 24) },
    { width: computeColumnWidth(['Číslo dokladu', ...movementRows.map((r) => r.documentNumber)], 18, 24) },
    { width: computeColumnWidth(['Poznámka / vazba', ...movementRows.map((r) => r.note)], 30, 56) },
  ];

  const sheet1RuleWidth = sheet1Columns.slice(1).reduce((sum, col) => sum + col.width, 0);

  const sheet1Header: Row = [
    headerCell('Datum pohybu', 'center'),
    headerCell('Zákazník / plátce', 'left'),
    headerCell('Variabilní symbol', 'left'),
    headerCell('Typ pohybu', 'left'),
    headerCell('Způsob úhrady', 'center'),
    headerCell('Částka', 'right'),
    headerCell('Stav párování', 'center'),
    headerCell('Číslo dokladu', 'left'),
    headerCell('Poznámka / vazba', 'left'),
  ];

  const summaryHeaderRow: Row = [
    { ...HEADER_STYLE, type: String, value: 'Souhrn za období a filtry', align: 'left', columnSpan: 4 },
    null,
    null,
    null,
    { ...HEADER_STYLE, type: String, value: 'Počet', align: 'right' },
    { ...HEADER_STYLE, type: String, value: 'Částka', align: 'right' },
    { ...HEADER_STYLE, type: String, value: 'Co zahrnuje', align: 'left', columnSpan: 3 },
    null,
    null,
  ];

  const makeSummaryRow = (
    label: string,
    count: number,
    amount: number,
    explanation: string,
    style: typeof SUMMARY_ROW_STYLE,
  ): Row => {
    const explanationWidth = sheet1Columns[6].width + sheet1Columns[7].width + sheet1Columns[8].width;
    const rowHeight = computeWrappedRowHeight([{ text: explanation, width: explanationWidth }], style.height ?? 20, 15);
    return [
      { ...style, type: String, value: label, align: 'left', columnSpan: 4, height: rowHeight },
      null,
      null,
      null,
      integerCell(count, { ...style, align: 'right' }),
      currencyCell(amount, { ...style, align: 'right' }),
      { ...style, type: String, value: explanation, align: 'left', wrap: true, columnSpan: 3 },
      null,
      null,
    ];
  };

  const sheet1Data: SheetData = [
    [
      { ...META_LABEL_STYLE, type: String, value: 'Datum sestavy', height: 20 },
      dateCell(reportDate, { align: 'left' }),
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Období a filtry', height: computeWrappedRowHeight([{ text: filterDescription, width: sheet1RuleWidth }], 20, 15) },
      textCell(filterDescription, { align: 'left', wrap: true, columnSpan: 8 }),
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Rozhodné datum', height: computeWrappedRowHeight([{ text: movementSelectionRule, width: sheet1RuleWidth }], 20, 15) },
      textCell(movementSelectionRule, { align: 'left', wrap: true, columnSpan: 8 }),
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
    ...movementRows.map((row): Row => {
      const rowHeight = computeWrappedRowHeight(
        [
          { text: row.customerOrPayer, width: sheet1Columns[1].width },
          { text: row.note, width: sheet1Columns[8].width },
        ],
        20,
        15,
      );
      const cancelledStyle = row.isCancelled ? { textColor: '#B91C1C' } : {};
      return [
        dateCell(row.date, { height: rowHeight }),
        textCell(row.customerOrPayer, { wrap: true }),
        explicitTextCell(row.variableSymbol),
        textCell(row.movementType, cancelledStyle),
        textCell(row.methodLabel, { align: 'center' }),
        currencyCell(row.amount, cancelledStyle),
        textCell(row.pairingStatus, { align: 'center', ...cancelledStyle }),
        explicitTextCell(row.documentNumber),
        textCell(row.note, { wrap: true }),
      ];
    }),
    [],
    summaryHeaderRow,
    makeSummaryRow(
      'Platné bankovní platby',
      totals.validBankCount,
      totals.validBankAmount,
      'Příchozí bankovní převody ve výběru podle data platby',
      SUMMARY_ROW_STYLE,
    ),
    makeSummaryRow(
      'Platné hotovostní příjmy (PPD)',
      totals.validCashInCount,
      totals.validCashInAmount,
      'Platné přijaté hotovostní úhrady bez stornovaných dokladů',
      SUMMARY_ROW_STYLE,
    ),
    makeSummaryRow(
      'Platné hotovostní výdeje (VPD)',
      totals.validCashOutCount,
      totals.validCashOutAmount > 0 ? -totals.validCashOutAmount : 0,
      'Hotovostní vratky přeplatků (výdajové pokladní doklady VPD)',
      SUMMARY_ROW_STYLE,
    ),
    makeSummaryRow(
      'Čistá hotovost (PPD − VPD)',
      totals.netCashCount,
      totals.netCashAmount,
      'Platné hotovostní příjmy po odečtení hotovostních výdejů, bez stornovaných PPD',
      SUBTOTAL_STYLE,
    ),
    makeSummaryRow(
      'Platné pohyby celkem',
      totals.validTotalCount,
      totals.validTotalAmount,
      'Platné bankovní platby + platné hotovostní příjmy − hotovostní výdeje (bez stornovaných)',
      { ...SUBTOTAL_STYLE, bottomBorderStyle: 'double', bottomBorderColor: '#64748B' },
    ),
    makeSummaryRow(
      'Stornované hotovostní příjmy (informativně)',
      totals.cancelledCashCount,
      totals.cancelledCashAmount,
      'Původní částky stornovaných PPD v tomto výběru; nejsou započteny v platných součtech výše',
      SUMMARY_MUTED_STYLE,
    ),
  ];

  const sheet2Columns = [
    { width: computeColumnWidth(['Číslo dokladu', ...documentRows.map((r) => r.documentNumber)], 18, 24) },
    { width: 10 },
    { width: 17 },
    { width: computeColumnWidth(['Zákazník (dle dokladu)', ...documentRows.map((r) => r.customerName)], 26, 46) },
    {
      width: computeColumnWidth(
        [
          'Částka',
          ...[
            totals.docValidPpdAmount,
            totals.docValidVpdAmount,
            totals.docCancelledPpdAmount,
            ...documentRows.map((r) => r.amount),
          ].map((amount) => '0'.repeat(formattedMoneyWidth(amount))),
        ],
        16,
        22,
      ),
    },
    { width: 14 },
    { width: 15 },
    { width: computeColumnWidth(['Vazba na původní / opravný doklad', ...documentRows.map((r) => r.referenceNote)], 36, 60) },
  ];

  const sheet2RuleWidth = sheet2Columns.slice(1).reduce((sum, col) => sum + col.width, 0);

  const sheet2Header: Row = [
    headerCell('Číslo dokladu', 'left'),
    headerCell('Typ', 'center'),
    headerCell('Datum vystavení', 'center'),
    headerCell('Zákazník (dle dokladu)', 'left'),
    headerCell('Částka', 'right'),
    headerCell('Stav', 'center'),
    headerCell('Datum storna', 'center'),
    headerCell('Vazba na původní / opravný doklad', 'left'),
  ];

  const docSummaryHeaderRow: Row = [
    { ...HEADER_STYLE, type: String, value: 'Kontrolní souhrn dokladů (nepřičítá se k listu Platby)', align: 'left', columnSpan: 3 },
    null,
    null,
    { ...HEADER_STYLE, type: String, value: 'Počet', align: 'right' },
    { ...HEADER_STYLE, type: String, value: 'Částka', align: 'right' },
    { ...HEADER_STYLE, type: String, value: 'Co zahrnuje', align: 'left', columnSpan: 3 },
    null,
    null,
  ];

  const makeDocSummaryRow = (
    label: string,
    count: number,
    amount: number,
    explanation: string,
    style: typeof SUMMARY_ROW_STYLE,
  ): Row => {
    const explanationWidth = sheet2Columns[5].width + sheet2Columns[6].width + sheet2Columns[7].width;
    const rowHeight = computeWrappedRowHeight([{ text: explanation, width: explanationWidth }], style.height ?? 20, 15);
    return [
      { ...style, type: String, value: label, align: 'left', columnSpan: 3, height: rowHeight },
      null,
      null,
      integerCell(count, { ...style, align: 'right' }),
      currencyCell(amount, { ...style, align: 'right' }),
      { ...style, type: String, value: explanation, align: 'left', wrap: true, columnSpan: 3 },
      null,
      null,
    ];
  };

  const sheet2Data: SheetData = [
    [
      { ...META_LABEL_STYLE, type: String, value: 'Datum sestavy', height: 20 },
      dateCell(reportDate, { align: 'left' }),
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Období a filtry', height: computeWrappedRowHeight([{ text: filterDescription, width: sheet2RuleWidth }], 20, 15) },
      textCell(filterDescription, { align: 'left', wrap: true, columnSpan: 7 }),
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Rozhodné datum', height: computeWrappedRowHeight([{ text: documentSelectionRule, width: sheet2RuleWidth }], 20, 15) },
      textCell(documentSelectionRule, { align: 'left', wrap: true, columnSpan: 7 }),
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [],
    sheet2Header,
    ...documentRows.map((row): Row => {
      const rowHeight = computeWrappedRowHeight(
        [
          { text: row.customerName, width: sheet2Columns[3].width },
          { text: row.referenceNote, width: sheet2Columns[7].width },
        ],
        20,
        15,
      );
      const isCancelled = row.status === 'Stornováno';
      const cancelledStyle = isCancelled ? { textColor: '#B91C1C' } : {};
      return [
        explicitTextCell(row.documentNumber, { height: rowHeight }),
        textCell(row.documentType, { align: 'center', fontWeight: 'bold' }),
        dateCell(row.issueDate),
        textCell(row.customerName, { wrap: true }),
        currencyCell(row.amount, cancelledStyle),
        textCell(row.status, { align: 'center', ...(isCancelled ? { textColor: '#B91C1C', fontWeight: 'bold' as const } : { textColor: '#15803D' }) }),
        dateCell(row.cancelledDate),
        textCell(row.referenceNote, { wrap: true }),
      ];
    }),
    [],
    docSummaryHeaderRow,
    makeDocSummaryRow(
      'Platné PPD',
      totals.docValidPpdCount,
      totals.docValidPpdAmount,
      'Vystavené příjmové pokladní doklady v období (shodné s platnými hotovostními příjmy)',
      SUMMARY_ROW_STYLE,
    ),
    makeDocSummaryRow(
      'Platné VPD',
      totals.docValidVpdCount,
      totals.docValidVpdAmount,
      'Vystavené výdajové pokladní doklady v období (shodné s hotovostními výdeji)',
      SUMMARY_ROW_STYLE,
    ),
    makeDocSummaryRow(
      'Stornované PPD (mimo platné součty)',
      totals.docCancelledPpdCount,
      totals.docCancelledPpdAmount,
      'Stornované PPD vystavené nebo stornované v tomto období; nejsou v platných součtech',
      SUMMARY_MUTED_STYLE,
    ),
  ];

  const sheet1FilterEndRow = Math.max(5, 5 + movementRows.length);
  const sheet2FilterEndRow = Math.max(5, 5 + documentRows.length);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: 'Platby',
      data: sheet1Data,
      columns: sheet1Columns,
      stickyRowsCount: 5,
      dateFormat: DATE_EXCEL_FORMAT,
    },
    {
      sheet: 'Doklady',
      data: sheet2Data,
      columns: sheet2Columns,
      stickyRowsCount: 5,
      dateFormat: DATE_EXCEL_FORMAT,
    },
  ];

  const options: Options<FileContent> = {
    fontFamily: 'Calibri',
    fontSize: 11,
    features: [
      createWorkbookXmlEnhancementFeature<FileContent>([
        `A5:I${sheet1FilterEndRow}`,
        `A5:H${sheet2FilterEndRow}`,
      ]),
    ],
  };

  return { model, sheets, options };
}
