import { useCan } from '../../context/AuthContext';
import { PaymentCancellationNote } from '../common/PaymentCancellationNote';
import { WorkspaceTableToolbar, WorkspaceTableSearch } from '../common/WorkspaceTableToolbar';
import './list-workspace.css';
import { hasPaymentDetail, schedulePaymentMethod, paymentDocumentLabel, hideInternalIds, unifiedScheduleForPayment, storedPaymentDocumentNumber } from '../../utils/paymentPresentation';
import { customerPaymentHistory } from '../../utils/customerPaymentHistory';
import { matchesSearch } from '../../utils/search';
import { czechCount } from '../../utils/formatters';
import { isPayableSchedule, isActuallyPaidSchedule } from '../../utils/financeUtils';
import { useConfirmation } from '../common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../ui/AsyncState';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import {
  HardDrive,
  ArrowLeft,
  AlertCircle,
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
  Download,
    ShieldCheck,
  Lock,
  Unlink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { CustomerLedgerHeader } from '../common/CustomerLedgerHeader';
import { EditCustomerModal } from '../modals/EditCustomerModal';
import { AssignDeviceToCustomerModal } from '../modals/AssignDeviceToCustomerModal';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { TerminateLeaseModal } from '../modals/TerminateLeaseModal';
import { CustomerDocumentsModal, formatDocumentType } from '../modals/CustomerDocumentsModal';
import { CreditLedgerEntry, Customer, Device, PaymentAllocation, Rental } from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { FilterSelect } from '../ui/FilterSelect';
import { ApiError, apiClient, ApiDocument } from '../../api/client';
import { calculateCustomerDebt, isCurrentDebtSchedule, getScheduleAccountingPeriod } from '../../utils/financeUtils';
import { todayInPrague } from '../../../server/src/shared/dates';
import { readLedgerPageSize, readPageSize, writeLedgerPageSize, writePageSize } from '../../utils/pageSize';
import { Skeleton } from '../ui/Skeleton';
import { formatScheduleLabel, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { useTableSort, sortRows } from '../../hooks/useTableSort';
import { isCashAllocation, matchesScheduleMethod, PaymentMethodFilter } from '../../utils/historyFilters';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';

export const CustomersView: React.FC = () => {
  const can = useCan();
  // URL-based state: customer ID from route param, tab from search param
  const { customerId: urlCustomerId } = useParams<{ customerId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const {
    isLoading,
    customers,
    getCustomerById,
    devices,
    schedules,
    allocations,
    transactions,
    customerScheduleFilter,
    setSelectedScheduleId,
    setSelectedTransactionId,
    navigateToDevice,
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
  // Customers loaded without includeArchived won't include archived records.
  // We also normalise case so /customers/CUST-010 and /customers/cust-010 work.
  const selectedCustomerInStore = useMemo(
    () =>
      selectedCustomerId
        ? customers.find((c) => c.id.toLowerCase() === selectedCustomerId.toLowerCase())
        : undefined,
    [customers, selectedCustomerId],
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


  const [customerTab, setCustomerTab] = useState<'all' | 'debt' | 'overdue' | 'unpaid' | 'paid'>('all');
  const [filterStatus, setFilterStatus] = useState('');

  // Archivovaní zákazníci se v globálním stavu nenačítají; načtou se při otevření záložky Archiv.
  const [archivedCustomers, setArchivedCustomers] = useState<Customer[]>([]);
  const [archiveVersion, setArchiveVersion] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState(false);
  useEffect(() => {
    if (filterStatus !== 'archived') return;
    let active = true;
    setArchiveLoading(true);
    setArchiveError(false);
    apiClient.customers.getAll({ includeArchived: true })
      .then((rows) => { if (active) setArchivedCustomers(rows.filter((row) => row.isArchived)); })
      .catch(() => { if (active) setArchiveError(true); })
      .finally(() => { if (active) setArchiveLoading(false); });
    return () => { active = false; };
  }, [filterStatus, archiveVersion]);

  const archiveCustomer = async (customer: Customer) => {
    const confirmed = await confirm({
      title: 'Archivovat zákazníka?',
      message: `${customer.name} zmizí ze seznamu aktivních zákazníků. Doklady a historie zůstanou zachovány a zákazníka lze obnovit filtrem Archiv.`,
      confirmLabel: 'Archivovat',
    });
    if (!confirmed) return;
    try {
      await apiClient.customers.archive(customer.id);
      await refreshFinanceData();
      setArchiveVersion((value) => value + 1);
      detailRequest.current += 1;
      setFetchedCustomer(null);
      setDetailState('idle');
      addToast(`Zákazník ${customer.name} byl archivován.`, 'success');
      navigate('/customers', { replace: true });
    } catch (error) {
      addToast(`Zákazníka se nepodařilo archivovat: ${error instanceof Error ? error.message : 'neznámá chyba'}`, 'error');
    }
  };

  const restoreCustomer = async (customer: Customer) => {
    try {
      await apiClient.customers.restore(customer.id);
      await refreshFinanceData();
      setArchiveVersion((value) => value + 1);
      setFetchedCustomer(null);
      addToast(`Zákazník ${customer.name} byl obnoven.`, 'success');
      navigate(`/customers/${customer.id}`);
    } catch (error) {
      addToast(`Zákazníka se nepodařilo obnovit: ${error instanceof Error ? error.message : 'neznámá chyba'}`, 'error');
    }
  };

  const [searchTerm, setSearchTerm] = useState('');
  const hasListFilters = Boolean(searchTerm || filterStatus || customerTab !== 'all');
  const isFirstCustomer = customers.length === 0 && !hasListFilters;

  // List view pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSizeState] = useState<number>(readPageSize);
  const setPageSize = (value: number) => setPageSizeState(writePageSize(value));

  // Reset list pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, customerTab]);

  // Counts and receivable amounts for header summary & quick tabs
  const {
    debtCount,
    overdueCount,
    inTermCount,
    paidCount,
    totalReceivablesAmount,
    overdueReceivablesAmount,
    inTermReceivablesAmount,
  } = useMemo(() => {
    let debt = 0;
    let overdue = 0;
    let inTerm = 0;
    let paid = 0;
    let totalRec = 0;
    let overdueRec = 0;
    let inTermRec = 0;

    customers.forEach((c) => {
      const debtInfo = calculateCustomerDebt(c.id, schedules, currentBillingPeriod);
      totalRec += debtInfo.totalDebtAmount;
      overdueRec += debtInfo.overdueDebtAmount;
      inTermRec += debtInfo.inTermDebtAmount;
      if (debtInfo.overallStatus === 'overdue') {
        debt += 1;
        overdue += 1;
      } else if (debtInfo.overallStatus === 'unpaid') {
        debt += 1;
        inTerm += 1;
      } else {
        paid += 1;
      }
    });

    return {
      debtCount: debt,
      overdueCount: overdue,
      inTermCount: inTerm,
      paidCount: paid,
      totalReceivablesAmount: totalRec,
      overdueReceivablesAmount: overdueRec,
      inTermReceivablesAmount: inTermRec,
    };
  }, [customers, schedules, currentBillingPeriod]);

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
  useFocusTrap(stornoDialogRef, Boolean(stornoAlloc) && !isCancellingPayment);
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
    }, { replace: true, preventScrollReset: true });
  };

  const [resourceStates, setResourceStates] = useState<Record<string, string>>({});
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const canReadPayments = can('payments.read');
  const [creditOwner, setCreditOwner] = useState<string | null>(null);
  const creditVersion = `${selectedCustomerId}:${selectedCustomer?.creditBalance}:${detailAttempt}`;

  useEffect(() => {
    setCreditLedger([]);
    setIsRefundFormOpen(false);
    setRefundError('');
  }, [selectedCustomerId]);



  useEffect(() => {
    if (!canReadPayments || !selectedCustomerId || financeTab !== 'credit' || (creditOwner === creditVersion && ['ready', 'error'].includes(resourceStates.credit))) return;
    let active = true;
    setResourceStates(previous => ({ ...previous, credit: 'loading' }));
    apiClient.customers.getCreditLedger(selectedCustomerId)
      .then(rows => { if (active) { setCreditOwner(creditVersion); setCreditLedger(rows); setResourceStates(previous => ({ ...previous, credit: 'ready' })); } })
      .catch(() => { if (active) { setCreditOwner(creditVersion); setResourceStates(previous => ({ ...previous, credit: 'error' })); } });
    return () => { active = false; };
  }, [selectedCustomerId, financeTab, detailAttempt, creditVersion, canReadPayments]);

  // Detail view device tabs: 'active' | 'terminated'
  const [deviceTab, setDeviceTab] = useState<'active' | 'terminated'>('active');

  // Detail view schedule history filters & pagination
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'unpaid' | 'overdue' | 'paid'>('all');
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
  const mayReadRentals = can('rentals.read');

  useEffect(() => {
    if (!selectedCustomerId || !mayReadRentals || detailState === '404') { setCustomerRentals([]); return; }
    let active = true;
    setCustomerRentals([]);
    setResourceStates(previous => ({ ...previous, rentals: 'loading' }));
    apiClient.rentals.getByCustomer(selectedCustomerId)
      .then((rows) => { if (active) { setCustomerRentals(rows); setResourceStates(previous => ({ ...previous, rentals: 'ready' })); } })
      .catch((error: unknown) => { if (active) setResourceStates(previous => ({ ...previous, rentals: error instanceof ApiError && error.status === 403 ? 'forbidden' : 'error' })); });
    return () => { active = false; };
  }, [selectedCustomerId, rentalRefresh, detailAttempt, mayReadRentals, detailState === '404']);

  useEffect(() => {
    if (!selectedCustomerId) { setCustomerDocs([]); return; }
    let active = true;
    setResourceStates(previous => ({ ...previous, documents: 'loading' }));
    apiClient.documents.getByCustomer(selectedCustomerId)
      .then((rows) => { if (active) { setCustomerDocs(rows || []); setResourceStates(previous => ({ ...previous, documents: 'ready' })); } })
      .catch(() => { if (active) setResourceStates(previous => ({ ...previous, documents: 'error' })); });
    return () => { active = false; };
  }, [selectedCustomerId, docsRefresh, detailAttempt]);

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
    const filterFromUrl = urlFilter === 'all' || urlFilter === 'unpaid' || urlFilter === 'overdue' || urlFilter === 'paid' ? urlFilter : null;
    setHistoryStatusFilter(filterFromUrl || customerScheduleFilter);
  }, [selectedCustomerId, customerScheduleFilter, searchParams]);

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

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    const source = filterStatus === 'archived'
      ? [...customers, ...archivedCustomers.filter((archived) => !customers.some((c) => c.id === archived.id))]
      : customers;
    return source.filter((c) => {
      if (searchTerm) {
        if (!matchesSearch(searchTerm, c.name, c.address, c.street, c.city, c.phone, c.email, c.variableSymbol, c.bankAccount,
          ...c.bankAccounts.map(account => typeof account === 'string' ? account : account.account))) return false;
      }

      if (filterStatus === 'archived') {
        if (!c.isArchived) return false;
      } else if (filterStatus) {
        if (c.isArchived) return false;
        const custStatus = c.status || 'active';
        if (filterStatus === 'active' && custStatus !== 'active') return false;
        if (filterStatus === 'inactive' && custStatus !== 'inactive') return false;
        if (filterStatus === 'paused' && custStatus !== 'paused') return false;
      } else if (c.isArchived) return false;

      const debtInfo = calculateCustomerDebt(c.id, schedules, currentBillingPeriod);
      if (customerTab === 'debt' && debtInfo.totalDebtAmount === 0) return false;
      const financialStatus = debtInfo.overallStatus;
      if (customerTab === 'overdue' && financialStatus !== 'overdue') return false;
      if (customerTab === 'unpaid' && financialStatus !== 'unpaid') return false;
      if (customerTab === 'paid' && debtInfo.totalDebtAmount > 0) return false;

      return true;
    });
  }, [customers, archivedCustomers, schedules, searchTerm, filterStatus, customerTab, currentBillingPeriod]);

  const { sort: customerSort, toggle: toggleCustomerSort } = useTableSort<'name' | 'devices' | 'debt'>();

  const customerActiveDeviceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    devices.forEach((device) => {
      if (device.customerId && device.status === 'rented') {
        counts.set(device.customerId, (counts.get(device.customerId) || 0) + 1);
      }
    });
    return counts;
  }, [devices]);

  const sortedCustomers = useMemo(() => sortRows(filteredCustomers, customerSort, {
    name: (c) => c.name,
    devices: (c) => customerActiveDeviceCounts.get(c.id) || 0,
    debt: (c) => calculateCustomerDebt(c.id, schedules, currentBillingPeriod).totalDebtAmount,
  }), [filteredCustomers, customerSort, schedules, currentBillingPeriod, customerActiveDeviceCounts]);

  useEffect(() => {
    setCurrentPage(1);
  }, [customerSort]);

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedCustomers.slice(start, start + pageSize);
  }, [sortedCustomers, currentPage, pageSize]);

  // Active vs Terminated devices for the customer
  const activeCustomerDevices = useMemo(() => {
    if (!selectedCustomer) return [];
    return devices.filter(
      (d) => d.customerId === selectedCustomer.id && d.status === 'rented'
    );
  }, [selectedCustomer, devices]);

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
    filteredCustomerAllocations, schedules, devices, selectedCustomerId || '', historyMethodFilter, historyDeviceFilter, paymentSort, transactions,
  ), [filteredCustomerAllocations, schedules, devices, selectedCustomerId, historyMethodFilter, historyDeviceFilter, paymentSort, transactions]);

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
  if (selectedCustomerId && detailState === 'error') return <ErrorState message="Detail zákazníka se nepodařilo načíst." onRetry={() => void fetchCustomerDetail(selectedCustomerId)} />;

  if (selectedCustomerId && detailState !== '404' && (isLoading || detailState === 'loading')) {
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
      <div className="p-6 flex items-center justify-center min-h-[60vh]">
        <div className="max-w-md w-full bg-surface border border-rule rounded-2xl shadow-sm p-8 text-center space-y-5">
          <div className="flex justify-center">
            <div className="w-14 h-14 rounded-full bg-danger-soft flex items-center justify-center">
              <AlertCircle className="w-7 h-7 text-danger" />
            </div>
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">Zákazník nenalezen</h2>
            <p className="mt-2 text-sm text-ink-secondary leading-relaxed">
              Zákazník s identifikátorem{' '}
              <code className="px-1.5 py-0.5 bg-surface-raised rounded text-xs tabular-nums text-ink [overflow-wrap:anywhere]">
                {selectedCustomerId}
              </code>{' '}
              v systému neexistuje. Odkaz může být neplatný nebo byl překlep v adrese.
            </p>
          </div>
          <Link
            to="/customers"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-contrast hover:bg-contrast text-on-solid rounded-lg font-semibold text-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Zpět na přehled zákazníků
          </Link>
        </div>
      </div>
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
        }, { replace: true, preventScrollReset: true });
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
          <div className="flex items-start gap-3 p-4 bg-warning-soft border border-warning-border rounded-xl" role="alert">
            <Lock className="w-5 h-5 text-warning shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-warning">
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
              onClick={() => restoreCustomer(selectedCustomer)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-warning-border hover:bg-warning-soft text-warning rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Obnovit zákazníka
            </button>}
          </div>
        )}

        <Link
          to="/customers"
          className="lg:hidden self-start inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Zpět na seznam zákazníků</span>
        </Link>

        <div className="record-workspace-grid grid grid-cols-1 min-[1440px]:grid-cols-[minmax(0,7fr)_minmax(22.5rem,3fr)] gap-5 items-start">
        <div className="min-w-0 space-y-5">
        <div className="customer-sticky-chrome">
          <div className="customer-identity-bar bg-surface p-4 sm:p-5">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="page-title">{selectedCustomer.name}</h2>
                <StatusBadge type="customer" status={selectedCustomer.status ?? 'active'} />
                <span className="text-sm font-semibold text-primary-ink tabular-nums whitespace-nowrap">{customerVs ? `VS ${customerVs}` : 'VS není vyplněný'}</span>
              </div>
            </div>
            {!selectedCustomer.isArchived && (
              <div className="customer-secondary-actions">
                {can('payments.cash') && <button type="button" onClick={() => { setCashModalInitialScheduleId(null); setIsCashModalOpen(true); }} className="customer-primary-action px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-on-solid rounded-control font-semibold text-xs inline-flex items-center justify-center gap-1.5"><Banknote className="w-4 h-4" />Přijmout hotovost</button>}
                {can('customers.edit') && <button type="button" onClick={() => { setCustomerToEdit(selectedCustomer); setIsEditModalOpen(true); }} className="customer-inline-action px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-control font-semibold text-xs">Upravit údaje</button>}
                {can('rentals.create') && <button type="button" onClick={() => setIsAssignModalOpen(true)} className="customer-inline-action px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-control font-semibold text-xs">Přiřadit zařízení</button>}
                {can('customers.archive') && <button type="button" onClick={() => archiveCustomer(selectedCustomer)} className="customer-inline-action px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-danger rounded-control font-semibold text-xs">Archivovat</button>}
                {(can('customers.edit') || can('rentals.create') || can('customers.archive')) && <details className="customer-more-menu">
                  <summary>Další</summary>
                  <div>
                    {can('customers.edit') && <button type="button" className="customer-menu-only" onClick={(event) => { closeCustomerMenu(event); setCustomerToEdit(selectedCustomer); setIsEditModalOpen(true); }}>Upravit údaje</button>}
                    {can('rentals.create') && <button type="button" className="customer-menu-only" onClick={(event) => { closeCustomerMenu(event); setIsAssignModalOpen(true); }}>Přiřadit zařízení</button>}
                    {can('customers.archive') && <button type="button" className="customer-archive-action" onClick={(event) => { closeCustomerMenu(event); archiveCustomer(selectedCustomer); }}>Archivovat</button>}
                  </div>
                </details>}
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
                {label} {count !== null && <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === id ? 'bg-surface/15' : 'bg-surface-raised'}`}>{count}</span>}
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

          {!mayReadRentals || resourceStates.rentals === 'forbidden' ? <p className="p-4 text-sm text-muted">K zobrazení pronájmů nemáte oprávnění.</p>
            : resourceStates.rentals === 'loading' ? <LoadingState />
            : resourceStates.rentals === 'error' ? <ErrorState message="Pronájmy zákazníka se nepodařilo načíst." onRetry={() => setRentalRefresh(value => value + 1)} />
            : <>
          {/* Active Devices Table */}
          {deviceTab === 'active' && (
            <>
            <p className="scroll-hint">Tabulku lze posouvat do strany. Ukončení pronájmu zůstává vpravo.</p>
            <div className="overflow-x-auto">
              <table className="data-table mobile-ledger-table table-sticky-end w-full text-left text-xs border-collapse">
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
                        <HardDrive className="w-6 h-6 text-ink-secondary mx-auto mb-1.5" />
                        Tento zákazník nemá aktuálně přiřazené žádné aktivní zařízení.
                        <div className="mt-2">
                          {can('rentals.create') && <button
                            onClick={() => setIsAssignModalOpen(true)}
                            className="px-2.5 py-1 bg-primary hover:bg-primary-hover text-on-solid rounded-sm font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" /> Přiřadit zařízení ze skladu
                          </button>}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    activeCustomerDevices.slice((rentalPage - 1) * historyPageSize, rentalPage * historyPageSize).map((d) => {
                      const currentSched = schedules.find((s) => s.deviceId === d.id && s.customerId === selectedCustomer.id && s.status !== 'cancelled' && getScheduleAccountingPeriod(s) === currentBillingPeriod);
                      return (
                        <tr
                          key={d.id}
                          onClick={() => navigateToDevice(d.id)}
                          className="hover:bg-surface-subtle cursor-pointer transition-colors group"
                        >
                          <td data-label="Zařízení" className="py-1.5 px-3 max-w-[16rem] font-semibold text-ink group-hover:text-primary-ink">
                            <button type="button" onClick={event => { event.stopPropagation(); navigateToDevice(d.id); }} title={d.name} className="block max-w-full truncate text-left focus:underline">{d.name}</button>
                          </td>
                          <td data-label="Typ" className="py-1.5 px-3 text-ink-secondary">{d.type}</td>
                          <td data-label="Měsíční nájem" className="py-1.5 px-3 text-center tabular-nums font-bold text-ink">
                            {formatCurrency(d.monthlyRent)}
                          </td>
                          <td data-label="Stav předpisu" className="py-1.5 px-3 text-center">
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
                          <td data-label="" className="py-1.5 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {can('rentals.return') && <button
                              type="button"
                              onClick={() => setTerminatingDevice(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-warning-soft hover:bg-warning-soft border border-warning-border text-warning rounded-sm text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                              title="Ukončit pronájem a vrátit zařízení na sklad"
                            >
                              <Archive className="w-3 h-3 text-warning" />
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
              <table className="data-table mobile-ledger-table table-fixed w-full text-left text-xs border-collapse">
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
                        <Archive className="w-6 h-6 text-ink-secondary mx-auto mb-1.5" />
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
                        ? `${formatDate(rental.startDate)} — ${formatDate(endDate)}`
                        : '—';
                      const isBuyout = d?.status === 'sold' && d.soldToCustomerId === selectedCustomer.id;
                      const deviceName = d?.name || rental.equipmentName || 'Neznámé zařízení';

                      return (
                        <tr
                          key={rental.id}
                          onClick={() => { if (d) navigateToDevice(d.id); }}
                          className="hover:bg-surface-subtle cursor-pointer transition-colors group bg-surface-subtle/30"
                        >
                          <td data-label="Zařízení" className="py-1.5 px-2 font-semibold text-ink group-hover:text-primary-ink">
                            {d ? <button type="button" className="record-table-link" title={deviceName} onClick={event => { event.stopPropagation(); navigateToDevice(d.id); }}>{deviceName}</button> : <span>{deviceName}</span>}
                            {historicalVs && historicalVs !== currentVs && (
                              <div className="text-xs text-ink-secondary tabular-nums font-normal truncate leading-tight">
                                VS dokladů: {rental.variableSymbol}
                              </div>
                            )}
                          </td>
                          <td data-label="Typ" className="py-1.5 px-2 text-ink-secondary truncate">
                            {d?.type || rental.equipmentType || '—'}
                          </td>
                          <td data-label="Doba pronájmu" className="py-1.5 px-2 tabular-nums text-ink-secondary">
                            <div className="font-semibold text-xs leading-tight">{dateDisplay}</div>
                          </td>
                          <td data-label="Dřívější nájem" className="py-1.5 px-2 text-center tabular-nums text-ink-secondary">
                            {formatCurrency(rentDisplay)}
                          </td>
                          <td data-label="Stav vrácení" className="py-1.5 px-1.5 text-center">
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
                          <td data-label="Předávací protokol" className="py-1.5 px-1.5 text-center">
                            {d?.handoverProtocol ? (
                              <div
                                title={d.handoverProtocol.docNumber}
                                className="ui-status-pill bg-primary-soft border-primary text-primary-ink font-medium"
                              >
                                <FileText className="w-3 h-3 text-primary-ink shrink-0" />
                                <span className="tabular-nums font-bold">{d.handoverProtocol.docNumber}</span>
                              </div>
                            ) : (
                              <span className="text-muted text-xs">—</span>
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
                  ['paid', `Zaplacené (${paidCount})`],
                ] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={historyStatusFilter === id} onClick={() => {
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev);
                      next.set('tab', 'schedules');
                      next.set('filter', id);
                      return next;
                    }, { replace: true, preventScrollReset: true });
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
                        onClick={() => setSelectedScheduleId(sch.id)}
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
                          {paymentMethod === '—' ? null : paymentMethod}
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
                        <td className="text-muted">—</td>
                        <td><div className="truncate" title={device?.name}>{device?.name || '—'}</div><div className="text-muted truncate" title={hideInternalIds(event.reason)}>{formatScheduleLabel(schedule, formatPeriod)} · {hideInternalIds(event.reason)}</div></td>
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
                    const deviceLabel = deviceNames.length > 1 ? `Více zařízení (${deviceNames.length})` : dev?.name || (tx?.creditAmount ? 'Vklad do kreditu' : '—');
                    const periodLabel = relatedSchedules.length > 1 ? `${relatedSchedules.length} předpisy` : sch ? formatScheduleLabel(sch, formatPeriod) : tx?.creditAmount ? 'Bez přiřazení k předpisu' : '—';
                    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                    const docNumber = paymentDocumentLabel((tx ? storedPaymentDocumentNumber(tx) : alloc.receiptNumber) || alloc.bankTransactionId, isCash ? 'Hotovostní platba' : 'Bankovní platba');

                    return (
                      <tr key={alloc.id} onClick={() => tx && openPayment(tx.id)} tabIndex={tx ? 0 : undefined} onKeyDown={event => {
                        if (!tx || event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                        event.preventDefault();
                        openPayment(tx.id);
                      }} className={tx?.status === 'cancelled' ? 'payment-cancelled-row' : 'hover:bg-surface-subtle cursor-pointer'}>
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
                        <td className="py-1.5 px-1.5 text-center">
                          <div className="payment-actions flex flex-wrap items-center justify-center gap-1">
                          {tx && hasPaymentDetail(tx) && <Button type="button" variant="secondary" size="sm" aria-label={`Detail platby ${formatCurrency(tx.amount)} ze dne ${formatDate(tx.date)}`} onClick={event => { event.stopPropagation(); openPayment(tx.id); }}>Detail</Button>}
                          {tx?.status === 'cancelled' ? (
                            <span title="Stornováno" className="ui-status-pill border-rule bg-surface-subtle text-muted"><span>Stornováno</span></span>
                          ) : can(isCash ? 'payments.cancel' : 'payments.reallocate') ? (
                            <button type="button" onClick={event => { event.stopPropagation(); setCancellationNote(''); setStornoAlloc(alloc); }} className="customer-quiet-action" title={isCash ? 'Účetně stornovat PPD' : 'Odpárovat bankovní transakci'}>
                              {isCash ? 'Stornovat' : 'Odpárovat'}
                            </button>
                          ) : null}
                          </div>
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
                    <div className="sm:col-span-3">
                      <label htmlFor="inline-refund-amount" className="block text-xs font-semibold text-ink-secondary mb-1">
                        Částka (Kč)
                      </label>
                      <input
                        id="inline-refund-amount"
                        type="number"
                        min="1"
                        max={maxRefund}
                        step="1"
                        required
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-control text-xs tabular-nums font-semibold text-ink"
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <label htmlFor="inline-refund-note" className="block text-xs font-semibold text-ink-secondary mb-1">
                        Důvod / Poznámka
                      </label>
                      <input
                        id="inline-refund-note"
                        type="text"
                        value={refundNote}
                        onChange={(e) => setRefundNote(e.target.value)}
                        placeholder="Např. Vrácení nevyužité kauce..."
                        className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-control text-xs text-ink"
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center justify-end gap-2">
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
            {!canReadPayments ? <p className="p-4 text-sm text-muted">K zobrazení kreditní knihy nemáte oprávnění.</p>
              : creditOwner !== creditVersion || resourceStates.credit === 'loading' ? <LoadingState /> : resourceStates.credit === 'error' ? <ErrorState message="Kreditní knihu se nepodařilo načíst." onRetry={() => setDetailAttempt(value => value + 1)} /> : <div className="overflow-x-auto">
              <table className="data-table mobile-ledger-table w-full text-left text-xs">
                <thead className="bg-surface-raised border-b border-rule text-ink-secondary"><tr><th className="py-2 px-3">Datum</th><th className="py-2 px-3">Typ</th><th className="py-2 px-3">Reference / poznámka</th><th className="py-2 px-3 text-center">Částka</th></tr></thead>
                <tbody className="divide-y divide-rule">
                  {creditLedger.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted">Kreditní kniha zatím neobsahuje žádné pohyby.</td></tr> : creditLedger.slice((creditPage - 1) * historyPageSize, creditPage * historyPageSize).map((entry) => {
                    const noteText = hideInternalIds(entry.note) || '—';
                    return (
                    <tr key={entry.id} className="hover:bg-surface-subtle">
                      <td data-label="Datum" className="py-1.5 px-3 tabular-nums whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                      <td data-label="Typ" className="py-1.5 px-3 font-semibold whitespace-nowrap">{{ overpayment: 'Vznik přeplatku', bank_payment: 'Příchozí platba', applied: 'Započteno na předpis', credit_applied: 'Automaticky započteno na předpis', credit_released: 'Vrácení zápočtu do kreditu', refund: 'Vrácení přeplatku' }[entry.entryType]}</td>
                      <td data-label="Reference / poznámka" className="py-1.5 px-3 text-ink-secondary max-w-[20rem]"><div className="flex items-center gap-2 min-w-0"><span className="truncate" title={noteText !== '—' ? noteText : undefined}>{noteText}</span>{entry.receiptNumber && <button type="button" className="shrink-0 text-primary-ink underline" onClick={() => {
                        const targetCustomer = getCustomerById(entry.customerId);
                        setGlobalReceiptData({
                          receiptKind: 'expense',
                          paymentType: 'cash',
                          receiptNumber: entry.receiptNumber!,
                          date: entry.createdAt.slice(0, 10),
                          totalAmount: Math.abs(entry.amount),
                          payerName: targetCustomer?.name || 'Zákazník',
                          payerIc: targetCustomer?.ic,
                          payerAddress: [targetCustomer?.street, targetCustomer?.city, targetCustomer?.zip].filter(Boolean).join(', '),
                          historicalDetailsUnverified: !entry.receiptSnapshot,
                          ...entry.receiptSnapshot,
                          purpose: entry.note || 'Vratka přeplatku',
                          items: [],
                        });
                      }}>Doklad {entry.receiptNumber}</button>}</div></td>
                      <td data-label="Částka" className={`py-1.5 px-3 text-center tabular-nums font-bold whitespace-nowrap ${entry.amount > 0 ? 'text-success' : 'text-ink'}`}>{entry.amount > 0 ? '+' : ''}{formatCurrency(entry.amount)}</td>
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
                    {can('organization.manage') && !selectedCustomer.isArchived ? 'Správa dokumentů' : 'Zobrazit dokumenty'}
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
                              href={doc.fileUrl}
                              download={doc.fileName}
                              className="p-1.5 text-muted hover:text-ink hover:bg-surface-subtle rounded-md transition-colors shrink-0"
                              title="Stáhnout dokument"
                            >
                              <Download className="w-3.5 h-3.5" />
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

              {!selectedCustomer.isArchived && can('customers.matching') && can('customers.edit') && (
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
            onSuccess={() => setRentalRefresh((value) => value + 1)}
          />
        )}

        {/* Storno / Delete Payment Confirmation Modal */}
        {stornoAlloc && can(isCashStorno ? 'payments.cancel' : 'payments.reallocate') && createPortal(
          <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div ref={stornoDialogRef} role="dialog" aria-label="Potvrzení zrušení úhrady" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule max-w-md w-full flex flex-col overflow-hidden max-h-[calc(var(--viewport-h)-2rem)] duration-150">
              <div className="dialog-body min-h-0 overflow-y-auto space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-full bg-danger-soft text-danger shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink">
                    {isCashStorno ? 'Stornovat PPD?' : 'Odpárovat bankovní platbu?'}
                  </h3>
                  <p className="text-xs text-muted mt-1 leading-relaxed">
                    {isCashStorno ? 'Storno zruší hotovostní doklad' : 'Platba se vrátí mezi nespárované'} ve výši{' '}
                    <strong className="text-ink tabular-nums">{formatCurrency(stornoTransaction?.amount ?? stornoAlloc.originalAmount ?? stornoAlloc.amount)}</strong>{' '}
                    ({paymentDocumentLabel(stornoAlloc.receiptNumber, 'Hotovostní platba')}) a zruší její úhrady i nevyužitý kredit:
                  </p>
                  <ul className="mt-2 text-xs text-ink-secondary space-y-0.5">
                    {(stornoTransaction?.allocations ?? [stornoAlloc]).map(item => <li key={item.id}>
                      {devices.find(device => device.id === item.deviceId)?.name || 'Předpis'} · {schedules.find(schedule => schedule.id === item.paymentScheduleId)?.period || '—'}: {formatCurrency(item.originalAmount ?? item.amount)}
                    </li>)}
                  </ul>
                </div>
              </div>

              <PaymentCancellationNote value={cancellationNote} onChange={setCancellationNote} disabled={isCancellingPayment} unpair={!isCashStorno} />
              </div>
              <div className="dialog-actions shrink-0 flex items-center justify-end gap-2 border-t border-rule">
                <button
                  type="button"
                  disabled={isCancellingPayment}
                  onClick={() => setStornoAlloc(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors shadow-2xs cursor-pointer"
                >
                  Zrušit
                </button>
                <button
                  type="button"
                  disabled={isCancellingPayment || !cancellationNote.trim()}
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
                  className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive hover:bg-destructive-hover rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isCashStorno ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                  <span>{isCashStorno ? 'Stornovat' : 'Odpárovat'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

        {/* Customer Documents Modal */}
        <CustomerDocumentsModal
          isOpen={isDocumentsModalOpen && can('customers.read')}
          onClose={() => setIsDocumentsModalOpen(false)}
          customerId={selectedCustomer.id}
          customerName={selectedCustomer.name}
          readOnly={selectedCustomer.isArchived}
          rentals={customerRentals}
          onChanged={() => setDocsRefresh((n) => n + 1)}
        />
      </div>
    );
  }

  // Customers Table View (List of all clients)
  return (
    <div className="workspace-page workspace-main-list customer-list-page list-workspace">
      {/* Title Bar */}
      <div className="page-heading workspace-list-heading">
        <h2 className="page-title">Zákazníci</h2>
        {can('customers.create') && <button
          id="btn-add-customer"
          onClick={() => {
            setCustomerToEdit(null);
            setIsEditModalOpen(true);
          }}
          className="page-action"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Přidat zákazníka</span>
        </button>}
      </div>

      <section className="panel overflow-hidden" aria-label="Rychlé finanční filtry">
        <div className="kpi-strip kpi-strip--5 workspace-list-kpis" role="group" aria-label="Filtrovat zákazníky podle pohledávek">
          {([
            ['all', 'Zákazníci mimo archiv', customers.length, '', 'text-ink'],
            ['overdue', 'Po splatnosti', overdueCount, `${formatCurrency(overdueReceivablesAmount)} k úhradě`, overdueCount > 0 ? 'text-danger' : 'text-ink'],
            ['unpaid', 'V termínu', inTermCount, `${formatCurrency(inTermReceivablesAmount)} k úhradě`, 'text-ink'],
            ['paid', 'Bez dluhu', paidCount, '', paidCount > 0 ? 'text-success' : 'text-ink'],
            ['debt', 'Pohledávky celkem', formatCurrency(totalReceivablesAmount), czechCount(debtCount, 'zákazník', 'zákazníci', 'zákazníků'), 'text-ink'],
          ] as const).map(([id, label, value, description, tone]) => (
            <button key={id} type="button" aria-pressed={filterStatus !== 'archived' && customerTab === id} onClick={() => { setCustomerTab(id); if (filterStatus === 'archived') setFilterStatus(''); }} className="kpi-tile">
              <span className="kpi-label">{label}</span><strong className={`kpi-value ${tone}`}>{value}</strong>{description && <span className="kpi-sub">{description}</span>}
            </button>
          ))}
        </div>
      </section>

      {/* Main Customers Panel: Unified Filter Toolbar + Table + Pagination */}
      <div className="panel customer-ledger-panel workspace-main-list-panel overflow-hidden">
        <WorkspaceTableToolbar
          title={filterStatus === 'archived' ? 'Archiv zákazníků' : 'Přehled zákazníků'}
          count={filteredCustomers.length}
          onReset={hasListFilters ? () => {
            setSearchTerm('');
            setFilterStatus('');
            setCustomerTab('all');
          } : undefined}
        >
          <WorkspaceTableSearch id="filter-customer-search" label="Hledat zákazníka, telefon nebo variabilní symbol" placeholder="Jméno, telefon nebo variabilní symbol…" value={searchTerm} onChange={setSearchTerm} />
          <FilterSelect id="filter-customer-status" aria-label="Filtrovat podle stavu zákazníka" value={filterStatus} onChange={event => {
            setFilterStatus(event.target.value);
            if (event.target.value === 'archived') setCustomerTab('all');
          }}>
            <option value="">Všechny stavy</option>
            <option value="active">Aktivní</option>
            <option value="inactive">Neaktivní</option>
            <option value="paused">Pozastaveno</option>
            <option value="archived">Archiv</option>
          </FilterSelect>
        </WorkspaceTableToolbar>

        <p className="scroll-hint workspace-list-scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="list-mobile-sort" role="group" aria-label="Řazení zákazníků"><span>Řadit:</span>{([['name','Jméno'],['debt','Dluh'],['devices','Zařízení']] as const).map(([id,label]) => <button type="button" key={id} aria-pressed={customerSort?.key === id} onClick={() => toggleCustomerSort(id)}>{label}{customerSort?.key === id && <span aria-label={customerSort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{customerSort.direction === 'asc' ? '↑' : '↓'}</span>}</button>)}</div>
        <div className="overflow-x-auto table-sticky-end customer-list-scroll">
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
              {filterStatus === 'archived' && archiveError ? (
                <tr><td colSpan={6}><ErrorState message="Archivované zákazníky se nepodařilo načíst." onRetry={() => setArchiveVersion((value) => value + 1)} /></td></tr>
              ) : isLoading || (filterStatus === 'archived' && archiveLoading) ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-surface-subtle transition-colors">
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
                    <EmptyState onCreate={isFirstCustomer && can('customers.create') ? () => { setCustomerToEdit(null); setIsEditModalOpen(true); } : undefined}>
                      {isFirstCustomer ? 'Zatím nejsou evidováni žádní zákazníci.' : 'Zadaným filtrům neodpovídá žádný zákazník.'}
                    </EmptyState>
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((c) => {
                  const activeDevCount = customerActiveDeviceCounts.get(c.id) || 0;

                  const debtInfo = calculateCustomerDebt(c.id, schedules, currentBillingPeriod);

                  const custSchedules = schedules.filter((s) => s.customerId === c.id);
                  const customerVs = c.variableSymbol || custSchedules[0]?.vs || '';

                  return (
                    <tr
                      id={`customer-row-${c.id}`}
                      key={c.id}
                      onClick={() => navigate(`/customers/${c.id}`)}
                      className="group cursor-pointer hover:bg-surface-subtle/80 transition-colors"
                    >
                      {/* 1. Zákazník: [Příjmení Jméno] + VS přímo pod ním */}
                      <td className="py-1.5 px-4 align-middle">
                        <div className="list-customer-name">
                          <Link to={`/customers/${c.id}`} title={c.name} onClick={event => event.stopPropagation()} className="list-record-link group-hover:text-primary-ink transition-colors focus:underline">
                            {c.name}
                          </Link>
                          {Number(c.creditBalance) > 0 && (
                            <span className="shrink-0 bg-primary-soft text-primary-ink border border-primary px-1.5 py-0 leading-[1.35] rounded text-xs font-semibold whitespace-nowrap tabular-nums">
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
                        <div className="tabular-nums text-ink font-medium text-sm truncate">{c.phone || '—'}</div>
                        {c.email && (
                          <div className="text-xs text-muted font-normal truncate mt-px leading-tight" title={c.email}>{c.email}</div>
                        )}
                      </td>

                      {/* 3. Počet zařízení */}
                      <td data-label="Aktivní pronájmy" className={`py-1.5 px-2.5 align-middle text-center tabular-nums text-sm ${activeDevCount > 0 ? 'font-semibold text-ink' : 'text-muted'}`}>
                        {activeDevCount}
                      </td>

                      {/* 4. Stav: Aktivní / Neaktivní dle výběru ve formuláři */}
                      <td className="py-1.5 px-2.5 align-middle text-center">
                        <StatusBadge type="customer" status={c.status || 'active'} />
                      </td>

                      {/* 5. Pohledávky: Srovnaný stavový štítek */}
                      <td data-label="Pohledávky" className="py-1.5 px-2 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center">
                          {debtInfo.overallStatus === 'overdue' ? (
                            <div
                              title={`Dluh: ${formatCurrency(debtInfo.totalDebtAmount)}`}
                              className="ui-status-pill bg-danger-soft text-danger border-danger-border/60"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Dluh: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : debtInfo.overallStatus === 'unpaid' ? (
                            <div
                              title={`K úhradě v termínu: ${formatCurrency(debtInfo.totalDebtAmount)}`}
                              className="ui-status-pill bg-surface-subtle text-ink border-rule"
                            >
                              <Clock className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                              <span>V termínu: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : (
                            <div title="Bez dluhu" className="ui-status-pill bg-success-soft text-success border-success-border/60">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Bez dluhu</span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 6. Akce: Přímá úhrada hotovostí nebo otevření karty */}
                      <td className="py-1.5 px-2 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-2">
                          {can('payments.cash') && !c.isArchived && debtInfo.totalDebtAmount > 0 ? (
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
                                navigate(`/customers/${c.id}`);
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
          totalItems={filteredCustomers.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="zákazníků"
        />
      </div>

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
            navigate(`/customers/${savedCustomer.id}`);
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

    </div>
  );
};
