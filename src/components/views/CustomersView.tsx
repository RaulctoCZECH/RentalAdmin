import { matchesSearch } from '../../utils/search';
import { isPayableSchedule, isActuallyPaidSchedule } from '../../utils/financeUtils';
import { useConfirmation } from '../common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../ui/AsyncState';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import {
  Search,
  Users,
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
  ChevronDown,
  Edit,
  Plus,
  Banknote,
  CreditCard,
  Trash2,
  FileText,
  Clock,
  Archive,
  Download,
  Filter,
  Printer,
  X,
    ShieldCheck,
  Lock,
  Unlink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { EditCustomerModal } from '../modals/EditCustomerModal';
import { AssignDeviceToCustomerModal } from '../modals/AssignDeviceToCustomerModal';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { CreditRefundModal } from '../modals/CreditRefundModal';
import { TerminateLeaseModal } from '../modals/TerminateLeaseModal';
import { CustomerDocumentsModal, formatDocumentType } from '../modals/CustomerDocumentsModal';
import { Device, Customer, PaymentAllocation, CreditLedgerEntry, Rental } from '../../types';
import { ApiError, apiClient, ApiDocument } from '../../api/client';
import { calculateCustomerDebt, isCurrentDebtSchedule, getScheduleAccountingPeriod } from '../../utils/financeUtils';
import { Skeleton } from '../ui/Skeleton';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { formatScheduleLabel, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { useTableSort, sortRows } from '../../hooks/useTableSort';
import { isCashAllocation, matchesScheduleMethod, PaymentMethodFilter } from '../../utils/historyFilters';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

export const CustomersView: React.FC = () => {
  // URL-based state: customer ID from route param, tab from search param
  const { customerId: urlCustomerId } = useParams<{ customerId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const {
    isLoading,
    customers,
    devices,
    schedules,
    allocations,
    transactions,
    customerScheduleFilter,
    setSelectedScheduleId,
    navigateToDevice,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    selectedPeriod,
    addAssociatedAccount,
    updateAssociatedAccount,
    removeAssociatedAccount,
    setGlobalReceiptData,
    cancelCashPayment,
    unpairBankPayment,
    addToast,
    refreshFinanceData,
    batchMarkSchedulesPaid,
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

  const fetchCustomerDetail = useCallback(
    async (id: string) => {
      setDetailState('loading');
      setFetchedCustomer(null);
      try {
        const result = await apiClient.customers.getById(id);
        setFetchedCustomer(result);
        setDetailState(result.isArchived ? '410' : 'found');
      } catch (error) {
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


  const [customerTab, setCustomerTab] = useState<'all' | 'debt' | 'active' | 'archived'>('all');

  // Archivovaní zákazníci se v globálním stavu nenačítají; načtou se při otevření záložky Archiv.
  const [archivedCustomers, setArchivedCustomers] = useState<Customer[]>([]);
  const [archiveVersion, setArchiveVersion] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState(false);
  useEffect(() => {
    if (customerTab !== 'archived') return;
    let active = true;
    setArchiveLoading(true);
    setArchiveError(false);
    apiClient.customers.getAll({ includeArchived: true })
      .then((rows) => { if (active) setArchivedCustomers(rows.filter((row) => row.isArchived)); })
      .catch(() => { if (active) setArchiveError(true); })
      .finally(() => { if (active) setArchiveLoading(false); });
    return () => { active = false; };
  }, [customerTab, archiveVersion]);

  const archiveCustomer = async (customer: Customer) => {
    const confirmed = await confirm({
      title: 'Archivovat zákazníka?',
      message: `${customer.name} zmizí ze seznamu aktivních zákazníků. Doklady a historie zůstanou zachovány a zákazníka lze obnovit v záložce Archiv.`,
      confirmLabel: 'Archivovat',
    });
    if (!confirmed) return;
    try {
      await apiClient.customers.archive(customer.id);
      await refreshFinanceData();
      setArchiveVersion((value) => value + 1);
      addToast(`Zákazník ${customer.name} byl archivován.`, 'success');
      navigate('/customers');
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

  // List view filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // List view pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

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
      const debtInfo = calculateCustomerDebt(c.id, schedules, selectedPeriod);
      totalRec += debtInfo.totalDebtAmount;
      if (debtInfo.overallStatus === 'overdue') {
        debt += 1;
        overdue += 1;
        overdueRec += debtInfo.totalDebtAmount;
      } else if (debtInfo.overallStatus === 'unpaid') {
        debt += 1;
        inTerm += 1;
        inTermRec += debtInfo.totalDebtAmount;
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
  }, [customers, schedules, selectedPeriod]);

  // Detail view modals
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Customer | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [isApplyingCredit, setIsApplyingCredit] = useState(false);
  const [cashModalInitialScheduleId, setCashModalInitialScheduleId] = useState<string | null>(null);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);
  const stornoDialogRef = useRef<HTMLDivElement>(null);
  const stornoTransaction = useMemo(
    () => stornoAlloc ? transactions.find((transaction) => transaction.id === stornoAlloc.bankTransactionId) : undefined,
    [stornoAlloc, transactions],
  );
  const isCashStorno = stornoTransaction?.paymentType === 'cash' || stornoAlloc?.paymentType === 'cash';
  useOnClickOutside(stornoDialogRef, () => setStornoAlloc(null), Boolean(stornoAlloc));
  useOnEscape(() => setStornoAlloc(null), Boolean(stornoAlloc));
  const [terminatingDevice, setTerminatingDevice] = useState<Device | null>(null);
  const [isDocumentsModalOpen, setIsDocumentsModalOpen] = useState(false);
  const [customerDocs, setCustomerDocs] = useState<ApiDocument[]>([]);
  const [docsRefresh, setDocsRefresh] = useState(0);

  // Tab state is stored in URL ?tab= so it survives F5 and can be shared via URL.
  const rawTab = searchParams.get('tab');
  const financeTab: 'schedules' | 'payments' | 'credit' =
    rawTab === 'payments' || rawTab === 'credit' ? rawTab : 'schedules';
  const setFinanceTab = (tab: 'schedules' | 'payments' | 'credit') => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    }, { replace: true, preventScrollReset: true });
  };

  const [expandedScheduleIds, setExpandedScheduleIds] = useState<Set<string>>(new Set());
  const [resourceStates, setResourceStates] = useState<Record<string, string>>({});
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [accountDraft, setAccountDraft] = useState({ account: '', bankCode: '', owner: '' });
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [isAccountSaving, setIsAccountSaving] = useState(false);

  useEffect(() => {
    setExpandedScheduleIds(new Set());
    setCreditLedger([]);
  }, [selectedCustomerId]);



  useEffect(() => {
    if (!selectedCustomerId || financeTab !== 'credit') { setResourceStates(previous => ({ ...previous, credit: 'ready' })); return; }
    let active = true;
    setResourceStates(previous => ({ ...previous, credit: 'loading' }));
    apiClient.customers.getCreditLedger(selectedCustomerId)
      .then(rows => { if (active) { setCreditLedger(rows); setResourceStates(previous => ({ ...previous, credit: 'ready' })); } })
      .catch(() => { if (active) setResourceStates(previous => ({ ...previous, credit: 'error' })); });
    return () => { active = false; };
  }, [selectedCustomerId, financeTab, detailAttempt]);

  // Detail view device tabs: 'active' | 'terminated'
  const [deviceTab, setDeviceTab] = useState<'active' | 'terminated'>('active');

  // Detail view schedule history filters & pagination
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<string>('all');
  const [showFutureCustomerSchedules, setShowFutureCustomerSchedules] = useState(false);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(10);
  const [historyDeviceFilter, setHistoryDeviceFilter] = useState('all');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<PaymentMethodFilter>('all');
  const [scheduleSort, setScheduleSort] = useState<{ key: 'date' | 'amount' | 'device'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const [paymentSort, setPaymentSort] = useState<{ key: 'date' | 'amount' | 'device'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const [customerRentals, setCustomerRentals] = useState<Rental[]>([]);
  const [rentalRefresh, setRentalRefresh] = useState(0);

  useEffect(() => {
    if (!selectedCustomerId) { setCustomerRentals([]); return; }
    let active = true;
    setCustomerRentals([]);
    setResourceStates(previous => ({ ...previous, rentals: 'loading' }));
    apiClient.rentals.getByCustomer(selectedCustomerId)
      .then((rows) => { if (active) { setCustomerRentals(rows); setResourceStates(previous => ({ ...previous, rentals: 'ready' })); } })
      .catch(() => { if (active) setResourceStates(previous => ({ ...previous, rentals: 'error' })); });
    return () => { active = false; };
  }, [selectedCustomerId, rentalRefresh, detailAttempt]);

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
    const filterFromUrl = urlFilter === 'unpaid' || urlFilter === 'paid' ? urlFilter : null;
    setHistoryStatusFilter(filterFromUrl || customerScheduleFilter);
  }, [selectedCustomerId, customerScheduleFilter, searchParams]);

  // Reset history pagination on filter or customer change
  useEffect(() => {
    setHistoryPage(1);
  }, [historyStatusFilter, historyPeriodFilter, historyDeviceFilter, historyMethodFilter, scheduleSort, selectedCustomerId, showFutureCustomerSchedules]);

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    const source = customerTab === 'archived'
      ? [...customers, ...archivedCustomers.filter((archived) => !customers.some((c) => c.id === archived.id))]
      : customers;
    return source.filter((c) => {
      if (searchTerm) {
        if (!matchesSearch(searchTerm, c.name, c.address, c.street, c.city, c.phone, c.email, c.variableSymbol, c.bankAccount,
          ...c.bankAccounts.map(account => typeof account === 'string' ? account : account.account))) return false;
      }

      if (filterStatus) {
        const custStatus = c.status || 'active';
        if (filterStatus === 'active' && custStatus !== 'active') return false;
        if (filterStatus === 'inactive' && custStatus !== 'inactive') return false;
        if (filterStatus === 'paused' && custStatus !== 'paused') return false;
      }

      const custSchedules = schedules.filter((s) => s.customerId === c.id);
      const totalDebt = custSchedules
        .filter(isCurrentDebtSchedule)
        .reduce((sum, s) => sum + s.remainingAmount, 0);

      if (customerTab === 'debt' && totalDebt === 0) return false;
      if (customerTab === 'active' && (c.status !== 'active' || c.isArchived)) return false;
      if (customerTab === 'archived' && !c.isArchived) return false;

      return true;
    });
  }, [customers, archivedCustomers, schedules, searchTerm, filterStatus, customerTab]);

  const { sort: customerSort, toggle: toggleCustomerSort } = useTableSort<'name' | 'devices' | 'debt'>();

  const sortedCustomers = useMemo(() => sortRows(filteredCustomers, customerSort, {
    name: (c) => c.name,
    devices: (c) => c.activeDevicesCount ?? c.devices?.length ?? 0,
    debt: (c) => calculateCustomerDebt(c.id, schedules, selectedPeriod).totalDebtAmount,
  }), [filteredCustomers, customerSort, schedules, selectedPeriod]);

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

  // Distinct periods for history filter dropdown
  const historyPeriods = useMemo(() => {
    const set = new Set<string>();
    customerSchedules.forEach((s) => set.add(s.period));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [customerSchedules]);

  // Distinct years for history filter dropdown
  const historyYears = useMemo(() => {
    const set = new Set<string>();
    customerSchedules.forEach((s) => {
      const year = s.period === 'ODKUP' ? s.dueDate.slice(0, 4) : s.period.split('-')[0];
      if (year) set.add(year);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [customerSchedules]);

  // Filtered schedules according to selected status & period/year
  const currentMonthStr = useMemo(() => new Date().toLocaleDateString('en-CA').slice(0, 7), []);

  const futureCustomerUnpaidCount = useMemo(() => {
    return customerSchedules.filter(
      (s) => isPayableSchedule(s) && s.period !== 'ODKUP' && s.period > currentMonthStr && s.paidAmount === 0 && !s.isPrepaid
    ).length;
  }, [customerSchedules, currentMonthStr]);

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
      // Future periods handling: hide unallocated future schedules by default unless user opted in or selected period
      if (s.period !== 'ODKUP' && s.period > currentMonthStr && historyPeriodFilter === 'all' && !showFutureCustomerSchedules) {
        if (!(s.paidAmount > 0 || s.isPrepaid || s.status === 'prepaid')) {
          return false;
        }
      }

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
  }, [customerSchedules, historyStatusFilter, historyPeriodFilter, historyDeviceFilter, historyMethodFilter, customerAllocations, transactions, showFutureCustomerSchedules, currentMonthStr]);

  const filteredCustomerSchedules = eligibleCustomerSchedules.filter(s =>
    historyStatusFilter === 'unpaid' ? isPayableSchedule(s) : historyStatusFilter === 'paid' ? isActuallyPaidSchedule(s) : true);

  const sortedCustomerSchedules = useMemo(() => [...filteredCustomerSchedules].sort((a, b) => {
    const sign = scheduleSort.direction === 'asc' ? 1 : -1;
    if (scheduleSort.key === 'amount') return sign * (a.scheduledAmount - b.scheduledAmount || a.dueDate.localeCompare(b.dueDate));
    if (scheduleSort.key === 'device') {
      const nameA = devices.find((device) => device.id === a.deviceId)?.name || '';
      const nameB = devices.find((device) => device.id === b.deviceId)?.name || '';
      return sign * (nameA.localeCompare(nameB, 'cs') || a.dueDate.localeCompare(b.dueDate));
    }
    return sign * (a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  }), [filteredCustomerSchedules, scheduleSort, devices]);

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

  const paginatedCustomerSchedules = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return sortedCustomerSchedules.slice(start, start + historyPageSize);
  }, [sortedCustomerSchedules, historyPage, historyPageSize]);



  const generateReceiptData = (alloc: PaymentAllocation) => {
    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
    const cust = selectedCustomer;
    const dev = devices.find((d) => d.id === alloc.deviceId || d.id === sch?.deviceId);

    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash' || alloc.receiptNumber?.startsWith('PPD');
    const paymentType = isCash ? 'cash' : 'bank';

    const receiptNumber =
      alloc.receiptNumber ||
      tx?.receiptNumber ||
      (isCash
        ? `PD${new Date(alloc.allocatedAt || Date.now()).getFullYear()}${alloc.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-HOTOVOST`
        : `PD${new Date(alloc.allocatedAt || Date.now()).getFullYear()}${alloc.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-BANKA`);

    return {
      receiptNumber,
      date: alloc.allocatedAt,
      totalAmount: alloc.originalAmount ?? alloc.amount,
      cashierName: tx?.cashierName || currentUser?.fullName || 'Uživatel',
      payerName: cust?.name || tx?.counterAccountName || 'Plátce / Zákazník',
      payerIc: cust?.ic,
      payerAddress: [cust?.street, cust?.city, cust?.zip].filter(Boolean).join(', '),
      purpose: alloc.note || tx?.message || `Úhrada nájemného (${sch ? formatScheduleLabel(sch, formatPeriod) : ''}) - ${dev?.name || 'Zařízení'}`,
      paymentType: paymentType as 'cash' | 'bank',
      bankTransactionId: alloc.bankTransactionId,
      items: [
        {
          scheduleId: alloc.paymentScheduleId,
          period: sch ? sch.period : '',
          customerName: cust?.name || 'Zákazník',
          deviceName: dev?.name || 'Zařízení',
          deviceCode: dev?.code,
          vs: dev?.vs || sch?.vs || '',
          amount: alloc.originalAmount ?? alloc.amount,
        },
      ],
    };
  };

  // Unified list of customer bank accounts for card detail
  const allCustomerAccounts = useMemo(() => {
    if (!selectedCustomer) return [];
    const list: Array<{ id: string; accountNumber: string; payerName?: string; verificationSource: 'automatic' | 'manual'; removable: boolean }> = [];

    if (selectedCustomer.associatedAccounts && selectedCustomer.associatedAccounts.length > 0) {
      selectedCustomer.associatedAccounts.forEach((acc, idx) => {
        list.push({
          id: acc.id || `acc-assoc-${idx}`,
          accountNumber: acc.accountNumber,
          payerName: acc.payerName,
          verificationSource: 'manual',
          removable: true,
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
            removable: typeof accItem !== 'string' && Boolean(accItem.id),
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
        removable: true,
      });
    }

    return list.map((acc) => {
      const [number, bankCode = ''] = acc.accountNumber.split('/');
      return { ...acc, number, bankCode };
    });
  }, [selectedCustomer]);

  const closeAccountForm = () => {
    setShowAddAccount(false);
    setEditingAccountId(null);
    setAccountDraft({ account: '', bankCode: '', owner: '' });
  };

  const startAddAccount = () => {
    setEditingAccountId(null);
    setAccountDraft({ account: '', bankCode: '', owner: selectedCustomer?.name || '' });
    setShowAddAccount(true);
  };

  const startEditAccount = (acc: { id: string; number: string; bankCode: string; payerName?: string }) => {
    setAccountDraft({ account: acc.number, bankCode: acc.bankCode, owner: acc.payerName || '' });
    setEditingAccountId(acc.id);
    setShowAddAccount(true);
  };

  const submitAccountForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedCustomer) return;
    const payload = {
      accountNumber: accountDraft.account.replace(/\s+/g, ''),
      bankCode: accountDraft.bankCode.replace(/\s+/g, ''),
      ownerName: accountDraft.owner.trim(),
    };
    setIsAccountSaving(true);
    try {
      if (editingAccountId) await updateAssociatedAccount(selectedCustomer.id, editingAccountId, payload);
      else await addAssociatedAccount(selectedCustomer.id, payload);
      closeAccountForm();
    } catch {
      // Chybu zobrazuje toast z kontextu, formulář zůstává otevřený pro opravu.
    } finally {
      setIsAccountSaving(false);
    }
  };

  // ── Guard 1: Loading skeleton ────────────────────────────────────────────────
  // Show a skeleton while we're still waiting for global data or the individual
  // fetch, so we never prematurely fall through to the list view or flash 404.
  if (selectedCustomerId && Object.entries(resourceStates).some(([key, value]) => key !== 'credit' && value === 'error')) return <ErrorState message="Část údajů zákazníka se nepodařilo načíst." onRetry={() => { setResourceStates({}); setDetailAttempt(value => value + 1); }} />;
  if (selectedCustomerId && Object.entries(resourceStates).some(([key, value]) => key !== 'credit' && value === 'loading')) return <LoadingState />;
  if (selectedCustomerId && detailState === 'error') return <ErrorState message="Detail zákazníka se nepodařilo načíst." onRetry={() => void fetchCustomerDetail(selectedCustomerId)} />;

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
              <code className="px-1.5 py-0.5 bg-surface-raised rounded text-xs tabular-nums text-ink">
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
  if (selectedCustomer) {

    const today = new Date().toLocaleDateString('en-CA');
    const totalMonthlyRent = activeCustomerDevices.reduce((sum, d) => sum + d.monthlyRent, 0);

    // Celkový dluh: neuhrazené předpisy po splatnosti nebo z aktuálního měsíce, nikdy budoucí období
    const currentDebtSchedules = customerSchedules.filter(isCurrentDebtSchedule);
    const totalDebt = currentDebtSchedules.reduce((sum, s) => sum + s.remainingAmount, 0);
    const overdueDebt = currentDebtSchedules
      .filter((s) => s.dueDate < today)
      .reduce((sum, s) => sum + s.remainingAmount, 0);
    const inTermDebt = Math.max(0, totalDebt - overdueDebt);

    const currentPeriodScheduled = customerSchedules
      .filter((s) => s.status !== 'cancelled' && getScheduleAccountingPeriod(s) === selectedPeriod)
      .reduce((sum, s) => sum + s.scheduledAmount, 0);

    const lastAllocation = customerAllocations.find(
      (a) => transactions.find((t) => t.id === a.bankTransactionId)?.status !== 'cancelled'
    );

    const nextUnpaidSchedule = [...customerSchedules]
      .filter((s) => isPayableSchedule(s) && s.remainingAmount > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

    // K úhradě (předpisy na aktuální měsíc, které dosud nejsou po splatnosti)
    const unpaidCount = eligibleCustomerSchedules.filter(isPayableSchedule).length;
    const paidCount = eligibleCustomerSchedules.filter(isActuallyPaidSchedule).length;

    const historyQuickFilters = (
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filtrovat podle způsobu úhrady" value={historyMethodFilter} onChange={(event) => setHistoryMethodFilter(event.target.value as PaymentMethodFilter)} className="h-8 px-2 bg-surface border border-rule-strong rounded-sm text-xs text-ink-secondary">
          <option value="all">Všechny způsoby úhrady</option>
          <option value="cash">Hotovost / PPD</option>
          <option value="bank">Bankovní převod / čeká</option>
        </select>
        <select aria-label="Filtrovat podle zařízení" value={historyDeviceFilter} onChange={(event) => setHistoryDeviceFilter(event.target.value)} className="h-8 px-2 bg-surface border border-rule-strong rounded-sm text-xs text-ink-secondary max-w-52">
          <option value="all">Všechna zařízení</option>
          {historyDeviceOptions.map((device) => <option key={device.id} value={device.id}>{device.name}; {device.code || device.internalCode}</option>)}
        </select>
      </div>
    );

    return (
      <div className="workspace-page">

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
            <button
              type="button"
              onClick={() => restoreCustomer(selectedCustomer)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-warning-border hover:bg-warning-soft text-warning rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Obnovit zákazníka
            </button>
            <Link
              to="/customers"
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-warning-soft hover:bg-warning-soft text-warning rounded-lg text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Zpět na seznam
            </Link>
          </div>
        )}

        {/* Top Navigation Bar & Action Buttons */}
        <div className="page-heading">
          <Link
            to="/customers"
            className="self-start flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-ink bg-surface border border-rule-strong hover:bg-surface-subtle px-3 py-1.5 rounded transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zpět na seznam zákazníků</span>
          </Link>

          {/* Action Buttons in Header – hidden for archived / read-only customers */}
          {!selectedCustomer.isArchived && (
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Upravit údaje */}
            <button
              onClick={() => {
                setCustomerToEdit(selectedCustomer);
                setIsEditModalOpen(true);
              }}
              className="px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary hover:text-ink rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <Edit className="w-3.5 h-3.5 text-muted" />
              <span>Upravit údaje</span>
            </button>

            {/* Přiřadit zařízení ze skladu */}
            <button
              onClick={() => setIsAssignModalOpen(true)}
              className="px-3 py-1.5 bg-primary-soft border border-primary hover:bg-primary-soft text-primary-ink hover:text-primary-ink rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5 text-primary-ink" />
              <span>Přiřadit zařízení ze skladu</span>
            </button>

            {/* Vrátit přeplatek */}
            {Number(selectedCustomer.creditBalance) > 0 && (
              <button
                onClick={() => setIsRefundModalOpen(true)}
                className="px-3.5 py-1.5 bg-primary hover:bg-primary text-on-solid rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
              >
                <Banknote className="w-4 h-4" />
                <span>Vrátit přeplatek (VPD)</span>
              </button>
            )}

            {/* Přijmout hotovost */}
            <button
              onClick={() => {
                setCashModalInitialScheduleId(null);
                setIsCashModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-success-solid hover:bg-success-solid text-on-solid rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <Banknote className="w-4 h-4" />
              <span>Přijmout hotovost</span>
            </button>

            {/* Archivovat zákazníka */}
            <button
              onClick={() => archiveCustomer(selectedCustomer)}
              className="px-3 py-1.5 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary hover:text-ink rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <Archive className="w-3.5 h-3.5 text-muted" />
              <span>Archivovat</span>
            </button>
          </div>
          )}
        </div>

        {/* Success Feedback Banner with Quick Action */}
        {successFeedback && (
          <div className="p-3 bg-success-soft border border-success-border rounded-sm text-success text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2 ">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
              <span>{successFeedback}</span>
            </div>
            <button
              onClick={() => setIsAssignModalOpen(true)}
              className="px-3 py-1 bg-success-solid hover:bg-success-solid text-on-solid rounded text-xs font-bold transition-colors flex items-center gap-1.5 self-start sm:self-auto shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Přiřadit zařízení ze skladu</span>
            </button>
          </div>
        )}

        {/* A & B: Customer Identity Header + Financial Summary KPI Strip */}
        <div className="panel overflow-hidden">
          <div className="px-5 py-4 border-b border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="page-title">{selectedCustomer.name}</h2>
                <StatusBadge type="customer" status={selectedCustomer.status ?? 'active'} />
                {Number(selectedCustomer.creditBalance) > 0 && (
                  <span className="bg-success-soft text-success border border-success-border px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums">
                    Kredit: {formatCurrency(Number(selectedCustomer.creditBalance))}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted tabular-nums">
                {selectedCustomer.phone && (
                  <span className="font-medium text-ink-secondary">{selectedCustomer.phone}</span>
                )}
                {selectedCustomer.email && (
                  <span className="text-ink-secondary">{selectedCustomer.email}</span>
                )}
                {selectedCustomer.ic && (
                  <span>IČO: <strong className="font-semibold text-ink-secondary">{selectedCustomer.ic}</strong></span>
                )}
                <span>ID: {selectedCustomer.id}</span>
              </div>
            </div>
          </div>

          {/* B. Five primary customer financial KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 lg:divide-x divide-rule bg-surface text-sm">
            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">Aktivní pronájmy a nájem</span>
              <span className="text-xl font-semibold text-primary-ink tabular-nums block">
                {formatCurrency(totalMonthlyRent)}
              </span>
              <span className="text-xs text-muted tabular-nums block">
                {activeCustomerDevices.length} aktivních zařízení
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">Celkový dluh (k úhradě)</span>
              <span className={`text-xl font-semibold tabular-nums block ${overdueDebt > 0 ? 'text-danger' : totalDebt > 0 ? 'text-ink' : 'text-success'}`}>
                {formatCurrency(totalDebt)}
              </span>
              <span className="text-xs text-muted tabular-nums block">
                {totalDebt > 0
                  ? `Po spl.: ${formatCurrency(overdueDebt)}, v termínu: ${formatCurrency(inTermDebt)}`
                  : 'Žádné neuhrazené předpisy'}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">Předpis ({formatPeriod(selectedPeriod)})</span>
              <span className="text-xl font-semibold text-ink tabular-nums block">
                {formatCurrency(currentPeriodScheduled)}
              </span>
              <span className="text-xs text-muted tabular-nums block">
                {nextUnpaidSchedule
                  ? `Nejbližší splatnost: ${formatDate(nextUnpaidSchedule.dueDate)}`
                  : 'Všechny předpisy vyrovnány'}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">Poslední platba</span>
              <span className="text-xl font-semibold text-ink tabular-nums block">
                {lastAllocation ? formatCurrency(lastAllocation.amount) : '—'}
              </span>
              <span className="text-xs text-muted tabular-nums block">
                {lastAllocation ? `Přijato dne ${formatDate(lastAllocation.allocatedAt)}` : 'Dosud žádná platba'}
              </span>
            </div>

            <div className="p-4 space-y-1 col-span-2 lg:col-span-1">
              <span className="text-muted block text-xs font-medium">Zůstatek kreditu (přeplatky)</span>
              <span className={`text-xl font-semibold tabular-nums block ${Number(selectedCustomer.creditBalance) > 0 ? 'text-success' : 'text-muted'}`}>
                {Number(selectedCustomer.creditBalance) > 0 ? '+' : ''}{formatCurrency(Number(selectedCustomer.creditBalance || 0))}
              </span>
              {Number(selectedCustomer.creditBalance) > 0 ? (
                <button type="button" onClick={() => {
                  setIsRefundModalOpen(true);
                }} className="block text-xs font-semibold text-success hover:underline cursor-pointer">
                  Vrátit přeplatek (VPD)
                </button>
              ) : (
                <span className="text-xs text-muted block">Bez volného přeplatku</span>
              )}
            </div>
          </div>
        </div>

        {/* C & D: 3 Balanced Columns: Kontaktní údaje, Dokumenty a smlouvy, Bankovní účty */}
        <div className="panel overflow-hidden">
          <div className="grid grid-cols-1 xl:grid-cols-3 divide-y xl:divide-y-0 xl:divide-x divide-rule text-sm">
            {/* Box 1: KONTAKTNÍ ÚDAJE & ADRESA */}
            <div className="p-4 sm:p-5 min-w-0 flex flex-col justify-between space-y-3">
              <div className="space-y-3">
                <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-muted" />
                  <span>Kontaktní údaje a adresa</span>
                </div>

                <div className="space-y-2 text-ink">
                  {/* Adresa sídla */}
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
                    <div className="text-xs text-ink-secondary bg-surface-subtle p-2 rounded-md border border-rule mt-1">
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
            <div className="p-4 sm:p-5 min-w-0 flex flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-muted" />
                    <span>Dokumenty a smlouvy</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary text-xs tabular-nums font-semibold">
                      {customerDocs.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsDocumentsModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-muted" />
                    Správa dokumentů
                  </button>
                </div>

                <div className="divide-y divide-rule max-h-48 overflow-y-auto pr-1 thin-scrollbar">
                  {customerDocs.length === 0 ? (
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
                                      <span className="bg-surface-raised border border-rule text-ink-secondary px-1.5 py-0.5 rounded text-xs truncate max-w-[120px]" title={rental.equipmentName}>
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
              </div>

              <div className="pt-2.5 border-t border-rule text-xs text-muted flex items-center justify-between gap-2">
                <span>Všechny dokumenty a nahrávání ve správě dokumentů.</span>
                {customerDocs.length > 5 && <span className="tabular-nums shrink-0">+{customerDocs.length - 5} dalších</span>}
              </div>
            </div>

            {/* Box 3: BANKOVNÍ ÚČTY PRO PÁROVÁNÍ */}
            <div className="p-4 sm:p-5 min-w-0 flex flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-muted" />
                    <span>Bankovní účty pro párování</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary text-xs tabular-nums font-semibold">
                      {allCustomerAccounts.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => (showAddAccount && editingAccountId === null ? closeAccountForm() : startAddAccount())}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
                  >
                    {showAddAccount && editingAccountId === null ? 'Zavřít' : '+ Přidat účet'}
                  </button>
                </div>

                {showAddAccount && (
                  <form noValidate onSubmit={submitAccountForm} className="p-2.5 bg-surface-subtle border border-rule-strong rounded-md space-y-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                      <label className="space-y-0.5">
                        <span className="block text-xs font-medium text-ink-secondary">Číslo účtu *</span>
                        <input required autoFocus inputMode="numeric" pattern="(\d{1,6}-)?\d{2,10}" title="Např. 123456789 nebo 19-123456789" value={accountDraft.account} onChange={(event) => setAccountDraft((draft) => ({ ...draft, account: event.target.value }))} placeholder="123456789" className="w-full px-2 py-1 border border-rule-strong rounded text-xs bg-surface tabular-nums font-semibold focus:border-primary focus:outline-hidden" />
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-xs font-medium text-ink-secondary">Kód banky *</span>
                        <input required inputMode="numeric" pattern="\d{4}" maxLength={4} title="4 číslice, např. 0100" value={accountDraft.bankCode} onChange={(event) => setAccountDraft((draft) => ({ ...draft, bankCode: event.target.value }))} placeholder="0100" className="w-full px-2 py-1 border border-rule-strong rounded text-xs bg-surface tabular-nums font-semibold focus:border-primary focus:outline-hidden" />
                      </label>
                    </div>
                    <div className="flex items-end gap-1.5">
                      <label className="min-w-0 flex-1 space-y-0.5">
                        <span className="block text-xs font-medium text-ink-secondary">Majitel účtu *</span>
                        <input required value={accountDraft.owner} onChange={(event) => setAccountDraft((draft) => ({ ...draft, owner: event.target.value }))} placeholder="Jméno nebo název majitele" className="w-full px-2 py-1 border border-rule-strong rounded text-xs bg-surface focus:border-primary focus:outline-hidden" />
                      </label>
                      <button type="button" onClick={closeAccountForm} className="px-2.5 py-1 bg-surface border border-rule-strong text-ink-secondary rounded text-xs font-medium hover:bg-surface-subtle transition-colors">Zrušit</button>
                      <button disabled={isAccountSaving} className="px-2.5 py-1 bg-primary hover:bg-primary-hover text-on-solid rounded text-xs font-semibold disabled:opacity-50 transition-colors">{editingAccountId ? 'Uložit' : 'Přidat'}</button>
                    </div>
                  </form>
                )}

                <div className="divide-y divide-rule max-h-48 overflow-y-auto pr-1 thin-scrollbar">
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
                          <div className="text-ink-secondary text-xs truncate" title={acc.payerName}>
                            <span className="text-muted">Majitel: </span>{acc.payerName || <span className="text-warning">neuveden</span>}
                          </div>
                          <div className={`inline-flex items-center gap-1 text-xs font-medium ${acc.verificationSource === 'automatic' ? 'text-success' : 'text-muted'}`}>
                            {acc.verificationSource === 'automatic' && <ShieldCheck className="w-2.5 h-2.5" />}
                            {acc.verificationSource === 'automatic' ? 'Automaticky ověřeno' : 'Přidáno ručně'}
                          </div>
                        </div>
                        {acc.removable && (
                          <div className="flex items-center shrink-0">
                            <button type="button" title="Upravit účet" onClick={() => startEditAccount(acc)} className="p-1 text-muted hover:text-ink hover:bg-surface-subtle rounded transition-colors">
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" title="Odebrat účet z párování" onClick={async () => {
                              if (await confirm({ title: 'Odebrat bankovní účet?', message: `Účet ${acc.accountNumber} se přestane používat pro párování plateb.`, confirmLabel: 'Odebrat účet' })) await removeAssociatedAccount(selectedCustomer.id, acc.id);
                            }} className="p-1 text-muted hover:text-danger hover:bg-danger-soft rounded transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-2.5 border-t border-rule text-xs text-muted">
                Párovací motor automaticky rozpoznává platby od všech těchto účtů.
              </div>
            </div>
          </div>
        </div>

        {/* Section: Pronajatá zařízení zákazníka (S přepínáním Aktivní / Ukončené) */}
        <div className="panel overflow-hidden">
          {/* Header with Tab Switcher */}
          <div className="section-heading p-4 border-b border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-surface-subtle">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-primary-ink" />
              <div className="flex items-center p-0.5 bg-surface-hover rounded-sm text-xs font-semibold">
                <button
                  onClick={() => setDeviceTab('active')}
                  className={`px-2.5 py-0.5 rounded-sm transition-colors flex items-center gap-1.5 ${
                    deviceTab === 'active'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span>Aktivní pronájmy</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-sm text-xs tabular-nums font-bold ${
                      deviceTab === 'active' ? 'bg-primary-soft text-primary-ink' : 'bg-rule-strong text-ink-secondary'
                    }`}
                  >
                    {activeCustomerDevices.length}
                  </span>
                </button>

                <button
                  onClick={() => setDeviceTab('terminated')}
                  className={`px-2.5 py-0.5 rounded-sm transition-colors flex items-center gap-1.5 ${
                    deviceTab === 'terminated'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <Archive className="w-3 h-3 text-muted" />
                  <span>Ukončené pronájmy</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-sm text-xs tabular-nums font-bold ${
                      deviceTab === 'terminated' ? 'bg-contrast text-on-solid' : 'bg-rule-strong text-ink-secondary'
                    }`}
                  >
                    {terminatedCustomerRentals.length}
                  </span>
                </button>
              </div>
            </div>

            {deviceTab === 'active' ? (
              <span className="text-xs text-ink-secondary shrink-0">
                Měsíčně celkem: <strong className="tabular-nums text-ink">{formatCurrency(totalMonthlyRent)}</strong>
              </span>
            ) : (
              <span className="text-xs text-muted shrink-0">
                Ukončeno: <strong className="tabular-nums text-ink">{terminatedCustomerRentals.length} ks</strong>
              </span>
            )}
          </div>

          {/* Active Devices Table */}
          {deviceTab === 'active' && (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-xs border-collapse">
                <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                  <tr>
                    <th className="py-2 px-3">Zařízení</th>
                    <th className="py-2 px-3">Typ</th>
                    <th className="py-2 px-3">VS</th>
                    <th className="py-2 px-3 text-right">Měsíční nájem</th>
                    <th className="py-2 px-3">Stav</th>
                    <th className="py-2 px-3">Platba za {formatPeriod(selectedPeriod)}</th>
                    <th className="py-2 px-3 text-center w-36">Akce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink">
                  {activeCustomerDevices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-muted">
                        <HardDrive className="w-6 h-6 text-ink-secondary mx-auto mb-1.5" />
                        Tento zákazník nemá aktuálně přiřazené žádné aktivní zařízení.
                        <div className="mt-2">
                          <button
                            onClick={() => setIsAssignModalOpen(true)}
                            className="px-2.5 py-1 bg-primary hover:bg-primary-hover text-on-solid rounded-sm font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" /> Přiřadit zařízení ze skladu
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    activeCustomerDevices.map((d) => {
                      const currentSched = schedules.find((s) => s.deviceId === d.id && s.period === selectedPeriod);
                      return (
                        <tr
                          key={d.id}
                          onClick={() => navigateToDevice(d.id)}
                          className="hover:bg-surface-subtle cursor-pointer transition-colors group"
                        >
                          <td className="py-1.5 px-3 font-semibold text-ink group-hover:text-primary-ink">
                            <button type="button" onClick={event => { event.stopPropagation(); navigateToDevice(d.id); }} className="text-left focus:underline">{d.name}</button>
                          </td>
                          <td className="py-1.5 px-3 text-ink-secondary">{d.type}</td>
                          <td className="py-1.5 px-3 tabular-nums font-bold text-primary-ink">{d.vs || '—'}</td>
                          <td className="py-1.5 px-3 text-right tabular-nums font-bold text-ink">
                            {formatCurrency(d.monthlyRent)}
                          </td>
                          <td className="py-1.5 px-3">
                            <StatusBadge type="device" status={d.status} />
                          </td>
                          <td className="py-1.5 px-3">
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
                          <td className="py-1.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setTerminatingDevice(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-warning-soft hover:bg-warning-soft border border-warning-border text-warning rounded-sm text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                              title="Ukončit pronájem a vrátit zařízení na sklad"
                            >
                              <Archive className="w-3 h-3 text-warning" />
                              <span>Ukončit pronájem</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Terminated Devices Table */}
          {deviceTab === 'terminated' && (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-xs border-collapse">
                <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                  <tr>
                    <th className="py-2 px-3">Ukončené zařízení</th>
                    <th className="py-2 px-3">Typ</th>
                    <th className="py-2 px-3">Doba pronájmu</th>
                    <th className="py-2 px-3 text-right">Dřívější nájem</th>
                    <th className="py-2 px-3">Stav vrácení / Důvod</th>
                    <th className="py-2 px-3">Předávací protokol</th>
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
                    terminatedCustomerRentals.map(({ rental, device: d }) => {
                      const vsDisplay = rental.variableSymbol || d?.vs || selectedCustomer.variableSymbol || '—';
                      const rentDisplay = rental.monthlyPrice ?? d?.monthlyRent;
                      const endDate = rental.returnedAt || rental.endDate;
                      const dateDisplay = rental.startDate && endDate
                        ? `${formatDate(rental.startDate)} — ${formatDate(endDate)}`
                        : '—';
                      const isBuyout = d?.status === 'sold' && d.soldToCustomerId === selectedCustomer.id;

                      return (
                        <tr
                          key={rental.id}
                          onClick={() => { if (d) navigateToDevice(d.id); }}
                          className="hover:bg-surface-subtle cursor-pointer transition-colors group bg-surface-subtle/30"
                        >
                          <td className="py-1.5 px-3 font-semibold text-ink group-hover:text-primary-ink">
                            {d?.name || rental.equipmentName || 'Neznámé zařízení'}
                            <div className="text-xs text-ink-secondary tabular-nums font-normal">
                              VS: {vsDisplay}
                            </div>
                          </td>
                          <td className="py-1.5 px-3 text-ink-secondary">
                            {d?.type || rental.equipmentType || '—'}
                          </td>
                          <td className="py-1.5 px-3 tabular-nums text-ink-secondary">
                            <div className="font-semibold text-xs">{dateDisplay}</div>
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums text-ink-secondary">
                            {formatCurrency(rentDisplay)}
                          </td>
                          <td className="py-1.5 px-3">
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold px-1.5 py-0.5 rounded-sm border ${isBuyout ? 'bg-contrast text-on-solid border-muted' : 'bg-surface-raised text-ink-secondary border-rule-strong'}`}>
                              {isBuyout ? 'Odkoupeno' : 'Vráceno na sklad'}
                            </span>
                            {(rental.installationAddress || d?.location) && (
                              <div className="text-xs text-muted truncate max-w-xs">
                                {rental.installationAddress || d?.location}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-3">
                            {d?.handoverProtocol ? (
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-primary-soft border border-primary rounded-sm text-xs text-primary-ink font-medium">
                                <FileText className="w-3 h-3 text-primary-ink shrink-0" />
                                <span className="tabular-nums font-bold">{d.handoverProtocol.docNumber}</span>
                              </div>
                            ) : (
                              <span className="text-ink-secondary text-xs">Bez předpisu</span>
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
        </div>

        {!selectedCustomer.isArchived && Number(selectedCustomer.creditBalance)>0 && customerSchedules.some(schedule=>schedule.status!=='cancelled'&&schedule.remainingAmount>0) && <button type="button" disabled={isApplyingCredit} className="px-3 py-2 rounded border border-success-border bg-success-soft text-success text-xs font-semibold" onClick={async()=>{
          const debts=customerSchedules.filter(schedule=>schedule.status!=='cancelled'&&schedule.remainingAmount>0);
          const amount=Math.min(Number(selectedCustomer.creditBalance),debts.reduce((sum,schedule)=>sum+schedule.remainingAmount,0));
          if(!await confirm({title:'Použít kredit na dluh?',message:`Z kreditu bude použito až ${formatCurrency(amount)} na nejstarší neuhrazené předpisy podle splatnosti. Nevznikne nová platba.`,confirmLabel:'Použít kredit'}))return;
          setIsApplyingCredit(true);try{await batchMarkSchedulesPaid(debts.map(schedule=>schedule.id),'Zápočet kreditu na nejstarší dluh',true);setDetailAttempt(value=>value+1);}catch{/* Error is shown by the finance action. */}finally{setIsApplyingCredit(false);}
        }}>{isApplyingCredit?'Započítávám…':'Použít kredit na nejstarší dluh'}</button>}
        <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-rule pb-2" role="tablist" aria-label="Finance zákazníka">
          {([
            ['schedules', 'Předpisy a odkup', customerSchedules.length],
            ['payments', 'Platby a pokladna', customerAllocations.length],
            ['credit', 'Kreditní kniha', null],
          ] as const).map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={financeTab === id} onClick={() => setFinanceTab(id)} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === id ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
              {label} {count !== null && <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === id ? 'bg-surface/15' : 'bg-surface-raised'}`}>{count}</span>}
            </button>
          ))}
        </div>

        {/* Section: Historie platebních předpisů */}
        {financeTab === 'schedules' && (
        <div className="panel overflow-hidden">
          <div className="section-heading p-4 border-b border-rule bg-surface-subtle space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  <span>Historie předpisů a odkupu</span>
                </h3>
              </div>

              {/* Status Filter Buttons */}
              <div className="flex items-center p-0.5 bg-surface-raised border border-rule rounded-md text-xs font-semibold self-start sm:self-auto">
                <button
                  onClick={() => setHistoryStatusFilter('all')}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    historyStatusFilter === 'all'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  Vše ({eligibleCustomerSchedules.length})
                </button>
                <button
                  onClick={() => setHistoryStatusFilter('unpaid')}
                  className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1 ${
                    historyStatusFilter === 'unpaid'
                      ? 'bg-surface text-warning shadow-2xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span>Neuhrazené ({unpaidCount})</span>
                </button>
                <button
                  onClick={() => setHistoryStatusFilter('paid')}
                  className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1 cursor-pointer ${
                    historyStatusFilter === 'paid'
                      ? 'bg-surface text-success shadow-2xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span>Zaplacené ({paidCount})</span>
                </button>
              </div>
            </div>

            {/* Filter Bar: Period / Year Dropdown & Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-rule text-xs">
              <div className="flex items-center gap-2">
                <label className="text-ink-secondary font-semibold flex items-center gap-1 text-xs">
                  <Filter className="w-3 h-3 text-ink-secondary" /> Období:
                </label>
                <select
                  value={historyPeriodFilter}
                  onChange={(e) => setHistoryPeriodFilter(e.target.value)}
                  className="px-2 py-0.5 bg-surface border border-rule-strong rounded-sm font-semibold text-ink text-xs focus:border-primary focus:outline-hidden"
                >
                  <option value="all">Všechna období ({customerSchedules.length} předpisů)</option>
                  <optgroup label="Celé roky">
                    {historyYears.map((yr) => (
                      <option key={yr} value={yr}>
                        Rok {yr}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Konkrétní měsíce">
                    {historyPeriods.map((p) => (
                      <option key={p} value={p}>
                        {formatPeriod(p)}
                      </option>
                    ))}
                  </optgroup>
                </select>

                {(historyStatusFilter !== 'all' || historyPeriodFilter !== 'all' || historyDeviceFilter !== 'all' || historyMethodFilter !== 'all') && (
                  <button
                    onClick={() => {
                      setHistoryStatusFilter('all');
                      setHistoryPeriodFilter('all');
                      setHistoryDeviceFilter('all');
                      setHistoryMethodFilter('all');
                    }}
                    className="text-xs text-primary-ink hover:text-primary-ink font-semibold flex items-center gap-1 ml-1"
                  >
                    <RotateCcw className="w-2.5 h-2.5" /> Zrušit filtry
                  </button>
                )}

                {futureCustomerUnpaidCount > 0 && historyPeriodFilter === 'all' && (
                  <button
                    type="button"
                    onClick={() => setShowFutureCustomerSchedules((prev) => !prev)}
                    className="text-xs text-primary-ink hover:text-primary-ink font-medium hover:underline ml-2 cursor-pointer"
                  >
                    {showFutureCustomerSchedules
                      ? 'Skrýt budoucí období'
                      : `Zobrazit i budoucí období (${futureCustomerUnpaidCount})`}
                  </button>
                )}
              </div>

              <div className="text-muted tabular-nums text-xs">
                Zobrazeno: <strong className="text-ink">{filteredCustomerSchedules.length}</strong> odpovídajících filtru
              </div>
            </div>
            <div className="pt-2 border-t border-rule">{historyQuickFilters}</div>
          </div>

          <div className="overflow-x-auto">
            <table className="data-table w-full text-left text-xs border-collapse">
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                <tr>
                  <SortableHeader label="Období" active={scheduleSort.key === 'date'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('date')} className="align-middle" />
                  <SortableHeader label="Zařízení" active={scheduleSort.key === 'device'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('device')} className="align-middle" />
                  <th className="py-2 px-3 align-middle">Faktura / VS</th>
                  <SortableHeader label="Předepsáno" active={scheduleSort.key === 'amount'} direction={scheduleSort.direction} onClick={() => toggleScheduleSort('amount')} align="right" className="align-middle" />
                  <th className="py-2 px-3 text-right align-middle">Zaplaceno</th>
                  <th className="py-2 px-3 text-right align-middle">Zbývá doplatit</th>
                  <th className="py-2 px-3 align-middle">Splatnost</th>
                  <th className="py-2 px-3 align-middle">Stav</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {filteredCustomerSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-muted font-sans align-middle">
                      Zadanému filtru nevyhovují žádné platební předpisy.
                    </td>
                  </tr>
                ) : (
                  paginatedCustomerSchedules.map((sch) => {
                    const dev = devices.find((d) => d.id === sch.deviceId);
                    const isFuture = sch.period !== 'ODKUP' && sch.period > currentMonthStr;
                    const isOverdue = sch.dueDate < today && isPayableSchedule(sch);
                    const isUnpaid = isPayableSchedule(sch);
                    const scheduleAllocations = customerAllocations.filter((allocation) => allocation.paymentScheduleId === sch.id && transactions.find(tx => tx.id === allocation.bankTransactionId)?.status !== 'cancelled');
                    const isPaid = isActuallyPaidSchedule(sch);
                    return (
                      <React.Fragment key={sch.id}>
                      <tr
                        onClick={() => isPaid ? setExpandedScheduleIds(prev => { const next = new Set(prev); if (next.has(sch.id)) next.delete(sch.id); else next.add(sch.id); return next; }) : setSelectedScheduleId(sch.id)}
                        className={`hover:bg-surface-subtle cursor-pointer transition-colors ${
                          isFuture ? 'bg-surface-subtle/40' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-sans font-semibold text-ink align-middle">
                          <div className="flex items-center gap-1.5">
                            {isPaid && (expandedScheduleIds.has(sch.id) ? <ChevronDown className="w-3 h-3 text-muted" /> : <ChevronRight className="w-3 h-3 text-muted" />)}
                            <span>{formatScheduleLabel(sch, formatPeriod)}</span>
                            {isFuture && (
                              <span className="text-xs bg-surface-hover/80 text-ink-secondary px-1.5 py-0.2 rounded-sm font-sans font-normal">
                                Budoucí období
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-3 font-sans font-medium text-ink align-middle">
                          {dev?.name}
                        </td>
                        <td className="py-1.5 px-3 align-middle">
                          <div className="text-primary-ink font-bold">{sch.vs}</div>
                          {sch.invoiceNumber && (
                            <div className="text-xs text-ink-secondary font-normal">{sch.invoiceNumber}</div>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums font-bold text-ink align-middle">
                          {formatCurrency(sch.scheduledAmount)}
                        </td>
                        <td className="py-1.5 px-3 text-right align-middle">
                          {sch.paidAmount > 0 ? (
                            <span className="tabular-nums font-bold text-success">{formatCurrency(sch.paidAmount)}</span>
                          ) : (
                            <span className="text-ink-secondary font-normal font-sans">Neuvedeno</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-right align-middle">
                          {sch.remainingAmount > 0 ? (
                            <span className={`tabular-nums font-bold ${isOverdue ? 'text-danger' : isFuture ? 'text-muted' : isUnpaid ? 'text-ink' : 'text-ink-secondary'}`}>
                              {formatCurrency(sch.remainingAmount)}
                            </span>
                          ) : (
                            <span className="tabular-nums font-bold text-muted">0 Kč</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-ink-secondary align-middle">{formatDate(sch.dueDate)}</td>
                        <td className="py-1.5 px-3 font-sans align-middle">
                          <StatusBadge
                            type="schedule"
                            status={getScheduleEffectiveStatus(sch)}
                            dueDate={sch.dueDate}
                            period={sch.period}
                            isPrepaid={sch.isPrepaid}
                            scheduledAmount={sch.scheduledAmount}
                          />
                        </td>
                      </tr>
                      {isPaid && expandedScheduleIds.has(sch.id) && (
                        <tr className="bg-surface-subtle/80">
                          <td colSpan={8} className="px-8 py-3 font-sans">
                            {sch.status === 'cancelled' ? (
                              <div className="w-full bg-surface border border-danger-border rounded text-xs overflow-hidden">
                                <div className="px-3 py-2 bg-danger-soft border-b border-danger-border flex items-center gap-2">
                                  <AlertTriangle className="w-4 h-4 text-danger" />
                                  <strong className="text-danger text-xs">Odpis / Storno pohledávky</strong>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-3">
                                  <div className="sm:col-span-1">
                                    <span className="block text-xs text-muted">Důvod odpisu</span>
                                    <strong className="text-ink italic">{sch.note || 'Nespecifikováno'}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-xs text-muted">Odepsal / Schválil</span>
                                    <strong className="tabular-nums text-ink-secondary">{sch.cancelledBy || 'Neznámý uživatel'}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-xs text-muted">Datum a čas odpisu</span>
                                    <strong className="tabular-nums text-ink-secondary">{sch.cancelledAt ? new Date(sch.cancelledAt).toLocaleString('cs-CZ') : '—'}</strong>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="text-xs font-bold text-muted mb-2">Vazba na bankovní transakci / doklad</div>
                                {scheduleAllocations.length === 0 ? (
                                  <div className="text-xs text-muted">Detail transakce není k historickému předpisu dostupný.</div>
                                ) : scheduleAllocations.map((allocation) => {
                                  const transaction = transactions.find((item) => item.id === allocation.bankTransactionId);
                                  const isCash = transaction?.paymentType === 'cash' || allocation.paymentType === 'cash';
                                  return <div key={allocation.id} className="grid grid-cols-1 sm:grid-cols-4 gap-4 w-full p-3 bg-surface border border-rule rounded text-xs items-center justify-between">
                                    <div><span className="block text-xs text-muted">Datum</span><strong className="tabular-nums text-ink">{formatDate(transaction?.date || allocation.allocatedAt)}</strong></div>
                                    <div><span className="block text-xs text-muted">Částka</span><strong className="tabular-nums text-success">{formatCurrency(allocation.amount)}</strong></div>
                                    <div><span className="block text-xs text-muted">ID dokladu</span><strong className="tabular-nums text-ink" title={allocation.bankTransactionId}>{allocation.receiptNumber || (allocation.bankTransactionId.length > 20 ? allocation.bankTransactionId.slice(0, 15) + '...' : allocation.bankTransactionId)}</strong></div>
                                    <div><span className="block text-xs text-muted">Způsob / Účet</span><strong className="text-ink">{isCash ? 'PPD (Hotovost)' : (transaction?.counterAccount || 'Bankovní převod')}</strong></div>
                                  </div>;
                                })}
                              </>
                            )}
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <TablePagination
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
        <div className="panel overflow-hidden">
          <div className="section-heading p-4 border-b border-rule flex items-center justify-between bg-surface-subtle">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Historie plateb a úhrad
              </h3>
            </div>
            <span className="text-xs tabular-nums text-muted">
              Celkem zaúčtováno:{' '}
              <strong className="text-ink">
                {formatCurrency(filteredCustomerAllocations.filter(a => transactions.find(t => t.id === a.bankTransactionId)?.status !== 'cancelled').reduce((sum, a) => sum + a.amount, 0))}
              </strong>
            </span>
          </div>
          <div className="px-3 py-2 border-b border-rule bg-surface-subtle">{historyQuickFilters}</div>

          <div className="overflow-x-auto">
            <table className="data-table w-full text-left text-xs border-collapse">
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                <tr>
                  <SortableHeader label="Datum úhrady" active={paymentSort.key === 'date'} direction={paymentSort.direction} onClick={() => togglePaymentSort('date')} />
                  <th className="py-2 px-3">Způsob úhrady</th>
                  <th className="py-2 px-3">Číslo dokladu / ID</th>
                  <SortableHeader label="Zařízení" active={paymentSort.key === 'device'} direction={paymentSort.direction} onClick={() => togglePaymentSort('device')} />
                  <th className="py-2 px-3">Období</th>
                  <SortableHeader label="Částka" active={paymentSort.key === 'amount'} direction={paymentSort.direction} onClick={() => togglePaymentSort('amount')} align="right" />
                  <th className="py-2 px-3">Poznámka / Zpráva</th>
                  <th className="py-2 px-3 text-center w-24">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {filteredCustomerAllocations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-muted font-sans">
                      Zatím nebyly zaevidovány žádné platby pro tohoto zákazníka.
                    </td>
                  </tr>
                ) : (
                  filteredCustomerAllocations.map((alloc) => {
                    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                    const dev = devices.find((d) => d.id === alloc.deviceId || d.id === sch?.deviceId);
                    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                    const docNumber = alloc.receiptNumber || alloc.bankTransactionId || '—';

                    return (
                      <tr key={alloc.id} className="hover:bg-surface-subtle transition-colors">
                        <td className="py-2 px-3">{formatDate(alloc.allocatedAt)}</td>
                        <td className="py-2 px-3 font-sans">
                          {isCash ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-success bg-success-soft border border-success-border px-1.5 py-0.5 rounded-sm">
                              <Banknote className="w-3 h-3 text-success" />
                              <span>PPD (Hotovost)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-ink bg-primary-soft border border-primary px-1.5 py-0.5 rounded-sm">
                              <span>Bankovní převod</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-semibold text-ink">
                          <button
                            type="button"
                            onClick={() => {
                              const data = generateReceiptData(alloc);
                              if (data) setGlobalReceiptData(data);
                            }}
                            className={`inline-flex items-center gap-1.5 tabular-nums font-bold hover:underline cursor-pointer group ${
                              isCash ? 'text-success hover:text-success' : 'text-primary-ink hover:text-primary-ink'
                            }`}
                            title={isCash ? 'Zobrazit Příjmový pokladní doklad (PPD)' : 'Zobrazit Potvrzení o bezhotovostní úhradě'}
                          >
                            <span>{docNumber}</span>
                            <Printer className={`w-3 h-3 opacity-70 group-hover:opacity-100 transition-opacity ${
                              isCash ? 'text-success group-hover:text-success' : 'text-primary-ink group-hover:text-primary-ink'
                            }`} />
                          </button>
                        </td>
                        <td className="py-2 px-3 font-sans text-ink-secondary">
                          {dev?.name || '—'}
                        </td>
                        <td className="py-2 px-3 font-sans text-ink-secondary">
                          {sch ? formatScheduleLabel(sch, formatPeriod) : '—'}
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${tx?.status === 'cancelled' ? 'text-danger' : 'text-success'}`}>
                          {formatCurrency(alloc.amount)}
                        </td>
                        <td className="py-2 px-3 font-sans text-ink-secondary text-xs">
                          {getPaymentDisplayNote(tx, alloc.note)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {tx?.status === 'cancelled' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-danger-soft text-danger text-xs font-bold ">
                                Stornováno
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const data = generateReceiptData(alloc);
                                    if (data) setGlobalReceiptData(data);
                                  }}
                                  className="p-1 text-muted hover:text-success hover:bg-success-soft rounded-sm transition-colors cursor-pointer"
                                  title="Náhled dokladu / Tisk a stažení PDF"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStornoAlloc(alloc)}
                                  className={`inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-bold transition-colors ${
                                    isCash
                                      ? 'bg-danger-soft text-danger hover:bg-danger-soft'
                                      : 'bg-warning-soft text-warning hover:bg-warning-soft'
                                  }`}
                              title={isCash ? 'Účetně stornovat PPD' : 'Odpárovat bankovní transakci'}
                            >
                              {isCash ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                              <span>{isCash ? 'Stornovat' : 'Odpárovat'}</span>
                            </button>
                          </>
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
        </div>
        )}

        {financeTab === 'credit' && (
          <div className="panel overflow-hidden">
            <div className="section-heading p-4 border-b border-rule bg-surface-subtle flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-ink">Kreditní kniha</h3>
                <p className="text-xs text-muted mt-0.5">Neměnná auditní stopa vzniku, čerpání a vracení přeplatků.</p>
              </div>
              <div className="tabular-nums text-sm font-bold text-success">{formatCurrency(Number(selectedCustomer.creditBalance || 0))}</div>
            </div>
            {resourceStates.credit === 'loading' ? <LoadingState /> : resourceStates.credit === 'error' ? <ErrorState message="Kreditní knihu se nepodařilo načíst." onRetry={() => setDetailAttempt(value => value + 1)} /> : <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-xs">
                <thead className="bg-surface-raised border-b border-rule text-ink-secondary"><tr><th className="py-2 px-3">Datum</th><th className="py-2 px-3">Typ</th><th className="py-2 px-3">Reference / poznámka</th><th className="py-2 px-3 text-right">Částka</th></tr></thead>
                <tbody className="divide-y divide-rule">
                  {creditLedger.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted">Kreditní kniha zatím neobsahuje žádné pohyby.</td></tr> : creditLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-surface-subtle">
                      <td className="py-2 px-3 tabular-nums">{formatDate(entry.createdAt)}</td>
                      <td className="py-2 px-3 font-semibold">{{ overpayment: 'Vznik přeplatku', bank_payment: 'Příchozí platba', applied: 'Započteno na předpis', credit_applied: 'Automaticky započteno na předpis', credit_released: 'Vrácení zápočtu do kreditu', refund: 'Vrácení přeplatku' }[entry.entryType]}</td>
                      <td className="py-2 px-3 text-ink-secondary">{entry.note || entry.paymentId || entry.scheduleId || '—'}{entry.receiptNumber && <button type="button" className="block text-primary-ink underline mt-1" onClick={() => setGlobalReceiptData({ receiptKind: 'expense', paymentType: 'cash', receiptNumber: entry.receiptNumber!, date: entry.createdAt.slice(0,10), totalAmount: Math.abs(entry.amount), payerName: customers.find(customer => customer.id === entry.customerId)?.name || 'Zákazník', ...entry.receiptSnapshot, purpose: entry.note || 'Vratka přeplatku', items: [] })}>Doklad {entry.receiptNumber}</button>}</td>
                      <td className={`py-2 px-3 text-right tabular-nums font-bold ${entry.amount > 0 ? 'text-success' : 'text-ink'}`}>{entry.amount > 0 ? '+' : ''}{formatCurrency(entry.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>}
          </div>
        )}



        {/* Edit Customer Modal */}
        {isEditModalOpen && (
          <EditCustomerModal
            customer={customerToEdit}
            isOpen={isEditModalOpen}
            onClose={() => {
              setIsEditModalOpen(false);
              setCustomerToEdit(null);
            }}
            onSuccess={(savedCustomer) => {
              setSuccessFeedback(`Údaje zákazníka "${savedCustomer.name}" byly úspěšně upraveny.`);
              setTimeout(() => setSuccessFeedback(null), 5000);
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
        {stornoAlloc && (
          <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div ref={stornoDialogRef} role="dialog" aria-label="Potvrzení zrušení úhrady" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule max-w-md w-full p-4 space-y-3 duration-150">
              <div className="flex items-start gap-2">
                <div className="p-2.5 rounded-full bg-danger-soft text-danger shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {isCashStorno ? 'Stornovat PPD (Hotovost)?' : 'Odpárovat bankovní platbu?'}
                  </h3>
                  <p className="text-xs text-muted mt-1 leading-relaxed">
                    {isCashStorno ? 'Storno reverzuje hotovostní doklad' : 'Odpárování vrátí bankovní transakci do globálního poolu'} ve výši{' '}
                    <strong className="text-ink tabular-nums">{formatCurrency(stornoTransaction?.amount ?? stornoAlloc.originalAmount ?? stornoAlloc.amount)}</strong>{' '}
                    (doklad: <span className="tabular-nums font-bold text-ink-secondary">{stornoAlloc.receiptNumber || stornoAlloc.bankTransactionId}</span>)
                    a zruší všechny jeho úhrady i související nevyužitý kredit. Změní se všechny níže uvedené položky; použitý nebo vrácený kredit může operaci zablokovat.
                  </p>
                  <ul className="mt-2 text-xs space-y-1">
                    {(stornoTransaction?.allocations ?? [stornoAlloc]).map(item => <li key={item.id}>
                      {devices.find(device => device.id === item.deviceId)?.name || 'Předpis'}; {schedules.find(schedule => schedule.id === item.paymentScheduleId)?.period || '—'}: {formatCurrency(item.originalAmount ?? item.amount)}
                    </li>)}
                  </ul>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-rule">
                <button
                  type="button"
                  onClick={() => setStornoAlloc(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors shadow-2xs cursor-pointer"
                >
                  Zrušit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const transactionId = stornoAlloc.bankTransactionId;
                    setStornoAlloc(null);
                    if (isCashStorno) await cancelCashPayment(transactionId);
                    else await unpairBankPayment(transactionId);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive hover:bg-destructive-hover rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isCashStorno ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                  <span>{isCashStorno ? 'Stornovat' : 'Odpárovat'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Credit Refund Modal */}
      {selectedCustomer && isRefundModalOpen && (
        <CreditRefundModal
          isOpen={isRefundModalOpen}
          onClose={() => {
            setIsRefundModalOpen(false);
            setFinanceTab('credit');
            setDetailAttempt(value => value + 1);
          }}
          customer={selectedCustomer}
        />
      )}
        {/* Customer Documents Modal */}
        <CustomerDocumentsModal
          isOpen={isDocumentsModalOpen}
          onClose={() => setIsDocumentsModalOpen(false)}
          customerId={selectedCustomer.id}
          customerName={selectedCustomer.name}
          rentals={customerRentals}
          onChanged={() => setDocsRefresh((n) => n + 1)}
        />
      </div>
    );
  }

  // Customers Table View (List of all clients)
  return (
    <div className="workspace-page">
      {/* Title Bar */}
      <div className="page-heading">
        <div>
          <h2 className="page-title">
            <span>Přehled zákazníků a nájemců</span>
          </h2>
          <p className="page-description">
            Kontakty, pronájmy a úhrady každého zákazníka přehledně pohromadě.
          </p>
        </div>

        <button
          id="btn-add-customer"
          onClick={() => {
            setCustomerToEdit(null);
            setIsEditModalOpen(true);
          }}
          className="bg-primary hover:bg-primary-hover text-on-solid font-medium px-3.5 py-2 rounded-control text-xs sm:text-sm transition-colors inline-flex items-center justify-center gap-1.5 shrink-0 shadow-2xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Přidat zákazníka</span>
        </button>
      </div>

      {/* Compact KPI Summary Strip */}
      <dl className="panel grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 sm:divide-x divide-rule overflow-hidden">
        <div className="px-4 py-3 space-y-0.5 min-w-0">
          <dt className="text-xs font-medium text-muted truncate">Zákazníků celkem</dt>
          <dd className="text-xl font-semibold tabular-nums text-ink">{customers.length}</dd>
          <span className="block text-xs text-ink-secondary truncate">aktivní evidence v CRM</span>
        </div>

        <div className="px-4 py-3 space-y-0.5 min-w-0">
          <dt className="text-xs font-medium text-muted truncate">Po splatnosti</dt>
          <dd className="text-xl font-semibold tabular-nums text-danger">{overdueCount}</dd>
          <span className="block text-xs text-ink-secondary tabular-nums truncate">
            {overdueCount > 0 ? `dluh ${formatCurrency(overdueReceivablesAmount)}` : 'žádné po splatnosti'}
          </span>
        </div>

        <div className="px-4 py-3 space-y-0.5 min-w-0">
          <dt className="text-xs font-medium text-muted truncate">V termínu</dt>
          <dd className="text-xl font-semibold tabular-nums text-ink">{inTermCount}</dd>
          <span className="block text-xs text-ink-secondary tabular-nums truncate">
            {inTermCount > 0 ? `předpisy ${formatCurrency(inTermReceivablesAmount)}` : 'otevřený běžný předpis'}
          </span>
        </div>

        <div className="px-4 py-3 space-y-0.5 min-w-0">
          <dt className="text-xs font-medium text-muted truncate">Uhrazeno</dt>
          <dd className="text-xl font-semibold tabular-nums text-success">{paidCount}</dd>
          <span className="block text-xs text-ink-secondary truncate">vyrovnané splatné závazky</span>
        </div>

        <div className="px-4 py-3 space-y-0.5 min-w-0 col-span-2 lg:col-span-1 bg-surface-subtle/40">
          <dt className="text-xs font-medium text-muted truncate">Pohledávky celkem</dt>
          <dd className={`text-xl font-semibold tabular-nums ${overdueReceivablesAmount > 0 ? 'text-danger' : totalReceivablesAmount > 0 ? 'text-ink' : 'text-success'}`}>
            {formatCurrency(totalReceivablesAmount)}
          </dd>
          <span className="block text-xs text-ink-secondary tabular-nums truncate" title="Součet zákazníků po splatnosti a zákazníků s otevřeným předpisem v termínu">
            dlužníci celkem: {debtCount} ({overdueCount} po spl. + {inTermCount} v termínu)
          </span>
        </div>
      </dl>

      {/* Main Customers Panel: Unified Filter Toolbar + Table + Pagination */}
      <div className="panel overflow-hidden">
        {/* Compact Unified Filter Toolbar */}
        <div className="p-3 border-b border-rule bg-surface-subtle/40 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Quick Tabs */}
            <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap p-0.5 bg-surface-subtle border border-rule rounded-control">
              <button
                onClick={() => setCustomerTab('all')}
                aria-pressed={customerTab === 'all'}
                className={`flex items-center gap-1.5 cursor-pointer px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                  customerTab === 'all'
                    ? 'bg-surface text-ink font-semibold shadow-2xs'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface/60'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-primary-ink" />
                <span>Všichni ({customers.length})</span>
              </button>

              <button
                onClick={() => setCustomerTab('debt')}
                aria-pressed={customerTab === 'debt'}
                title="Zahrnuje zákazníky po splatnosti i s otevřeným předpisem v řádném termínu splatnosti"
                className={`flex items-center gap-1.5 cursor-pointer px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                  customerTab === 'debt'
                    ? 'bg-surface text-ink font-semibold shadow-2xs'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface/60'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 text-danger" />
                <span>Pouze dlužníci ({debtCount})</span>
              </button>

              <button
                onClick={() => setCustomerTab('active')}
                aria-pressed={customerTab === 'active'}
                className={`flex items-center gap-1.5 cursor-pointer px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                  customerTab === 'active'
                    ? 'bg-surface text-ink font-semibold shadow-2xs'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface/60'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                <span>Aktivní</span>
              </button>

              <button
                onClick={() => setCustomerTab('archived')}
                aria-pressed={customerTab === 'archived'}
                className={`flex items-center gap-1.5 cursor-pointer px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                  customerTab === 'archived'
                    ? 'bg-surface text-ink font-semibold shadow-2xs'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface/60'
                }`}
              >
                <Archive className="w-3.5 h-3.5 text-muted" />
                <span>Archiv</span>
              </button>
            </div>

            {/* Search Input & Status Filter Dropdown */}
            <div className="grid w-full lg:w-auto lg:min-w-[440px] xl:min-w-[520px] grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
              {/* 1. Search Input */}
              <div className="relative sm:col-span-3">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5 pointer-events-none" />
                <input
                  id="filter-customer-search"
                  aria-label="Hledat zákazníka, telefon nebo variabilní symbol"
                  type="text"
                  placeholder="Hledat zákazníka, telefon, VS..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={`w-full h-8.5 pl-8.5 pr-8 bg-surface border rounded-control focus:bg-surface focus:outline-hidden text-xs transition-colors ${
                    searchTerm
                      ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                      : 'border-rule-strong text-ink focus:border-primary'
                  }`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1.5 p-1 text-ink-secondary hover:text-ink hover:bg-surface-hover/60 rounded-full transition-colors cursor-pointer"
                    title="Zrušit vyhledávání" aria-label="Zrušit vyhledávání"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 2. Status Filter Dropdown */}
              <div className="relative sm:col-span-2">
                <Filter className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5 pointer-events-none" />
                <select
                  id="filter-customer-status"
                  aria-label="Filtrovat podle stavu zákazníka"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className={`w-full h-8.5 pl-8 pr-7 bg-surface border rounded-control focus:bg-surface focus:outline-hidden text-xs transition-colors cursor-pointer appearance-none ${
                    filterStatus
                      ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                      : 'border-rule-strong text-ink focus:border-primary'
                  }`}
                >
                  <option value="">Všechny stavy (Aktivní i Neaktivní)</option>
                  <option value="active">Pouze Aktivní</option>
                  <option value="inactive">Pouze Neaktivní</option>
                  <option value="paused">Pouze Pozastaveno</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-muted absolute right-2.5 top-2.5 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Reset filters bar if active */}
          {(searchTerm || filterStatus || customerTab !== 'all') && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-rule text-xs">
              <div className="text-muted">
                Aktivní filtry: {searchTerm && <span className="font-medium text-ink-secondary">„{searchTerm}“ </span>}
                {filterStatus && <span className="font-medium text-ink-secondary">Stav: {filterStatus === 'active' ? 'Aktivní' : filterStatus === 'inactive' ? 'Neaktivní' : 'Pozastaveno'} </span>}
                {customerTab !== 'all' && (
                  <span className="font-medium text-ink-secondary">
                    Záložka: {customerTab === 'debt' ? `Pouze dlužníci (${overdueCount} po splatnosti + ${inTermCount} v termínu)` : customerTab === 'archived' ? 'Archiv' : 'Aktivní'}
                  </span>
                )}
              </div>
              <button
                onClick={() => {
                  setSearchTerm('');
                  setFilterStatus('');
                  setCustomerTab('all');
                }}
                className="flex items-center gap-1 text-ink-secondary hover:text-primary-ink font-semibold text-xs cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Resetovat filtry</span>
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-xs border-collapse">
            <thead className="bg-surface-subtle/60 border-b border-rule">
              <tr>
                <SortableHeader label="Zákazník" active={customerSort?.key === 'name'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('name')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary align-middle" />
                <th className="px-4 py-2.5 text-xs font-semibold text-ink-secondary align-middle">Kontakt</th>
                <SortableHeader label="Počet zařízení" active={customerSort?.key === 'devices'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('devices')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary text-center align-middle" />
                <th className="px-4 py-2.5 text-xs font-semibold text-ink-secondary align-middle">Stav</th>
                <SortableHeader label="Finanční status" active={customerSort?.key === 'debt'} direction={customerSort?.direction ?? 'asc'} onClick={() => toggleCustomerSort('debt')} align="right" paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary align-middle" />
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink">
              {customerTab === 'archived' && archiveError ? (
                <tr><td colSpan={5}><ErrorState message="Archivované zákazníky se nepodařilo načíst." onRetry={() => setArchiveVersion((value) => value + 1)} /></td></tr>
              ) : isLoading || (customerTab === 'archived' && archiveLoading) ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-surface-subtle transition-colors">
                    <td className="py-2.5 px-4 align-middle">
                      <div className="flex items-center gap-3">
                        <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                        <div className="space-y-1.5">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-3 w-24" />
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 align-middle">
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-28" />
                        <Skeleton className="h-3 w-36" />
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-center align-middle">
                      <Skeleton className="h-4 w-6 mx-auto" />
                    </td>
                    <td className="py-2.5 px-4 align-middle">
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </td>
                    <td className="py-2.5 px-4 text-right align-middle">
                      <Skeleton className="h-6 w-24 ml-auto rounded-md" />
                    </td>
                  </tr>
                ))
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted font-sans align-middle">
                    <EmptyState onCreate={() => { setCustomerToEdit(null); setIsEditModalOpen(true); }}>Nenalezeni žádní zákazníci vyhovující zadaným filtrům.</EmptyState>
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((c) => {
                  const activeDevCount = c.activeDevicesCount ?? c.devices?.length ?? 0;

                  const debtInfo = calculateCustomerDebt(c.id, schedules, selectedPeriod);

                  const custSchedules = schedules.filter((s) => s.customerId === c.id);
                  const customerVs = c.variableSymbol || custSchedules[0]?.vs || '';

                  return (
                    <tr
                      id={`customer-row-${c.id}`}
                      key={c.id}
                      onClick={() => navigate(`/customers/${c.id}`)}
                      className="group cursor-pointer hover:bg-surface-subtle/80 transition-colors border-b border-rule"
                      title="Kliknutím otevřete kartu klienta"
                    >
                      {/* 1. Zákazník: [Příjmení Jméno] + VS přímo pod ním */}
                      <td className="py-2.5 px-4 align-middle">
                        <div className="flex items-center gap-2">
                          <Link to={`/customers/${c.id}`} onClick={event => event.stopPropagation()} className="font-semibold text-ink group-hover:text-primary-ink transition-colors text-sm focus:underline">
                            {c.name}
                          </Link>
                          {Number(c.creditBalance) > 0 && (
                            <span className="bg-primary-soft text-primary-ink border border-primary px-1.5 py-0.5 rounded text-xs font-semibold whitespace-nowrap tabular-nums">
                              Kredit: {formatCurrency(Number(c.creditBalance))}
                            </span>
                          )}
                        </div>
                        {customerVs ? (
                          <div className="text-xs text-ink-secondary tabular-nums font-medium mt-0.5">
                            VS: <span className="text-primary-ink">{customerVs}</span>
                          </div>
                        ) : (
                          <div className="text-xs text-muted tabular-nums mt-0.5">
                            VS neuveden
                          </div>
                        )}
                      </td>

                      {/* 2. Kontakt: Telefon (primárně) + E-mail (menším písmem pod telefonem) */}
                      <td className="py-2.5 px-4 align-middle text-ink-secondary">
                        <div className="tabular-nums text-ink font-medium text-sm">{c.phone || '—'}</div>
                        {c.email && (
                          <div className="text-xs text-ink-secondary font-normal truncate mt-0.5">{c.email}</div>
                        )}
                      </td>

                      {/* 3. Počet zařízení */}
                      <td className={`py-2.5 px-4 align-middle text-center tabular-nums text-sm ${activeDevCount > 0 ? 'font-semibold text-ink' : 'text-muted'}`}>
                        {activeDevCount}
                      </td>

                      {/* 4. Stav: Aktivní / Neaktivní dle výběru ve formuláři */}
                      <td className="py-2.5 px-4 align-middle">
                        <StatusBadge type="customer" status={c.status || 'active'} />
                      </td>

                      {/* 5. Finanční status: Zelený badge / Červený badge / Neutrální badge */}
                      <td className="py-2.5 px-4 align-middle text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          {debtInfo.overallStatus === 'overdue' ? (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-danger-soft text-danger border border-danger-border text-xs font-semibold tabular-nums">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Dluh: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : debtInfo.overallStatus === 'unpaid' ? (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-subtle text-ink border border-rule-strong text-xs font-semibold tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                              <span>K úhradě: {formatCurrency(debtInfo.totalDebtAmount)} <span className="font-normal text-xs text-ink-secondary">(v termínu)</span></span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-success-soft text-success border border-success-border text-xs font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Vše uhrazeno</span>
                            </div>
                          )}
                          <ChevronRight className="w-4 h-4 text-faint group-hover:text-ink-secondary group-hover:translate-x-0.5 transition-colors" />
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
        <TablePagination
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
            setSuccessFeedback(
              customerToEdit
                ? `Údaje zákazníka "${savedCustomer.name}" byly úspěšně uloženy.`
                : `Nový zákazník "${savedCustomer.name}" byl úspěšně vytvořen.`
            );
            navigate(`/customers/${savedCustomer.id}`);
            setTimeout(() => setSuccessFeedback(null), 6000);
          }}
        />
      )}

      {/* Cash Payment Modal if opened from list */}
      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={cashModalInitialScheduleId}
          isOpen={isCashModalOpen}
          onClose={() => {
            setIsCashModalOpen(false);
            setCashModalInitialScheduleId(null);
          }}
        />
      )}

    </div>
  );
};
