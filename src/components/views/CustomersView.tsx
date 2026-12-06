import { MobileTableSort } from '../common/MobileTableSort';
import { TopProgressBar } from '../ui/TopProgressBar';
import { Spinner } from '../ui/Spinner';
import { RecordActionsMenu } from '../common/RecordActionsMenu';
import { clickableRow } from '../../utils/clickableRow';
import { useListSearchDraft } from '../../hooks/useListSearchDraft';
import { useListSearchParams } from '../../hooks/useListSearchParams';
import { useCan } from '../../context/AuthContext';
import { PaymentCancellationNote } from '../common/PaymentCancellationNote';
import { WorkspaceTableToolbar, WorkspaceTableSearch } from '../common/WorkspaceTableToolbar';
import './list-workspace.css';
import { schedulePaymentMethod, paymentDocumentLabel, hideInternalIds, unifiedScheduleForPayment, storedPaymentDocumentNumber } from '../../utils/paymentPresentation';
import { customerPaymentHistory } from '../../utils/customerPaymentHistory';
import { matchesSearch } from '../../utils/search';
import { czechCount, formatDocumentType } from '../../utils/formatters';
import { buildDebtorsWorkbook } from '../../utils/debtorsXlsx';
import { isPayableSchedule, isActuallyPaidSchedule } from '../../utils/financeUtils';
import { useConfirmation } from '../common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState, NotFoundState } from '../ui/AsyncState';
import { RecordBackLink } from '../common/RecordBackLink';
import { listReturnPath } from '../../utils/listNavigation';
import React, { lazy, Suspense, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  HardDrive,
  AlertTriangle,
  CheckCircle2,
  Phone,
  Mail,
  MapPin,
  Building,
  User,
  RotateCcw,
  ChevronRight,
  Plus,
  Banknote,
  CreditCard,
  Trash2,
  FileText,
  Clock,
  Archive,
  CornerDownLeft,
  Download,
  Edit,
    ShieldCheck,
  Lock,
  Unlink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { CustomerLedgerHeader } from '../common/CustomerLedgerHeader';
import { CreditLedgerEntry, Customer, Device, PaymentAllocation, PaymentSchedule, Rental } from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { FilterSelect } from '../ui/FilterSelect';
import { ApiError, apiClient, ApiDocument, getDocumentLinkProps } from '../../api/client';
import { calculateCustomerDebt, isCurrentDebtSchedule, getScheduleAccountingPeriod } from '../../utils/financeUtils';
import { pragueDateFromTimestamp, todayInPrague } from '../../../server/src/shared/dates';
import { formatRealIco } from '../../../server/src/shared/ico';
import { readLedgerPageSize, readPageSize, writeLedgerPageSize, writePageSize } from '../../utils/pageSize';
import { Skeleton } from '../ui/Skeleton';
import { formatScheduleLabel, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { sortRows } from '../../hooks/useTableSort';
import { isCashAllocation, matchesScheduleMethod, PaymentMethodFilter } from '../../utils/historyFilters';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';

const EditCustomerModal = lazy(() => import('../modals/EditCustomerModal').then(module => ({ default: module.EditCustomerModal })));
const AssignDeviceToCustomerModal = lazy(() => import('../modals/AssignDeviceToCustomerModal').then(module => ({ default: module.AssignDeviceToCustomerModal })));
const CashPaymentModal = lazy(() => import('../modals/CashPaymentModal').then(module => ({ default: module.CashPaymentModal })));
const TerminateLeaseModal = lazy(() => import('../modals/TerminateLeaseModal').then(module => ({ default: module.TerminateLeaseModal })));
const CustomerDocumentsModal = lazy(() => import('../modals/CustomerDocumentsModal').then(module => ({ default: module.CustomerDocumentsModal })));

const customerStatusLabels = {
  all: 'Všechny stavy',
  active: 'Aktivní',
  inactive: 'Neaktivní',
  archived: 'Archivovaní',
};
const debtorExportLabel = 'Stáhnout dlužníky do Excelu';
type CustomerDebtFilter = 'overdue' | 'inTerm' | 'all' | 'paid';

export const CustomersView: React.FC = () => {
  const can = useCan();
  const canReadDevices = can('devices.read');
  const canReadRentals = can('rentals.read');
  // URL-based state: customer ID from route param, tab from search param
  const { customerId: urlCustomerId } = useParams<{ customerId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const recordOrigin = { recordOrigin: location.pathname + location.search };
  const navigate = useNavigate();

  const {
    isLoading,
    allCustomers,
    devices,
    schedules,
    allocations,
    transactions,
    setSelectedScheduleId,
    setSelectedTransactionId,
    navigateToDevice,
    navigateToCustomer,
    formatCurrency,
    formatDate,
    formatPeriod,
    currentBillingPeriod,
    setGlobalReceiptData,
    cancelCashPayment,
    unpairBankPayment,
    addToast,
    refreshFinanceData,
    refundCredit,
  } = useApp();

  const confirm = useConfirmation();

  // The currently selected customer comes from the URL param
  const selectedCustomerId = urlCustomerId || null;

  // ── Case-insensitive search in the in-memory store ──────────────────────────
  // We also normalise case so /customers/CUST-010 and /customers/cust-010 work.
  const selectedCustomerInStore = useMemo(
    () =>
      selectedCustomerId
        ? allCustomers.find((c) => c.id.toLowerCase() === selectedCustomerId.toLowerCase())
        : undefined,
    [allCustomers, selectedCustomerId],
  );

  // ── Fallback: fetch the individual record when not in store ─────────────────
  // 'idle'    – no URL customerId; don't fetch.
  // 'loading' – fetch in progress.
  // 'found'   – fetch returned a (possibly archived) customer.
  // '404'     – the ID truly does not exist in the DB.
  // '410'     – record exists but has isArchived = true (Soft-deleted / Gone).
  type DetailState = 'idle' | 'loading' | 'found' | '404' | '410' | 'error';
  const [detailState, setDetailState] = useState<DetailState>('idle');
  const [fetchedCustomer, setFetchedCustomer] = useState<Customer | null>(null);

  const detailRequest = useRef(0);
  const fetchCustomerDetail = useCallback(
    async (id: string) => {
      const request = ++detailRequest.current;
      setDetailState('loading');
      setFetchedCustomer(null);
      try {
        const result = await apiClient.customers.getById(id);
        if (request !== detailRequest.current) return;
        setFetchedCustomer(result);
        setDetailState(result.isArchived ? '410' : 'found');
      } catch (error) {
        if (request !== detailRequest.current) return;
        setDetailState(error instanceof ApiError && error.status === 404 ? '404' : 'error');
      }
    },
    [],
  );

  // Trigger the individual fetch only when:
  //   – a customerId is in the URL,
  //   – global data has finished loading (isLoading === false), AND
  //   – the customer is NOT already in the in-memory store.
  useEffect(() => {
    if (!selectedCustomerId) {
      detailRequest.current += 1;
      setDetailState('idle');
      setFetchedCustomer(null);
      return;
    }
    if (selectedCustomerInStore) {
      // Found in store → clear any previously fetched customer.
      setDetailState('found');
      setFetchedCustomer(null);
      return;
    }
    if (isLoading) {
      // Still loading global data; don't jump to 404 yet.
      setDetailState('loading');
      return;
    }
    // Global data loaded, customer NOT in store → check API individually.
    fetchCustomerDetail(selectedCustomerId);
  }, [selectedCustomerId, selectedCustomerInStore, isLoading, fetchCustomerDetail]);

  // The effective customer to render: prefer the store record (live data),
  // fall back to the individually-fetched record (archived / read-only).
  const selectedCustomer = selectedCustomerInStore ?? fetchedCustomer ?? undefined;
  const canonicalCustomerId = selectedCustomer?.id ?? null;


  const requestedDebt = searchParams.get('debt');
  const legacyDebtors = !selectedCustomerId && searchParams.get('tab') === 'debtors';
  const customerDebtFilter = requestedDebt === 'overdue' || requestedDebt === 'inTerm' || requestedDebt === 'all' || requestedDebt === 'paid'
    ? requestedDebt : legacyDebtors ? 'overdue' : '';
  const requestedStatus = searchParams.get('status');
  const defaultStatus = customerDebtFilter ? 'all' : 'active';
  const filterStatus = requestedStatus === 'active' || requestedStatus === 'inactive' || requestedStatus === 'archived' || requestedStatus === 'all'
    ? requestedStatus : defaultStatus;
  const setFilterStatus = (status: keyof typeof customerStatusLabels) => list.update({ status });
  const canExportDebtors = can('debtors.export');
  const [exportingDebtors, setExportingDebtors] = useState(false);

  useEffect(() => {
    if (!legacyDebtors) return;
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    next.set('debt', customerDebtFilter || 'overdue');
    setSearchParams(next, { replace: true });
  }, [legacyDebtors, customerDebtFilter, searchParams, setSearchParams]);

  function setCustomerDebtFilter(filter: CustomerDebtFilter | '') {
    list.update({ debt: filter, ...(!requestedStatus && filter ? { status: filterStatus } : {}) });
  }

  const archiveLock = useRef(false);
  const [customerAction, setCustomerAction] = useState<'archive' | 'restore' | null>(null);
  const archiveCustomer = async (customer: Customer) => {
    if (archiveLock.current) return;
    archiveLock.current = true;
    try {
      const confirmed = await confirm({
        title: 'Archivovat zákazníka?',
        message: `${customer.name} zmizí ze seznamu aktivních zákazníků. Doklady a historie zůstanou zachovány a zákazníka lze obnovit filtrem Archiv.`,
        confirmLabel: 'Archivovat',
      });
      if (!confirmed) return;
      setCustomerAction('archive');
      await apiClient.customers.archive(customer.id);
      await refreshFinanceData();
      detailRequest.current += 1;
      setFetchedCustomer(null);
      setDetailState('idle');
      addToast(`Zákazník ${customer.name} byl archivován.`, 'success');
      navigate('/customers', { replace: true });
    } catch (error) {
      addToast(`Zákazníka se nepodařilo archivovat: ${error instanceof Error ? error.message : 'neznámá chyba'}`, 'error');
    } finally {
      archiveLock.current = false;
      setCustomerAction(null);
    }
  };

  const restoreCustomer = async (customer: Customer) => {
    if (archiveLock.current) return;
    archiveLock.current = true;
    setCustomerAction('restore');
    try {
      await apiClient.customers.restore(customer.id);
      await refreshFinanceData();
      setFetchedCustomer(null);
      addToast(`Zákazník ${customer.name} byl obnoven.`, 'success');
      navigate(`/customers/${customer.id}`, { replace: true, state: location.state });
    } catch (error) {
      addToast(`Zákazníka se nepodařilo obnovit: ${error instanceof Error ? error.message : 'neznámá chyba'}`, 'error');
    } finally {
      archiveLock.current = false;
      setCustomerAction(null);
    }
  };

  const list = useListSearchParams(['name', 'devices', 'debt'] as const, !selectedCustomerId);
  const searchTerm = list.get('q');
  const searchDraft = useListSearchDraft(searchTerm, value => list.update({ q: value }));
  const hasListFilters = Boolean(searchDraft.draft || searchTerm || filterStatus !== 'active' || customerDebtFilter);
  const isFirstCustomer = allCustomers.length === 0 && !hasListFilters;

  // List view pagination
  const { page: currentPage, setPage: setCurrentPage } = list;
  const [pageSize, setPageSizeState] = useState<number>(readPageSize);
  const setPageSize = (value: number) => setPageSizeState(writePageSize(value));

  // Detail view modals
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Customer | null>(null);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [isRefundFormOpen, setIsRefundFormOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);
  const [refundError, setRefundError] = useState('');
  const [cashModalInitialScheduleId, setCashModalInitialScheduleId] = useState<string | null>(null);
  const [cashModalInitialCustomerId, setCashModalInitialCustomerId] = useState<string | null>(null);
  const [cancellationNote, setCancellationNote] = useState('');
  const [isCancellingPayment, setIsCancellingPayment] = useState(false);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);
  const stornoDialogRef = useRef<HTMLDivElement>(null);
  const stornoTransaction = useMemo(
    () => stornoAlloc ? transactions.find((transaction) => transaction.id === stornoAlloc.bankTransactionId) : undefined,
    [stornoAlloc, transactions],
  );
  const isCashStorno = stornoTransaction?.paymentType === 'cash' || stornoAlloc?.paymentType === 'cash';
  useOnClickOutside(stornoDialogRef, () => setStornoAlloc(null), Boolean(stornoAlloc) && !isCancellingPayment);
  useOnEscape(() => setStornoAlloc(null), Boolean(stornoAlloc) && !isCancellingPayment);
  useFocusTrap(stornoDialogRef, Boolean(stornoAlloc));
  const [terminatingDevice, setTerminatingDevice] = useState<Device | null>(null);
  const [isDocumentsModalOpen, setIsDocumentsModalOpen] = useState(false);
  const [customerDocs, setCustomerDocs] = useState<ApiDocument[]>([]);
  const [docsRefresh, setDocsRefresh] = useState(0);

  // Tab state is stored in URL ?tab= so it survives F5 and can be shared via URL.
  const rawTab = searchParams.get('tab');
  const financeTab: 'rentals' | 'schedules' | 'payments' | 'credit' =
    rawTab === 'payments' || rawTab === 'credit' || rawTab === 'schedules' ? rawTab : 'rentals';
  const setFinanceTab = (tab: 'rentals' | 'schedules' | 'payments' | 'credit') => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    }, { replace: true, preventScrollReset: true, state: location.state });
  };

  const [resourceStates, setResourceStates] = useState<Record<string, string>>({});
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [creditOwner, setCreditOwner] = useState<string | null>(null);
  const creditVersion = `${canonicalCustomerId}:${selectedCustomer?.creditBalance}:${detailAttempt}`;

  useEffect(() => {
    setCreditLedger([]);
    setIsRefundFormOpen(false);
    setRefundError('');
  }, [canonicalCustomerId]);



  useEffect(() => {
    if (!canonicalCustomerId || financeTab !== 'credit' || (creditOwner === creditVersion && ['ready', 'error'].includes(resourceStates.credit))) return;
    let active = true;
    setResourceStates(previous => ({ ...previous, credit: 'loading' }));
    apiClient.customers.getCreditLedger(canonicalCustomerId)
      .then(rows => { if (active) { setCreditOwner(creditVersion); setCreditLedger(rows); setResourceStates(previous => ({ ...previous, credit: 'ready' })); } })
      .catch(() => { if (active) { setCreditOwner(creditVersion); setResourceStates(previous => ({ ...previous, credit: 'error' })); } });
    return () => { active = false; };
  }, [canonicalCustomerId, financeTab, detailAttempt, creditVersion]);

  // Detail view device tabs: 'active' | 'terminated'
  const [deviceTab, setDeviceTab] = useState<'active' | 'terminated'>('active');

  // Detail view schedule history filters & pagination
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'unpaid' | 'overdue' | 'inTerm' | 'paid'>('all');
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<string>('all');
  const [rentalPage, setRentalPage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [creditPage, setCreditPage] = useState(1);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyPageSize, setHistoryPageSizeState] = useState<number>(readLedgerPageSize);
  const setHistoryPageSize = (value: number) => setHistoryPageSizeState(writeLedgerPageSize(value));
  const [historyDeviceFilter, setHistoryDeviceFilter] = useState('all');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<PaymentMethodFilter>('all');
  const [scheduleSort, setScheduleSort] = useState<{ key: 'date' | 'amount' | 'device'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const [paymentSort, setPaymentSort] = useState<{ key: 'date' | 'amount' | 'device'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const [customerRentals, setCustomerRentals] = useState<Rental[]>([]);
  const [rentalRefresh, setRentalRefresh] = useState(0);

  useEffect(() => {
    if (!canonicalCustomerId) { setCustomerRentals([]); setResourceStates(previous => ({ ...previous, rentals: 'ready' })); return; }
    if (!canReadRentals) { setCustomerRentals([]); setResourceStates(previous => ({ ...previous, rentals: 'ready' })); return; }
    let active = true;
    setResourceStates(previous => ({ ...previous, rentals: 'loading' }));
    apiClient.rentals.getByCustomer(canonicalCustomerId)
      .then((rows) => { if (active) { setCustomerRentals(rows); setResourceStates(previous => ({ ...previous, rentals: 'ready' })); } })
      .catch(() => { if (active) setResourceStates(previous => ({ ...previous, rentals: 'error' })); });
    return () => { active = false; };
  }, [canonicalCustomerId, canReadRentals, rentalRefresh, detailAttempt]);

  useEffect(() => {
    if (!canonicalCustomerId) { setCustomerDocs([]); return; }
    let active = true;
    setResourceStates(previous => ({ ...previous, documents: 'loading' }));
    apiClient.documents.getByCustomer(canonicalCustomerId)
      .then((rows) => { if (active) { setCustomerDocs(rows || []); setResourceStates(previous => ({ ...previous, documents: 'ready' })); } })
      .catch(() => { if (active) setResourceStates(previous => ({ ...previous, documents: 'error' })); });
    return () => { active = false; };
  }, [canonicalCustomerId, docsRefresh, detailAttempt]);

  useEffect(() => {
    setHistoryDeviceFilter('all');
    setHistoryMethodFilter('all');
  }, [selectedCustomerId]);

  const toggleScheduleSort = (key: 'date' | 'amount' | 'device') => setScheduleSort((current) => ({
    key, direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc',
  }));
  const togglePaymentSort = (key: 'date' | 'amount' | 'device') => setPaymentSort((current) => ({
    key, direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc',
  }));

  useEffect(() => {
    // Read schedule filter from URL param (set by navigateToCustomer) or from context
    const urlFilter = searchParams.get('filter');
    const filterFromUrl = urlFilter === 'all' || urlFilter === 'unpaid' || urlFilter === 'overdue' || urlFilter === 'inTerm' || urlFilter === 'paid' ? urlFilter : null;
    setHistoryStatusFilter(filterFromUrl || 'all');
  }, [selectedCustomerId, searchParams]);

  // Reset history pagination on filter or customer change
  useEffect(() => {
    setScheduleSort({
      key: 'date',
      direction: historyStatusFilter === 'unpaid' || historyStatusFilter === 'overdue' ? 'asc' : 'desc',
    });
  }, [historyStatusFilter]);

  useEffect(() => {
    setHistoryPage(1);
    setRentalPage(1);
    setPaymentPage(1);
    setCreditPage(1);
  }, [historyStatusFilter, historyPeriodFilter, historyDeviceFilter, historyMethodFilter, scheduleSort, selectedCustomerId, deviceTab, historyPageSize, paymentSort]);

  const schedulesByCustomer = useMemo(() => {
    const groups = new Map<string, PaymentSchedule[]>();
    for (const schedule of schedules) {
      const group = groups.get(schedule.customerId);
      if (group) group.push(schedule);
      else groups.set(schedule.customerId, [schedule]);
    }
    return groups;
  }, [schedules]);

  const customersWithDebt = useMemo(() => allCustomers.map(customer => ({
    customer,
    status: customer.status ?? 'inactive',
    debtInfo: calculateCustomerDebt(customer.id, schedulesByCustomer.get(customer.id) ?? [], currentBillingPeriod),
  })), [allCustomers, schedulesByCustomer, currentBillingPeriod]);
  const matchingCustomers = useMemo(() => customersWithDebt.filter(({ customer: c }) => !searchTerm || matchesSearch(
    searchTerm, c.name, c.address, c.street, c.city, c.phone, c.email, c.variableSymbol, c.bankAccount,
    ...c.bankAccounts.map(account => typeof account === 'string' ? account : account.account),
  )), [customersWithDebt, searchTerm]);
  const customersInScope = useMemo(() => matchingCustomers.filter(row => filterStatus === 'all' || row.status === filterStatus), [matchingCustomers, filterStatus]);
  const scopeTitle = {
    all: 'Všichni zákazníci', active: 'Aktivní zákazníci', inactive: 'Neaktivní zákazníci', archived: 'Archivovaní zákazníci',
  }[filterStatus];

  const summary = useMemo(() => {
    const totals = { debt: 0, overdue: 0, inTerm: 0, paid: 0, totalAmount: 0, overdueAmount: 0, inTermAmount: 0 };
    for (const { debtInfo } of customersInScope) {
      totals.totalAmount += debtInfo.totalDebtAmount;
      totals.overdueAmount += debtInfo.overdueDebtAmount;
      totals.inTermAmount += debtInfo.inTermDebtAmount;
      if (debtInfo.totalDebtAmount > 0) totals.debt++;
      else totals.paid++;
      if (debtInfo.overdueDebtAmount > 0) totals.overdue++;
      if (debtInfo.inTermDebtAmount > 0) totals.inTerm++;
    }
    return totals;
  }, [customersInScope]);

  function matchesDebtFilter({ debtInfo }: typeof customersInScope[number]) {
    if (customerDebtFilter === 'overdue') return debtInfo.overdueDebtAmount > 0;
    if (customerDebtFilter === 'inTerm') return debtInfo.inTermDebtAmount > 0;
    if (customerDebtFilter === 'all') return debtInfo.totalDebtAmount > 0;
    if (customerDebtFilter === 'paid') return debtInfo.totalDebtAmount === 0;
    return true;
  }
  const filteredCustomers = customersInScope.filter(matchesDebtFilter);
  const alternativeCount = filterStatus === 'all' || filteredCustomers.length ? 0
    : matchingCustomers.filter(row => row.status !== filterStatus && matchesDebtFilter(row)).length;

  const { sort: customerSort, toggleSort: toggleCustomerSort } = list;

  const customerActiveDeviceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (canReadDevices) {
      devices.forEach((device) => {
        if (device.customerId && device.status === 'rented') {
          counts.set(device.customerId, (counts.get(device.customerId) || 0) + 1);
        }
      });
    } else {
      allCustomers.forEach((customer) => {
        if (customer.activeDevicesCount != null) {
          counts.set(customer.id, customer.activeDevicesCount);
        }
      });
    }
    return counts;
  }, [devices, allCustomers, canReadDevices]);

  const sortedCustomers = useMemo(() => sortRows(filteredCustomers, customerSort, {
    name: ({ customer }) => customer.name,
    devices: ({ customer }) => customerActiveDeviceCounts.get(customer.id) || 0,
    debt: ({ debtInfo }) => debtInfo.totalDebtAmount,
  }), [filteredCustomers, customerSort, customerActiveDeviceCounts]);

  const exportableCustomers = sortedCustomers.filter(({ debtInfo }) => debtInfo.totalDebtAmount > 0);
  const exportUnavailable = isLoading;
  const exportDisabled = exportingDebtors || exportUnavailable || exportableCustomers.length === 0;

  async function downloadDebtors() {
    if (!canExportDebtors || exportDisabled) return;
    setExportingDebtors(true);
    try {
      const date = todayInPrague();
      const scope = customerDebtFilter === 'overdue' ? 'Po splatnosti' : customerDebtFilter === 'inTerm' ? 'Ve lhůtě' : 'Všechny dluhy';
      const filter = [scope, filterStatus && customerStatusLabels[filterStatus], searchTerm.trim()].filter(Boolean).join(' · ');
      const workbook = buildDebtorsWorkbook({
        customers: exportableCustomers.map(({ customer }) => customer),
        schedules,
        devices,
        reportDate: date,
        billingPeriod: currentBillingPeriod,
        filter,
      });
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(workbook.sheets, workbook.options).toFile(`dluznici_${date}.xlsx`);
    } catch {
      addToast('Excel se nepodařilo vytvořit. Opakujte stažení.', 'error');
    } finally {
      setExportingDebtors(false);
    }
  }

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedCustomers.slice(start, start + pageSize);
  }, [sortedCustomers, currentPage, pageSize]);

  // Active vs Terminated devices for the customer
  const activeCustomerDevices = useMemo<Device[]>(() => {
    if (!selectedCustomer) return [];
    if (canReadDevices) {
      return devices.filter(
        (d) => d.customerId === selectedCustomer.id && d.status === 'rented'
      );
    }
    return customerRentals
      .filter((rental) => rental.status === 'active')
      .map((rental) => ({
        id: rental.equipmentId || rental.id,
        code: '',
        name: rental.equipmentName || 'Pronajaté zařízení',
        type: rental.equipmentType || '—',
        status: 'rented',
        rentalId: rental.id,
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        variableSymbol: rental.variableSymbol ?? null,
        monthlyPrice: rental.monthlyPrice ?? 0,
        monthlyRent: rental.monthlyPrice ?? 0,
        rentalQuantity: rental.quantity,
        firstMonthMode: rental.firstMonthMode,
        paymentDay: rental.billingDayInMonth,
        dueDay: rental.billingDayInMonth,
        rentStartDate: rental.startDate,
        startDate: rental.startDate,
        rentEndDate: rental.endDate ?? null,
        installationAddress: rental.installationAddress ?? null,
        location: rental.installationAddress || '',
        protocolFile: null,
        vs: rental.variableSymbol || '',
      }));
  }, [selectedCustomer, canReadDevices, devices, customerRentals]);

  const terminatedCustomerRentals = useMemo(() => {
    if (!selectedCustomer) return [];
    
    // Explicit non-active rentals
    const explicit = customerRentals.filter((r) => r.status !== 'active').map((rental) => {
      const device = devices.find((d) => d.id === rental.equipmentId);
      return { rental, device };
    });
    
    // Legacy mapping for devices lacking formal rentals
    const legacy = devices.filter((d) => {
      if (explicit.some((er) => er.device?.id === d.id)) return false;
      const isExplicitTerminated = d.customerId === selectedCustomer.id && d.status === 'Ukončené';
      const hasHistoryForCust = schedules.some((s) => s.customerId === selectedCustomer.id && s.deviceId === d.id);
      const isReturnedWithHistory = hasHistoryForCust && (d.status === 'in_stock' || d.status === 'Skladem' || !d.customerId);
      const isPreviousCust = d.previousCustomerId === selectedCustomer.id && (d.status === 'in_stock' || d.status === 'Skladem' || !d.customerId);
      return isExplicitTerminated || (isReturnedWithHistory && d.customerId !== selectedCustomer.id) || isPreviousCust;
    }).map((device) => {
      const rental: Rental = {
        id: `legacy-${device.id}`,
        customerId: selectedCustomer.id,
        equipmentId: device.id,
        quantity: 1,
        monthlyPrice: device.monthlyRent || 0,
        billingDayInMonth: device.dueDay || 15,
        variableSymbol: device.vs || null,
        installationAddress: device.location || null,
        status: 'terminated',
        startDate: device.startDate || '',
        endDate: device.endDate || device.archivedAt || null,
        returnedAt: device.endDate || device.archivedAt || null,
        note: null,
      };
      return { rental, device };
    });
    
    return [...explicit, ...legacy].sort((a, b) => (b.rental.returnedAt || b.rental.endDate || '').localeCompare(a.rental.returnedAt || a.rental.endDate || ''));
  }, [selectedCustomer, customerRentals, devices, schedules]);

  // Schedules for customer
  const customerSchedules = useMemo(() => {
    if (!selectedCustomer) return [];
    return schedules
      .filter((s) => s.customerId === selectedCustomer.id)
      .sort((a, b) => {
        if (a.period !== b.period) return b.period.localeCompare(a.period);
        return (b.dueDate || '').localeCompare(a.dueDate || '');
      });
  }, [selectedCustomer, schedules]);

  const currentMonthStr = todayInPrague().slice(0, 7);
  const availableCustomerSchedules = useMemo(() => customerSchedules.filter((schedule) =>
    getScheduleAccountingPeriod(schedule) <= currentMonthStr
  ), [customerSchedules, currentMonthStr]);

  const historyPeriods = useMemo(() => Array.from(new Set(availableCustomerSchedules.map(s => s.period))).sort().reverse(), [availableCustomerSchedules]);
  const historyYears = useMemo(() => Array.from(new Set(availableCustomerSchedules.map(s => getScheduleAccountingPeriod(s).slice(0, 4)))).sort().reverse(), [availableCustomerSchedules]);

  const customerAllocations = useMemo(() => {
    if (!selectedCustomer) return [];

    const allKnownAllocations: PaymentAllocation[] = [...allocations];
    transactions.forEach((tx) => {
      if (Array.isArray(tx.allocations)) {
        tx.allocations.forEach((ta) => {
          if (!allKnownAllocations.some((a) => a.id === ta.id)) {
            allKnownAllocations.push({
              ...ta,
              bankTransactionId: ta.bankTransactionId || tx.id,
              paymentType: ta.paymentType || tx.paymentType || 'bank',
              receiptNumber: ta.receiptNumber || tx.receiptNumber,
              allocatedAt: ta.allocatedAt || tx.date,
            });
          }
        });
      }
      
      if (tx.customerId === selectedCustomer.id && tx.status === 'cancelled') {
        if (!allKnownAllocations.some((a) => a.bankTransactionId === tx.id)) {
          allKnownAllocations.push({
            id: `cancelled-${tx.id}`,
            bankTransactionId: tx.id,
            paymentScheduleId: 'cancelled',
            customerId: tx.customerId,
            deviceId: '',
            amount: tx.amount,
            allocatedAt: tx.date,
            paymentType: tx.paymentType || 'bank',
            receiptNumber: tx.receiptNumber,
            note: tx.pairingReason || tx.message || 'Stornováno',
          });
        }
      }
    });

    const custScheduleIds = new Set(
      schedules.filter((s) => s.customerId === selectedCustomer.id).map((s) => s.id)
    );

    return allKnownAllocations
      .filter((a) => {
        if (a.customerId === selectedCustomer.id) return true;
        if (a.paymentScheduleId && custScheduleIds.has(a.paymentScheduleId)) return true;
        return false;
      })
      .sort((a, b) => (b.allocatedAt || '').localeCompare(a.allocatedAt || ''));
  }, [selectedCustomer, allocations, transactions, schedules]);

  const historyDeviceOptions = useMemo(() => devices.filter((device) =>
    customerSchedules.some((schedule) => schedule.deviceId === device.id)
  ).sort((a, b) => a.name.localeCompare(b.name, 'cs')), [devices, customerSchedules]);

  const eligibleCustomerSchedules = useMemo(() => {
    return customerSchedules.filter((s) => {
      if (getScheduleAccountingPeriod(s) > currentMonthStr) return false;

      if (historyDeviceFilter !== 'all' && s.deviceId !== historyDeviceFilter) return false;
      if (!matchesScheduleMethod(s, historyMethodFilter, customerAllocations, transactions)) return false;

      // Period / Year filter
      if (historyPeriodFilter !== 'all') {
        if (historyPeriodFilter.includes('-')) {
          // Specific month
          if (s.period !== historyPeriodFilter) return false;
        } else {
          // Specific year
          if (!(s.period === 'ODKUP' ? s.dueDate : s.period).startsWith(historyPeriodFilter)) return false;
        }
      }

      return true;
    });
  }, [customerSchedules, historyStatusFilter, historyPeriodFilter, historyDeviceFilter, historyMethodFilter, customerAllocations, transactions, currentMonthStr]);

  const filteredCustomerSchedules = eligibleCustomerSchedules.filter(s =>
    historyStatusFilter === 'unpaid' ? isPayableSchedule(s)
      : historyStatusFilter === 'overdue' ? isPayableSchedule(s) && s.dueDate < todayInPrague()
      : historyStatusFilter === 'inTerm' ? isPayableSchedule(s) && s.dueDate >= todayInPrague()
      : historyStatusFilter === 'paid' ? isActuallyPaidSchedule(s)
      : true);

  const sortedCustomerSchedules = useMemo(() => {
    const deviceName = (schedule: { deviceId: string }) => devices.find((device) => device.id === schedule.deviceId)?.name || '';
    return [...filteredCustomerSchedules].sort((a, b) => {
      const sign = scheduleSort.direction === 'asc' ? 1 : -1;
      const sameMonthDevices = deviceName(a).localeCompare(deviceName(b), 'cs');
      if (scheduleSort.key === 'amount') return sign * (a.remainingAmount - b.remainingAmount) || getScheduleAccountingPeriod(a).localeCompare(getScheduleAccountingPeriod(b)) || sameMonthDevices || a.dueDate.localeCompare(b.dueDate);
      if (scheduleSort.key === 'device') return sign * (sameMonthDevices || a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
      const monthOrder = getScheduleAccountingPeriod(a).localeCompare(getScheduleAccountingPeriod(b));
      if (monthOrder) return sign * monthOrder;
      return sameMonthDevices || sign * (a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    });
  }, [filteredCustomerSchedules, scheduleSort, devices]);

  const filteredCustomerAllocations = useMemo(() => customerAllocations.filter((allocation) => {
    const schedule = schedules.find((item) => item.id === allocation.paymentScheduleId);
    const deviceId = allocation.deviceId || schedule?.deviceId;
    if (historyDeviceFilter !== 'all' && deviceId !== historyDeviceFilter) return false;
    const cash = isCashAllocation(allocation, transactions);
    return historyMethodFilter === 'all' || (historyMethodFilter === 'cash' ? cash : !cash);
  }).sort((a, b) => {
    const sign = paymentSort.direction === 'asc' ? 1 : -1;
    if (paymentSort.key === 'amount') return sign * (a.amount - b.amount || a.allocatedAt.localeCompare(b.allocatedAt));
    if (paymentSort.key === 'device') {
      const deviceName = (allocation: PaymentAllocation) => {
        const schedule = schedules.find((item) => item.id === allocation.paymentScheduleId);
        return devices.find((device) => device.id === (allocation.deviceId || schedule?.deviceId))?.name || '';
      };
      return sign * (deviceName(a).localeCompare(deviceName(b), 'cs') || a.allocatedAt.localeCompare(b.allocatedAt));
    }
    return sign * (a.allocatedAt.localeCompare(b.allocatedAt) || a.id.localeCompare(b.id));
  }), [customerAllocations, schedules, devices, transactions, historyDeviceFilter, historyMethodFilter, paymentSort]);

  const customerPaymentEvents = useMemo(() => customerPaymentHistory(
    filteredCustomerAllocations, schedules, devices, canonicalCustomerId || '', historyMethodFilter, historyDeviceFilter, paymentSort, transactions,
  ), [filteredCustomerAllocations, schedules, devices, canonicalCustomerId, historyMethodFilter, historyDeviceFilter, paymentSort, transactions]);

  const openPayment = (transactionId: string) => {
    const target = unifiedScheduleForPayment(transactions.find(tx => tx.id === transactionId), schedules);
    if (target) setSelectedScheduleId(target); else setSelectedTransactionId(transactionId);
  };

  const paginatedCustomerSchedules = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return sortedCustomerSchedules.slice(start, start + historyPageSize);
  }, [sortedCustomerSchedules, historyPage, historyPageSize]);



  // Unified list of customer bank accounts for card detail
  const allCustomerAccounts = useMemo(() => {
    if (!selectedCustomer) return [];
    const verificationOf = (accountNumber: string): 'automatic' | 'manual' => (
      (selectedCustomer.bankAccounts || []).some((item) => typeof item !== 'string' && (item.account || '').trim() === accountNumber.trim() && item.verificationSource === 'automatic')
        ? 'automatic'
        : 'manual'
    );
    const list: Array<{ id: string; accountNumber: string; payerName?: string; verificationSource: 'automatic' | 'manual' }> = [];

    if (selectedCustomer.associatedAccounts && selectedCustomer.associatedAccounts.length > 0) {
      selectedCustomer.associatedAccounts.forEach((acc, idx) => {
        list.push({
          id: acc.id || `acc-assoc-${idx}`,
          accountNumber: acc.accountNumber,
          payerName: acc.payerName,
          verificationSource: verificationOf(acc.accountNumber),
        });
      });
    }

    if (selectedCustomer.bankAccounts && selectedCustomer.bankAccounts.length > 0) {
      selectedCustomer.bankAccounts.forEach((accItem, idx) => {
        const accStr = (typeof accItem === 'string' ? accItem : accItem.account || '').trim();
        const accNote = typeof accItem === 'string' ? selectedCustomer.name : (accItem.note || selectedCustomer.name);
        if (accStr && !list.some((a) => a.accountNumber === accStr)) {
          list.push({
            id: typeof accItem === 'string' ? `acc-cust-${idx}` : (accItem.id || `acc-cust-${idx}`),
            accountNumber: accStr,
            payerName: accNote,
            verificationSource: typeof accItem === 'string' ? 'manual' : (accItem.verificationSource || 'manual'),
          });
        }
      });
    }

    if (selectedCustomer.bankAccount && !list.some((a) => a.accountNumber === selectedCustomer.bankAccount)) {
      list.unshift({
        id: 'legacy-primary',
        accountNumber: selectedCustomer.bankAccount,
        payerName: selectedCustomer.name,
        verificationSource: 'manual',
      });
    }

    return list.map((acc) => {
      const [number, bankCode = ''] = acc.accountNumber.split('/');
      return { ...acc, number, bankCode };
    });
  }, [selectedCustomer]);

  // ── Guard 1: Loading skeleton ────────────────────────────────────────────────
  // Show a skeleton while we're still waiting for global data or the individual
  // fetch, so we never prematurely fall through to the list view or flash 404.
  if (selectedCustomerId && detailState === 'error') {
    return (
      <div className="workspace-page">
        <RecordBackLink list="/customers" />
        <ErrorState message="Detail zákazníka se nepodařilo načíst." onRetry={() => void fetchCustomerDetail(selectedCustomerId)} />
      </div>
    );
  }

  if (selectedCustomerId && (isLoading || detailState === 'loading')) {
    return (
      <div className="workspace-page" role="status" aria-label="Načítání zákazníka">
        <div className="flex items-center gap-3">
          <div className="h-6 w-32 animate-pulse rounded bg-surface-hover" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-surface-raised border border-rule" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-surface-raised border border-rule" />
      </div>
    );
  }

  // ── Guard 2: 404 – Customer not found ────────────────────────────────────────
  // The URL contains an ID that doesn't exist in the DB at all.
  if (selectedCustomerId && detailState === '404') {
    return (
      <NotFoundState
        title="Zákazník nenalezen"
        description="Zákazník v systému neexistuje. Odkaz může být neplatný nebo byl překlep v adrese."
        identifier={selectedCustomerId}
        backTo={listReturnPath(location.state, '/customers')}
        backLabel="Zpět na přehled zákazníků"
      />
    );
  }

  // If a customer is selected, render DETAIL ZÁKAZNÍKA
  if (selectedCustomerId && selectedCustomer) {

    const today = todayInPrague();
    const totalMonthlyRent = activeCustomerDevices.reduce((sum, d) => sum + d.monthlyRent, 0);

    // Celkový dluh: neuhrazené předpisy po splatnosti nebo z aktuálního měsíce, nikdy budoucí období
    const currentDebtSchedules = customerSchedules.filter(isCurrentDebtSchedule);
    const totalDebt = currentDebtSchedules.reduce((sum, s) => sum + s.remainingAmount, 0);
    const overdueDebt = currentDebtSchedules
      .filter((s) => s.dueDate < today)
      .reduce((sum, s) => sum + s.remainingAmount, 0);
    const inTermDebt = Math.max(0, totalDebt - overdueDebt);

    const currentPeriodScheduled = customerSchedules
      .filter((s) => s.status !== 'cancelled' && getScheduleAccountingPeriod(s) === currentBillingPeriod)
      .reduce((sum, s) => sum + s.scheduledAmount, 0);

    const nextUnpaidSchedule = [...customerSchedules]
      .filter((s) => isPayableSchedule(s) && s.remainingAmount > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

    // K úhradě (předpisy na aktuální měsíc, které dosud nejsou po splatnosti)
    const unpaidCount = eligibleCustomerSchedules.filter(isPayableSchedule).length;
    const overdueCount = eligibleCustomerSchedules.filter((schedule) => isPayableSchedule(schedule) && schedule.dueDate < today).length;
    const inTermCount = eligibleCustomerSchedules.filter((schedule) => isPayableSchedule(schedule) && schedule.dueDate >= today).length;
    const paidCount = eligibleCustomerSchedules.filter(isActuallyPaidSchedule).length;

    const paymentMethodFilter = (
      <FilterSelect aria-label="Filtrovat podle způsobu úhrady" value={historyMethodFilter} onChange={(event) => setHistoryMethodFilter(event.target.value as PaymentMethodFilter)}>
        <option value="all">Způsob úhrady</option>
        <option value="cash">Hotovost</option>
        <option value="bank">Bankovní převod</option>
      </FilterSelect>
    );
    const deviceFilter = historyDeviceOptions.length > 1 ? (
      <FilterSelect aria-label="Filtrovat podle zařízení" value={historyDeviceFilter} onChange={(event) => setHistoryDeviceFilter(event.target.value)}>
        <option value="all">Všechna zařízení</option>
        {historyDeviceOptions.map((device) => <option key={device.id} value={device.id}>{device.name}; {device.code || device.internalCode}</option>)}
      </FilterSelect>
    ) : null;
    const customerVs = selectedCustomer.variableSymbol || customerSchedules.find((schedule) => schedule.vs)?.vs || activeCustomerDevices.find((device) => device.vs)?.vs || '';
    const showScheduleDeviceColumn = historyDeviceOptions.length > 1;
    const scheduleDeviceName = historyDeviceOptions.length === 1 ? historyDeviceOptions[0].name : undefined;
    const openCustomerSummary = (target: 'overdue' | 'unpaid' | 'rentals' | 'credit') => {
      if (target === 'overdue' || target === 'unpaid') {
        setHistoryPeriodFilter('all');
        setHistoryDeviceFilter('all');
        setHistoryMethodFilter('all');
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'schedules');
          next.set('filter', target);
          return next;
        }, { replace: true, preventScrollReset: true, state: location.state });
        return;
      }
      if (target === 'rentals') setDeviceTab('active');
      setFinanceTab(target);
    };
    const closeCustomerMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
      const menu = event.currentTarget.closest('details');
      if (!menu) return;
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };

    return (
      <div className="workspace-page customer-detail-workspace">

        {/* 410 ARCHIVED BANNER – shown when the customer is soft-deleted */}
        {selectedCustomer.isArchived && (
          <div className="flex items-start gap-3 p-4 bg-warning-soft border border-warning-border rounded-panel" role="alert">
            <Lock className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-warning">
                Tento zákazník je archivován
              </p>
              <p className="text-xs text-warning mt-0.5">
                {selectedCustomer.archivedAt
                  ? `Archivováno dne ${new Date(selectedCustomer.archivedAt).toLocaleDateString('cs-CZ')}.`
                  : 'Datum archivace není evidováno.'}{' '}
                Doklady a předpisy zůstávají zachovány. Zákazníka lze obnovit.
              </p>
            </div>
            {can('customers.archive') && <button
              type="button"
              disabled={Boolean(customerAction)}
              aria-busy={customerAction === 'restore'}
              onClick={() => restoreCustomer(selectedCustomer)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-warning-border hover:bg-warning-soft text-warning rounded-control text-xs font-semibold transition-colors cursor-pointer"
            >
              {customerAction === 'restore' ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" aria-hidden="true" />}
              {customerAction === 'restore' ? 'Obnovuji…' : 'Obnovit zákazníka'}
            </button>}
          </div>
        )}

        <RecordBackLink list="/customers" />

        <div className="record-workspace-grid grid grid-cols-1 min-[1440px]:grid-cols-[minmax(0,7fr)_minmax(22.5rem,3fr)] gap-5 items-start">
        <div className="min-w-0 space-y-5">
        <div className="customer-sticky-chrome">
          <div className="customer-identity-bar bg-surface p-4 sm:p-5">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="page-title">{selectedCustomer.name}</h2>
                <StatusBadge type="customer" status={selectedCustomer.status ?? 'inactive'} />
                <span className="text-sm font-semibold text-primary-ink tabular-nums whitespace-nowrap">{customerVs ? `VS ${customerVs}` : 'VS není vyplněný'}</span>
              </div>
            </div>
            {!selectedCustomer.isArchived && (
              <div className="customer-secondary-actions">
                {can('payments.cash') && <button type="button" onClick={() => { setCashModalInitialScheduleId(null); setIsCashModalOpen(true); }} className="customer-primary-action px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-on-solid rounded-control font-semibold text-xs inline-flex items-center justify-center gap-1.5"><Banknote className="w-4 h-4" aria-hidden="true" />Přijmout hotovost</button>}
                {can('customers.edit') && <button type="button" onClick={() => { setCustomerToEdit(selectedCustomer); setIsEditModalOpen(true); }} className="customer-inline-action inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-control font-semibold text-xs"><Edit className="size-3.5" aria-hidden="true" />Upravit údaje</button>}
                {can('rentals.create') && <button type="button" onClick={() => setIsAssignModalOpen(true)} className="customer-inline-action inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-control font-semibold text-xs"><Plus className="size-3.5" aria-hidden="true" />Přiřadit zařízení</button>}
                {can('customers.archive') && <button type="button" disabled={Boolean(customerAction)} aria-busy={customerAction === 'archive'} onClick={() => archiveCustomer(selectedCustomer)} className="customer-inline-action inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-danger rounded-control font-semibold text-xs">{customerAction === 'archive' ? <Spinner className="size-3.5" /> : <Archive className="size-3.5" aria-hidden="true" />}{customerAction === 'archive' ? 'Archivuji…' : 'Archivovat'}</button>}
                <RecordActionsMenu>
                  <summary>Další</summary>
                  <div>
                    {can('customers.edit') && <button type="button" className="customer-menu-only" onClick={(event) => { closeCustomerMenu(event); setCustomerToEdit(selectedCustomer); setIsEditModalOpen(true); }}><Edit className="mr-1.5 inline size-3.5" aria-hidden="true" />Upravit údaje</button>}
                    {can('rentals.create') && <button type="button" className="customer-menu-only" onClick={(event) => { closeCustomerMenu(event); setIsAssignModalOpen(true); }}><Plus className="mr-1.5 inline size-3.5" aria-hidden="true" />Přiřadit zařízení</button>}
                    {can('customers.archive') && <button type="button" disabled={Boolean(customerAction)} className="customer-archive-action" onClick={(event) => { closeCustomerMenu(event); archiveCustomer(selectedCustomer); }}><Archive className="mr-1.5 inline size-3.5" aria-hidden="true" />Archivovat</button>}
                  </div>
                </RecordActionsMenu>
              </div>
            )}
          </div>
          <div
            className="customer-finance-tabs"
            role="tablist"
            aria-label="Finance zákazníka"
            onKeyDown={(e) => {
              const tabIds = ['rentals', 'schedules', 'payments', 'credit'] as const;
              const currentIdx = tabIds.indexOf(financeTab);
              let nextIdx = -1;
              if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % tabIds.length;
              else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + tabIds.length) % tabIds.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = tabIds.length - 1;
              if (nextIdx !== -1) {
                e.preventDefault();
                setFinanceTab(tabIds[nextIdx]);
                const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                buttons[nextIdx]?.focus();
              }
            }}
          >
            {([
              ['rentals', 'Pronájmy', activeCustomerDevices.length],
              ['schedules', 'Předpisy a odkup', availableCustomerSchedules.length],
              ['payments', 'Platby a pokladna', customerPaymentEvents.length],
              ['credit', 'Kreditní kniha', null],
            ] as const).map(([id, label, count]) => (
              <button key={id} type="button" id={`customer-tab-${id}`} role="tab" aria-controls={`customer-panel-${id}`} tabIndex={financeTab === id ? 0 : -1} aria-selected={financeTab === id} onClick={() => setFinanceTab(id)} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === id ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
                {label} {count !== null && <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === id ? 'bg-surface text-primary-ink border border-primary/20' : 'bg-surface-raised text-ink-secondary'}`}>{count}</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="panel overflow-hidden">
          <div className="customer-summary-shortcuts grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-rule bg-surface">
            <button type="button" className="customer-summary-shortcut" onClick={() => openCustomerSummary('overdue')}>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="text-muted block text-xs font-medium">Po splatnosti</span>
                <span className={`text-xl font-semibold tabular-nums block ${overdueDebt > 0 ? 'text-danger' : 'text-ink'}`}>{formatCurrency(overdueDebt)}</span>
                {overdueDebt > 0 && nextUnpaidSchedule && (
                  <span className="text-xs text-muted block">Nejstarší splatnost <span className="whitespace-nowrap">{formatDate(nextUnpaidSchedule.dueDate)}</span></span>
                )}
              </span>
              <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
            </button>
            <button type="button" className="customer-summary-shortcut" onClick={() => openCustomerSummary('unpaid')}>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="text-muted block text-xs font-medium">Celkem k úhradě</span>
                <span className="text-xl font-semibold tabular-nums text-ink block">{formatCurrency(totalDebt)}</span>
                {totalDebt > 0 && inTermDebt > 0 && (
                  <span className="text-xs text-muted tabular-nums block">V termínu {formatCurrency(inTermDebt)}</span>
                )}
              </span>
              <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
            </button>
            <button type="button" className="customer-summary-shortcut" onClick={() => openCustomerSummary('rentals')}>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="text-muted block text-xs font-medium">Měsíční nájem</span>
                <span className="text-xl font-semibold tabular-nums text-ink block">{formatCurrency(totalMonthlyRent)}</span>
                <span className="text-xs text-muted block">{czechCount(activeCustomerDevices.length, 'aktivní pronájem', 'aktivní pronájmy', 'aktivních pronájmů')}</span>
              </span>
              <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
            </button>
            <button type="button" className="customer-summary-shortcut" onClick={() => openCustomerSummary('credit')}>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="text-muted block text-xs font-medium">Volný kredit</span>
                {(() => {
                  const creditBalance = Number(selectedCustomer.creditBalance) || 0;
                  return (
                    <>
                      <span className={`text-xl font-semibold tabular-nums block ${creditBalance > 0 ? 'text-success' : 'text-ink'}`}>
                        {formatCurrency(creditBalance)}
                      </span>
                      {creditBalance > 0 && (
                        <span className="text-xs text-muted block">Připraveno k zápočtu</span>
                      )}
                    </>
                  );
                })()}
              </span>
              <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
            </button>
          </div>
          {currentPeriodScheduled > 0 && (
            <div className="border-t border-rule px-4 py-2 text-xs text-muted tabular-nums">
              Předepsáno za {formatPeriod(currentBillingPeriod)}: <strong className="text-ink">{formatCurrency(currentPeriodScheduled)}</strong>
            </div>
          )}
        </div>

        {/* Pronájmy sdílejí pracovní prostor s finanční historií. */}
        {financeTab === 'rentals' && (
        <div id="customer-panel-rentals" role="tabpanel" aria-labelledby="customer-tab-rentals" className="panel customer-ledger-panel overflow-hidden">
          <CustomerLedgerHeader title="Pronájmy">
            <div className="customer-ledger-segments" role="group" aria-label="Stav pronájmů">
              <button type="button" aria-pressed={deviceTab === 'active'} onClick={() => setDeviceTab('active')}>Aktivní <span>{activeCustomerDevices.length}</span></button>
              <button type="button" aria-pressed={deviceTab === 'terminated'} onClick={() => setDeviceTab('terminated')}>Ukončené <span>{terminatedCustomerRentals.length}</span></button>
            </div>
          </CustomerLedgerHeader>

          {resourceStates.rentals === 'error' ? (
            <ErrorState compact message="Pronájmy zákazníka se nepodařilo načíst." onRetry={() => setRentalRefresh(value => value + 1)} />
          ) : canReadRentals && resourceStates.rentals !== 'ready' ? <LoadingState compact /> : <>
          {/* Active Devices Table */}
          {deviceTab === 'active' && (
            <>
            <p className="scroll-hint">Tabulku lze posouvat do strany. Ukončení pronájmu zůstává vpravo.</p>
            <div className="overflow-x-auto">
              <table className="data-table table-sticky-end w-full text-left text-xs border-collapse">
                <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary select-none">
                  <tr>
                    <th className="py-2 px-3">Zařízení</th>
                    <th className="py-2 px-3">Typ</th>
                    <th className="py-2 px-3 text-center">Měsíční nájem</th>
                    <th className="py-2 px-3 text-center">Platba za {formatPeriod(currentBillingPeriod)}</th>
                    <th className="py-2 px-3 text-center">Akce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink">
                  {activeCustomerDevices.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted">
                        <HardDrive className="w-6 h-6 text-ink-secondary mx-auto mb-1.5" aria-hidden="true" />
                        Tento zákazník nemá aktuálně přiřazené žádné aktivní zařízení.
                        <div className="mt-2">
                          {can('rentals.create') && !selectedCustomer.isArchived && <button
                            type="button"
                            onClick={() => setIsAssignModalOpen(true)}
                            className="px-2.5 py-1 bg-primary hover:bg-primary-hover text-on-solid rounded-control font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Přiřadit zařízení ze skladu
                          </button>}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    activeCustomerDevices.slice((rentalPage - 1) * historyPageSize, rentalPage * historyPageSize).map((d) => {
                      const currentSched = schedules.find((s) =>
                        s.deviceId === d.id
                        && s.customerId === selectedCustomer.id
                        && s.status !== 'cancelled'
                        && (!d.rentalId || s.rentalId === d.rentalId)
                        && getScheduleAccountingPeriod(s) === currentBillingPeriod
                      );
                      return (
                        <tr
                          key={d.rentalId || d.id}
                          onClick={canReadDevices ? () => navigateToDevice(d.id) : undefined}
                          className={canReadDevices ? 'hover:bg-surface-subtle cursor-pointer transition-colors group' : 'transition-colors'}
                        >
                          <td className={`py-1.5 px-3 max-w-[16rem] font-semibold text-ink${canReadDevices ? ' group-hover:text-primary-ink' : ''}`}>
                            {canReadDevices ? (
                              <button type="button" onClick={event => { event.stopPropagation(); navigateToDevice(d.id); }} title={d.name} className="block max-w-full truncate text-left focus:underline">{d.name}</button>
                            ) : (
                              <span title={d.name} className="block max-w-full truncate text-left">{d.name}</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-ink-secondary">{d.type}</td>
                          <td className="py-1.5 px-3 text-center tabular-nums font-semibold text-ink">
                            {formatCurrency(d.monthlyRent)}
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            {currentSched ? (
                              <StatusBadge
                                type="schedule"
                                status={getScheduleEffectiveStatus(currentSched)}
                                dueDate={currentSched.dueDate}
                                period={currentSched.period}
                                isPrepaid={currentSched.isPrepaid}
                                scheduledAmount={currentSched.scheduledAmount}
                              />
                            ) : (
                              <span className="text-ink-secondary text-xs">Bez předpisu</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {can('rentals.return') && <button
                              type="button"
                              onClick={() => setTerminatingDevice(d)}
                              className="record-action"
                              title="Ukončit pronájem a vrátit zařízení na sklad"
                            >
                              <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ukončit pronájem</span>
                            </button>}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            </>
          )}

          {/* Terminated Devices Table */}
          {deviceTab === 'terminated' && (
            <div className="overflow-x-auto">
              <table className="data-table table-fixed w-full min-w-[40rem] text-left text-xs border-collapse">
                <colgroup>
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '22%' }} />
                </colgroup>
                <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary select-none">
                  <tr>
                    <th className="py-2 px-2">Ukončené zařízení</th>
                    <th className="py-2 px-2">Typ</th>
                    <th className="py-2 px-2">Doba pronájmu</th>
                    <th className="py-2 px-2 text-center">Dřívější nájem</th>
                    <th className="py-2 px-1.5 text-center">Stav vrácení / Důvod</th>
                    <th className="py-2 px-1.5 text-center">Předávací protokol</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink">
                  {terminatedCustomerRentals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-muted">
                        <Archive className="w-6 h-6 text-ink-secondary mx-auto mb-1.5" aria-hidden="true" />
                        Tento zákazník nemá žádné dříve ukončené pronájmy.
                      </td>
                    </tr>
                  ) : (
                    terminatedCustomerRentals.slice((rentalPage - 1) * historyPageSize, rentalPage * historyPageSize).map(({ rental, device: d }) => {
                      const historicalVs = (rental.variableSymbol || '').replace(/^0+/, '');
                      const currentVs = (selectedCustomer.variableSymbol || '').replace(/^0+/, '');
                      const rentDisplay = rental.monthlyPrice ?? d?.monthlyRent;
                      const endDate = rental.returnedAt || rental.endDate;
                      const dateDisplay = rental.startDate && endDate
                        ? `${formatDate(rental.startDate)} až ${formatDate(endDate)}`
                        : '-';
                      const isBuyout = schedules.some((s) => s.period === 'ODKUP' && s.rentalId === rental.id)
                        || (rental.id.startsWith('legacy-') && d?.status === 'sold' && d.soldToCustomerId === selectedCustomer.id);
                      const deviceName = d?.name || rental.equipmentName || 'Neznámé zařízení';

                      const canOpenDevice = Boolean(d && canReadDevices);
                      return (
                        <tr
                          key={rental.id}
                          onClick={canOpenDevice ? () => navigateToDevice(d!.id) : undefined}
                          className={canOpenDevice ? 'hover:bg-surface-subtle cursor-pointer transition-colors group bg-surface-subtle/30' : 'transition-colors bg-surface-subtle/30'}
                        >
                          <td className={`py-1.5 px-2 font-semibold text-ink${canOpenDevice ? ' group-hover:text-primary-ink' : ''}`}>
                            {canOpenDevice ? (
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); navigateToDevice(d!.id); }}
                                className="block max-w-full truncate text-left focus:underline"
                                title={deviceName}
                              >
                                {deviceName}
                              </button>
                            ) : (
                              <div className="truncate" title={deviceName}>{deviceName}</div>
                            )}
                            {historicalVs && historicalVs !== currentVs && (
                              <div className="text-xs text-ink-secondary tabular-nums font-normal truncate leading-tight">
                                VS dokladů: {rental.variableSymbol}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-ink-secondary truncate">
                            {d?.type || rental.equipmentType || '-'}
                          </td>
                          <td className="py-1.5 px-2 tabular-nums text-ink-secondary">
                            <div className="font-semibold text-xs leading-tight">{dateDisplay}</div>
                          </td>
                          <td className="py-1.5 px-2 text-center tabular-nums text-ink-secondary">
                            {formatCurrency(rentDisplay)}
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <div className="inline-flex flex-col items-start text-left max-w-full">
                              <span
                                title={isBuyout ? 'Odkoupeno' : 'Vráceno na sklad'}
                                className={`ui-status-pill ${isBuyout ? 'bg-contrast text-on-solid border-muted' : 'bg-surface-raised text-ink-secondary border-rule-strong'}`}
                              >
                                <span>{isBuyout ? 'Odkoupeno' : 'Vráceno na sklad'}</span>
                              </span>
                              {(rental.installationAddress || d?.location) && (
                                <div className="text-xs text-muted truncate max-w-[var(--pill-width,9.75rem)] leading-tight mt-px" title={rental.installationAddress || d?.location}>
                                  {rental.installationAddress || d?.location}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            {d?.handoverProtocol ? (
                              <div
                                title={d.handoverProtocol.docNumber}
                                className="ui-status-pill bg-primary-soft border-primary text-primary-ink font-medium"
                              >
                                <FileText className="w-3 h-3 text-primary-ink shrink-0" aria-hidden="true" />
                                <span className="tabular-nums font-semibold">{d.handoverProtocol.docNumber}</span>
                              </div>
                            ) : (
                              <span className="text-muted text-xs">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
          <TablePagination className="customer-ledger-pagination" currentPage={rentalPage} totalItems={deviceTab === 'active' ? activeCustomerDevices.length : terminatedCustomerRentals.length} pageSize={historyPageSize} onPageChange={setRentalPage} onPageSizeChange={setHistoryPageSize} itemLabel="pronájmů" />
          </>}
        </div>

        )}
        {/* Section: Historie platebních předpisů */}
        {financeTab === 'schedules' && (
        <div id="customer-panel-schedules" role="tabpanel" aria-labelledby="customer-tab-schedules" className="panel customer-ledger-panel overflow-hidden">
          <CustomerLedgerHeader title="Předpisy a odkup" filtersClassName="customer-schedule-filters" summary={scheduleDeviceName ? <strong>{scheduleDeviceName}</strong> : undefined}>
              <div className="customer-ledger-segments" role="group" aria-label="Stav předpisů">
                {([
                  ['all', `Vše (${eligibleCustomerSchedules.length})`],
                  ['unpaid', `K úhradě (${unpaidCount})`],
                  ['overdue', `Po splatnosti (${overdueCount})`],
                  ['inTerm', `V termínu (${inTermCount})`],
                  ['paid', `Zaplacené (${paidCount})`],
                ] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={historyStatusFilter === id} onClick={() => {
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev);
                      next.set('tab', 'schedules');
                      next.set('filter', id);
                      return next;
                    }, { replace: true, preventScrollReset: true, state: location.state });
                  }} >{label}</button>
                ))}
              </div>
              <div className="customer-ledger-filters-end">
                <FilterSelect aria-label="Filtrovat podle období" value={historyPeriodFilter} onChange={(e) => setHistoryPeriodFilter(e.target.value)}>
                  <option value="all">Všechna období</option>
                  <optgroup label="Celé roky">{historyYears.map((yr) => <option key={yr} value={yr}>Rok {yr}</option>)}</optgroup>
                  <optgroup label="Konkrétní měsíce">{historyPeriods.map((p) => <option key={p} value={p}>{formatPeriod(p)}</option>)}</optgroup>
                </FilterSelect>
                <FilterSelect aria-label="Filtrovat podle způsobu úhrady" value={historyMethodFilter} onChange={(event) => setHistoryMethodFilter(event.target.value as PaymentMethodFilter)}>
                  <option value="all">Způsob úhrady</option>
                  <option value="cash">Hotovost</option>
                  <option value="bank">Bankovní převod</option>
                </FilterSelect>
                {showScheduleDeviceColumn && (
                  <FilterSelect aria-label="Filtrovat podle zařízení" value={historyDeviceFilter} onChange={(event) => setHistoryDeviceFilter(event.target.value)}>
                    <option value="all">Všechna zařízení</option>
                    {historyDeviceOptions.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}
                  </FilterSelect>
                )}
              </div>
          </CustomerLedgerHeader>

          <p className="scroll-hint">Tabulku lze posouvat do strany.</p>
          <div className="overflow-x-auto">
            <table className={`customer-schedules-table data-table w-full text-left text-xs border-collapse${showScheduleDeviceColumn ? ' customer-schedules-table-devices' : ''}`}>
              <colgroup>
                <col className="customer-schedule-col-period" />
                {showScheduleDeviceColumn && <col className="customer-schedule-col-device" />}
                <col className="customer-schedule-col-status" />
                <col className="customer-schedule-col-due" />
                <col className="customer-schedule-col-amount" />
                <col className="customer-schedule-col-method" />
              </colgroup>
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary select-none">
                <tr>
                  <SortableHeader label="Období" active={scheduleSort.key === 'date'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('date')} className="align-middle" />
                  {showScheduleDeviceColumn && <SortableHeader label="Zařízení" active={scheduleSort.key === 'device'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('device')} className="align-middle" />}
                  <th className="py-2 px-3 text-center align-middle">Stav</th>
                  <th className="py-2 px-3 align-middle">Splatnost</th>
                  <SortableHeader label="K úhradě" active={scheduleSort.key === 'amount'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('amount')} align="center" className="align-middle" />
                  <th className="customer-schedule-method py-2 px-3 align-middle">Způsob úhrady</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {filteredCustomerSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={showScheduleDeviceColumn ? 6 : 5} className="p-6 text-center text-muted font-sans align-middle">
                      Zadanému filtru nevyhovují žádné platební předpisy.
                    </td>
                  </tr>
                ) : (
                  paginatedCustomerSchedules.map((sch) => {
                    const dev = devices.find((d) => d.id === sch.deviceId);
                    const partial = sch.remainingAmount > 0.009 && sch.remainingAmount < sch.scheduledAmount - 0.009;
                    const settled = sch.remainingAmount <= 0.009;
                    const scheduleStatus = getScheduleEffectiveStatus(sch);
                    const paymentMethod = schedulePaymentMethod(sch, customerAllocations, transactions);
                    return (
                      <tr
                        key={sch.id}
                        {...clickableRow(() => setSelectedScheduleId(sch.id))}
                        className="hover:bg-surface-subtle cursor-pointer transition-colors"
                      >
                        <td className="py-1.5 px-3 font-sans font-semibold text-ink align-middle">
                          <button type="button" onClick={event => { event.stopPropagation(); setSelectedScheduleId(sch.id); }} className="text-left hover:underline">{formatScheduleLabel(sch, formatPeriod)}</button>
                        </td>
                        {showScheduleDeviceColumn && (
                          <td className="customer-schedule-device py-1.5 px-3 font-sans font-medium text-ink align-middle" title={dev?.name}>
                            {dev?.name}
                          </td>
                        )}
                        <td className="py-1.5 px-3 font-sans text-center align-middle">
                          <StatusBadge
                            appearance={scheduleStatus === 'overdue' ? 'chip' : 'text'}
                            type="schedule"
                            status={scheduleStatus}
                            dueDate={sch.dueDate}
                            period={sch.period}
                            isPrepaid={sch.isPrepaid}
                            scheduledAmount={sch.scheduledAmount}
                          />
                        </td>
                        <td className="py-1.5 px-3 text-ink-secondary align-middle whitespace-nowrap">{formatDate(sch.dueDate)}</td>
                        <td className="py-1.5 px-3 text-center tabular-nums text-ink align-middle whitespace-nowrap">
                          <span className={settled ? 'font-normal' : 'font-semibold'}>{formatCurrency(sch.remainingAmount)}</span>
                          {partial && <span className="text-xs text-muted font-normal"> z {formatCurrency(sch.scheduledAmount)}</span>}
                        </td>
                        <td className="customer-schedule-method py-1.5 px-3 align-middle">
                          {paymentMethod === '—' || !paymentMethod ? <span className="text-muted">-</span> : paymentMethod}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <TablePagination className="customer-ledger-pagination"
            variant="compact"
            currentPage={historyPage}
            totalItems={filteredCustomerSchedules.length}
            pageSize={historyPageSize}
            onPageChange={setHistoryPage}
            onPageSizeChange={setHistoryPageSize}
            itemLabel="předpisů"
          />
        </div>
        )}

        {/* Historie plateb / bankovních a hotovostních alokací */}
        {financeTab === 'payments' && (
        <div id="customer-panel-payments" role="tabpanel" aria-labelledby="customer-tab-payments" className="panel customer-ledger-panel overflow-hidden">
          <CustomerLedgerHeader title="Platby a pokladna" summary={<>Přijaté platby: <strong>{formatCurrency(customerPaymentEvents.filter(e => e.kind === 'payment' && transactions.find(t => t.id === e.allocation.bankTransactionId)?.status !== 'cancelled').reduce((sum, e) => sum + e.amount, 0))}</strong></>}>
            <div className="customer-ledger-filters-end">
              {paymentMethodFilter}
              {deviceFilter}
            </div>
          </CustomerLedgerHeader>
          <MobileTableSort label="Řazení plateb zákazníka" columns={[['date', 'Datum'], ['device', 'Zařízení'], ['amount', 'Částka']]} sort={paymentSort} onSort={togglePaymentSort} />

          <div className="customer-payments-scroll overflow-x-auto">
            <table className="customer-payments-table data-table w-full text-left text-xs border-collapse">
              <colgroup><col style={{ width: '11%' }} /><col style={{ width: '18%' }} /><col style={{ width: '11%' }} /><col style={{ width: '26%' }} /><col style={{ width: '11%' }} /><col style={{ width: '23%' }} /></colgroup>
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary select-none">
                <tr>
                  <SortableHeader label="Datum" active={paymentSort.key === 'date'} direction={paymentSort.direction} onClick={() => togglePaymentSort('date')} />
                  <th className="py-2 px-3">Doklad</th>
                  <th>Způsob úhrady</th>
                  <SortableHeader label="Zařízení / období" active={paymentSort.key === 'device'} direction={paymentSort.direction} onClick={() => togglePaymentSort('device')} />
                  <SortableHeader label="Částka" active={paymentSort.key === 'amount'} direction={paymentSort.direction} onClick={() => togglePaymentSort('amount')} align="center" />
                  <th className="py-2 px-1.5 text-center">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {customerPaymentEvents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-muted font-sans">
                      Zatím nejsou evidovány žádné platby ani odpisy pohledávek.
                    </td>
                  </tr>
                ) : (
                  customerPaymentEvents.slice((paymentPage - 1) * historyPageSize, paymentPage * historyPageSize).map((event) => {
                    if (event.kind === 'writeoff') {
                      const schedule = event.schedule;
                      const device = devices.find(d => d.id === event.deviceId);
                      return <tr key={event.id} className="customer-payment-writeoff">
                        <td className="whitespace-nowrap">{formatDate(event.date)}</td>
                        <td><div className="font-semibold truncate">{event.adjustmentKind === 'discount' ? 'Sleva / částečný odpis' : 'Odpis pohledávky'}</div><div className="text-muted truncate" title={schedule.invoiceNumber}>{schedule.invoiceNumber || 'Bez peněžního pohybu'}</div></td>
                        <td className="text-muted">-</td>
                        <td><div className="truncate" title={device?.name}>{device?.name || '-'}</div><div className="text-muted truncate" title={hideInternalIds(event.reason)}>{formatScheduleLabel(schedule, formatPeriod)}, {hideInternalIds(event.reason)}</div></td>
                        <td className="text-center tabular-nums whitespace-nowrap font-semibold">{formatCurrency(event.amount)}</td>
                        <td className="px-1.5 text-center"><button type="button" className="text-primary-ink font-semibold" onClick={() => setSelectedScheduleId(schedule.id)}>Detail předpisu</button></td>
                      </tr>;
                    }
                    const alloc = event.allocation;
                    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                    const dev = devices.find((d) => d.id === alloc.deviceId || d.id === sch?.deviceId);
                    const relatedSchedules = schedules.filter(s => s.customerId === selectedCustomer.id && (tx?.allocations || []).some(a => a.paymentScheduleId === s.id));
                    const deviceNames = [...new Set(relatedSchedules.map(s => devices.find(d => d.id === s.deviceId)?.name).filter(Boolean))];
                    const deviceLabel = deviceNames.length > 1 ? `Více zařízení (${deviceNames.length})` : dev?.name || (tx?.creditAmount ? 'Vklad do kreditu' : '-');
                    const periodLabel = relatedSchedules.length > 1 ? `${relatedSchedules.length} předpisy` : sch ? formatScheduleLabel(sch, formatPeriod) : tx?.creditAmount ? 'Bez přiřazení k předpisu' : '-';
                    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                    const docNumber = paymentDocumentLabel((tx ? storedPaymentDocumentNumber(tx) : alloc.receiptNumber) || alloc.bankTransactionId, isCash ? 'Hotovostní platba' : 'Bankovní platba');

                    return (
                      <tr key={alloc.id} {...clickableRow(tx ? () => openPayment(tx.id) : undefined)} className={tx ? `hover:bg-surface-subtle cursor-pointer ${tx.status === 'cancelled' ? 'payment-cancelled-row' : ''}` : undefined}>
                        <td className="py-1.5 px-3 whitespace-nowrap">{formatDate(alloc.allocatedAt)}</td>
                        <td className="py-1.5 px-3 min-w-0">
                          <button
                            type="button"
                            onClick={event => { event.stopPropagation(); if (tx) openPayment(tx.id); }}
                            className="block max-w-full truncate font-semibold text-ink hover:underline tabular-nums text-left"
                            title={docNumber}
                          >
                            {docNumber}
                          </button>
                        </td>
                        <td>{isCash ? 'Hotovost' : 'Převod'}</td>
                        <td className="py-1.5 px-3 min-w-0 max-w-[17.5rem]">
                          <div className="truncate text-ink" title={deviceNames.join(', ')}>{deviceLabel}</div>
                          <div className="text-xs text-muted truncate" >
                            {periodLabel}
                          </div>
                        </td>
                        <td className={`py-1.5 px-3 text-center font-semibold tabular-nums whitespace-nowrap ${tx?.status === 'cancelled' ? 'text-muted line-through' : 'text-ink'}`}>
                          {formatCurrency(alloc.amount)}
                        </td>
                        <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                          {tx?.status === 'cancelled' ? (
                            <span className="text-xs text-muted">Stornováno</span>
                          ) : can(isCash ? 'payments.cancel' : 'payments.reallocate') ? (
                            <button type="button" onClick={event => { event.stopPropagation(); setCancellationNote(''); setStornoAlloc(alloc); }} className="record-text-action" title={isCash ? 'Účetně stornovat PPD' : 'Odpárovat bankovní transakci'}>
                              {isCash ? 'Stornovat' : 'Odpárovat'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TablePagination className="customer-ledger-pagination" currentPage={paymentPage} totalItems={customerPaymentEvents.length} pageSize={historyPageSize} onPageChange={setPaymentPage} onPageSizeChange={setHistoryPageSize} itemLabel="událostí" />
        </div>
        )}

        {financeTab === 'credit' && (
          <div id="customer-panel-credit" role="tabpanel" aria-labelledby="customer-tab-credit" className="panel customer-ledger-panel overflow-hidden">
            <CustomerLedgerHeader
              title="Kreditní kniha"
              summary={<>Volný kredit: <strong>{formatCurrency(Number(selectedCustomer.creditBalance || 0))}</strong></>}
            >
              {!selectedCustomer.isArchived && Number(selectedCustomer.creditBalance) > 0 && (
                <div className="customer-ledger-filters-end">
                  {can('payments.refund') && <button
                    type="button"
                    aria-expanded={isRefundFormOpen}
                    onClick={() => {
                      setIsRefundFormOpen((prev) => {
                        const next = !prev;
                        if (next) {
                          setRefundAmount(String(Number(selectedCustomer.creditBalance) || 0));
                          setRefundNote('');
                          setRefundError('');
                        }
                        return next;
                      });
                    }}
                    className="h-8 min-h-8 px-3 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-control font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isRefundFormOpen ? 'Zrušit vratku' : 'Vrátit přeplatek'}</span>
                  </button>}
                </div>
              )}
            </CustomerLedgerHeader>
            {can('payments.refund') && isRefundFormOpen && !selectedCustomer.isArchived && Number(selectedCustomer.creditBalance) > 0 && (() => {
              const maxRefund = Number(selectedCustomer.creditBalance) || 0;
              const parsedRefund = parseFloat(refundAmount);
              const isRefundInvalid = !refundNote.trim() || Number.isNaN(parsedRefund) || !Number.isInteger(parsedRefund) || parsedRefund <= 0 || parsedRefund > maxRefund;
              return (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (isRefundInvalid) return;
                    setIsRefunding(true);
                    setRefundError('');
                    try {
                      const success = await refundCredit(selectedCustomer.id, {
                        amount: parsedRefund,
                        paymentMethod: 'cash',
                        note: refundNote.trim(),
                      });
                      if (success) {
                        setIsRefundFormOpen(false);
                        setRefundNote('');
                        setDetailAttempt((value) => value + 1);
                      }
                    } catch (err) {
                      setRefundError(getErrorMessage(err));
                    } finally {
                      setIsRefunding(false);
                    }
                  }}
                  className="border-b border-rule bg-surface-subtle/60 p-3 sm:px-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">Výplata přeplatku z pokladny (VPD)</span>
                    <span className="text-muted">Číslo výdajového dokladu se přidělí automaticky po uložení.</span>
                  </div>
                  {refundError && (
                    <p role="alert" className="p-2.5 rounded-control bg-danger-soft border border-danger-border text-danger">
                      {refundError}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4 lg:col-span-3">
                      <label htmlFor="inline-refund-amount" className="block text-xs font-semibold text-ink-secondary mb-1">
                        Částka (Kč)
                      </label>
                      <input
                        id="inline-refund-amount"
                        type="text" inputMode="numeric"
                        required
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-surface border border-field-border rounded-control text-xs tabular-nums font-semibold text-ink"
                      />
                    </div>
                    <div className="sm:col-span-8 lg:col-span-5">
                      <label htmlFor="inline-refund-note" className="block text-xs font-semibold text-ink-secondary mb-1">
                        Důvod / Poznámka
                      </label>
                      <input
                        id="inline-refund-note"
                        type="text"
                        value={refundNote}
                        onChange={(e) => setRefundNote(e.target.value)}
                        placeholder="Např. Vrácení nevyužité kauce..."
                        className="w-full px-2.5 py-1.5 bg-surface border border-field-border rounded-control text-xs text-ink"
                      />
                    </div>
                    <div className="sm:col-span-12 lg:col-span-4 flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isRefunding}
                        onClick={() => {
                          setIsRefundFormOpen(false);
                          setRefundError('');
                        }}
                      >
                        Zrušit
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        isLoading={isRefunding}
                        loadingText="Ukládám…"
                        disabled={isRefundInvalid}
                      >
                        Vyplatit VPD
                      </Button>
                    </div>
                  </div>
                </form>
              );
            })()}
            {creditOwner !== creditVersion || resourceStates.credit === 'loading' ? <LoadingState compact /> : resourceStates.credit === 'error' ? <ErrorState message="Kreditní knihu se nepodařilo načíst." onRetry={() => setDetailAttempt(value => value + 1)} /> : <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-xs">
                <thead className="bg-surface-raised border-b border-rule text-ink-secondary"><tr><th className="py-2 px-3">Datum</th><th className="py-2 px-3">Typ</th><th className="py-2 px-3">Reference / poznámka</th><th className="py-2 px-3 text-center">Částka</th></tr></thead>
                <tbody className="divide-y divide-rule">
                  {creditLedger.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted">Kreditní kniha zatím neobsahuje žádné pohyby.</td></tr> : creditLedger.slice((creditPage - 1) * historyPageSize, creditPage * historyPageSize).map((entry) => {
                    const noteText = hideInternalIds(entry.note) || '-';
                    return (
                    <tr key={entry.id} className="hover:bg-surface-subtle">
                      <td className="py-1.5 px-3 tabular-nums whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                      <td className="py-1.5 px-3 font-semibold whitespace-nowrap">{{ overpayment: 'Vznik přeplatku', bank_payment: 'Příchozí platba', applied: 'Započteno na předpis', credit_applied: 'Automaticky započteno na předpis', credit_released: 'Vrácení zápočtu do kreditu', refund: 'Vrácení přeplatku' }[entry.entryType]}</td>
                      <td className="py-1.5 px-3 text-ink-secondary max-w-[20rem]"><div className="flex items-center gap-2 min-w-0"><span className="truncate" title={noteText !== '-' ? noteText : undefined}>{noteText}</span>{entry.receiptNumber && <button type="button" className="shrink-0 text-primary-ink underline" onClick={() => {
                        const targetCustomer = allCustomers.find(customer => customer.id === entry.customerId);
                        setGlobalReceiptData({
                          receiptKind: 'expense',
                          paymentType: 'cash',
                          receiptNumber: entry.receiptNumber!,
                          date: entry.receiptSnapshot?.date || pragueDateFromTimestamp(entry.createdAt) || entry.createdAt.slice(0, 10),
                          totalAmount: Math.abs(entry.amount),
                          payerName: targetCustomer?.name || 'Zákazník',
                          payerAddress: [targetCustomer?.street, targetCustomer?.city, targetCustomer?.zip].filter(Boolean).join(', ') || targetCustomer?.address || '',
                          historicalDetailsUnverified: !entry.receiptSnapshot,
                          ...entry.receiptSnapshot,
                          payerIc: formatRealIco(entry.receiptSnapshot?.payerIc ?? targetCustomer?.ic ?? targetCustomer?.ico),
                          purpose: entry.receiptSnapshot?.purpose || entry.note || 'Vratka přeplatku',
                          items: [],
                        });
                      }}>Doklad {entry.receiptNumber}</button>}</div></td>
                      <td className={`py-1.5 px-3 text-center tabular-nums font-semibold whitespace-nowrap ${entry.amount > 0 ? 'text-success' : 'text-ink'}`}>{entry.amount > 0 ? '+' : ''}{formatCurrency(entry.amount)}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>}
            {creditOwner === creditVersion && resourceStates.credit === 'ready' && <TablePagination className="customer-ledger-pagination" currentPage={creditPage} totalItems={creditLedger.length} pageSize={historyPageSize} onPageChange={setCreditPage} onPageSizeChange={setHistoryPageSize} itemLabel="pohybů" />}
          </div>
        )}



        </div>
        <aside className="min-w-0" aria-label="Vizitka zákazníka">
        {/* C & D: 3 Balanced Columns: Kontaktní údaje, Dokumenty a smlouvy, Bankovní účty */}
        <div className="panel overflow-hidden">
          <div className="record-sidebar-grid text-sm">
            {/* Box 1: KONTAKTNÍ ÚDAJE & ADRESA */}
            <div className="p-4 sm:p-5 min-w-0 flex flex-col justify-between space-y-3">
              <div className="space-y-3">
                <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-muted" />
                  <span>Kontaktní údaje a adresa</span>
                </div>

                <div className="space-y-2 text-ink">
                  {/* Adresa */}
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-ink text-xs leading-snug">
                        {selectedCustomer.street || [selectedCustomer.city, selectedCustomer.zip].filter(Boolean).join(', ') || 'Adresa sídla neuvedena'}
                      </div>
                      {selectedCustomer.city && selectedCustomer.street && (
                        <div className="text-muted text-xs leading-snug">
                          {[selectedCustomer.city, selectedCustomer.zip].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Kontaktní osoba */}
                  {selectedCustomer.contactPerson && (
                    <div className="flex items-center gap-2 text-ink">
                      <User className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span className="font-medium text-ink text-xs truncate">
                        {selectedCustomer.contactPerson}
                      </span>
                    </div>
                  )}

                  {/* Telefon */}
                  {selectedCustomer.phone && (
                    <div className="flex items-center gap-2 text-ink tabular-nums font-semibold text-xs">
                      <Phone className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span>{selectedCustomer.phone}</span>
                    </div>
                  )}

                  {/* E-mail */}
                  {selectedCustomer.email && (
                    <div className="flex items-center gap-2 text-ink-secondary tabular-nums text-xs truncate">
                      <Mail className="w-3.5 h-3.5 text-muted shrink-0" />
                      <a
                        href={`mailto:${selectedCustomer.email}`}
                        className="text-primary-ink hover:underline truncate"
                      >
                        {selectedCustomer.email}
                      </a>
                    </div>
                  )}

                  {/* Interní poznámka */}
                  {selectedCustomer.note && (
                    <div className="text-xs text-ink-secondary bg-surface-subtle p-2 rounded-md border border-rule mt-1 [overflow-wrap:anywhere]">
                      {selectedCustomer.note}
                    </div>
                  )}
                </div>
              </div>

              {/* Kompaktní spodní patičkový řádek */}
              <div className="pt-2.5 border-t border-rule flex items-center justify-between text-xs text-muted gap-3">
                <div>
                  Zákazníkem od: <strong className="tabular-nums text-ink-secondary">{formatDate(selectedCustomer.createdDate || selectedCustomer.createdAt)}</strong>
                </div>
                {selectedCustomer.importedAt && (
                  <div className="text-xs text-muted">
                    Import: <span className="tabular-nums">{formatDate(selectedCustomer.importedAt)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Box 2: DOKUMENTY A SMLOUVY */}
            <details className="customer-sidebar-section p-4 min-w-0">
                <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer">
                  <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <ChevronRight className="customer-section-chevron w-3.5 h-3.5 text-muted shrink-0" />
                    <span>Dokumenty a smlouvy</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary text-xs tabular-nums font-semibold">
                      {resourceStates.documents === 'error' ? 'Nedostupné' : resourceStates.documents === 'loading' ? '…' : customerDocs.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); setIsDocumentsModalOpen(true); }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
                  >
                    Správa dokumentů
                  </button>
                </summary>

                <div className="mt-3 divide-y divide-rule max-h-48 overflow-y-auto pr-1 thin-scrollbar">
                  {resourceStates.documents === 'error' ? (
                    <ErrorState message="Dokumenty se nepodařilo načíst." onRetry={() => setDocsRefresh(value => value + 1)} />
                  ) : resourceStates.documents === 'loading' ? (
                    <p className="py-2 text-xs text-muted" role="status">Načítám dokumenty…</p>
                  ) : customerDocs.length === 0 ? (
                    <div className="py-5 px-3 text-center bg-surface-subtle/50 rounded-md border border-dashed border-rule text-muted">
                      <FileText className="w-4 h-4 text-muted mx-auto mb-1" />
                      <p className="text-xs">Zatím nebyly nahrány žádné smlouvy ani předávací protokoly.</p>
                    </div>
                  ) : (
                    [...customerDocs]
                      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
                      .slice(0, 5)
                      .map((doc) => {
                        const rental = doc.rentalId ? customerRentals.find((r) => r.id === doc.rentalId) : undefined;
                        return (
                          <div
                            key={doc.id}
                            className="flex items-center justify-between gap-2.5 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <FileText className="w-3.5 h-3.5 text-muted shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-ink text-xs truncate max-w-full" title={doc.fileName}>
                                  {doc.fileName}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-muted mt-0.5">
                                  <span className="shrink-0 font-medium text-ink-secondary">{formatDocumentType(doc.documentType)}</span>
                                  <span className="sr-only">, </span>
                                  <span className="shrink-0 tabular-nums">{formatDate(doc.createdAt)}</span>
                                  {rental?.equipmentName && (
                                    <>
                                      <span className="sr-only">, </span>
                                      <span className="bg-surface-raised border border-rule text-ink-secondary px-1.5 py-0.5 rounded text-xs truncate max-w-[7.5rem]" title={rental.equipmentName}>
                                        {rental.equipmentName}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <a
                              {...getDocumentLinkProps(doc)}
                              aria-label={`Stáhnout dokument ${doc.fileName}`}
                              className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 p-1.5 text-muted hover:text-ink hover:bg-surface-subtle rounded-md transition-colors shrink-0"
                              title="Stáhnout dokument"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        );
                      })
                  )}
                </div>

              {resourceStates.documents === 'ready' && customerDocs.length > 5 && (
                <div className="mt-3 pt-2.5 border-t border-rule text-xs text-muted tabular-nums">
                  +{customerDocs.length - 5} dalších ve správě dokumentů
                </div>
              )}
            </details>

            {/* Box 3: BANKOVNÍ ÚČTY PRO PÁROVÁNÍ */}
            <details className="customer-sidebar-section p-4 min-w-0">
                <summary className="flex items-center justify-between gap-2 cursor-pointer">
                  <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <ChevronRight className="customer-section-chevron w-3.5 h-3.5 text-muted shrink-0" />
                    <span>Bankovní účty pro párování</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary text-xs tabular-nums font-semibold">
                      {allCustomerAccounts.length}
                    </span>
                  </div>
                </summary>

                <div className="mt-3 space-y-2.5">
                <div className="divide-y divide-rule">
                  {allCustomerAccounts.length === 0 ? (
                    <div className="py-5 px-3 text-center bg-surface-subtle/50 rounded-md border border-dashed border-rule text-muted text-xs">
                      Nejsou evidovány žádné bankovní účty.
                    </div>
                  ) : (
                    allCustomerAccounts.map((acc, idx) => (
                      <div
                        key={acc.id || `acc-${idx}`}
                        className="w-full flex items-center gap-2.5 py-2 text-xs text-ink"
                      >
                        <CreditCard className="w-3.5 h-3.5 text-muted shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="tabular-nums font-semibold text-ink text-xs">{acc.number}</span>
                            <span className="text-muted">/</span>
                            <span className={`tabular-nums font-semibold text-xs ${acc.bankCode ? 'text-ink' : 'text-warning'}`}>{acc.bankCode || 'chybí kód'}</span>
                          </div>
                          <div className="text-ink-secondary text-xs whitespace-normal break-words" title={acc.payerName}>
                            <span className="text-muted">Majitel: </span>{acc.payerName || <span className="text-warning">neuveden</span>}
                          </div>
                          <div className={`inline-flex items-center gap-1 text-xs font-medium ${acc.verificationSource === 'automatic' ? 'text-success' : 'text-muted'}`}>
                            {acc.verificationSource === 'automatic' && <ShieldCheck className="w-2.5 h-2.5" />}
                            {acc.verificationSource === 'automatic' ? 'Automaticky ověřeno' : 'Přidáno ručně'}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {!selectedCustomer.isArchived && (
                <div className="mt-3 pt-2.5 border-t border-rule">
                  <button
                    type="button"
                    onClick={() => { setCustomerToEdit(selectedCustomer); setIsEditModalOpen(true); }}
                    className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                  >
                    Upravit účty
                  </button>
                </div>
              )}
            </details>
          </div>
        </div>

        </aside>
        </div>
        <Suspense fallback={<TopProgressBar label="Otevírání dialogu…" />}>
          {/* Edit Customer Modal */}
          {isEditModalOpen && (
            <EditCustomerModal
              customer={customerToEdit}
              isOpen={isEditModalOpen}
              onClose={() => {
                setIsEditModalOpen(false);
                setCustomerToEdit(null);
              }}
              onSuccess={() => {
                addToast('Údaje zákazníka byly uloženy.', 'success');
              }}
            />
          )}

          {/* Assign Device to Customer Modal */}
          {isAssignModalOpen && (
            <AssignDeviceToCustomerModal
              customer={selectedCustomer}
              isOpen={isAssignModalOpen}
              onClose={() => setIsAssignModalOpen(false)}
              onSuccess={() => {
                setRentalRefresh((value) => value + 1);
                setDocsRefresh((value) => value + 1);
              }}
            />
          )}

          {/* Cash Payment Modal */}
          {isCashModalOpen && (
            <CashPaymentModal
              initialScheduleId={cashModalInitialScheduleId}
              initialCustomerId={selectedCustomer.id}
              isOpen={isCashModalOpen}
              onClose={() => {
                setIsCashModalOpen(false);
                setCashModalInitialScheduleId(null);
              }}
              onSuccess={() => {
                apiClient.customers.getCreditLedger(selectedCustomer.id).then(setCreditLedger);
              }}
            />
          )}

          {/* Terminate Lease Modal */}
          {terminatingDevice && (
            <TerminateLeaseModal
              device={terminatingDevice}
              isOpen={!!terminatingDevice}
              onClose={() => setTerminatingDevice(null)}
              onSuccess={() => {
                setRentalRefresh((value) => value + 1);
                setDocsRefresh((value) => value + 1);
              }}
            />
          )}

          {/* Storno / Delete Payment Confirmation Modal */}
          {stornoAlloc && can(isCashStorno ? 'payments.cancel' : 'payments.reallocate') && createPortal(
            <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div ref={stornoDialogRef} role="dialog" aria-label="Potvrzení zrušení úhrady" aria-modal="true" className="bg-surface rounded-panel shadow-popover border border-rule max-w-md w-full overflow-hidden duration-150">
                <div className="dialog-heading px-5 py-4 border-b border-rule bg-surface flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-ink tracking-tight">
                    {isCashStorno ? 'Stornovat PPD?' : 'Odpárovat bankovní platbu?'}
                  </h2>
                </div>
                <div className="dialog-body px-5 py-4 space-y-3 text-xs">
                  <p className="text-muted leading-relaxed">
                    {isCashStorno ? 'Storno zruší hotovostní doklad' : 'Platba se vrátí mezi nespárované'} ve výši{' '}
                    <strong className="text-ink tabular-nums">{formatCurrency(stornoTransaction?.amount ?? stornoAlloc.originalAmount ?? stornoAlloc.amount)}</strong>{' '}
                    ({paymentDocumentLabel((stornoTransaction ? storedPaymentDocumentNumber(stornoTransaction) : stornoAlloc.receiptNumber) || stornoAlloc.bankTransactionId, isCashStorno ? 'Hotovostní platba' : 'Bankovní převod')}) a zruší její úhrady i nevyužitý kredit:
                  </p>
                  <ul className="text-ink-secondary space-y-1">
                    {(stornoTransaction?.allocations ?? [stornoAlloc]).map(item => {
                      const sch = schedules.find(schedule => schedule.id === item.paymentScheduleId);
                      return (
                        <li key={item.id} className="tabular-nums">
                          {devices.find(device => device.id === item.deviceId)?.name || 'Předpis'}, {sch ? formatPeriod(sch.period) : '-'}: {formatCurrency(item.originalAmount ?? item.amount)}
                        </li>
                      );
                    })}
                  </ul>
                  <PaymentCancellationNote value={cancellationNote} onChange={setCancellationNote} disabled={isCancellingPayment} unpair={!isCashStorno} />
                </div>
                <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isCancellingPayment}
                    onClick={() => setStornoAlloc(null)}
                  >
                    Zrušit
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    isLoading={isCancellingPayment}
                    loadingText="Ukládám…"
                    disabled={!cancellationNote.trim()}
                    onClick={async () => {
                      setIsCancellingPayment(true);
                      try {
                        const transactionId = stornoAlloc.bankTransactionId;
                        const success = isCashStorno
                          ? await cancelCashPayment(transactionId, cancellationNote)
                          : await unpairBankPayment(transactionId, cancellationNote);
                        if (success) setStornoAlloc(null);
                      } finally {
                        setIsCancellingPayment(false);
                      }
                    }}
                  >
                    {isCashStorno ? <Trash2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" /> : <Unlink className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />}
                    {isCashStorno ? 'Stornovat' : 'Odpárovat'}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )}

          {/* Customer Documents Modal */}
          {isDocumentsModalOpen && <CustomerDocumentsModal
            isOpen
            onClose={() => setIsDocumentsModalOpen(false)}
            customerId={selectedCustomer.id}
            customerName={selectedCustomer.name}
            rentals={customerRentals}
            onChanged={() => setDocsRefresh((n) => n + 1)}
          />}
        </Suspense>
      </div>
    );
  }

  // Customers Table View (List of all clients)
  return (
    <div className="workspace-page workspace-main-list customer-list-page list-workspace">
      {/* Title Bar */}
      <div className="page-heading workspace-list-heading">
        <h2 className="page-title workspace-heading-mirror">Zákazníci</h2>
        {can('customers.create') && <button
          type="button"
          id="btn-add-customer"
          onClick={() => {
            setCustomerToEdit(null);
            setIsEditModalOpen(true);
          }}
          className="page-action"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Přidat zákazníka</span>
        </button>}
      </div>

      <section className="panel overflow-hidden" aria-label="Rychlé finanční filtry">
        <div className="kpi-strip kpi-strip--5 workspace-list-kpis" role="group" aria-label="Filtrovat zákazníky podle pohledávek">
          {([
            ['', scopeTitle, customersInScope.length, '', 'text-ink'],
            ['overdue', 'Po splatnosti', summary.overdue, `${formatCurrency(summary.overdueAmount)} k úhradě`, summary.overdue > 0 ? 'text-danger' : 'text-ink'],
            ['inTerm', 'V termínu', summary.inTerm, `${formatCurrency(summary.inTermAmount)} k úhradě`, 'text-ink'],
            ['paid', 'Bez dluhu', summary.paid, '', summary.paid > 0 ? 'text-success' : 'text-ink'],
            ['all', 'Pohledávky celkem', formatCurrency(summary.totalAmount), czechCount(summary.debt, 'zákazník', 'zákazníci', 'zákazníků'), 'text-ink'],
          ] as const).map(([id, label, value, description, tone]) => (
            <button key={id} type="button" aria-pressed={customerDebtFilter === id} onClick={() => setCustomerDebtFilter(id)} className="kpi-tile">
              <span className="kpi-label">{label}</span><strong className={`kpi-value ${tone}`}>{value}</strong>{description && <span className="kpi-sub">{description}</span>}
            </button>
          ))}
        </div>
      </section>

      {/* Main Customers Panel: Unified Filter Toolbar + Table + Pagination */}
      <div className="panel customer-ledger-panel workspace-main-list-panel customer-list-panel overflow-hidden">
        <WorkspaceTableToolbar
          title={scopeTitle}
          count={filteredCustomers.length}
          onReset={hasListFilters ? () => {
            searchDraft.reset();
            list.update({ q: '', status: '', debt: '' });
          } : undefined}
        >
          <WorkspaceTableSearch id="filter-customer-search" label="Hledat zákazníka, telefon nebo variabilní symbol" placeholder="Jméno, telefon nebo variabilní symbol…" value={searchDraft.draft} onChange={searchDraft.change} />
          <FilterSelect id="filter-customer-status" aria-label="Filtrovat podle stavu zákazníka" value={filterStatus} onChange={event => setFilterStatus(event.target.value as keyof typeof customerStatusLabels)}>
            {Object.entries(customerStatusLabels).map(([value, label]) => <option key={value} value={value}>{label} ({value === 'all' ? allCustomers.length : allCustomers.filter(customer => (customer.status ?? 'inactive') === value).length})</option>)}
          </FilterSelect>
          {canExportDebtors && (
            <button
              type="button"
              className="record-action workspace-export-action"
              aria-busy={exportingDebtors}
              disabled={exportDisabled}
              onClick={() => void downloadDebtors()}
            >
              {exportingDebtors ? <Spinner className="size-3.5" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{exportingDebtors ? 'Připravuji Excel…' : debtorExportLabel}</span>
            </button>
          )}
        </WorkspaceTableToolbar>

        <p className="scroll-hint workspace-list-scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="list-mobile-sort" role="group" aria-label="Řazení zákazníků"><span>Řadit:</span>{([['name','Jméno'],['debt','Dluh'],['devices','Zařízení']] as const).map(([id,label]) => <button type="button" key={id} aria-pressed={customerSort?.key === id} onClick={() => toggleCustomerSort(id)}>{label}{customerSort?.key === id && <span aria-label={customerSort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{customerSort.direction === 'asc' ? '↑' : '↓'}</span>}</button>)}</div>
        <div className="overflow-x-auto customer-list-scroll">
          <table className="data-table customer-list-table w-full text-left border-collapse">
            <colgroup className="customer-list-columns"><col /><col /><col /><col /><col /><col /></colgroup>
            <thead className="border-b border-rule">
              <tr>
                <SortableHeader label="Zákazník" active={customerSort?.key === 'name'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('name')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-muted align-middle" />
                <th className="px-4 py-2.5 text-xs font-semibold text-muted align-middle">Kontakt</th>
                <SortableHeader label="Aktivní pronájmy" active={customerSort?.key === 'devices'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('devices')} align="center" paddingClassName="px-2.5 py-2.5" className="text-xs font-semibold text-muted align-middle" />
                <th className="px-2.5 py-2.5 text-xs font-semibold text-muted text-center align-middle">Stav</th>
                <SortableHeader label="Pohledávky" active={customerSort?.key === 'debt'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('debt')} align="center" paddingClassName="px-2.5 py-2.5" className="text-xs font-semibold text-muted align-middle" />
                <th className="px-2.5 py-2.5 text-xs font-semibold text-muted text-center align-middle">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    <td className="py-3 px-4 align-middle">
                      <div className="flex items-center gap-3">
                        <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                        <div className="space-y-1.5">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-3 w-24" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 align-middle">
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-28" />
                        <Skeleton className="h-3 w-36" />
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-center align-middle">
                      <Skeleton className="h-4 w-6 mx-auto" />
                    </td>
                    <td className="py-3 px-2.5 text-center align-middle">
                      <Skeleton className="h-5 w-24 mx-auto rounded-md" />
                    </td>
                    <td className="py-3 px-2.5 text-center align-middle">
                      <Skeleton className="h-5 w-28 mx-auto rounded-md" />
                    </td>
                    <td className="py-3 px-2.5 text-center align-middle">
                      <Skeleton className="h-7 w-28 mx-auto rounded-md" />
                    </td>
                  </tr>
                ))
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted font-sans align-middle">
                    <EmptyState
                      onCreate={isFirstCustomer && can('customers.create') ? () => { setCustomerToEdit(null); setIsEditModalOpen(true); } : undefined}
                      description={alternativeCount ? `V ostatních stavech zákazníků odpovídá ${czechCount(alternativeCount, 'záznam', 'záznamy', 'záznamů')}.` : undefined}
                      action={alternativeCount ? <button type="button" className="page-action" onClick={() => setFilterStatus('all')}>Zobrazit všechny stavy</button> : undefined}
                    >
                      {isFirstCustomer ? 'Zatím nejsou evidováni žádní zákazníci.' : 'Zadaným filtrům neodpovídá žádný zákazník.'}
                    </EmptyState>
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map(({ customer: c, debtInfo, status }) => {
                  const activeDevCount = customerActiveDeviceCounts.get(c.id) || 0;

                  const custSchedules = schedulesByCustomer.get(c.id) ?? [];
                  const customerVs = c.variableSymbol || custSchedules[0]?.vs || '';

                  return (
                    <tr
                      id={`customer-row-${c.id}`}
                      key={c.id}
                      {...clickableRow(() => navigateToCustomer(c.id))}
                      className="group cursor-pointer hover:bg-surface-subtle/80 transition-colors"
                    >
                      {/* 1. Zákazník: [Příjmení Jméno] + VS přímo pod ním */}
                      <td className="py-1.5 px-4 align-middle">
                        <div className="list-customer-name">
                          <Link to={`/customers/${c.id}`} state={recordOrigin} title={c.name} onClick={event => event.stopPropagation()} className="list-record-link group-hover:text-primary-ink transition-colors focus:underline">
                            {c.name}
                          </Link>
                          {Number(c.creditBalance) > 0 && (
                            <span className="shrink-0 bg-success-soft text-success border border-success-border/60 px-1.5 py-0 leading-[1.35] rounded text-xs font-semibold whitespace-nowrap tabular-nums">
                              Kredit: {formatCurrency(Number(c.creditBalance))}
                            </span>
                          )}
                        </div>
                        {customerVs ? (
                          <div className="text-xs text-muted tabular-nums font-medium mt-px leading-tight truncate">
                            VS <span className="text-primary-ink">{customerVs}</span>
                          </div>
                        ) : (
                          <div className="text-xs text-muted tabular-nums mt-px leading-tight">
                            VS neuveden
                          </div>
                        )}
                      </td>

                      {/* 2. Kontakt: Telefon (primárně) + E-mail (menším písmem pod telefonem) */}
                      <td data-label="Kontakt" className="py-1.5 px-4 align-middle text-ink-secondary">
                        <div className="tabular-nums text-ink font-medium text-sm truncate">{c.phone || '-'}</div>
                        {c.email && (
                          <div className="text-xs text-muted font-normal truncate mt-px leading-tight" title={c.email}>{c.email}</div>
                        )}
                      </td>

                      {/* 3. Počet zařízení */}
                      <td data-label="Aktivní pronájmy" className={`py-1.5 px-2.5 align-middle text-center tabular-nums text-sm ${activeDevCount > 0 ? 'font-semibold text-ink' : 'text-muted'}`}>
                        {activeDevCount}
                      </td>

                      {/* 4. Stav zákazníka */}
                      <td className="py-1.5 px-2.5 align-middle text-center">
                        <StatusBadge type="customer" status={status} />
                      </td>

                      {/* 5. Pohledávky: Srovnaný stavový štítek */}
                      <td data-label="Pohledávky" className="py-1.5 px-2 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center">
                          {debtInfo.overallStatus === 'overdue' ? (
                            <div
                              title={`Dluh: ${formatCurrency(debtInfo.totalDebtAmount)}`}
                              className="ui-status-pill bg-danger-soft text-danger border-danger-border/60"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Dluh: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : debtInfo.overallStatus === 'unpaid' ? (
                            <div
                              title={`K úhradě v termínu: ${formatCurrency(debtInfo.totalDebtAmount)}`}
                              className="ui-status-pill bg-surface-subtle text-ink border-rule"
                            >
                              <Clock className="w-3.5 h-3.5 text-primary-ink shrink-0" aria-hidden="true" />
                              <span>V termínu: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : (
                            <div title="Bez dluhu" className="ui-status-pill bg-success-soft text-success border-success-border/60">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Bez dluhu</span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 6. Akce: Přímá úhrada hotovostí nebo otevření karty */}
                      <td className="py-1.5 px-2 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-2">
                          {!c.isArchived && debtInfo.totalDebtAmount > 0 ? (
                            <button
                              type="button"
                              className="list-row-action"
                              onClick={event => {
                                event.stopPropagation();
                                const payable = custSchedules.filter(isCurrentDebtSchedule).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
                                setCashModalInitialCustomerId(c.id);
                                setCashModalInitialScheduleId(payable[0]?.id ?? null);
                                setIsCashModalOpen(true);
                              }}
                            >
                              <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Přijmout hotovost</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="list-text-action"
                              onClick={event => {
                                event.stopPropagation();
                                navigateToCustomer(c.id);
                              }}
                            >
                              <span>Otevřít</span>
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <TablePagination className="customer-ledger-pagination"
          currentPage={currentPage}
          isLoading={isLoading}
          totalItems={filteredCustomers.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="zákazníků"
        />
      </div>

      <Suspense fallback={<TopProgressBar label="Otevírání dialogu…" />}>
        {/* Edit / New Customer Modal if opened from list */}
        {isEditModalOpen && (
          <EditCustomerModal
            customer={customerToEdit}
            isOpen={isEditModalOpen}
            onClose={() => {
              setIsEditModalOpen(false);
              setCustomerToEdit(null);
            }}
            onSuccess={(savedCustomer) => {
              addToast(customerToEdit ? 'Údaje zákazníka byly uloženy.' : 'Zákazník byl vytvořen.', 'success');
              navigate(`/customers/${savedCustomer.id}`, { state: { recordOrigin: location.pathname + location.search } });
            }}
          />
        )}

        {/* Cash Payment Modal if opened from list */}
        {isCashModalOpen && (
          <CashPaymentModal
            initialScheduleId={cashModalInitialScheduleId}
            initialCustomerId={cashModalInitialCustomerId ?? undefined}
            isOpen={isCashModalOpen}
            onClose={() => {
              setIsCashModalOpen(false);
              setCashModalInitialScheduleId(null);
              setCashModalInitialCustomerId(null);
            }}
          />
        )}
      </Suspense>
    </div>
  );
};
