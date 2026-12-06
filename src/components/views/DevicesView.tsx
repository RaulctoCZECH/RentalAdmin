import { MobileTableSort } from '../common/MobileTableSort';
import { TopProgressBar } from '../ui/TopProgressBar';
import { Spinner } from '../ui/Spinner';
import { RecordActionsMenu } from '../common/RecordActionsMenu';
import { clickableRow } from '../../utils/clickableRow';
import { useListSearchDraft } from '../../hooks/useListSearchDraft';
import { useConfirmation } from '../common/ConfirmDialog';
import { ApiError } from '../../api/client';
import type { DeviceDetailResponse } from '../../types';
import { useCan } from '../../context/AuthContext';
import { todayInPrague } from '../../../server/src/shared/dates';
import { WorkspaceTableToolbar, WorkspaceTableSearch } from '../common/WorkspaceTableToolbar';
import './overview-workspace.css';
import './device-list-workspace.css';
import { CustomerLedgerHeader } from '../common/CustomerLedgerHeader';
import { allocationPaymentDate, hasPaymentDetail, hideInternalIds, paymentDocumentLabel, schedulePaymentMethod, storedPaymentDocumentNumber, unifiedScheduleForPayment } from '../../utils/paymentPresentation';
import { matchesSearch } from '../../utils/search';
import { buildDevicesWorkbook, deviceExportScopeSlug } from '../../utils/devicesXlsx';
import { readLedgerPageSize, writeLedgerPageSize, readPageSize, writePageSize } from '../../utils/pageSize';
import { isCurrentDebtSchedule, isPayableSchedule, isActuallyPaidSchedule } from '../../utils/financeUtils';
import { EmptyState, ErrorState, LoadingState, NotFoundState } from '../ui/AsyncState';
import { FilterSelect } from '../ui/FilterSelect';
import { RecordBackLink } from '../common/RecordBackLink';
import React, { lazy, Suspense, useState, useMemo, useEffect } from 'react';
import {
  Plus,
  RotateCcw,
  ChevronRight,
  Archive,
  UserCheck,
  Edit,
  FileText,
  Banknote,
  ShoppingBag,
  Lock,
  MapPin,
  User,
  Phone,
  Mail,
  CreditCard, Ban, Unlink,
  CornerDownLeft,
  Download
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { Device, PaymentAllocation, RentalHistoryEntry } from '../../types';
import { apiClient } from '../../api/client';

import { Skeleton } from '../ui/Skeleton';
import { Badge } from '../ui/Badge';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { formatScheduleLabel, getScheduleAccountingPeriod, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { sortRows } from '../../hooks/useTableSort';
import { useListSearchParams } from '../../hooks/useListSearchParams';
import { isCashAllocation, matchesScheduleMethod, PaymentMethodFilter } from '../../utils/historyFilters';


const AddDeviceModal = lazy(() => import('../modals/AddDeviceModal').then(module => ({ default: module.AddDeviceModal })));
const TerminateLeaseModal = lazy(() => import('../modals/TerminateLeaseModal').then(module => ({ default: module.TerminateLeaseModal })));
const AssignDeviceModal = lazy(() => import('../modals/AssignDeviceModal').then(module => ({ default: module.AssignDeviceModal })));
const EditDeviceModal = lazy(() => import('../modals/EditDeviceModal').then(module => ({ default: module.EditDeviceModal })));
const ArchiveDeviceModal = lazy(() => import('../modals/ArchiveDeviceModal').then(module => ({ default: module.ArchiveDeviceModal })));
const PurchaseDeviceModal = lazy(() => import('../modals/PurchaseDeviceModal').then(module => ({ default: module.PurchaseDeviceModal })));
const CashPaymentModal = lazy(() => import('../modals/CashPaymentModal').then(module => ({ default: module.CashPaymentModal })));
const RentalDocumentsModal = lazy(() => import('../modals/RentalDocumentsModal').then(module => ({ default: module.RentalDocumentsModal })));

export const DevicesView: React.FC = () => {
  const can = useCan();
  const canReadCustomers = can('customers.read');
  const {
    isLoading,
    devices,
    deviceTypes,
    allCustomers,
    schedules,
    allocations,
    transactions,
    currentBillingPeriod,
    selectedDeviceId,
    setSelectedDeviceId,
    setSelectedScheduleId,
    setSelectedTransactionId,
    setPairingTransaction,
    navigateToCustomer,
    formatCurrency,
    formatDate,
    formatPeriod,
    restoreDevice,
    addToast,
  } = useApp();
  const canExportDevices = can('devices.read');
  const [exportingDevices, setExportingDevices] = useState(false);

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [terminatingDevice, setTerminatingDevice] = useState<Device | null>(null);
  const [assigningDevice, setAssigningDevice] = useState<Device | null>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [archivingDevice, setArchivingDevice] = useState<Device | null>(null);
  const [purchasingDevice, setPurchasingDevice] = useState<Device | null>(null);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [cashModalInitialScheduleId, setCashModalInitialScheduleId] = useState<string | null>(null);
  const [rentalHistory, setRentalHistory] = useState<RentalHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [isRentalHistoryLoading, setIsRentalHistoryLoading] = useState(false);
  const [activeRentalForDocs, setActiveRentalForDocs] = useState<{ id: string; customerId: string; customerName: string } | null>(null);
  const selectedDeviceInStore = devices.find(device => device.id.toLowerCase() === selectedDeviceId?.toLowerCase());
  const [fetchedDevice, setFetchedDevice] = useState<DeviceDetailResponse | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNotFound, setDetailNotFound] = useState(false);
  const selectedDevice = selectedDeviceInStore ?? fetchedDevice;
  const storedDeviceId = selectedDeviceInStore?.id;
  const confirm = useConfirmation();
  const [isRestoring, setIsRestoring] = useState(false);
  const restore = async (device: Device) => {
    if (isRestoring) return;
    setIsRestoring(true);
    try {
      if (!await confirm({
        title: 'Obnovit zařízení na sklad?',
        message: `Zařízení „${device.name}“ bude znovu dostupné k pronájmu.`,
        confirmLabel: 'Obnovit na sklad',
        tone: 'primary',
      })) return;
      await restoreDevice(device.id);
      if (!storedDeviceId) setHistoryAttempt(value => value + 1);
    } catch {
      // AppContext displays the API error.
    } finally {
      setIsRestoring(false);
    }
  };

  useEffect(() => {
    if (!selectedDeviceId || isLoading) return;
    let active = true;
    setRentalHistory([]);
    setHistoryError(false);
    setDetailError(null);
    setDetailNotFound(false);
    setIsRentalHistoryLoading(true);
    apiClient.devices.getDetail(storedDeviceId ?? selectedDeviceId.toLowerCase())
      .then(detail => {
        if (!active) return;
        setFetchedDevice(detail);
        setRentalHistory(detail.rental_history || []);
      })
      .catch(error => {
        if (!active) return;
        if (storedDeviceId) setHistoryError(true);
        else if (error instanceof ApiError && error.status === 404) setDetailNotFound(true);
        else setDetailError(error instanceof Error ? error.message : 'Zařízení se nepodařilo načíst.');
      })
      .finally(() => { if (active) setIsRentalHistoryLoading(false); });
    return () => { active = false; };
  }, [selectedDeviceId, storedDeviceId, historyAttempt, isLoading]);

  const list = useListSearchParams(['name', 'type', 'customer', 'rent'] as const, !selectedDeviceId);
  const stockTab = list.choice('tab', ['all', 'rented', 'stock', 'archived', 'sold'], 'all');
  const searchTerm = list.get('q');
  const searchDraft = useListSearchDraft(searchTerm, value => list.update({ q: value }));
  const filterCustomer = list.get('customer');
  const filterType = list.get('type');
  const setFilterType = (value: string) => list.update({ type: value });

  // Pagination
  const { page: requestedPage, setPage: setCurrentPage } = list;
  const [pageSize, setPageSizeState] = useState<number>(readPageSize);
  const setPageSize = (value: number) => { setPageSizeState(writePageSize(value)); };


  // Pomocné predikáty pro statusy (kompatibilní s oběma generacemi)
  const isRentedStatus = (d: Device) =>
    d.status === 'rented' || d.status === 'in_rental' || d.status === 'Aktivní' || d.status === 'V pronájmu';
  const isAvailableStatus = (d: Device) =>
    d.status === 'available' || d.status === 'in_stock' || d.status === 'Skladem';
  const isArchivedStatus = (d: Device) =>
    d.status === 'archived' || d.status === 'sold';
  const hasActiveTenant = (d: Device) =>
    isRentedStatus(d) && (can('rentals.read') ? Boolean(d.customerId || d.rentalId) : true);
  const isEffectiveAvailable = (d: Device) =>
    isAvailableStatus(d) || (isRentedStatus(d) && !hasActiveTenant(d));

  // Counts for quick tabs
  const rentedCount = devices.filter(hasActiveTenant).length;
  const stockCount = devices.filter(isEffectiveAvailable).length;
  const archivedCount = devices.filter((device) => device.status === 'archived').length;
  const soldCount = devices.filter((device) => device.status === 'sold').length;

  // Reset filters
  const handleResetFilters = () => {
    searchDraft.reset();
    list.update({ q: '', customer: '', type: '', tab: '' });
  };

  const hasActiveFilters = Boolean(searchDraft.draft || searchTerm || filterCustomer || filterType || stockTab !== 'all');

  // Filtered devices
  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      // Stock tab filter
      if (stockTab === 'rented') {
        if (!hasActiveTenant(d)) return false;
      } else if (stockTab === 'stock') {
        if (!isEffectiveAvailable(d)) return false;
      } else if (stockTab === 'archived') {
        if (d.status !== 'archived') return false;
      } else if (stockTab === 'sold') {
        if (d.status !== 'sold') return false;
      } else {
        if (isArchivedStatus(d)) return false;
      }

      // Text search (kód, model, S/N, VS, zákazník)
      if (searchTerm) {
        const cust = allCustomers.find(c => c.id === (d.status === 'sold' ? d.soldToCustomerId : d.customerId));
        if (!matchesSearch(searchTerm, d.name, d.type, d.code, d.serialNumber, d.vs, cust?.name || (!d.soldToCustomerId ? d.customerName : ''), cust?.phone)) return false;
      }

      // Customer filter
      if (filterCustomer) {
        if (filterCustomer === '__UNASSIGNED__' && !isEffectiveAvailable(d)) {
          return false;
        }
        if (filterCustomer !== '__UNASSIGNED__' && (d.status === 'sold' ? d.soldToCustomerId : d.customerId) !== filterCustomer) {
          return false;
        }
      }

      // Type filter
      if (filterType && d.type !== filterType) {
        return false;
      }

      return true;
    });
  }, [devices, allCustomers, stockTab, searchTerm, filterCustomer, filterType]);

  const { sort: deviceSort, toggleSort: toggleDeviceSort } = list;

  const sortedDevices = useMemo(() => sortRows(filteredDevices, deviceSort, {
    name: (d) => d.name,
    type: (d) => d.type,
    customer: (d) => allCustomers.find((c) => c.id === (d.status === 'sold' ? d.soldToCustomerId : d.customerId))?.name || (d.status !== 'sold' ? d.customerName : undefined) || undefined,
    rent: (d) => d.status === 'sold' ? d.soldPrice : d.monthlyRent,
  }), [filteredDevices, deviceSort, allCustomers]);


  const currentPage = Math.min(requestedPage, Math.max(1, Math.ceil(sortedDevices.length / pageSize)));
  const paginatedDevices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedDevices.slice(start, start + pageSize);
  }, [sortedDevices, currentPage, pageSize]);

  const ledger = useListSearchParams([], Boolean(selectedDeviceId));
  const financeTab = ledger.choice('tab', ['schedules', 'payments', 'rentals'] as const, 'schedules');
  const setFinanceTab = (tab: typeof financeTab) => ledger.update({ tab: tab === 'schedules' ? '' : tab }, false);
  const deviceScheduleStatusFilter = ledger.choice('status', ['all', 'unpaid', 'overdue', 'inTerm', 'paid'] as const, 'all');
  const setDeviceScheduleStatusFilter = (status: typeof deviceScheduleStatusFilter) =>
    ledger.update({ status: status === 'all' ? '' : status, schedulePage: '' }, false);
  const showFutureDeviceSchedules = ledger.get('future') === '1';
  const deviceHistoryMethodFilter = ledger.choice('method', ['all', 'cash', 'bank'] as const, 'all');
  const setDeviceHistoryMethodFilter = (method: PaymentMethodFilter) =>
    ledger.update({ method: method === 'all' ? '' : method, schedulePage: '', paymentPage: '' }, false);
  const readSort = (prefix: 'schedule' | 'payment'): { key: 'date' | 'amount'; direction: SortDirection } => ({
    key: ledger.get(`${prefix}Sort`) === 'amount' ? 'amount' : 'date',
    direction: ledger.get(`${prefix}Direction`) === 'asc' ? 'asc' : 'desc',
  });
  const deviceScheduleSort = readSort('schedule');
  const devicePaymentSort = readSort('payment');
  const toggleLedgerSort = (prefix: 'schedule' | 'payment', key: 'date' | 'amount') => {
    const current = readSort(prefix);
    const direction = current.key === key && current.direction === 'desc' ? 'asc' : '';
    ledger.update({ [`${prefix}Sort`]: key === 'date' ? '' : key, [`${prefix}Direction`]: direction, [`${prefix}Page`]: '' }, false);
  };
  const toggleDeviceScheduleSort = (key: 'date' | 'amount') => toggleLedgerSort('schedule', key);
  const toggleDevicePaymentSort = (key: 'date' | 'amount') => toggleLedgerSort('payment', key);
  const [historyPageSize, setHistoryPageSizeState] = useState(readLedgerPageSize);
  const setHistoryPageSize = (value: number) => {
    setHistoryPageSizeState(writeLedgerPageSize(value));
    ledger.update({ schedulePage: '', paymentPage: '', rentalPage: '' }, false);
  };
  const ledgerPage = (key: string) => {
    const page = Number(ledger.get(key));
    return Number.isSafeInteger(page) && page > 0 ? page : 1;
  };
  const setLedgerPage = (key: string, page: number) => ledger.update({ [key]: page > 1 ? String(page) : '' }, false);
  const schedulePage = ledgerPage('schedulePage');
  const paymentPage = ledgerPage('paymentPage');
  const rentalPage = ledgerPage('rentalPage');
  const pageRows = <T,>(rows: T[], page: number) => {
    const safePage = Math.max(1, Math.min(page, Math.ceil(rows.length / historyPageSize)));
    return rows.slice((safePage - 1) * historyPageSize, safePage * historyPageSize);
  };
  const selectedDeviceCustomer = selectedDevice ? allCustomers.find((c) => c.id === selectedDevice.customerId) : null;
  // For sold devices: find the customer who bought it
  const buyerCustomer = selectedDevice?.soldToCustomerId
    ? allCustomers.find((c) => c.id === selectedDevice.soldToCustomerId)
    : null;
  const selectedDeviceSchedules = selectedDevice
    ? schedules
        .filter((s) => s.deviceId === selectedDevice.id)
        .sort((a, b) => {
          if (a.period !== b.period) return b.period.localeCompare(a.period);
          return (b.dueDate || '').localeCompare(a.dueDate || '');
        })
    : [];
  const selectedDeviceAllocations = useMemo(() => {
    if (!selectedDevice) return [];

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
    });

    const deviceScheduleIds = new Set(
      schedules.filter((s) => s.deviceId === selectedDevice.id).map((s) => s.id)
    );

    return allKnownAllocations
      .filter((a) => {
        if (a.deviceId === selectedDevice.id) return true;
        if (a.paymentScheduleId && deviceScheduleIds.has(a.paymentScheduleId)) return true;
        return false;
      })
      .sort((a, b) => (b.allocatedAt || '').localeCompare(a.allocatedAt || ''));
  }, [selectedDevice, allocations, transactions, schedules]);



  if (selectedDevice) {
    const today = todayInPrague();
    const currentMonthStr = today.slice(0, 7);
    const isSold = selectedDevice.status === 'sold';
    const isArchived = selectedDevice.status === 'archived';
    const isInRental = !isArchived && !isSold && hasActiveTenant(selectedDevice);
    const activeRentalId = isInRental ? selectedDevice.rentalId : null;
    const monthSchedules = selectedDeviceSchedules.filter(
      s => s.status !== 'cancelled' && getScheduleAccountingPeriod(s) === currentBillingPeriod && (!activeRentalId || s.rentalId === activeRentalId)
    );
    const currentSchedule = monthSchedules.length === 1 ? monthSchedules[0] : undefined;
    const totalPaidOnDevice = selectedDeviceSchedules.reduce((sum, s) => sum + s.paidAmount, 0);

    // DLUH: neuhrazené předpisy (po splatnosti + aktuální v termínu); u aktivního pronájmu oddělujeme dluh současného nájemce od dřívějších pronájmů
    const currentDebtSchedules = selectedDeviceSchedules.filter(isCurrentDebtSchedule);
    const currentRentalDebtSchedules = activeRentalId
      ? currentDebtSchedules.filter((s) => s.rentalId === activeRentalId)
      : currentDebtSchedules;
    const historicalRentalDebtSchedules = activeRentalId
      ? currentDebtSchedules.filter((s) => s.rentalId !== activeRentalId)
      : [];
    const totalDebtOnDevice = currentRentalDebtSchedules.reduce((sum, s) => sum + s.remainingAmount, 0);
    const overdueDebtOnDevice = currentRentalDebtSchedules
      .filter((s) => getScheduleEffectiveStatus(s) === 'overdue')
      .reduce((sum, s) => sum + s.remainingAmount, 0);
    const inTermDebtOnDevice = Math.max(0, totalDebtOnDevice - overdueDebtOnDevice);
    const historicalDebtOnDevice = historicalRentalDebtSchedules.reduce((sum, s) => sum + s.remainingAmount, 0);
    const payableCashSchedules = isInRental
      ? currentRentalDebtSchedules
      : currentDebtSchedules.filter((s) => !allCustomers.find((c) => c.id === s.customerId)?.isArchived);

    // Budoucí předpisy bez alokované platby
    const futureUnpaidCount = selectedDeviceSchedules.filter(
      (s) => isPayableSchedule(s) && s.period !== 'ODKUP' && s.period > currentMonthStr && s.paidAmount === 0 && !s.isPrepaid
    ).length;

    // Standardně zobrazujeme předpisy do aktuálního měsíce + budoucí s platbou (nebo všechny při zapnutém zobrazení)
    const availableDeviceSchedules = selectedDeviceSchedules.filter(s =>
      s.period === 'ODKUP' || s.period <= currentMonthStr ||
      s.paidAmount > 0 || s.isPrepaid || s.status === 'prepaid' || showFutureDeviceSchedules
    );
    const deviceUnpaidCount = availableDeviceSchedules.filter(isCurrentDebtSchedule).length;
    const deviceOverdueCount = availableDeviceSchedules.filter((s) => isCurrentDebtSchedule(s) && getScheduleEffectiveStatus(s) === 'overdue').length;
    const deviceInTermCount = availableDeviceSchedules.filter((s) => isCurrentDebtSchedule(s) && getScheduleEffectiveStatus(s) !== 'overdue').length;
    const devicePaidCount = availableDeviceSchedules.filter(isActuallyPaidSchedule).length;
    const visibleDeviceSchedules = availableDeviceSchedules.filter((s) => {
      if (!matchesScheduleMethod(s, deviceHistoryMethodFilter, selectedDeviceAllocations, transactions)) return false;
      if (deviceScheduleStatusFilter === 'unpaid' && !isCurrentDebtSchedule(s)) return false;
      if (deviceScheduleStatusFilter === 'overdue' && (!isCurrentDebtSchedule(s) || getScheduleEffectiveStatus(s) !== 'overdue')) return false;
      if (deviceScheduleStatusFilter === 'inTerm' && (!isCurrentDebtSchedule(s) || getScheduleEffectiveStatus(s) === 'overdue')) return false;
      if (deviceScheduleStatusFilter === 'paid' && !isActuallyPaidSchedule(s)) return false;
      return true;
    }).sort((a, b) => {
      const sign = deviceScheduleSort.direction === 'asc' ? 1 : -1;
      return deviceScheduleSort.key === 'amount'
        ? sign * (a.remainingAmount - b.remainingAmount || a.dueDate.localeCompare(b.dueDate))
        : sign * (a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    });
    const visibleDeviceAllocations = selectedDeviceAllocations.filter((allocation) => {
      const cash = isCashAllocation(allocation, transactions);
      return deviceHistoryMethodFilter === 'all' || (deviceHistoryMethodFilter === 'cash' ? cash : !cash);
    }).sort((a, b) => {
      const sign = devicePaymentSort.direction === 'asc' ? 1 : -1;
      return devicePaymentSort.key === 'amount'
        ? sign * (a.amount - b.amount || allocationPaymentDate(a, transactions).localeCompare(allocationPaymentDate(b, transactions)))
        : sign * (allocationPaymentDate(a, transactions).localeCompare(allocationPaymentDate(b, transactions)) || a.id.localeCompare(b.id));
    });
    const devicePaymentGroups = Array.from(visibleDeviceAllocations.reduce((groups, allocation) => {
      const transaction = transactions.find(item => item.id === allocation.bankTransactionId);
      const cancelled = Boolean(allocation.cancelledAt || transaction?.status === 'cancelled');
      const key = `${allocation.bankTransactionId}:${cancelled ? 'cancelled' : 'active'}`;
      const group = groups.get(key);
      if (group) { group.allocations.push(allocation); group.amount += cancelled ? allocation.originalAmount ?? allocation.amount : allocation.amount; }
      else groups.set(key, { id: key, allocation, allocations: [allocation], amount: cancelled ? allocation.originalAmount ?? allocation.amount : allocation.amount, cancelled });
      return groups;
    }, new Map<string, { id: string; allocation: PaymentAllocation; allocations: PaymentAllocation[]; amount: number; cancelled: boolean }>() ).values()).sort((a, b) => {
      const sign = devicePaymentSort.direction === 'asc' ? 1 : -1;
      return devicePaymentSort.key === 'amount'
        ? sign * (a.amount - b.amount || a.id.localeCompare(b.id))
        : sign * (allocationPaymentDate(a.allocation, transactions).localeCompare(allocationPaymentDate(b.allocation, transactions)) || a.id.localeCompare(b.id));
    });
    const methodFilter = (
      <FilterSelect aria-label="Filtrovat podle způsobu úhrady" value={deviceHistoryMethodFilter} onChange={(event) => setDeviceHistoryMethodFilter(event.target.value as PaymentMethodFilter)}>
        <option value="all">Způsob úhrady</option>
        <option value="cash">Hotovost</option>
        <option value="bank">Bankovní převod</option>
      </FilterSelect>
    );

    const buyoutSchedule = selectedDeviceSchedules.find((schedule) => schedule.period === 'ODKUP');
    const isStockDevice = !isSold && !isArchived && isEffectiveAvailable(selectedDevice);
    const hasRentalTerms = isInRental || Boolean(selectedDevice.customerId || selectedDevice.vs);
    const deviceLocationText =
      selectedDevice.installationAddress ||
      (selectedDevice.location && !selectedDevice.location.toLowerCase().includes('sklad') ? selectedDevice.location : null) ||
      selectedDeviceCustomer?.address ||
      'Provozovna zákazníka';

    const customerBankAccount = selectedDeviceCustomer
      ? (selectedDeviceCustomer.bankAccount || (typeof selectedDeviceCustomer.bankAccounts?.[0] === 'string' ? selectedDeviceCustomer.bankAccounts[0] : selectedDeviceCustomer.bankAccounts?.[0]?.account))
      : null;

    const openDeviceSummary = (target: 'overdue' | 'unpaid' | 'rentals' | 'payments') => {
      if (target === 'overdue' || target === 'unpaid') {
        ledger.update({ tab: '', status: target, method: '', schedulePage: '', paymentPage: '' }, false);
      } else {
        setFinanceTab(target);
      }
    };
    const openDevicePayment = (allocation: PaymentAllocation) => {
      const transaction = transactions.find(tx => tx.id === allocation.bankTransactionId);
      if (transaction && !hasPaymentDetail(transaction)) { setPairingTransaction(transaction); return; }
      const target = unifiedScheduleForPayment(transaction, schedules);
      if (target) setSelectedScheduleId(target);
      else if (transaction) setSelectedTransactionId(transaction.id);
      else setSelectedScheduleId(allocation.paymentScheduleId);
    };

    const actions = [
      { label: 'Přiřadit zákazníkovi', visible: isStockDevice && can('rentals.create'), icon: UserCheck, tone: 'primary', run: () => setAssigningDevice(selectedDevice) },
      { label: 'Odkup', visible: isStockDevice && can('devices.sell'), icon: ShoppingBag, tone: 'neutral', run: () => setPurchasingDevice(selectedDevice) },
      { label: 'Upravit', visible: can('devices.edit'), icon: Edit, tone: 'neutral', run: () => setEditingDevice(selectedDevice) },
      { label: 'Ukončit pronájem', visible: isInRental && can('rentals.return'), icon: CornerDownLeft, tone: 'warning', run: () => setTerminatingDevice(selectedDevice) },
      { label: 'Archivovat / Vyřadit', visible: isStockDevice && can('devices.archive'), icon: Archive, tone: 'danger', run: () => setArchivingDevice(selectedDevice) },
    ].filter(action => action.visible);
    const actionTones: Record<string, string> = {
      primary: 'bg-primary hover:bg-primary-hover text-on-solid',
      neutral: 'bg-surface border border-rule-strong text-ink-secondary hover:bg-surface-subtle',
      warning: 'bg-surface border border-warning-border text-warning hover:bg-warning-soft',
      danger: 'bg-surface border border-rule-strong text-danger hover:bg-surface-subtle',
    };

    return (
      <div className="workspace-page customer-detail-workspace device-detail-workspace overview-workspace">
        {isArchived && (
          <div className="flex items-start gap-3 p-4 bg-warning-soft border border-warning-border rounded-panel" role="alert">
            <Lock className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-warning">
                Toto zařízení je archivováno
              </p>
              <p className="text-xs text-warning mt-0.5">
                {selectedDevice.archivedAt
                  ? `Archivováno dne ${formatDate(selectedDevice.archivedAt.slice(0, 10))}.`
                  : 'Datum archivace není evidováno.'}{' '}
                Historie nájmů, doklady a předpisy zůstávají zachovány. Zařízení lze obnovit na sklad.
              </p>
            </div>
            {can('devices.archive') && <button
              type="button"
              onClick={() => void restore(selectedDevice)}
              disabled={isRestoring}
              aria-busy={isRestoring}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-warning-border hover:bg-warning-soft text-warning rounded-control text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {isRestoring ? 'Obnovuji…' : 'Obnovit na sklad'}
            </button>}
          </div>
        )}
        <RecordBackLink list="/devices" />
        <div className="record-workspace-grid">
        <div className="record-workspace-main">
          <div className="customer-sticky-chrome record-sticky-chrome">
            <div className="customer-identity-bar p-4 sm:p-5">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="page-title">{selectedDevice.name}</h2>
                  <StatusBadge type="device" status={isInRental ? 'rented' : isStockDevice ? 'in_stock' : selectedDevice.status} size="sm" />
                  <span className="text-sm font-semibold text-primary-ink tabular-nums whitespace-nowrap">
                    Kód {selectedDevice.code || selectedDevice.internalCode || '-'}
                  </span>
                </div>
                <p className="text-sm text-ink-secondary">
                  <span>{selectedDevice.type}</span>
                  {isInRental && (selectedDeviceCustomer?.name || selectedDevice.customerName) ? (
                    <>
                      {', '}
                      <span>Nájemce: <strong className="font-semibold text-ink">{selectedDeviceCustomer?.name || selectedDevice.customerName}</strong></span>
                    </>
                  ) : isSold && buyerCustomer ? (
                    <>
                      {', '}
                      <span>Kupující: <strong className="font-semibold text-ink">{buyerCustomer.name}</strong></span>
                    </>
                  ) : null}
                </p>
              </div>
              {!isArchived && (
                <div className="customer-secondary-actions">
                  {can('payments.cash') && payableCashSchedules.length > 0 && (
                    <button
                      type="button"
                      className="customer-primary-action px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-on-solid rounded-control font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      onClick={() => {
                        const oldest = [...payableCashSchedules].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
                        setCashModalInitialScheduleId(oldest.id);
                        setIsCashModalOpen(true);
                      }}
                    >
                      <Banknote className="w-4 h-4" aria-hidden="true" />Přijmout hotovost
                    </button>
                  )}
                  {actions.map(({ label, icon: Icon, tone, run }) => (
                    <button key={label} type="button" className={`customer-inline-action items-center justify-center gap-1.5 rounded-control px-3 py-1.5 text-xs font-semibold ${actionTones[tone]}`} onClick={run}>
                      <Icon className="size-3.5" aria-hidden="true" />{label}
                    </button>
                  ))}
                  {actions.length > 0 && <RecordActionsMenu>
                    <summary>Další</summary>
                    <div>
                      {actions.map(({ label, icon: Icon, tone, run }) => (
                        <button key={label} type="button" className={tone === 'danger' ? 'customer-archive-action' : undefined} onClick={event => {
                          const menu = event.currentTarget.closest('details');
                          if (menu) {
                            menu.open = false;
                            menu.querySelector('summary')?.focus();
                          }
                          run();
                        }}><Icon className="mr-1.5 inline size-3.5" aria-hidden="true" />{label}</button>
                      ))}
                    </div>
                  </RecordActionsMenu>}
                </div>
              )}
            </div>
            <div className="customer-finance-tabs" role="tablist" aria-label="Finance zařízení"
              onKeyDown={(event) => {
                const ids = ['schedules', 'payments', 'rentals'] as const;
                const index = ids.indexOf(financeTab);
                const next = event.key === 'ArrowRight' ? (index + 1) % ids.length
                  : event.key === 'ArrowLeft' ? (index - 1 + ids.length) % ids.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : -1;
                if (next !== -1) {
                  event.preventDefault();
                  setFinanceTab(ids[next]);
                  event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
                }
              }}>
              {([
                ['schedules', 'Předpisy a odkup', availableDeviceSchedules.length],
                ['payments', 'Platby a úhrady', devicePaymentGroups.length],
                ['rentals', 'Historie nájmů', rentalHistory.length],
              ] as const).map(([id, label, count]) => (
                <button key={id} type="button" id={`device-tab-${id}`} role="tab" aria-controls={`device-panel-${id}`} tabIndex={financeTab === id ? 0 : -1} aria-selected={financeTab === id} onClick={() => setFinanceTab(id)} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === id ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
                  {label} <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === id ? 'bg-surface text-primary-ink border border-primary/20' : 'bg-surface-raised text-ink-secondary'}`}>{count}</span>
                </button>
              ))}
            </div>
          </div>

          <section className="panel overflow-hidden" aria-label="Finanční souhrn zařízení">
            <div className="customer-summary-shortcuts grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-rule bg-surface">
              <button type="button" className="customer-summary-shortcut" onClick={() => openDeviceSummary('overdue')}>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="text-muted block text-xs font-medium">Po splatnosti</span>
                  <span className={`text-xl font-semibold tabular-nums block ${overdueDebtOnDevice > 0 ? 'text-danger' : 'text-ink'}`}>{formatCurrency(overdueDebtOnDevice)}</span>
                  {overdueDebtOnDevice > 0 && <span className="text-xs text-muted block">Předpisy k dořešení</span>}
                </span>
                <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
              </button>
              <button type="button" className="customer-summary-shortcut" onClick={() => openDeviceSummary('unpaid')}>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="text-muted block text-xs font-medium">Celkem k úhradě</span>
                  <span className="text-xl font-semibold tabular-nums text-ink block">{formatCurrency(totalDebtOnDevice)}</span>
                  {totalDebtOnDevice > 0 && inTermDebtOnDevice > 0 && (
                    <span className="text-xs text-muted tabular-nums block">V termínu {formatCurrency(inTermDebtOnDevice)}</span>
                  )}
                </span>
                <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
              </button>
              <button type="button" className="customer-summary-shortcut" onClick={() => isSold ? (setDeviceScheduleStatusFilter('all'), setFinanceTab('schedules')) : openDeviceSummary('rentals')}>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="text-muted block text-xs font-medium">{isSold ? 'Kupní cena' : 'Měsíční nájem'}</span>
                  <span className="text-xl font-semibold tabular-nums text-ink block">{isSold ? selectedDevice.soldPrice != null ? formatCurrency(selectedDevice.soldPrice) : '-' : hasRentalTerms ? formatCurrency(selectedDevice.monthlyRent) : '-'}</span>
                  <span className="text-xs text-muted block">{isSold ? 'Jednorázový odkup' : !hasRentalTerms ? 'Bez nájemní smlouvy' : `Splatnost ${selectedDevice.dueDay ? `${selectedDevice.dueDay}. den v měsíci` : 'neuvedena'}`}</span>
                </span>
                <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
              </button>
              <button type="button" className="customer-summary-shortcut" onClick={() => openDeviceSummary('payments')}>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="text-muted block text-xs font-medium">{isSold ? 'Za odkup uhrazeno' : 'Uhrazeno celkem'}</span>
                  <span className={`text-xl font-semibold tabular-nums block ${totalPaidOnDevice > 0 ? 'text-success' : 'text-ink'}`}>{isSold ? buyoutSchedule ? formatCurrency(buyoutSchedule.paidAmount) : '-' : formatCurrency(totalPaidOnDevice)}</span>
                  <span className="text-xs text-muted block">Historie úhrad zařízení</span>
                </span>
                <ChevronRight className="customer-summary-shortcut-arrow" aria-hidden="true" />
              </button>
            </div>
            {(monthSchedules.length > 0 || historicalDebtOnDevice > 0) && (
              <div className="border-t border-rule px-4 py-2 text-xs text-muted tabular-nums flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {monthSchedules.length > 0 && (
                    <span>Předepsáno za {formatPeriod(currentBillingPeriod)}: <strong className="text-ink">{formatCurrency(monthSchedules.reduce((sum, schedule) => sum + schedule.scheduledAmount, 0))}</strong></span>
                  )}
                  {historicalDebtOnDevice > 0 && (
                    <span>Nedoplatek z předchozích pronájmů: <strong className="text-ink">{formatCurrency(historicalDebtOnDevice)}</strong></span>
                  )}
                </div>
                {currentSchedule && <StatusBadge type="schedule" appearance="text" status={getScheduleEffectiveStatus(currentSchedule)} dueDate={currentSchedule.dueDate} period={currentSchedule.period} isPrepaid={currentSchedule.isPrepaid} scheduledAmount={currentSchedule.scheduledAmount} />}
              </div>
            )}
          </section>

        {financeTab === 'schedules' && (
          <section id="device-panel-schedules" role="tabpanel" aria-labelledby="device-tab-schedules" className="panel customer-ledger-panel overflow-hidden">
            <CustomerLedgerHeader title="Předpisy a odkup" summary={<>Odpovídá filtrům: <strong>{visibleDeviceSchedules.length} z {availableDeviceSchedules.length}</strong></>} filtersClassName="record-ledger-filters">
              <div className="customer-ledger-segments" role="group" aria-label="Stav předpisů">
                {([
                  ['all', `Vše (${availableDeviceSchedules.length})`],
                  ['unpaid', `K úhradě (${deviceUnpaidCount})`],
                  ['overdue', `Po splatnosti (${deviceOverdueCount})`],
                  ['inTerm', `V termínu (${deviceInTermCount})`],
                  ['paid', `Zaplacené (${devicePaidCount})`],
                ] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={deviceScheduleStatusFilter === id} onClick={() => setDeviceScheduleStatusFilter(id)}>{label}</button>)}
              </div>
              <div className="customer-ledger-filters-end">
                {futureUnpaidCount > 0 && <button type="button" className="record-text-action" onClick={() => ledger.update({ future: showFutureDeviceSchedules ? '' : '1', schedulePage: '' }, false)}>{showFutureDeviceSchedules ? 'Skrýt budoucí období' : `Zobrazit i budoucí období (${futureUnpaidCount})`}</button>}
                {methodFilter}
              </div>
            </CustomerLedgerHeader>
            <MobileTableSort label="Řazení předpisů zařízení" columns={[['date', 'Období'], ['amount', 'Částka']]} sort={deviceScheduleSort} onSort={toggleDeviceScheduleSort} />
            <p className="scroll-hint">Tabulku lze posouvat do strany.</p>
            <div className="overflow-x-auto">
              <table className="data-table record-schedules-table text-left text-xs">
                <colgroup className="device-schedule-columns"><col /><col /><col /><col /><col /></colgroup>
                <thead><tr>
                  <SortableHeader label="Období a nájemce" active={deviceScheduleSort.key === 'date'} direction={deviceScheduleSort.direction} onClick={() => toggleDeviceScheduleSort('date')} />
                  <th className="text-center">Stav</th><th>Splatnost</th>
                  <SortableHeader label="K úhradě" active={deviceScheduleSort.key === 'amount'} direction={deviceScheduleSort.direction} onClick={() => toggleDeviceScheduleSort('amount')} align="center" />
                  <th>Způsob úhrady</th>
                </tr></thead>
                <tbody className="divide-y divide-rule">
                  {visibleDeviceSchedules.length === 0 ? <tr><td colSpan={5} className="text-center text-muted">{selectedDeviceSchedules.length === 0 ? 'Pro toto zařízení zatím nebyly vygenerovány žádné předpisy.' : 'Zadanému filtru nevyhovují žádné platební předpisy.'}</td></tr> : pageRows(visibleDeviceSchedules, schedulePage).map(schedule => {
                    const customer = allCustomers.find(item => item.id === schedule.customerId);
                    const scheduleCustomerName = customer?.name || schedule.customerName;
                    const status = getScheduleEffectiveStatus(schedule);
                    const partial = schedule.remainingAmount > 0 && schedule.remainingAmount < schedule.scheduledAmount;
                    const scheduleLabel = formatScheduleLabel(schedule, formatPeriod);
                    const isFuturePeriod = schedule.period !== 'ODKUP' && schedule.period > currentMonthStr;
                    return <tr key={schedule.id} className="cursor-pointer hover:bg-surface-subtle" {...clickableRow(() => setSelectedScheduleId(schedule.id))}>
                      <td>
                        <button type="button" className="record-table-link" title={scheduleLabel} onClick={event => { event.stopPropagation(); setSelectedScheduleId(schedule.id); }}>{scheduleLabel}</button>
                        {(scheduleCustomerName || isFuturePeriod) && (
                          <div className="flex items-center gap-1 min-w-0 mt-px">
                            {scheduleCustomerName && (
                              canReadCustomers && customer ? (
                                <button type="button" className="record-row-context min-w-0 truncate !mt-0" title={scheduleCustomerName} onClick={event => { event.stopPropagation(); navigateToCustomer(customer.id); }}>{scheduleCustomerName}</button>
                              ) : (
                                <span className="record-row-context min-w-0 truncate !mt-0" title={scheduleCustomerName}>{scheduleCustomerName}</span>
                              )
                            )}
                            {isFuturePeriod && <span className="record-row-context shrink-0 !mt-0">{scheduleCustomerName ? ', budoucí období' : 'Budoucí období'}</span>}
                          </div>
                        )}
                      </td>
                      <td className="text-center"><StatusBadge appearance={status === 'overdue' ? 'chip' : 'text'} type="schedule" status={status} dueDate={schedule.dueDate} period={schedule.period} isPrepaid={schedule.isPrepaid} scheduledAmount={schedule.scheduledAmount} /></td>
                      <td data-label="Splatnost" className="whitespace-nowrap text-ink-secondary">{formatDate(schedule.dueDate)}</td>
                      <td data-label="K úhradě" className="text-left md:text-center whitespace-nowrap tabular-nums"><span className={schedule.remainingAmount > 0 ? 'font-semibold' : ''}>{formatCurrency(schedule.remainingAmount)}</span>{partial && <span className="text-muted"> z {formatCurrency(schedule.scheduledAmount)}</span>}</td>
                      <td data-label="Způsob úhrady" className="truncate">{(() => { const m = schedulePaymentMethod(schedule, selectedDeviceAllocations, transactions); return m === '—' || !m ? <span className="text-muted">-</span> : m; })()}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination className="customer-ledger-pagination" variant="compact" currentPage={schedulePage} totalItems={visibleDeviceSchedules.length} pageSize={historyPageSize} onPageChange={page => setLedgerPage('schedulePage', page)} isLoading={isLoading} onPageSizeChange={setHistoryPageSize} itemLabel="předpisů" />
          </section>
        )}

        {financeTab === 'payments' && (
          <section id="device-panel-payments" role="tabpanel" aria-labelledby="device-tab-payments" className="panel customer-ledger-panel overflow-hidden">
            <CustomerLedgerHeader title="Platby a úhrady" summary={<>Zaúčtováno na zařízení: <strong>{formatCurrency(totalPaidOnDevice)}</strong></>}>
              <div className="customer-ledger-filters-end">{methodFilter}</div>
            </CustomerLedgerHeader>
            <MobileTableSort label="Řazení plateb zařízení" columns={[['date', 'Datum'], ['amount', 'Částka']]} sort={devicePaymentSort} onSort={toggleDevicePaymentSort} />
            <div className="overflow-x-auto device-payment-scroll">
              <table className="data-table device-payment-table text-xs">
                <colgroup className="device-payment-columns"><col /><col /><col /><col /><col /></colgroup>
                <thead><tr>
                  <SortableHeader label="Datum" active={devicePaymentSort.key === 'date'} direction={devicePaymentSort.direction} onClick={() => toggleDevicePaymentSort('date')} />
                  <th>Doklad / způsob</th><th>Období</th>
                  <SortableHeader label="Úhrada zařízení" active={devicePaymentSort.key === 'amount'} direction={devicePaymentSort.direction} onClick={() => toggleDevicePaymentSort('amount')} align="center" />
                  <th className="text-center">Stav / detail</th>
                </tr></thead>
                <tbody className="divide-y divide-rule">
                  {devicePaymentGroups.length === 0 ? <tr><td colSpan={5} className="text-center text-muted">Zadanému filtru nevyhovují žádné úhrady zařízení.</td></tr> : pageRows(devicePaymentGroups, paymentPage).map(group => {
                    const allocation = group.allocation;
                    const transaction = transactions.find(item => item.id === allocation.bankTransactionId);
                    const cash = isCashAllocation(allocation, transactions);
                    const document = paymentDocumentLabel((transaction ? storedPaymentDocumentNumber(transaction) : allocation.receiptNumber), cash ? 'Hotovostní platba' : 'Bankovní platba');
                    const labels = [...new Set(group.allocations.map(item => schedules.find(schedule => schedule.id === item.paymentScheduleId)).filter(Boolean).map(schedule => formatScheduleLabel(schedule!, formatPeriod)))];
                    const labelsText = labels.join(', ') || 'Historická úhrada';
                    const noteText = hideInternalIds(getPaymentDisplayNote(transaction, allocation.note));
                    return <tr key={group.id} className={`device-payment-row ${group.cancelled ? 'payment-cancelled-row' : ''}`} {...clickableRow(() => openDevicePayment(allocation))}>
                      <td>{formatDate(allocationPaymentDate(allocation, transactions))}</td>
                      <td><span className="block truncate font-medium" title={document}>{document}</span><span className="record-row-context">{cash ? 'Hotovost' : 'Převod'}</span></td>
                      <td><span className="block truncate font-medium text-ink" title={labelsText}>{labelsText}</span><span className="record-row-context" title={noteText || undefined}>{noteText}</span></td>
                      <td data-label="Úhrada zařízení" className="text-left md:text-center tabular-nums"><div className="inline-flex flex-col items-start text-left"><strong>{formatCurrency(group.amount)}</strong>{transaction && transaction.amount !== group.amount && <span className="record-row-context">z platby {formatCurrency(transaction.amount)}</span>}</div></td>
                      <td className="text-center"><div className="device-payment-actions">{group.cancelled ? <span title={transaction?.status === 'cancelled' ? 'Stornováno' : 'Odpárováno'} className="ui-status-pill border-rule bg-surface-subtle text-muted">{transaction?.status === 'cancelled' ? <Ban className="size-3 shrink-0" aria-hidden="true" /> : <Unlink className="size-3 shrink-0" aria-hidden="true" />}<span>{transaction?.status === 'cancelled' ? 'Stornováno' : 'Odpárováno'}</span></span> : transaction && !hasPaymentDetail(transaction) ? <span className="text-warning text-xs">K přiřazení</span> : null}<button type="button" className="record-text-action" onClick={event => { event.stopPropagation(); openDevicePayment(allocation); }}>{transaction && !hasPaymentDetail(transaction) ? 'Přiřadit platbu' : 'Detail úhrady'}<ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /></button></div></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination className="customer-ledger-pagination" variant="compact" currentPage={paymentPage} totalItems={devicePaymentGroups.length} pageSize={historyPageSize} onPageChange={page => setLedgerPage('paymentPage', page)} isLoading={isLoading} onPageSizeChange={setHistoryPageSize} itemLabel="úhrad" />
          </section>
        )}

        {financeTab === 'rentals' && (
          <div id="device-panel-rentals" role="tabpanel" aria-labelledby="device-tab-rentals" className="panel customer-ledger-panel overflow-hidden">
            <CustomerLedgerHeader title="Historie nájmů" />
            {historyError ? <ErrorState compact message="Historii nájmů se nepodařilo načíst. Finance a údaje zařízení zůstávají dostupné." onRetry={() => setHistoryAttempt(value => value + 1)} /> : <div className="overflow-x-auto">
              <table className="data-table table-fixed w-full min-w-[40rem] text-left text-xs">
                <colgroup>
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '22%' }} />
                </colgroup>
                <thead className="bg-surface-raised border-b border-rule text-ink-secondary">
                  <tr><th className="py-2 px-2">Období</th><th className="py-2 px-2">Nájemce</th><th className="py-2 px-2 text-center">Sjednaný nájem</th><th className="py-2 px-2 text-center">Dokumenty</th><th className="py-2 px-1.5 text-center">Stav</th></tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {isRentalHistoryLoading ? (
                    <tr><td colSpan={5} className="p-6"><Skeleton className="h-8 w-full" /></td></tr>
                  ) : rentalHistory.length === 0 ? (
                    <tr><td colSpan={5} className="p-8 text-center text-muted">Zařízení zatím nemá evidovanou historii pronájmů.</td></tr>
                  ) : pageRows(rentalHistory, rentalPage).map((rental) => {
                    const isOngoing = rental.status === 'active';
                    return (
                    <tr key={rental.id} className="hover:bg-surface-subtle">
                      <td className="py-1.5 px-2 tabular-nums text-ink-secondary">
                        <span className="block leading-tight">{formatDate(rental.start_date)} až {rental.end_date ? formatDate(rental.end_date) : 'dosud'}</span>
                      </td>
                      <td className="py-1.5 px-2">
                        {canReadCustomers && rental.customer_id ? (
                          <button type="button" onClick={() => navigateToCustomer(rental.customer_id)} title={rental.customer_name || undefined} className="block max-w-full truncate font-semibold text-primary-ink hover:underline text-left">{rental.customer_name || 'Zákazník'}</button>
                        ) : (
                          <span title={rental.customer_name || undefined} className="block max-w-full truncate font-semibold text-ink text-left">{rental.customer_name || (isOngoing ? 'Aktivní pronájem' : 'Zákazník neuveden')}</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-center tabular-nums"><div className="inline-flex flex-col items-start text-left max-w-full"><strong>{formatCurrency(rental.monthly_fee)}</strong><div className="text-xs text-muted truncate leading-tight max-w-full">Uhrazeno celkem {formatCurrency(rental.total_paid)}</div></div></td>
                      <td className="py-1.5 px-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setActiveRentalForDocs({ id: rental.id, customerId: rental.customer_id, customerName: rental.customer_name })}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Správa dokumentů
                        </button>
                      </td>
                      <td className="py-1.5 px-1.5 text-center whitespace-nowrap">{isOngoing ? <Badge variant="success">Probíhající</Badge> : <Badge variant="neutral">Ukončeno</Badge>}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>}
            {!historyError && <TablePagination className="customer-ledger-pagination" variant="compact" currentPage={rentalPage} totalItems={rentalHistory.length} pageSize={historyPageSize} onPageChange={page => setLedgerPage('rentalPage', page)} isLoading={isRentalHistoryLoading || isLoading} onPageSizeChange={setHistoryPageSize} itemLabel="pronájmů" />}
          </div>
        )}

        </div>
        <aside className="min-w-0" aria-label="Vizitka zařízení">
          <div className="panel overflow-hidden">
            <div className="record-sidebar-grid text-sm">
              {/* Box 1: Tenant / Buyer / Status */}
              <div className="p-4 sm:p-5 min-w-0 space-y-3">
                <div className="text-xs font-semibold text-ink flex items-center justify-between gap-2">
                  <span>{isSold ? 'Kupující' : (selectedDeviceCustomer || isInRental) ? 'Aktuální nájemce' : 'Aktuální stav'}</span>
                  {isSold && buyerCustomer && canReadCustomers && (
                    <button
                      type="button"
                      onClick={() => navigateToCustomer(buyerCustomer.id)}
                      className="text-primary-ink hover:underline font-semibold inline-flex items-center gap-0.5 text-xs cursor-pointer"
                    >
                      Detail <ChevronRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                  {!isSold && selectedDeviceCustomer && canReadCustomers && (
                    <button
                      type="button"
                      onClick={() => navigateToCustomer(selectedDeviceCustomer.id)}
                      className="text-primary-ink hover:underline font-semibold inline-flex items-center gap-0.5 text-xs cursor-pointer"
                    >
                      Detail <ChevronRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {isSold ? (
                  <div className="space-y-2 text-ink">
                    <div className="font-semibold text-ink text-sm flex flex-wrap items-center gap-1.5">
                      <span>{buyerCustomer?.name || 'Neznámý zákazník'}</span>
                      {buyerCustomer?.isArchived && <span className="text-xs font-normal text-muted">Archivován</span>}
                    </div>
                    {buyerCustomer && (
                      <div className="space-y-1.5 text-xs">
                        {buyerCustomer.address && (
                          <div className="flex items-start gap-2 text-ink-secondary">
                            <MapPin className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{buyerCustomer.address}</span>
                          </div>
                        )}
                        {buyerCustomer.phone && (
                          <div className="flex items-center gap-2 text-ink tabular-nums font-semibold">
                            <Phone className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <span>{buyerCustomer.phone}</span>
                          </div>
                        )}
                        {buyerCustomer.email && (
                          <div className="flex items-center gap-2 text-ink-secondary truncate">
                            <Mail className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <a href={`mailto:${buyerCustomer.email}`} className="text-primary-ink hover:underline truncate">
                              {buyerCustomer.email}
                            </a>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (selectedDeviceCustomer || (isInRental && selectedDevice.customerName)) ? (
                  <div className="space-y-2 text-ink">
                    <div className="font-semibold text-ink text-sm">
                      {selectedDeviceCustomer?.name || selectedDevice.customerName}
                    </div>
                    {selectedDeviceCustomer && (
                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-start gap-2 text-ink-secondary">
                          <MapPin className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" aria-hidden="true" />
                          <span>{deviceLocationText}</span>
                        </div>
                        {selectedDeviceCustomer.contactPerson && (
                          <div className="flex items-center gap-2 text-ink">
                            <User className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <span className="font-medium truncate">{selectedDeviceCustomer.contactPerson}</span>
                          </div>
                        )}
                        {selectedDeviceCustomer.phone && (
                          <div className="flex items-center gap-2 text-ink tabular-nums font-semibold">
                            <Phone className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <span>{selectedDeviceCustomer.phone}</span>
                          </div>
                        )}
                        {selectedDeviceCustomer.email && (
                          <div className="flex items-center gap-2 text-ink-secondary truncate">
                            <Mail className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <a href={`mailto:${selectedDeviceCustomer.email}`} className="text-primary-ink hover:underline truncate">
                              {selectedDeviceCustomer.email}
                            </a>
                          </div>
                        )}
                        {customerBankAccount && (
                          <div className="flex items-center gap-2 text-ink-secondary tabular-nums">
                            <CreditCard className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                            <span>{customerBankAccount}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : isInRental ? (
                  <div className="text-xs font-semibold text-ink">V pronájmu</div>
                ) : isArchived ? (
                  <div className="text-xs font-semibold text-ink">Vyřazeno z provozu</div>
                ) : (
                  <div className="text-xs font-semibold text-ink">Volné na skladě</div>
                )}
              </div>

              {/* Box 2: Contract & Payment Specs */}
              <div className="p-4 sm:p-5 min-w-0 space-y-3">
                <div className="text-xs font-semibold text-ink">
                  {isSold ? 'Prodejní údaje' : 'Smluvní a platební údaje'}
                </div>
                {isSold ? (
                  <div className="grid grid-cols-2 gap-3 text-ink-secondary tabular-nums text-xs">
                    <div>
                      <span className="text-muted block text-xs font-sans">Kupní cena</span>
                      <span className="font-semibold text-success text-xs">
                        {selectedDevice.soldPrice != null ? formatCurrency(selectedDevice.soldPrice) : '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted block text-xs font-sans">Datum prodeje</span>
                      <span className="font-semibold text-ink">
                        {selectedDevice.soldAt ? formatDate(selectedDevice.soldAt) : '-'}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted block text-xs font-sans">Stav platby</span>
                      {buyoutSchedule ? (
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <StatusBadge type="schedule" status={getScheduleEffectiveStatus(buyoutSchedule)} period={buyoutSchedule.period} dueDate={buyoutSchedule.dueDate} scheduledAmount={buyoutSchedule.scheduledAmount} />
                          {isPayableSchedule(buyoutSchedule) && (
                            <span className="text-xs text-ink-secondary">Zbývá {formatCurrency(buyoutSchedule.remainingAmount)}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-ink-secondary">Předpis za odkup není k dispozici</span>
                      )}
                    </div>
                  </div>
                ) : (isStockDevice || !hasRentalTerms) ? (
                  <p className="text-xs text-muted">
                    Bez aktivní nájemní smlouvy.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-ink-secondary tabular-nums text-xs">
                    <div>
                      <span className="text-muted block text-xs font-sans">VS zákazníka</span>
                      <span className="font-semibold text-primary-ink text-xs">{allCustomers.find((customer) => customer.id === selectedDevice.customerId)?.variableSymbol || selectedDevice.vs || '-'}</span>
                    </div>
                    <div>
                      <span className="text-muted block text-xs font-sans">Měsíční nájem</span>
                      <span className="font-semibold text-ink text-xs">{formatCurrency(selectedDevice.monthlyRent)}</span>
                    </div>
                    <div>
                      <span className="text-muted block text-xs font-sans">Den splatnosti</span>
                      <span className="font-semibold text-ink">{selectedDevice.dueDay ? `${selectedDevice.dueDay}. v měsíci` : 'Neuvedeno'}</span>
                    </div>
                    <div>
                      <span className="text-muted block text-xs font-sans">Začátek pronájmu</span>
                      <span className="font-medium text-ink">{selectedDevice.startDate ? formatDate(selectedDevice.startDate) : 'Neuvedeno'}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted block text-xs font-sans">Konec pronájmu</span>
                      <span className="font-medium text-ink">{selectedDevice.endDate ? formatDate(selectedDevice.endDate) : 'Na dobu neurčitou'}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Box 3: Note (only when present) */}
              {selectedDevice.note && (
                <div className="p-4 sm:p-5 min-w-0 space-y-2">
                  <div className="text-xs font-semibold text-ink">Poznámka</div>
                  <div className="text-xs text-ink-secondary bg-surface-subtle p-2 rounded-md border border-rule whitespace-pre-wrap">
                    {selectedDevice.note}
                  </div>
                </div>
              )}

              {/* Box 4: Collapsible Technical Facts */}
              <details open className="customer-sidebar-section p-4 min-w-0">
                <summary className="flex items-center justify-between gap-2 cursor-pointer">
                  <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <ChevronRight className="customer-section-chevron w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                    <span>Evidence zařízení</span>
                  </div>
                </summary>
                <dl className="record-facts">
                  <div><dt>Kategorie</dt><dd>{selectedDevice.type}</dd></div>
                  <div><dt>Kód zařízení</dt><dd>{selectedDevice.code || selectedDevice.internalCode || '-'}</dd></div>
                  <div><dt>Sériové číslo</dt><dd>{selectedDevice.serialNumber || '-'}</dd></div>
                </dl>
              </details>
            </div>
          </div>
        </aside>
        </div>

        <Suspense fallback={<TopProgressBar label="Otevírání dialogu…" />}>
          {/* Modals for Device Detail */}
          {terminatingDevice && (
            <TerminateLeaseModal
              device={terminatingDevice}
              isOpen={!!terminatingDevice}
              onClose={() => setTerminatingDevice(null)}
              onSuccess={() => setHistoryAttempt(value => value + 1)}
            />
          )}
          {assigningDevice && (
            <AssignDeviceModal
              device={assigningDevice}
              isOpen={!!assigningDevice}
              onClose={() => setAssigningDevice(null)}
              onSuccess={() => setHistoryAttempt(value => value + 1)}
            />
          )}
          {editingDevice && (
            <EditDeviceModal
              device={editingDevice}
              isOpen={!!editingDevice}
              onClose={() => setEditingDevice(null)}
              onSuccess={() => setHistoryAttempt(value => value + 1)}
            />
          )}
          {archivingDevice && (
            <ArchiveDeviceModal
              device={archivingDevice}
              isOpen={!!archivingDevice}
              onClose={() => setArchivingDevice(null)}
            />
          )}
          {purchasingDevice && (
            <PurchaseDeviceModal
              device={purchasingDevice}
              isOpen={!!purchasingDevice}
              onClose={() => setPurchasingDevice(null)}
              onSuccess={() => setHistoryAttempt(value => value + 1)}
            />
          )}

          {/* Cash Payment Modal */}
          {isCashModalOpen && (
            <CashPaymentModal
              initialScheduleId={cashModalInitialScheduleId}
              initialCustomerId={schedules.find(schedule => schedule.id === cashModalInitialScheduleId)?.customerId || selectedDeviceCustomer?.id}
              isOpen={isCashModalOpen}
              onClose={() => {
                setIsCashModalOpen(false);
                setCashModalInitialScheduleId(null);
              }}
            />
          )}
          {/* Modals */}
          {activeRentalForDocs && (
            <RentalDocumentsModal
              isOpen={!!activeRentalForDocs}
              onClose={() => setActiveRentalForDocs(null)}
              rentalId={activeRentalForDocs.id}
              customerId={activeRentalForDocs.customerId}
              customerName={activeRentalForDocs.customerName}
            />
          )}
        </Suspense>
      </div>
    );
  }

  if (selectedDeviceId) {
    if (!detailNotFound && !detailError) return <LoadingState />;
    if (detailError) {
      return (
        <div className="workspace-page">
          <RecordBackLink list="/devices" />
          <ErrorState message={detailError} onRetry={() => setHistoryAttempt(value => value + 1)} />
        </div>
      );
    }
    return (
      <NotFoundState
        title="Zařízení nenalezeno"
        description="Odkaz neodpovídá žádnému zařízení v evidenci."
        backTo="/devices"
        backLabel="Zpět na seznam zařízení"
      />
    );
  }

  // List scope remains independent from the selected accounting period.
  const listTabs = [
    { id: 'all', label: 'Všechna aktivní', count: devices.filter(device => !isArchivedStatus(device)).length },
    { id: 'rented', label: 'V pronájmu', count: rentedCount },
    { id: 'stock', label: 'Skladem', count: stockCount },
    { id: 'sold', label: 'Prodáno', count: soldCount },
    { id: 'archived', label: 'Archiv', count: archivedCount },
  ] as const;
  const changeDeviceScope = (next: typeof stockTab) => {
    list.update({ tab: next === 'all' ? '' : next, customer: next === 'stock' || filterCustomer === '__UNASSIGNED__' ? '' : filterCustomer });
  };
  const devicesExportLabel = 'Stáhnout zařízení do Excelu';
  const devicesExportDisabled = isLoading || exportingDevices || sortedDevices.length === 0;

  async function downloadDevices() {
    if (!canExportDevices || devicesExportDisabled) return;
    setExportingDevices(true);
    try {
      const date = todayInPrague();
      const workbook = buildDevicesWorkbook({
        devices: sortedDevices,
        customers: allCustomers,
        reportDate: date,
        stockTab,
        filterCustomer,
        filterType,
        searchTerm,
        canReadCustomers,
        canReadRentals: can('rentals.read'),
      });
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(workbook.sheets, workbook.options).toFile(`zarizeni_${deviceExportScopeSlug(stockTab)}_${date}.xlsx`);
    } catch {
      addToast('Excel se nepodařilo vytvořit. Opakujte stažení.', 'error');
    } finally {
      setExportingDevices(false);
    }
  }

  return (
    <div className="workspace-page workspace-main-list devices-list-workspace overview-workspace">
      <div className="page-heading workspace-list-heading">
        <h2 className="page-title workspace-heading-mirror">Zařízení</h2>
        {can('devices.create') && <button type="button" id="btn-add-device" onClick={() => setIsAddModalOpen(true)} className="page-action"><Plus aria-hidden="true" />Přidat zařízení</button>}
      </div>
      <section className="panel devices-scope-summary" aria-label="Souhrn zařízení">
        <div className="kpi-strip kpi-strip--5 workspace-list-kpis" role="group" aria-label="Filtrovat zařízení podle stavu">
          {listTabs.map(item => <button type="button" key={item.id} className="kpi-tile" aria-pressed={stockTab === item.id} onClick={() => changeDeviceScope(item.id)}>
            <span className="kpi-label">{item.label}</span><strong className="kpi-value text-ink">{item.count}</strong>
          </button>)}
        </div>
      </section>
      <section className="panel customer-ledger-panel devices-list-panel workspace-main-list-panel overflow-hidden" aria-label="Seznam zařízení">
        <WorkspaceTableToolbar
          title={listTabs.find(item => item.id === stockTab)?.label || 'Zařízení'}
          count={filteredDevices.length}
          onReset={hasActiveFilters ? handleResetFilters : undefined}
        >
          <WorkspaceTableSearch id="filter-device-search" label="Hledat zařízení" placeholder="Název, kód, S/N nebo zákazník…" value={searchDraft.draft} onChange={searchDraft.change} />
            {canReadCustomers && (
              <FilterSelect id="filter-device-customer" aria-label="Filtrovat podle zákazníka" value={filterCustomer} onChange={event => {
                const next = event.target.value;
                list.update({ customer: next, tab: next === '__UNASSIGNED__' ? 'stock' : next && stockTab === 'stock' ? 'rented' : next && stockTab === 'archived' ? 'all' : list.get('tab') });
              }}><option value="">Všichni zákazníci</option><option value="__UNASSIGNED__">Skladem (bez zákazníka)</option>{[...allCustomers].sort((a, b) => a.name.localeCompare(b.name, 'cs')).map(customer => <option key={customer.id} value={customer.id}>{customer.isArchived ? `${customer.name} (Archivován)` : customer.name}</option>)}</FilterSelect>
            )}
            <FilterSelect id="filter-device-type" aria-label="Filtrovat podle typu zařízení" value={filterType} onChange={event => setFilterType(event.target.value)}><option value="">Všechny kategorie</option>{[...new Set([...deviceTypes, ...devices.map(device => device.type)])].filter(Boolean).sort((a,b) => a.localeCompare(b, 'cs')).map(type => <option key={type} value={type}>{type}</option>)}</FilterSelect>
            {canExportDevices && (
              <button
                type="button"
                className="record-action workspace-export-action"
                aria-busy={exportingDevices}
                disabled={devicesExportDisabled}
                onClick={() => void downloadDevices()}
              >
                {exportingDevices ? <Spinner className="size-3.5" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{exportingDevices ? 'Připravuji Excel…' : devicesExportLabel}</span>
              </button>
            )}
        </WorkspaceTableToolbar>
        <div className="list-mobile-sort" role="group" aria-label="Řazení zařízení">
          <span>Řadit:</span>
          {([['name', 'Název'], ['type', 'Kategorie'], ['customer', stockTab === 'sold' ? 'Kupující' : 'Zákazník'], ['rent', 'Cena']] as const).map(([id, label]) => (
            <button type="button" key={id} aria-pressed={deviceSort?.key === id} onClick={() => toggleDeviceSort(id)}>
              {label}{deviceSort?.key === id && <span aria-label={deviceSort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{deviceSort.direction === 'asc' ? '↑' : '↓'}</span>}
            </button>
          ))}
        </div>
        <p className="scroll-hint workspace-list-scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="overflow-x-auto devices-list-scroll">
          <table className="data-table devices-list-table">
            <colgroup className="device-list-columns"><col /><col /><col /><col /><col /><col /></colgroup>
            <thead className="border-b border-rule"><tr>
              <SortableHeader label="Zařízení" active={deviceSort?.key === 'name'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('name')} />
              <SortableHeader label="Kategorie" active={deviceSort?.key === 'type'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('type')} />
              <SortableHeader label={stockTab === 'sold' ? 'Kupující' : 'Zákazník'} active={deviceSort?.key === 'customer'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('customer')} />
              <SortableHeader label={stockTab === 'sold' ? 'Kupní cena' : 'Měsíční nájem'} active={deviceSort?.key === 'rent'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('rent')} align="center" />
              <th className="text-center">K úhradě celkem</th><th className="text-center">Stav a akce</th>
            </tr></thead>
            <tbody className="divide-y divide-rule">
              {isLoading ? Array.from({length: 5}, (_, row) => <tr key={row}>{Array.from({length: 6}, (_, column) => <td key={column}><Skeleton className="h-5 w-full" /></td>)}</tr>) : paginatedDevices.length === 0 ? <tr><td colSpan={6}><EmptyState onCreate={devices.length === 0 ? () => setIsAddModalOpen(true) : undefined} action={hasActiveFilters ? <button type="button" className="record-text-action" onClick={handleResetFilters}>Zrušit filtry</button> : undefined}>Nenalezena žádná zařízení vyhovující zadaným filtrům.</EmptyState></td></tr> : paginatedDevices.map(device => {
                const stock = isEffectiveAvailable(device);
                const rented = hasActiveTenant(device);
                const sold = device.status === 'sold';
                const archived = device.status === 'archived';
                const customer = allCustomers.find(item => item.id === (sold ? device.soldToCustomerId : device.customerId));
                const rowCustomerName = customer?.name || (!sold ? device.customerName : null);
                const deviceSchedules = schedules.filter(schedule => schedule.deviceId === device.id);
                const rowDebtSchedules = (rented && device.rentalId
                  ? deviceSchedules.filter(schedule => schedule.rentalId === device.rentalId)
                  : deviceSchedules
                ).filter(isCurrentDebtSchedule);
                const overdue = rowDebtSchedules.some(schedule => getScheduleEffectiveStatus(schedule) === 'overdue');
                const debt = rowDebtSchedules.reduce((sum, schedule) => sum + schedule.remainingAmount, 0);
                const codeLabel = `${device.code || device.internalCode || 'Bez kódu'}${device.serialNumber ? ` / S/N ${device.serialNumber}` : ''}`;
                return <tr key={device.id} className="devices-list-row" {...clickableRow(() => setSelectedDeviceId(device.id))}>
                  <td><button type="button" className="record-table-link" title={device.name} onClick={event => {event.stopPropagation();setSelectedDeviceId(device.id);}}>{device.name}</button><span className="record-row-context tabular-nums" title={codeLabel}>{codeLabel}</span></td>
                  <td data-label="Kategorie" className="truncate" title={device.type}>{device.type}</td>
                  <td data-label={sold ? 'Kupující' : 'Zákazník'}>
                    {customer && canReadCustomers ? (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button type="button" className="record-table-link min-w-0 truncate" title={customer.name} onClick={event => {event.stopPropagation();navigateToCustomer(customer.id);}}>{customer.name}</button>
                        {customer.isArchived && <span className="shrink-0 text-xs text-muted">Archivován</span>}
                      </div>
                    ) : rowCustomerName ? (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-ink min-w-0 truncate" title={rowCustomerName}>{rowCustomerName}</span>
                        {customer?.isArchived && <span className="shrink-0 text-xs text-muted">Archivován</span>}
                      </div>
                    ) : <span className="text-muted text-sm">{stock ? 'Volné k pronájmu' : rented ? 'V pronájmu' : archived ? 'Archivováno' : sold ? 'Kupující neuveden' : 'Bez zákazníka'}</span>}
                    {rented && <span className="record-row-context tabular-nums">VS {customer?.variableSymbol || device.vs || 'neuveden'}</span>}
                  </td>
                  <td data-label={sold ? 'Kupní cena' : 'Měsíční nájem'} className="text-left md:text-center tabular-nums">{sold ? device.soldPrice == null ? '-' : <strong className="text-md font-semibold text-ink">{formatCurrency(device.soldPrice)}</strong> : rented ? <div className="inline-flex flex-col items-start text-left"><strong className="text-md font-semibold text-ink">{formatCurrency(device.monthlyRent)}</strong><span className="record-row-context">Splatnost {device.dueDay || device.paymentDay || 15}. den</span></div> : <span className="text-muted">-</span>}</td>
                  <td data-label="K úhradě celkem" className="text-left md:text-center"><div className="inline-flex flex-col items-start text-left max-w-full"><span className={debt > 0 ? (overdue ? 'text-danger font-semibold text-sm block truncate max-w-full' : 'text-ink font-semibold text-sm block truncate max-w-full') : 'text-muted text-sm block truncate max-w-full'}>{debt > 0 ? `K úhradě ${formatCurrency(debt)}` : deviceSchedules.length ? 'Bez dluhu' : 'Bez předpisů'}</span>{debt > 0 && <span className="devices-period-status text-xs">{overdue ? 'Po splatnosti' : 'V termínu'}</span>}</div></td>
                  <td className="devices-row-actions text-center"><div className="devices-row-actions-stack"><StatusBadge type="device" status={rented ? 'rented' : stock ? 'in_stock' : device.status} />{can('rentals.create') && stock && !archived && !sold ? <button type="button" className="record-text-action" onClick={event => {event.stopPropagation();setAssigningDevice(device);}}><UserCheck className="w-3.5 h-3.5" aria-hidden="true" />Přiřadit</button> : <button type="button" className="record-text-action" onClick={event => {event.stopPropagation();setSelectedDeviceId(device.id);}}>Otevřít<ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /></button>}</div></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <TablePagination className="customer-ledger-pagination" currentPage={currentPage} isLoading={isLoading} totalItems={filteredDevices.length} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="zařízení" />
      </section>

      <Suspense fallback={<TopProgressBar label="Otevírání dialogu…" />}>
        {/* Modals */}
        {isAddModalOpen && <AddDeviceModal isOpen onClose={() => setIsAddModalOpen(false)} />}

        {terminatingDevice && (
          <TerminateLeaseModal
            device={terminatingDevice}
            isOpen={!!terminatingDevice}
            onClose={() => setTerminatingDevice(null)}
            onSuccess={(isBuyout) => {
              changeDeviceScope(isBuyout ? 'sold' : 'stock');
            }}
          />
        )}

        {assigningDevice && (
          <AssignDeviceModal
            device={assigningDevice}
            isOpen={!!assigningDevice}
            onClose={() => setAssigningDevice(null)}
          />
        )}

        {editingDevice && (
          <EditDeviceModal
            device={editingDevice}
            isOpen={!!editingDevice}
            onClose={() => setEditingDevice(null)}
          />
        )}

        {archivingDevice && (
          <ArchiveDeviceModal
            device={archivingDevice}
            isOpen={!!archivingDevice}
            onClose={() => setArchivingDevice(null)}
          />
        )}

        {purchasingDevice && (
          <PurchaseDeviceModal
            device={purchasingDevice}
            isOpen={!!purchasingDevice}
            onClose={() => setPurchasingDevice(null)}
            onSuccess={() => changeDeviceScope('sold')}
          />
        )}

        {/* Cash Payment Modal */}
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
      </Suspense>
    </div>
  );
};
