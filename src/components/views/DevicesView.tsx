import { matchesSearch, normalizeSearch } from '../../utils/search';
import { isCurrentDebtSchedule, isPayableSchedule, isActuallyPaidSchedule } from '../../utils/financeUtils';
import { EmptyState, ErrorState } from '../ui/AsyncState';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Plus,
  HardDrive,
  User,
  ArrowLeft,
  Unlink,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  ChevronRight,
  Archive,
  UserCheck,
  Edit,
  Trash2,
  FileText,
  Layers,
  Banknote,
  Box,
  Printer,
  Warehouse,
  X,
  ChevronDown,
  ShoppingBag
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { AddDeviceModal } from '../modals/AddDeviceModal';
import { TerminateLeaseModal } from '../modals/TerminateLeaseModal';
import { AssignDeviceModal } from '../modals/AssignDeviceModal';
import { EditDeviceModal } from '../modals/EditDeviceModal';
import { ArchiveDeviceModal } from '../modals/ArchiveDeviceModal';
import { PurchaseDeviceModal } from '../modals/PurchaseDeviceModal';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { RentalDocumentsModal } from '../modals/RentalDocumentsModal';
import { Device, PaymentAllocation, RentalHistoryEntry } from '../../types';
import { apiClient } from '../../api/client';

import { Skeleton } from '../ui/Skeleton';
import { Badge } from '../ui/Badge';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { formatScheduleLabel, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { SortableHeader, SortDirection } from '../common/SortableHeader';
import { useTableSort, sortRows } from '../../hooks/useTableSort';
import { isCashAllocation, matchesScheduleMethod, PaymentMethodFilter } from '../../utils/historyFilters';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

export const DevicesView: React.FC = () => {
  const {
    isLoading,
    devices,
    deviceTypes,
    settings,
    customers,
    schedules,
    allocations,
    transactions,
    selectedPeriod,
    selectedDeviceId,
    setSelectedDeviceId,
    setSelectedScheduleId,
    navigateToCustomer,
    cancelCashPayment,
    unpairBankPayment,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    setGlobalReceiptData,
    restoreDevice
  } = useApp();

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [terminatingDevice, setTerminatingDevice] = useState<Device | null>(null);
  const [assigningDevice, setAssigningDevice] = useState<Device | null>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [archivingDevice, setArchivingDevice] = useState<Device | null>(null);
  const [purchasingDevice, setPurchasingDevice] = useState<Device | null>(null);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [cashModalInitialScheduleId, setCashModalInitialScheduleId] = useState<string | null>(null);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);
  const stornoDialogRef = useRef<HTMLDivElement>(null);
  const stornoTransaction = stornoAlloc
    ? transactions.find((transaction) => transaction.id === stornoAlloc.bankTransactionId)
    : undefined;
  const isCashStorno = stornoTransaction?.paymentType === 'cash' || stornoAlloc?.paymentType === 'cash';
  useOnClickOutside(stornoDialogRef, () => setStornoAlloc(null), Boolean(stornoAlloc));
  useOnEscape(() => setStornoAlloc(null), Boolean(stornoAlloc));
  const [financeTab, setFinanceTab] = useState<'schedules' | 'payments' | 'rentals'>('schedules');
  const [expandedScheduleId, setExpandedScheduleId] = useState<string | null>(null);
  const [rentalHistory, setRentalHistory] = useState<RentalHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [isRentalHistoryLoading, setIsRentalHistoryLoading] = useState(false);
  const [activeRentalForDocs, setActiveRentalForDocs] = useState<{ id: string; customerId: string; customerName: string } | null>(null);

  useEffect(() => {
    setFinanceTab('schedules');
    setExpandedScheduleId(null);
    setDeviceHistoryMethodFilter('all');
  }, [selectedDeviceId]);

  useEffect(() => {
    if (!selectedDeviceId) {
      setRentalHistory([]);
      return;
    }
    let active = true;
    setHistoryError(false);
    setIsRentalHistoryLoading(true);
    apiClient.devices.getDetail(selectedDeviceId)
      .then((detail) => { if (active) setRentalHistory(detail.rental_history || []); })
      .catch(() => { if (active) setHistoryError(true); })
      .finally(() => { if (active) setIsRentalHistoryLoading(false); });
    return () => { active = false; };
  }, [selectedDeviceId, historyAttempt]);

  // Quick Tab Filter: [Všechna zařízení] | [V pronájmu] | [Skladem] | [Vyřazená]
  const [stockTab, setStockTab] = useState<'all' | 'rented' | 'stock' | 'archived'>('all');

  // 3 Primary Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCustomer, setFilterCustomer] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  const [filterType, setFilterType] = useState('');
  const [typeSearchInput, setTypeSearchInput] = useState('');
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnClickOutside(typeDropdownRef, () => setIsTypeDropdownOpen(false), isTypeDropdownOpen);
  useOnEscape(() => {
    setIsCustomerDropdownOpen(false);
    setIsTypeDropdownOpen(false);
  }, isCustomerDropdownOpen || isTypeDropdownOpen);

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Reset pagination to page 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterCustomer, filterType, stockTab]);

  // Selected customer object for filter display
  const selectedFilterCustomer = useMemo(() => {
    return customers.find((c) => c.id === filterCustomer) || null;
  }, [customers, filterCustomer]);

  // Filtered customer options for autocomplete dropdown
  const filteredCustomerOptions = useMemo(() => {
    if (!customerSearchInput.trim()) {
      return customers;
    }
    const q = normalizeSearch(customerSearchInput);
    return customers.filter(
      (c) =>
        matchesSearch(q, c.name, c.phone, c.email, c.ico) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.ico && c.ico.toLowerCase().includes(q))
    );
  }, [customers, customerSearchInput]);

  // Filtered device type options for autocomplete dropdown
  const filteredTypeOptions = useMemo(() => {
    if (!typeSearchInput.trim()) {
      return deviceTypes;
    }
    const q = typeSearchInput.toLowerCase().trim();
    return deviceTypes.filter((t) => t.toLowerCase().includes(q));
  }, [deviceTypes, typeSearchInput]);

  // Pomocné predikáty pro statusy (kompatibilní s oběma generacemi)
  const isRentedStatus = (d: Device) =>
    d.status === 'rented' || d.status === 'in_rental' || d.status === 'Aktivní' || d.status === 'V pronájmu';
  const isAvailableStatus = (d: Device) =>
    d.status === 'available' || d.status === 'in_stock' || d.status === 'Skladem';
  const isArchivedStatus = (d: Device) =>
    d.status === 'archived' || d.status === 'sold';
  const hasActiveTenant = (d: Device) =>
    isRentedStatus(d) && Boolean(d.customerId && customers.some((customer) => customer.id === d.customerId));
  const isEffectiveAvailable = (d: Device) =>
    isAvailableStatus(d) || (isRentedStatus(d) && !hasActiveTenant(d));

  // Counts for quick tabs
  const rentedCount = devices.filter(hasActiveTenant).length;
  const stockCount = devices.filter(isEffectiveAvailable).length;
  const archivedCount = devices.filter((d) => isArchivedStatus(d)).length;

  // Reset filters
  const handleResetFilters = () => {
    setSearchTerm('');
    setFilterCustomer('');
    setCustomerSearchInput('');
    setIsCustomerDropdownOpen(false);
    setFilterType('');
    setTypeSearchInput('');
    setIsTypeDropdownOpen(false);
    setStockTab('all');
  };

  const hasActiveFilters = Boolean(searchTerm || filterCustomer || filterType || stockTab !== 'all');

  // Filtered devices
  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      // Stock tab filter
      if (stockTab === 'rented') {
        if (!hasActiveTenant(d)) return false;
      } else if (stockTab === 'stock') {
        if (!isEffectiveAvailable(d)) return false;
      } else if (stockTab === 'archived') {
        if (!isArchivedStatus(d)) return false;
      } else {
        if (isArchivedStatus(d)) return false;
      }

      // Text search (kód, model, S/N, VS, zákazník)
      if (searchTerm) {
        const cust = customers.find(c => c.id === d.customerId);
        if (!matchesSearch(searchTerm, d.name, d.type, d.code, d.serialNumber, d.vs, cust?.name, cust?.phone)) return false;
      }

      // Customer filter
      if (filterCustomer) {
        if (filterCustomer === '__UNASSIGNED__' && !isEffectiveAvailable(d)) {
          return false;
        }
        if (filterCustomer !== '__UNASSIGNED__' && d.customerId !== filterCustomer) {
          return false;
        }
      }

      // Type filter
      if (filterType && d.type !== filterType) {
        return false;
      }

      return true;
    });
  }, [devices, settings, customers, stockTab, searchTerm, filterCustomer, filterType]);

  const { sort: deviceSort, toggle: toggleDeviceSort } = useTableSort<'name' | 'type' | 'customer' | 'rent'>();

  const sortedDevices = useMemo(() => sortRows(filteredDevices, deviceSort, {
    name: (d) => d.name,
    type: (d) => d.type,
    customer: (d) => customers.find((c) => c.id === d.customerId)?.name,
    rent: (d) => d.monthlyRent,
  }), [filteredDevices, deviceSort, customers]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deviceSort]);

  const paginatedDevices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedDevices.slice(start, start + pageSize);
  }, [sortedDevices, currentPage, pageSize]);

  // Selected device for Detail View
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);
  const [showFutureDeviceSchedules, setShowFutureDeviceSchedules] = useState(false);
  const [deviceHistoryMethodFilter, setDeviceHistoryMethodFilter] = useState<PaymentMethodFilter>('all');
  const [deviceScheduleSort, setDeviceScheduleSort] = useState<{ key: 'date' | 'amount'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const [devicePaymentSort, setDevicePaymentSort] = useState<{ key: 'date' | 'amount'; direction: SortDirection }>({ key: 'date', direction: 'desc' });
  const toggleDeviceScheduleSort = (key: 'date' | 'amount') => setDeviceScheduleSort((current) => ({ key, direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc' }));
  const toggleDevicePaymentSort = (key: 'date' | 'amount') => setDevicePaymentSort((current) => ({ key, direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc' }));
  const selectedDeviceCustomer = selectedDevice ? customers.find((c) => c.id === selectedDevice.customerId) : null;
  // For sold devices: find the customer who bought it
  const buyerCustomer = selectedDevice?.soldToCustomerId
    ? customers.find((c) => c.id === selectedDevice.soldToCustomerId)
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



  // If a device is selected, render DETAIL ZAŘÍZENÍ
  const generateReceiptData = (alloc: PaymentAllocation) => {
    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
    const cust = sch ? customers.find((c) => c.id === sch.customerId) : customers.find((c) => c.id === alloc.customerId);
    const dev = devices.find((d) => d.id === alloc.deviceId) || selectedDevice;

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
          vs: dev?.vs || '',
          amount: alloc.originalAmount ?? alloc.amount,
        },
      ],
    };
  };

  if (selectedDevice && historyError) return <ErrorState message="Historii zařízení se nepodařilo načíst." onRetry={() => setHistoryAttempt(value => value + 1)} />;

  if (selectedDevice) {
    const today = new Date().toLocaleDateString('en-CA');
    const currentMonthStr = today.slice(0, 7);
    const currentSchedule = selectedDeviceSchedules.find((s) => s.period === selectedPeriod);
    const totalPaidOnDevice = selectedDeviceSchedules.reduce((sum, s) => sum + s.paidAmount, 0);

    // DLUH: pouze neuhrazené předpisy se splatností < dnes
    const totalDebtOnDevice = selectedDeviceSchedules
      .filter(isCurrentDebtSchedule)
      .reduce((sum, s) => sum + s.remainingAmount, 0);

    // Budoucí předpisy bez alokované platby
    const futureUnpaidCount = selectedDeviceSchedules.filter(
      (s) => isPayableSchedule(s) && s.period !== 'ODKUP' && s.period > currentMonthStr && s.paidAmount === 0 && !s.isPrepaid
    ).length;

    // Standardně zobrazujeme předpisy do aktuálního měsíce + budoucí s platbou (nebo všechny při zapnutém zobrazení)
    const visibleDeviceSchedules = selectedDeviceSchedules.filter((s) => {
      if (!matchesScheduleMethod(s, deviceHistoryMethodFilter, selectedDeviceAllocations, transactions)) return false;
      if (s.period === 'ODKUP' || s.period <= currentMonthStr) return true;
      return s.paidAmount > 0 || s.isPrepaid || s.status === 'prepaid' || showFutureDeviceSchedules;
    }).sort((a, b) => {
      const sign = deviceScheduleSort.direction === 'asc' ? 1 : -1;
      return deviceScheduleSort.key === 'amount'
        ? sign * (a.scheduledAmount - b.scheduledAmount || a.dueDate.localeCompare(b.dueDate))
        : sign * (a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    });
    const visibleDeviceAllocations = selectedDeviceAllocations.filter((allocation) => {
      const cash = isCashAllocation(allocation, transactions);
      return deviceHistoryMethodFilter === 'all' || (deviceHistoryMethodFilter === 'cash' ? cash : !cash);
    }).sort((a, b) => {
      const sign = devicePaymentSort.direction === 'asc' ? 1 : -1;
      return devicePaymentSort.key === 'amount'
        ? sign * (a.amount - b.amount || a.allocatedAt.localeCompare(b.allocatedAt))
        : sign * (a.allocatedAt.localeCompare(b.allocatedAt) || a.id.localeCompare(b.id));
    });
    const methodFilter = (
      <select aria-label="Filtrovat podle způsobu úhrady" value={deviceHistoryMethodFilter} onChange={(event) => setDeviceHistoryMethodFilter(event.target.value as PaymentMethodFilter)} className="h-8 px-2 bg-surface border border-rule-strong rounded-sm text-xs text-ink-secondary">
        <option value="all">Všechny způsoby úhrady</option>
        <option value="cash">Hotovost / PPD</option>
        <option value="bank">Bankovní převod / čeká</option>
      </select>
    );

    const isSold = selectedDevice.status === 'sold';
    const buyoutSchedule = selectedDeviceSchedules.find((schedule) => schedule.period === 'ODKUP');
    const isArchived = isArchivedStatus(selectedDevice);
    const isStockDevice = !isSold && !isArchived && (selectedDevice.status === 'in_stock' || selectedDevice.status === 'Skladem' || selectedDevice.status === 'available' || (!selectedDevice.customerId && selectedDevice.status !== 'rented' && selectedDevice.status !== 'in_rental'));
    const isInRental = !isStockDevice && !isArchived && !isSold && (selectedDevice.status === 'rented' || selectedDevice.status === 'in_rental' || selectedDevice.status === 'Aktivní' || selectedDevice.status === 'V pronájmu');
    const deviceLocationText =
      selectedDevice.installationAddress ||
      (selectedDevice.location && !selectedDevice.location.toLowerCase().includes('sklad') ? selectedDevice.location : null) ||
      selectedDeviceCustomer?.address ||
      'Provozovna zákazníka';

    const hasLocationDetails = isInRental || Boolean(selectedDevice.note);

    return (
      <div className="workspace-page">
        {/* Top Breadcrumbs, Back & Actions */}
        <div className="page-heading">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setSelectedDeviceId(null); }}
            className="flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-ink bg-surface border border-rule-strong hover:bg-surface-subtle px-2.5 py-1 rounded-sm transition-colors shadow-2xs w-fit"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Zpět na seznam zařízení</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              title={`Interní UUID: ${selectedDevice.id} — kliknutím zkopírujete`}
              onClick={() => navigator.clipboard?.writeText(selectedDevice.id)}
              className="text-xs text-ink-secondary hover:text-primary-ink tabular-nums"
            >
              Kód: {selectedDevice.code || selectedDevice.internalCode || '—'}
            </button>
            <StatusBadge type="device" status={selectedDevice.status} size="sm" />

            {/* Contextual Action Buttons in Header */}
            {isArchived ? (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); restoreDevice(selectedDevice.id); }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-success-solid hover:bg-success-solid text-on-solid rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <Warehouse className="w-3.5 h-3.5" />
                  <span>Obnovit na sklad</span>
                </button>
              </>
            ) : isStockDevice ? (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setAssigningDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-primary hover:bg-primary-hover text-on-solid rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Přiřadit zákazníkovi</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPurchasingDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-success-solid hover:bg-success-solid text-on-solid rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Odkup</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setEditingDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2 py-1 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <Edit className="w-3 h-3" />
                  <span>Upravit</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setArchivingDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2 py-1 bg-surface border border-warning-border hover:bg-warning-soft text-warning rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <Archive className="w-3 h-3" />
                  <span>Archivovat / Vyřadit</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setTerminatingDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-warning-soft border border-warning-border hover:bg-warning-soft text-warning rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <Archive className="w-3.5 h-3.5 text-warning" />
                  <span>Ukončit pronájem (na sklad)</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setEditingDevice(selectedDevice); }}
                  className="flex items-center gap-1 px-2 py-1 bg-surface border border-rule-strong hover:bg-surface-subtle text-ink-secondary rounded-sm text-xs font-semibold transition-colors shadow-2xs"
                >
                  <Edit className="w-3 h-3" />
                  <span>Upravit</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Device Identity Header & Financial KPI Strip */}
        <div className="panel overflow-hidden">
          {isSold && (
            <div className="flex items-center gap-2 px-5 py-2.5 bg-success-soft/70 border-b border-success-border text-xs">
              <ShoppingBag className="w-4 h-4 text-success shrink-0" />
              <div>
                <span className="font-semibold text-success">Zařízení bylo odkoupeno zákazníkem</span>
                {buyerCustomer && (
                  <span className="text-success ml-1">
                    , <button onClick={() => navigateToCustomer(buyerCustomer.id)} className="underline hover:no-underline font-semibold cursor-pointer">{buyerCustomer.name}</button>
                    {selectedDevice.soldAt && <span className="ml-1 font-normal">dne {formatDate(selectedDevice.soldAt)}</span>}
                    {selectedDevice.soldPrice != null && <span className="ml-1 font-normal">za {formatCurrency(selectedDevice.soldPrice)}</span>}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="px-5 py-4 border-b border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="page-title">{selectedDevice.name}</h2>
                <StatusBadge type="device" status={selectedDevice.status} size="sm" />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
                  <HardDrive className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                  <span>{selectedDevice.type}</span>
                </span>
                {(selectedDevice.code || selectedDevice.internalCode) && (
                  <span>Kód: <strong className="font-semibold text-ink-secondary">{selectedDevice.code || selectedDevice.internalCode}</strong></span>
                )}
                {selectedDevice.serialNumber && (
                  <span>S/N: <strong className="font-semibold text-ink-secondary">{selectedDevice.serialNumber}</strong></span>
                )}
                <span>ID: {selectedDevice.id}</span>
              </div>
            </div>
          </div>

          {/* Financial Quick KPIs for this device */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-rule bg-surface text-sm">
            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">
                {isSold ? 'Kupní cena' : 'Měsíční nájem'}
              </span>
              <span className="text-xl font-semibold tabular-nums block">
                {isSold ? (
                  <span className="text-success">
                    {selectedDevice.soldPrice != null ? formatCurrency(selectedDevice.soldPrice) : '—'}
                  </span>
                ) : isStockDevice ? (
                  <span className="text-muted font-sans font-normal text-base">Neuvedeno</span>
                ) : (
                  <span className="text-primary-ink">{formatCurrency(selectedDevice.monthlyRent)}</span>
                )}
              </span>
              <span className="text-xs text-muted block">
                {isSold ? 'Jednorázový odkup zařízení' : isStockDevice ? 'Skladem bez aktivního nájmu' : `Splatnost ${selectedDevice.dueDay || 15}. den v měsíci`}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">
                {isSold ? 'Stav zařízení' : `Stav (${formatPeriod(selectedPeriod)})`}
              </span>
              <div className="pt-0.5">
                {isSold ? (
                  <StatusBadge type="device" status="sold" />
                ) : isStockDevice ? (
                  <StatusBadge type="device" status="in_stock" />
                ) : currentSchedule ? (
                  <StatusBadge
                    type="schedule"
                    status={getScheduleEffectiveStatus(currentSchedule)}
                    dueDate={currentSchedule.dueDate}
                    period={currentSchedule.period}
                    isPrepaid={currentSchedule.isPrepaid}
                    scheduledAmount={currentSchedule.scheduledAmount}
                  />
                ) : (
                  <span className="text-muted text-xs tabular-nums">Neuvedeno</span>
                )}
              </div>
              <span className="text-xs text-muted block">
                {selectedDeviceCustomer ? `Nájemce: ${selectedDeviceCustomer.name}` : isSold && buyerCustomer ? `Kupující: ${buyerCustomer.name}` : 'Nepřiřazeno'}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-muted block text-xs font-medium">
                {isSold ? 'Za odkup uhrazeno' : 'Celkový dluh'}
              </span>
              <span className={`text-xl font-semibold tabular-nums block ${!isSold && totalDebtOnDevice > 0 ? 'text-danger' : 'text-ink'}`}>
                {isSold ? (
                  buyoutSchedule ? formatCurrency(buyoutSchedule.paidAmount) : '—'
                ) : (
                  formatCurrency(totalDebtOnDevice)
                )}
              </span>
              <span className="text-xs text-muted tabular-nums block">
                {!isSold && totalDebtOnDevice > 0 ? 'Neuhrazené předpisy po splatnosti' : 'Všechny předpisy vyrovnány'}
              </span>
            </div>
          </div>
        </div>

        {/* Key Information Balanced Columns Panel */}
        <div className="panel overflow-hidden">
          <div className={`grid grid-cols-1 ${hasLocationDetails ? 'md:grid-cols-3' : 'md:grid-cols-2'} divide-y md:divide-y-0 md:divide-x divide-rule text-sm`}>
            {/* Customer / Sold Info Box */}
            <div className="p-4 sm:p-5 min-w-0 space-y-3">
              <div className="text-xs font-semibold text-ink flex items-center justify-between">
                <span>{isSold ? 'Odkoupeno zákazníkem' : selectedDeviceCustomer ? 'Aktuální nájemce' : 'Aktuální stav'}</span>
                {isSold && buyerCustomer && (
                  <button
                    onClick={() => navigateToCustomer(buyerCustomer.id)}
                    className="text-primary-ink hover:underline font-semibold flex items-center gap-0.5 text-xs"
                  >
                    Detail <ChevronRight className="w-3 h-3" />
                  </button>
                )}
                {!isSold && selectedDeviceCustomer && (
                  <button
                    onClick={() => navigateToCustomer(selectedDeviceCustomer.id)}
                    className="text-primary-ink hover:underline font-semibold flex items-center gap-0.5 text-xs"
                  >
                    Detail <ChevronRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {isSold ? (
                /* ── Odkoupeno ── */
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-success shrink-0" />
                    <span className="font-semibold text-ink text-xs">
                      {buyerCustomer?.name || selectedDevice.soldToCustomerId || 'Neznámý zákazník'}
                    </span>
                  </div>
                  <div className="text-ink-secondary tabular-nums space-y-1 text-xs">
                    <div>
                      Kupní cena:{' '}
                      <span className="font-semibold text-success">
                        {selectedDevice.soldPrice != null ? formatCurrency(selectedDevice.soldPrice) : '—'}
                      </span>
                    </div>
                    <div>
                      Datum odkupu:{' '}
                      <span className="font-semibold text-ink">
                        {selectedDevice.soldAt ? formatDate(selectedDevice.soldAt) : '—'}
                      </span>
                    </div>
                    {buyerCustomer && (
                      <>
                        <div>E-mail: {buyerCustomer.email || '—'}</div>
                        <div>Tel: {buyerCustomer.phone || '—'}</div>
                      </>
                    )}
                  </div>
                </div>
              ) : selectedDeviceCustomer ? (
                <div className="space-y-2">
                  <div className="font-semibold text-ink text-sm">
                    {selectedDeviceCustomer.name}
                  </div>
                  <div className="text-ink-secondary tabular-nums space-y-1 text-xs">
                    <div>E-mail: {selectedDeviceCustomer.email || '—'}</div>
                    <div>Účet: {selectedDeviceCustomer.bankAccount || (typeof selectedDeviceCustomer.bankAccounts?.[0] === 'string' ? selectedDeviceCustomer.bankAccounts[0] : selectedDeviceCustomer.bankAccounts?.[0]?.account) || 'Neuveden'}</div>
                    {selectedDeviceCustomer.contactPerson && <div>Kontakt: {selectedDeviceCustomer.contactPerson}</div>}
                    {selectedDeviceCustomer.phone && <div>Tel: {selectedDeviceCustomer.phone}</div>}
                  </div>
                </div>
              ) : isArchived ? (
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-ink-secondary bg-surface-raised border border-rule px-2 py-0.5 rounded-md text-xs">
                    Vyřazeno z provozu
                  </span>
                  <p className="text-xs text-muted">
                    Toto zařízení je archivováno a nelze jej dále pronajímat.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-primary-ink bg-primary-soft border border-primary/25 px-2 py-0.5 rounded-md text-xs">
                    Aktuálně na skladě
                  </span>
                  <p className="text-xs text-muted">
                    Zařízení momentálně nemá přiřazeného nájemce.
                  </p>
                </div>
              )}
            </div>

            {/* Contract & Payment Specs */}
            <div className="p-4 sm:p-5 min-w-0 space-y-3">
              <div className="text-xs font-semibold text-ink">
                {isSold ? 'Prodejní údaje' : 'Smluvní a platební údaje'}
              </div>
              {isSold ? (
                <div className="grid grid-cols-2 gap-3 text-ink-secondary tabular-nums text-xs">
                  <div>
                    <span className="text-muted block text-xs font-sans">Kupní cena</span>
                    <span className="font-semibold text-success text-xs">
                      {selectedDevice.soldPrice != null ? formatCurrency(selectedDevice.soldPrice) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted block text-xs font-sans">Datum prodeje</span>
                    <span className="font-semibold text-ink">
                      {selectedDevice.soldAt ? formatDate(selectedDevice.soldAt) : '—'}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-muted block text-xs font-sans">Kupující</span>
                    <span className="font-semibold text-ink">
                      {buyerCustomer?.name || selectedDevice.soldToCustomerId || 'Neznámý'}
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
              ) : isStockDevice ? (
                <div className="text-ink-secondary text-xs space-y-2">
                  <p className="text-muted">Zařízení je na skladě bez aktivního smluvního vztahu.</p>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                    <div>
                      <span className="text-muted block">VS</span>
                      <span className="text-ink-secondary">Neuvedeno</span>
                    </div>
                    <div>
                      <span className="text-muted block">Měsíční nájem</span>
                      <span className="text-ink-secondary">Neuvedeno</span>
                    </div>
                    <div>
                      <span className="text-muted block">Splatnost</span>
                      <span className="text-ink-secondary">Neuvedeno</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 text-ink-secondary tabular-nums text-xs">
                  <div>
                    <span className="text-muted block text-xs font-sans">Variabilní symbol</span>
                    <span className="font-semibold text-primary-ink text-xs">{selectedDevice.vs || '—'}</span>
                  </div>
                  <div>
                    <span className="text-muted block text-xs font-sans">Měsíční nájem</span>
                    <span className="font-semibold text-ink text-xs">{formatCurrency(selectedDevice.monthlyRent)}</span>
                  </div>
                  <div>
                    <span className="text-muted block text-xs font-sans">Den splatnosti</span>
                    <span className="font-semibold text-ink">{selectedDevice.dueDay || 15}. v měsíci</span>
                  </div>
                  <div>
                    <span className="text-muted block text-xs font-sans">Začátek pronájmu</span>
                    <span className="font-medium text-ink">{formatDate(selectedDevice.startDate)}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-muted block text-xs font-sans">Konec pronájmu</span>
                    <span className="font-medium text-ink">{selectedDevice.endDate ? formatDate(selectedDevice.endDate) : 'Na dobu neurčitou'}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Location & Protocol */}
            {hasLocationDetails && <div className="p-4 sm:p-5 min-w-0 space-y-3">
              <div className="text-xs font-semibold text-ink">
                Umístění a detaily
              </div>
              <div className="space-y-2 text-ink-secondary">
                {isInRental && (
                  <div>
                    <span className="text-muted block text-xs">Lokalita zařízení</span>
                    <span className="font-semibold text-ink text-xs">{deviceLocationText}</span>
                  </div>
                )}

                {selectedDevice.note && (
                  <p className="text-xs text-ink-secondary bg-surface-subtle p-2 rounded-md border border-rule mt-1">
                    {selectedDevice.note}
                  </p>
                )}
              </div>
            </div>}
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-rule pb-2" role="tablist" aria-label="Finance zařízení">
          <button type="button" role="tab" aria-selected={financeTab === 'schedules'} onClick={() => setFinanceTab('schedules')} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === 'schedules' ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
            Předpisy a odkup <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === 'schedules' ? 'bg-surface/15' : 'bg-surface-raised'}`}>{selectedDeviceSchedules.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={financeTab === 'payments'} onClick={() => setFinanceTab('payments')} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === 'payments' ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
            Historie plateb a úhrad <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === 'payments' ? 'bg-surface/15' : 'bg-surface-raised'}`}>{selectedDeviceAllocations.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={financeTab === 'rentals'} onClick={() => setFinanceTab('rentals')} className={`px-3 py-2 rounded-control text-sm font-medium transition-colors ${financeTab === 'rentals' ? 'bg-primary-soft text-primary-ink' : 'text-muted hover:bg-surface-subtle hover:text-ink'}`}>
            Historie nájmů <span className={`ml-1 px-1.5 py-0.5 rounded-full tabular-nums text-xs ${financeTab === 'rentals' ? 'bg-surface/15' : 'bg-surface-raised'}`}>{rentalHistory.length}</span>
          </button>
        </div>

        {/* Historie měsíčních předpisů */}
        {financeTab === 'schedules' && (
        <div className="panel overflow-hidden">
          <div className="section-heading p-4 border-b border-rule flex flex-wrap items-center justify-between gap-2 bg-surface-subtle">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Historie předpisů a odkupu
              </h3>
            </div>
            <div className="flex items-center gap-3">
              {futureUnpaidCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFutureDeviceSchedules((prev) => !prev)}
                  className="text-xs text-primary-ink hover:text-primary-ink font-medium hover:underline cursor-pointer"
                >
                  {showFutureDeviceSchedules
                    ? 'Skrýt budoucí období'
                    : `Zobrazit i budoucí období (${futureUnpaidCount})`}
                </button>
              )}
              <span className="text-xs tabular-nums text-muted">
                Zobrazeno: {visibleDeviceSchedules.length} z {selectedDeviceSchedules.length}
              </span>
            </div>
          </div>

          <div className="px-3 py-2 border-b border-rule bg-surface-subtle">{methodFilter}</div>
          <div className="overflow-x-auto">
            <table className="data-table w-full text-left text-xs border-collapse">
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                <tr>
                  <SortableHeader label="Období" active={deviceScheduleSort.key === 'date'} direction={deviceScheduleSort.direction} onClick={() => toggleDeviceScheduleSort('date')} />
                  <th className="py-2 px-3 tabular-nums">Faktura / VS</th>
                  <SortableHeader label="Předepsáno" active={deviceScheduleSort.key === 'amount'} direction={deviceScheduleSort.direction} onClick={() => toggleDeviceScheduleSort('amount')} align="right" />
                  <th className="py-2 px-3 text-right">Uhrazeno</th>
                  <th className="py-2 px-3 text-right">Zbývá doplatit</th>
                  <th className="py-2 px-3">Splatnost</th>
                  <th className="py-2 px-3">Stav</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {visibleDeviceSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-muted font-sans">
                      Pro toto zařízení zatím nebyly vygenerovány žádné předpisy.
                    </td>
                  </tr>
                ) : (
                  visibleDeviceSchedules.map((sch) => {
                    const isFuture = sch.period !== 'ODKUP' && sch.period > currentMonthStr;
                    const isOverdue = sch.dueDate < today && isPayableSchedule(sch);
                    const isUnpaid = isPayableSchedule(sch);
                    const isPaid = isActuallyPaidSchedule(sch);
                    const scheduleAllocations = selectedDeviceAllocations.filter((allocation) => allocation.paymentScheduleId === sch.id && transactions.find(tx => tx.id === allocation.bankTransactionId)?.status !== 'cancelled');
                    const scheduleCustomer = customers.find((customer) => customer.id === sch.customerId);

                    return (
                      <React.Fragment key={sch.id}>
                      <tr
                        onClick={() => isPaid ? setExpandedScheduleId((id) => id === sch.id ? null : sch.id) : setSelectedScheduleId(sch.id)}
                        className={`hover:bg-surface-subtle cursor-pointer transition-colors ${
                          isFuture ? 'bg-surface-subtle/40' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-sans font-semibold text-ink">
                          <div className="flex items-center gap-1.5">
                            {isPaid && (expandedScheduleId === sch.id ? <ChevronDown className="w-3 h-3 text-muted" /> : <ChevronRight className="w-3 h-3 text-muted" />)}
                            <span>{formatScheduleLabel(sch, formatPeriod)}</span>
                            {isFuture && (
                              <span className="text-xs bg-surface-hover/80 text-ink-secondary px-1.5 py-0.2 rounded-sm font-sans font-normal">
                                Budoucí období
                              </span>
                            )}
                          </div>
                          {scheduleCustomer && (
                            <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(scheduleCustomer.id); }} className="mt-0.5 inline-flex max-w-44 truncate rounded bg-surface-raised px-1.5 py-0.5 text-xs font-medium text-ink-secondary hover:text-primary-ink" title={`Nájemce: ${scheduleCustomer.name}`}>
                              {scheduleCustomer.name}
                            </button>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-ink-secondary">{sch.invoiceNumber || sch.vs}</td>
                        <td className="py-1.5 px-3 text-right tabular-nums font-bold text-ink">{formatCurrency(sch.scheduledAmount)}</td>
                        <td className="py-1.5 px-3 text-right tabular-nums font-bold text-success">
                          {sch.paidAmount > 0 ? formatCurrency(sch.paidAmount) : '—'}
                        </td>
                        <td className={`py-1.5 px-3 text-right tabular-nums font-bold ${
                          isOverdue ? 'text-danger' : isFuture ? 'text-muted' : isUnpaid ? 'text-ink' : 'text-ink-secondary'
                        }`}>
                          {formatCurrency(sch.remainingAmount)}
                        </td>
                        <td className="py-1.5 px-3 text-ink-secondary">{formatDate(sch.dueDate)}</td>
                        <td className="py-1.5 px-3 font-sans">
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
                      {isPaid && expandedScheduleId === sch.id && (
                        <tr className="bg-surface-subtle/80">
                          <td colSpan={7} className="px-8 py-3 font-sans">
                            <div className="text-xs font-bold text-muted mb-2">Spárované bankovní transakce</div>
                            {scheduleAllocations.length === 0 ? <div className="text-xs text-muted">Detail historické transakce není dostupný.</div> : (
                              <div className="space-y-1.5">{scheduleAllocations.map((allocation) => {
                                const transaction = transactions.find((item) => item.id === allocation.bankTransactionId);
                                return <div key={allocation.id} className="grid grid-cols-3 gap-4 max-w-2xl p-2 bg-surface border border-rule rounded text-xs">
                                  <div><span className="block text-xs text-muted">Datum</span><strong className="tabular-nums">{formatDate(transaction?.date || allocation.allocatedAt)}</strong></div>
                                  <div><span className="block text-xs text-muted">Částka</span><strong className="tabular-nums text-success">{formatCurrency(allocation.amount)}</strong></div>
                                  <div><span className="block text-xs text-muted">Číslo transakce</span><strong className="tabular-nums">{allocation.receiptNumber || allocation.bankTransactionId}</strong></div>
                                </div>;
                              })}</div>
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
              Celkem zaúčtováno: <strong className="text-ink">{formatCurrency(totalPaidOnDevice)}</strong>
            </span>
          </div>

          <div className="px-3 py-2 border-b border-rule bg-surface-subtle">{methodFilter}</div>
          <div className="overflow-x-auto">
            <table className="data-table w-full text-left text-xs border-collapse">
              <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary sticky top-0 z-10 select-none">
                <tr>
                  <SortableHeader label="Datum úhrady" active={devicePaymentSort.key === 'date'} direction={devicePaymentSort.direction} onClick={() => toggleDevicePaymentSort('date')} />
                  <th className="py-2 px-3">Způsob</th>
                  <th className="py-2 px-3">Kód transakce</th>
                  <th className="py-2 px-3">Období</th>
                  <SortableHeader label="Částka" active={devicePaymentSort.key === 'amount'} direction={devicePaymentSort.direction} onClick={() => toggleDevicePaymentSort('amount')} align="right" />
                  <th className="py-2 px-3">Zpráva pro příjemce</th>
                  <th className="py-2 px-3 text-center w-44">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ink tabular-nums">
                {visibleDeviceAllocations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-muted font-sans">
                      Zatím nebyly zaevidovány žádné platby pro toto zařízení.
                    </td>
                  </tr>
                ) : (
                  visibleDeviceAllocations.map((alloc) => {
                    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                    const schedule = schedules.find((item) => item.id === alloc.paymentScheduleId);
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
                            onClick={() => { const data = generateReceiptData(alloc); if(data) setGlobalReceiptData(data); }}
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
                        <td className="py-2 px-3 font-sans text-ink-secondary">{schedule ? formatPeriod(schedule.period) : '—'}</td>
                        <td className={`py-2 px-3 text-right tabular-nums font-bold ${tx?.status === 'cancelled' ? 'text-danger' : 'text-success'}`}>
                          {formatCurrency(alloc.amount)}
                        </td>
                        <td className="py-2 px-3 font-sans text-ink-secondary text-xs">
                          {getPaymentDisplayNote(tx, alloc.note)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => { const data = generateReceiptData(alloc); if(data) setGlobalReceiptData(data); }}
                              className="p-1 text-muted hover:text-success hover:bg-success-soft rounded-sm transition-colors cursor-pointer"
                              title="Náhled dokladu / Tisk a stažení PDF"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={tx?.status === 'cancelled'}
                              onClick={() => setStornoAlloc(alloc)}
                              className={`inline-flex items-center gap-1 px-2 py-1 border rounded-sm transition-colors cursor-pointer text-xs font-bold font-sans ${isCash ? 'text-danger bg-danger-soft border-danger-border hover:bg-danger-soft' : 'text-warning bg-warning-soft border-warning-border hover:bg-warning-soft'}`}
                              title={isCash ? 'Účetně stornovat PPD' : 'Vrátit bankovní transakci k dořešení'}
                            >
                              {isCash ? <Trash2 className="w-3 h-3" /> : <Unlink className="w-3 h-3" />}
                              <span>{tx?.status === 'cancelled' ? 'Stornováno' : isCash ? 'Stornovat' : 'Odpárovat'}</span>
                            </button>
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

        {financeTab === 'rentals' && (
          <div className="panel overflow-hidden">
            <div className="section-heading p-4 border-b border-rule bg-surface-subtle">
              <h3 className="text-sm font-semibold text-ink">Historie nájemců zařízení</h3>
              <p className="mt-0.5 text-xs text-muted">Auditní časová osa všech pronájmů, od nejnovějšího.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-xs">
                <thead className="bg-surface-raised border-b border-rule text-ink-secondary">
                  <tr><th className="py-2 px-3">Období</th><th className="py-2 px-3">Nájemce</th><th className="py-2 px-3 text-right">Sjednaný nájem</th><th className="py-2 px-3 text-center">Dokumenty (Smlouvy, Protokoly)</th><th className="py-2 px-3">Stav</th></tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {isRentalHistoryLoading ? (
                    <tr><td colSpan={5} className="p-6"><Skeleton className="h-8 w-full" /></td></tr>
                  ) : rentalHistory.length === 0 ? (
                    <tr><td colSpan={5} className="p-8 text-center text-muted">Zařízení zatím nemá evidovanou historii pronájmů.</td></tr>
                  ) : rentalHistory.map((rental) => {
                    const isOngoing = rental.status === 'active';
                    return (
                    <tr key={rental.id} className="hover:bg-surface-subtle">
                      <td className="py-2.5 px-3 tabular-nums text-ink-secondary">
                        <div className="flex items-center gap-2"><span>{formatDate(rental.start_date)} až {rental.end_date ? formatDate(rental.end_date) : 'dosud'}</span></div>
                      </td>
                      <td className="py-2.5 px-3"><button type="button" onClick={() => navigateToCustomer(rental.customer_id)} className="font-bold text-primary-ink hover:underline">{rental.customer_name}</button></td>
                      <td className="py-2.5 px-3 text-right tabular-nums"><strong>{formatCurrency(rental.monthly_fee)}</strong><div className="text-xs text-muted">Uhrazeno celkem {formatCurrency(rental.total_paid)}</div></td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => setActiveRentalForDocs({ id: rental.id, customerId: rental.customer_id, customerName: rental.customer_name })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-primary-ink bg-primary-soft border border-primary rounded hover:bg-primary-soft hover:text-primary-ink transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Správa dokumentů
                        </button>
                      </td>
                      <td className="py-2.5 px-3">{isOngoing ? <Badge variant="success">Probíhající</Badge> : <Badge variant="neutral">Ukončeno</Badge>}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modals for Device Detail */}
        {terminatingDevice && (
          <TerminateLeaseModal
            device={terminatingDevice}
            isOpen={!!terminatingDevice}
            onClose={() => setTerminatingDevice(null)}
            onSuccess={(isBuyout) => {
              if (isBuyout) setStockTab('archived');
              else setStockTab('stock');
              setHistoryAttempt(value => value + 1);
            }}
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
            onSuccess={() => setStockTab('archived')}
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


        {/* Bezpečné odpárování účetní vazby */}
        {stornoAlloc && (
          <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div ref={stornoDialogRef} role="dialog" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-md overflow-hidden duration-150">
              <div className="p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2.5 rounded-full bg-warning-soft text-warning shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-ink">
                      {isCashStorno ? 'Stornovat PPD (Hotovost)?' : 'Odpárovat bankovní platbu?'}
                    </h3>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {isCashStorno ? (
                        <>Účetně se stornuje PPD ve výši <strong className="text-danger font-bold">{formatCurrency(stornoAlloc.amount)}</strong>. Doklad zůstane v auditní stopě jako stornovaný.</>
                      ) : (
                        <>Bankovní transakce ve výši <strong className="text-warning font-bold">{formatCurrency(stornoAlloc.amount)}</strong> zůstane zachována a vrátí se do stavu <strong>K vyřešení</strong>.</>
                      )} Předpis se přepočítá podle zbývajících úhrad.
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-surface-subtle border border-rule rounded text-xs space-y-1.5 font-sans">
                  <div className="flex justify-between text-ink-secondary">
                    <span>Číslo dokladu / ID:</span>
                    <span className="tabular-nums font-semibold text-ink">{stornoAlloc.receiptNumber || stornoAlloc.bankTransactionId || '—'}</span>
                  </div>
                  <div className="flex justify-between text-ink-secondary">
                    <span>Datum úhrady:</span>
                    <span className="tabular-nums text-ink">{formatDate(stornoAlloc.allocatedAt)}</span>
                  </div>
                  <div className="flex justify-between text-ink-secondary">
                    <span>Zařízení:</span>
                    <span className="font-semibold text-ink">{selectedDevice.name} ({selectedDevice.code})</span>
                  </div>
                  {stornoAlloc.note && (
                    <div className="flex justify-between text-ink-secondary pt-1 border-t border-rule">
                      <span>Poznámka:</span>
                      <span className="text-ink italic">{stornoAlloc.note}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 bg-surface-raised border-t border-rule flex items-center justify-end gap-2">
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
                    const success = isCashStorno
                      ? await cancelCashPayment(stornoAlloc.bankTransactionId)
                      : await unpairBankPayment(stornoAlloc.bankTransactionId);
                    if (success) setStornoAlloc(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-warning-solid hover:bg-warning-solid rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isCashStorno ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                  <span>{isCashStorno ? 'Potvrdit storno' : 'Potvrdit odpárování'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // List View (Table of all Devices)
  return (
    <div className="workspace-page">
      {/* Header bar with Quick Action */}
      <div className="page-heading">
        <div>
          <h2 className="page-title">
            <span>Evidence zařízení a správa skladu</span>
          </h2>
          <p className="page-description">
            Zařízení, jejich nájemci a platební historie na jednom místě.
          </p>
        </div>

        <button
          id="btn-add-device"
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary-hover text-on-solid font-medium rounded-control text-sm transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Přidat zařízení</span>
        </button>
      </div>

      {/* Compact KPI Summary Strip */}
      <div className="panel overflow-hidden">
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-rule">
          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <dt className="text-xs font-medium text-ink-secondary">Aktivní zařízení</dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-ink">{devices.filter(d => !isArchivedStatus(d)).length}</span>
              <span className="text-xs text-muted">v evidenci</span>
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <dt className="text-xs font-medium text-ink-secondary">V pronájmu</dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-primary-ink">{rentedCount}</span>
              <span className="text-xs font-medium tabular-nums text-ink-secondary">
                {formatCurrency(devices.filter(d => hasActiveTenant(d) && !isArchivedStatus(d)).reduce((sum, d) => sum + (d.monthlyRent || 0), 0))}/měs.
              </span>
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <dt className="text-xs font-medium text-ink-secondary">Skladem</dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-success">{stockCount}</span>
              <span className="text-xs text-muted">volné k pronájmu</span>
            </dd>
          </div>
          <div className="px-4 py-3 flex flex-col justify-between gap-1 bg-surface-subtle/40">
            <dt className="text-xs font-medium text-ink-secondary">Vyřazeno / Archiv</dt>
            <dd className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-ink">{archivedCount}</span>
              <span className="text-xs text-muted">mimo provoz</span>
            </dd>
          </div>
        </dl>
      </div>

      {/* Main Devices Panel: Unified Toolbar + Table */}
      <div className="panel overflow-hidden">
        <div className="p-3 border-b border-rule bg-surface-subtle/30 flex flex-col gap-2.5">
          {/* Quick Tabs: [Všechna zařízení] | [V pronájmu] | [Skladem] | [Vyřazená] */}
          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap">
            <button
              onClick={() => setStockTab('all')}
              aria-pressed={stockTab === 'all'}
              className={`flex items-center gap-1.5 cursor-pointer ${
                stockTab === 'all'
                  ? 'bg-primary-soft text-primary-ink font-semibold rounded-md px-2.5 py-1.5 text-xs transition-colors'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>Všechna aktivní ({devices.filter(d => !isArchivedStatus(d)).length})</span>
            </button>

            <button
              onClick={() => setStockTab('rented')}
              aria-pressed={stockTab === 'rented'}
              className={`flex items-center gap-1.5 cursor-pointer ${
                stockTab === 'rented'
                  ? 'bg-primary-soft text-primary-ink font-semibold rounded-md px-2.5 py-1.5 text-xs transition-colors'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>V pronájmu ({rentedCount})</span>
            </button>

            <button
              onClick={() => setStockTab('stock')}
              aria-pressed={stockTab === 'stock'}
              className={`flex items-center gap-1.5 cursor-pointer ${
                stockTab === 'stock'
                  ? 'bg-primary-soft text-primary-ink font-semibold rounded-md px-2.5 py-1.5 text-xs transition-colors'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors'
              }`}
            >
              <Warehouse className="w-3.5 h-3.5" />
              <span>Skladem ({stockCount})</span>
            </button>

            <button
              onClick={() => setStockTab('archived')}
              aria-pressed={stockTab === 'archived'}
              className={`flex items-center gap-1.5 cursor-pointer ${
                stockTab === 'archived'
                  ? 'bg-primary-soft text-primary-ink font-semibold rounded-md px-2.5 py-1.5 text-xs transition-colors'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archiv ({archivedCount})</span>
            </button>
          </div>

          {/* Filters Bar - 3 Elements */}
          <div className="grid w-full min-w-0 grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {/* 1. Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-3 top-2.5 pointer-events-none" />
              <input
                id="filter-device-search"
                aria-label="Hledat zařízení"
                type="text"
                placeholder="Hledat zařízení (název, kategorie)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full h-9 pl-8 pr-8 bg-surface border rounded-md focus:bg-surface focus:outline-hidden text-xs transition-colors ${
                  searchTerm
                    ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                    : 'border-rule text-ink focus:border-primary'
                }`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-2 p-0.5 text-ink-secondary hover:text-ink hover:bg-surface-hover/60 rounded-full transition-colors"
                  title="Zrušit vyhledávání" aria-label="Zrušit vyhledávání"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

          {/* 2. Customer Filter (Smart Combobox / Autocomplete) */}
          <div className="relative" ref={customerDropdownRef}>
            <div className="relative">
              <User className="w-3.5 h-3.5 text-ink-secondary absolute left-3 top-2.5 pointer-events-none" />
              <input
                id="filter-device-customer"
              aria-label="Filtrovat podle zákazníka"
                type="text"
                placeholder="Filtrovat dle zákazníka..."
                value={
                  isCustomerDropdownOpen
                    ? customerSearchInput
                    : selectedFilterCustomer
                    ? selectedFilterCustomer.name
                    : filterCustomer === '__UNASSIGNED__'
                    ? 'Skladem (bez zákazníka)'
                    : customerSearchInput
                }
                onChange={(e) => {
                  setCustomerSearchInput(e.target.value);
                  if (!isCustomerDropdownOpen) setIsCustomerDropdownOpen(true);
                }}
                onFocus={() => {
                  setIsCustomerDropdownOpen(true);
                }}
                className={`w-full h-9 pl-8 pr-8 bg-surface border rounded-md focus:bg-surface focus:outline-hidden text-xs transition-colors ${
                  filterCustomer
                    ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                    : 'border-rule text-ink focus:border-primary'
                }`}
              />
              {filterCustomer ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFilterCustomer('');
                    setCustomerSearchInput('');
                    setIsCustomerDropdownOpen(false);
                  }}
                  className="absolute right-2 top-2 p-0.5 text-ink-secondary hover:text-ink hover:bg-surface-hover/60 rounded-full transition-colors"
                  title="Zrušit filtr zákazníka"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary absolute right-2.5 top-2.5 pointer-events-none" />
              )}
            </div>

            {/* Floating Dropdown */}
            {isCustomerDropdownOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-surface shadow-lg ring-1 ring-rule rounded-md z-50 max-h-64 overflow-y-auto divide-y divide-rule">
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterCustomer('');
                      setCustomerSearchInput('');
                      setIsCustomerDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-subtle transition-colors ${
                      !filterCustomer ? 'bg-primary-soft/60 text-primary-ink font-semibold' : 'text-ink-secondary'
                    }`}
                  >
                    <span>Všichni zákazníci</span>
                    {!filterCustomer && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFilterCustomer('__UNASSIGNED__');
                      setCustomerSearchInput('');
                      setIsCustomerDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-subtle transition-colors ${
                      filterCustomer === '__UNASSIGNED__' ? 'bg-primary-soft/60 text-primary-ink font-semibold' : 'text-ink-secondary'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Box className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                      <span>Pouze skladem (bez zákazníka)</span>
                    </span>
                    {filterCustomer === '__UNASSIGNED__' && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink" />}
                  </button>
                </div>

                <div className="py-1">
                  {filteredCustomerOptions.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-ink-secondary italic">
                      Žádný zákazník nenalezen
                    </div>
                  ) : (
                    filteredCustomerOptions.map((c) => {
                      const isSelected = filterCustomer === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setFilterCustomer(c.id);
                            setCustomerSearchInput('');
                            setIsCustomerDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs hover:bg-surface-subtle transition-colors flex items-center justify-between gap-2 ${
                            isSelected ? 'bg-primary-soft/80 text-primary-ink font-semibold' : 'text-ink'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-ink truncate">{c.name}</div>
                            <div className="text-xs text-muted tabular-nums truncate mt-0.5">
                              {c.phone ? `${c.phone}` : ''}
                              {c.phone && c.email ? '; ' : ''}
                              {c.email || ''}
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Device Type Filter (Smart Combobox / Autocomplete) */}
          <div className="relative" ref={typeDropdownRef}>
            <div className="relative">
              <Layers className="w-3.5 h-3.5 text-ink-secondary absolute left-3 top-2.5 pointer-events-none" />
              <input
                id="filter-device-type"
              aria-label="Filtrovat podle typu zařízení"
                type="text"
                placeholder="Typ zařízení..."
                value={
                  isTypeDropdownOpen
                    ? typeSearchInput
                    : filterType
                    ? filterType
                    : typeSearchInput
                }
                onChange={(e) => {
                  setTypeSearchInput(e.target.value);
                  if (!isTypeDropdownOpen) setIsTypeDropdownOpen(true);
                }}
                onFocus={() => {
                  setIsTypeDropdownOpen(true);
                }}
                className={`w-full h-9 pl-8 pr-8 bg-surface border rounded-md focus:bg-surface focus:outline-hidden text-xs transition-colors ${
                  filterType
                    ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                    : 'border-rule text-ink focus:border-primary'
                }`}
              />
              {filterType ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFilterType('');
                    setTypeSearchInput('');
                    setIsTypeDropdownOpen(false);
                  }}
                  className="absolute right-2 top-2 p-0.5 text-ink-secondary hover:text-ink hover:bg-surface-hover/60 rounded-full transition-colors"
                  title="Zrušit filtr typu" aria-label="Zrušit filtr typu"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary absolute right-2.5 top-2.5 pointer-events-none" />
              )}
            </div>

            {/* Floating Dropdown */}
            {isTypeDropdownOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-surface shadow-lg ring-1 ring-rule rounded-md z-50 max-h-64 overflow-y-auto divide-y divide-rule">
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterType('');
                      setTypeSearchInput('');
                      setIsTypeDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-subtle transition-colors ${
                      !filterType ? 'bg-primary-soft/60 text-primary-ink font-semibold' : 'text-ink-secondary'
                    }`}
                  >
                    <span>Všechny typy zařízení</span>
                    {!filterType && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink" />}
                  </button>
                </div>

                <div className="py-1">
                  {filteredTypeOptions.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-ink-secondary italic">
                      Žádný typ nenalezen
                    </div>
                  ) : (
                    filteredTypeOptions.map((t) => {
                      const isSelected = filterType === t;
                      const countForType = devices.filter((d) => d.type === t).length;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setFilterType(t);
                            setTypeSearchInput('');
                            setIsTypeDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs hover:bg-surface-subtle transition-colors flex items-center justify-between gap-2 ${
                            isSelected ? 'bg-primary-soft/80 text-primary-ink font-semibold' : 'text-ink'
                          }`}
                        >
                          <div className="font-medium text-ink">{t}</div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-ink-secondary tabular-nums">{countForType} ks</span>
                            {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink shrink-0" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
          </div>

          {hasActiveFilters && (
            <div className="flex items-center justify-between pt-2 border-t border-rule text-xs">
              <span className="text-muted text-xs">
                Nalezeno {filteredDevices.length} z {devices.length} zařízení
              </span>
              <button
                onClick={handleResetFilters}
                className="flex items-center gap-1 text-ink-secondary hover:text-primary-ink font-semibold text-xs"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Resetovat filtry</span>
              </button>
            </div>
          )}
        </div>

        {/* Main Devices Table */}
        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-xs border-collapse">
            <thead className="bg-surface-subtle/60 border-b border-rule">
              <tr>
                <SortableHeader label="Zařízení" active={deviceSort?.key === 'name'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('name')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <SortableHeader label="Typ" active={deviceSort?.key === 'type'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('type')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <SortableHeader label="Zákazník" active={deviceSort?.key === 'customer'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('customer')} paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <SortableHeader label="Měsíční nájem" active={deviceSort?.key === 'rent'} direction={deviceSort?.direction ?? 'asc'} onClick={() => toggleDeviceSort('rent')} align="right" paddingClassName="px-4 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <th className="px-4 py-2.5 text-xs font-semibold text-ink-secondary">Splatnost</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-ink-secondary">Stav</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-surface-subtle transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-3 w-20" />
                      </div>
                    </td>
                    <td className="py-2.5 px-4"><Skeleton className="h-5 w-24 rounded-full" /></td>
                    <td className="py-2.5 px-4"><Skeleton className="h-4 w-28" /></td>
                    <td className="py-2.5 px-4 text-right"><Skeleton className="h-4 w-16 ml-auto" /></td>
                    <td className="py-2.5 px-4"><Skeleton className="h-4 w-12" /></td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-3 justify-end">
                        <Skeleton className="h-5 w-20 rounded-full" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : filteredDevices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted font-sans">
                    <EmptyState onCreate={() => setIsAddModalOpen(true)}>Nenalezena žádná zařízení vyhovující zadaným filtrům.</EmptyState>
                  </td>
                </tr>
              ) : (
                paginatedDevices.map((d) => {
                  const cust = customers.find((c) => c.id === d.customerId);
                  const isStock = isEffectiveAvailable(d);
                  const isArchived = isArchivedStatus(d);
                  const isRented = hasActiveTenant(d);

                  return (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedDeviceId(d.id)}
                      className={`group cursor-pointer border-b border-rule transition-colors ${
                        isArchived
                          ? 'hover:bg-danger-soft/50 opacity-70'
                          : 'hover:bg-surface-subtle/80'
                      }`}
                    >
                      {/* Zařízení */}
                      <td className="py-2.5 px-4 font-semibold text-sm text-ink group-hover:text-primary-ink">
                        <button type="button" onClick={event => { event.stopPropagation(); setSelectedDeviceId(d.id); }} className="text-left focus:underline">{d.name}</button>
                        {!isStock && !isArchived && (
                          <div className="text-xs text-ink-secondary tabular-nums font-normal mt-0.5">
                            <span>VS: {d.vs || '—'}</span>
                          </div>
                        )}
                      </td>

                      {/* Typ */}
                      <td className="py-2.5 px-4 text-ink-secondary font-medium text-xs">
                        {d.type}
                      </td>

                      {/* Zákazník */}
                      <td className="py-2.5 px-4 font-medium">
                        {isArchived ? (
                          <span className="text-danger text-xs font-semibold">
                            {d.archiveReason === 'sold_to_customer' ? 'Prodáno' :
                             d.archiveReason === 'scrapped_damage' ? 'Vyřazeno – poškození' :
                             d.archiveReason === 'lost' ? 'Ztráta' : 'Vyřazeno'}
                          </span>
                        ) : isRented && cust ? (
                          <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(cust.id); }} className="text-ink hover:text-primary-ink hover:underline font-semibold text-sm">
                            {cust.name}
                          </button>
                        ) : isStock ? (
                          <span className="text-muted font-sans font-normal text-xs">Volné k pronájmu</span>
                        ) : (
                          <span className="text-muted font-sans font-normal text-xs">Neuvedeno</span>
                        )}
                      </td>

                      {/* Měsíční nájem */}
                      <td className="py-2.5 px-4 text-right font-medium text-ink tabular-nums">
                        {!isRented || isArchived ? (
                          <span className="text-muted font-sans font-normal text-xs">Neuvedeno</span>
                        ) : (
                          <span className="font-semibold text-sm">{formatCurrency(d.monthlyRent)}</span>
                        )}
                      </td>

                      {/* Splatnost v měsíci */}
                      <td className="py-2.5 px-4 tabular-nums">
                        {!isRented || isArchived ? (
                          <span className="text-ink-secondary font-sans font-normal text-xs">Neuvedeno</span>
                        ) : (
                          <span className="text-ink-secondary font-medium text-xs">{d.dueDay || d.paymentDay || 15}. den</span>
                        )}
                      </td>

                      {/* Stav */}
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-between gap-3">
                          <StatusBadge
                            type="device"
                            status={
                              isRented ? 'in_rental' :
                              isStock ? 'in_stock' :
                              d.status === 'archived' ? 'archived' :
                              d.status === 'sold' ? 'sold' :
                              d.status === 'Aktivní' ? 'V pronájmu' : d.status
                            }
                          />
                          <ChevronRight className="w-4 h-4 text-faint group-hover:text-ink-secondary group-hover:translate-x-0.5 transition-colors ml-auto" />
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
          totalItems={filteredDevices.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="zařízení"
        />
      </div>

      {/* Modals */}
      <AddDeviceModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      {terminatingDevice && (
        <TerminateLeaseModal
          device={terminatingDevice}
          isOpen={!!terminatingDevice}
          onClose={() => setTerminatingDevice(null)}
          onSuccess={(isBuyout) => {
            if (isBuyout) setStockTab('archived');
            else setStockTab('stock');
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
          onSuccess={() => setStockTab('archived')}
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
    </div>
  );
};
