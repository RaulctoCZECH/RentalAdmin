import React, { useState, useMemo, useEffect } from 'react';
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
  Upload,
  Filter,
  Printer,
  X,
  WalletCards,
  ShieldCheck
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { EditCustomerModal } from '../modals/EditCustomerModal';
import { AssignDeviceToCustomerModal } from '../modals/AssignDeviceToCustomerModal';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { TerminateLeaseModal } from '../modals/TerminateLeaseModal';
import { AddDocumentModal } from '../modals/AddDocumentModal';
import { Device, Customer, CustomerDocument, PaymentAllocation, DocumentType, CreditLedgerEntry } from '../../types';
import { apiClient } from '../../api/client';
import { calculateCustomerDebt } from '../../utils/financeUtils';
import { Skeleton } from '../ui/Skeleton';

export const CustomersView: React.FC = () => {
  const {
    isLoading,
    customers,
    devices,
    schedules,
    allocations,
    transactions,
    selectedCustomerId,
    customerScheduleFilter,
    setSelectedCustomerId,
    setSelectedScheduleId,
    navigateToDevice,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    selectedPeriod,
    addAssociatedAccount,
    removeAssociatedAccount,
    refundCustomerCredit,
    addCustomerDocument,
    removeCustomerDocument,
    setGlobalReceiptData,
    stornoPaymentAllocation
  } = useApp();

  // Quick Tab Filter: [Všichni] | [Pouze dlužníci] | [Aktivní] | [Archiv]
  const [customerTab, setCustomerTab] = useState<'all' | 'debt' | 'active' | 'archived'>('all');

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

  // Counts for header summary & quick tabs
  const { debtCount, overdueCount, inTermCount, paidCount } = useMemo(() => {
    let debt = 0;
    let overdue = 0;
    let inTerm = 0;
    let paid = 0;

    customers.forEach((c) => {
      const debtInfo = calculateCustomerDebt(c.id, schedules, selectedPeriod);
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

    return { debtCount: debt, overdueCount: overdue, inTermCount: inTerm, paidCount: paid };
  }, [customers, schedules, selectedPeriod]);

  // Detail view modals
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Customer | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [cashModalInitialScheduleId, setCashModalInitialScheduleId] = useState<string | null>(null);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);
  const [terminatingDevice, setTerminatingDevice] = useState<Device | null>(null);
  const [isAddDocumentModalOpen, setIsAddDocumentModalOpen] = useState(false);
  const [financeTab, setFinanceTab] = useState<'schedules' | 'payments' | 'credit'>('schedules');
  const [expandedScheduleId, setExpandedScheduleId] = useState<string | null>(null);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [accountDraft, setAccountDraft] = useState({ account: '', note: '' });
  const [isAccountSaving, setIsAccountSaving] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundAccountId, setRefundAccountId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  useEffect(() => {
    setFinanceTab('schedules');
    setExpandedScheduleId(null);
    setCreditLedger([]);
  }, [selectedCustomerId]);

  useEffect(() => {
    if (!selectedCustomerId || financeTab !== 'credit') return;
    apiClient.customers.getCreditLedger(selectedCustomerId)
      .then(setCreditLedger)
      .catch(() => setCreditLedger([]));
  }, [selectedCustomerId, financeTab]);

  // Detail view device tabs: 'active' | 'terminated'
  const [deviceTab, setDeviceTab] = useState<'active' | 'terminated'>('active');

  // Detail view schedule history filters & pagination
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<string>('all');
  const [showFutureCustomerSchedules, setShowFutureCustomerSchedules] = useState(false);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(10);

  useEffect(() => {
    setHistoryStatusFilter(customerScheduleFilter);
  }, [selectedCustomerId, customerScheduleFilter]);

  // Reset history pagination on filter or customer change
  useEffect(() => {
    setHistoryPage(1);
  }, [historyStatusFilter, historyPeriodFilter, selectedCustomerId, showFutureCustomerSchedules]);

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchesName = (c.name || '').toLowerCase().includes(q);
        const matchesAddress = (c.address || c.street || c.city || '').toLowerCase().includes(q);
        const matchesPhone = (c.phone || '').toLowerCase().includes(q);
        const matchesEmail = (c.email || '').toLowerCase().includes(q);
        const matchesBank = c.bankAccounts
          ? c.bankAccounts.some((account) => (typeof account === 'string' ? account : account.account).toLowerCase().includes(q))
          : (c.bankAccount ? c.bankAccount.includes(q) : false);
        const matchesVs = (c.variableSymbol || '').toLowerCase().includes(q);
        if (!matchesName && !matchesAddress && !matchesPhone && !matchesEmail && !matchesBank && !matchesVs) return false;
      }

      if (filterStatus) {
        const custStatus = c.status || 'active';
        if (filterStatus === 'active' && custStatus !== 'active') return false;
        if (filterStatus === 'inactive' && custStatus !== 'inactive') return false;
        if (filterStatus === 'paused' && custStatus !== 'paused') return false;
      }

      const today = new Date().toLocaleDateString('en-CA');
      const custSchedules = schedules.filter((s) => s.customerId === c.id);
      const totalDebt = custSchedules
        .filter((s) => s.status !== 'paid' && s.remainingAmount > 0 && s.dueDate < today)
        .reduce((sum, s) => sum + s.remainingAmount, 0);

      if (customerTab === 'debt' && totalDebt === 0) return false;
      if (customerTab === 'active' && (c.status !== 'active' || c.isArchived)) return false;
      if (customerTab === 'archived' && !c.isArchived && c.status !== 'inactive') return false;

      return true;
    });
  }, [customers, schedules, searchTerm, filterStatus, customerTab]);

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  // Selected customer for Detail View
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);

  // Active vs Terminated devices for the customer
  const activeCustomerDevices = useMemo(() => {
    if (!selectedCustomer) return [];
    return devices.filter(
      (d) => d.customerId === selectedCustomer.id && d.status === 'rented'
    );
  }, [selectedCustomer, devices]);

  const terminatedCustomerDevices = useMemo(() => {
    if (!selectedCustomer) return [];
    return devices.filter((d) => {
      // Either explicitly marked Ukončené with this customer, or has return date / previous rental history
      const isExplicitTerminated = d.customerId === selectedCustomer.id && d.status === 'Ukončené';
      const hasHistoryForCust = schedules.some((s) => s.customerId === selectedCustomer.id && s.deviceId === d.id);
      const isReturnedWithHistory = hasHistoryForCust && (d.status === 'in_stock' || d.status === 'Skladem' || !d.customerId);
      const isPreviousCust = d.previousCustomerId === selectedCustomer.id && (d.status === 'in_stock' || d.status === 'Skladem' || !d.customerId);
      return isExplicitTerminated || (isReturnedWithHistory && d.customerId !== selectedCustomer.id) || isPreviousCust;
    });
  }, [selectedCustomer, devices, schedules]);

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
      const year = s.period.split('-')[0];
      if (year) set.add(year);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [customerSchedules]);

  // Filtered schedules according to selected status & period/year
  const currentMonthStr = useMemo(() => new Date().toLocaleDateString('en-CA').slice(0, 7), []);

  const futureCustomerUnpaidCount = useMemo(() => {
    return customerSchedules.filter(
      (s) => s.period > currentMonthStr && s.paidAmount === 0 && !s.isPrepaid
    ).length;
  }, [customerSchedules, currentMonthStr]);

  const filteredCustomerSchedules = useMemo(() => {
    return customerSchedules.filter((s) => {
      // Future periods handling: hide unallocated future schedules by default unless user opted in or selected period
      if (s.period > currentMonthStr && historyPeriodFilter === 'all' && !showFutureCustomerSchedules) {
        if (!(s.paidAmount > 0 || s.isPrepaid || s.status === 'prepaid')) {
          return false;
        }
      }

      // Status filter
      if (historyStatusFilter === 'unpaid') {
        if (s.status === 'paid' || s.remainingAmount <= 0) return false;
      } else if (historyStatusFilter === 'paid') {
        if (s.status !== 'paid' && s.remainingAmount > 0) return false;
      }

      // Period / Year filter
      if (historyPeriodFilter !== 'all') {
        if (historyPeriodFilter.includes('-')) {
          // Specific month
          if (s.period !== historyPeriodFilter) return false;
        } else {
          // Specific year
          if (!s.period.startsWith(historyPeriodFilter)) return false;
        }
      }

      return true;
    });
  }, [customerSchedules, historyStatusFilter, historyPeriodFilter, showFutureCustomerSchedules, currentMonthStr]);

  const paginatedCustomerSchedules = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return filteredCustomerSchedules.slice(start, start + historyPageSize);
  }, [filteredCustomerSchedules, historyPage, historyPageSize]);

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
      totalAmount: alloc.amount,
      cashierName: tx?.cashierName || currentUser?.fullName || 'Uživatel',
      payerName: cust?.name || tx?.counterAccountName || 'Plátce / Zákazník',
      payerIc: cust?.ic,
      payerAddress: cust?.street ? `${cust.street}, ${cust.city}` : (cust?.city ? cust.city : undefined),
      purpose: alloc.note || tx?.message || `Úhrada nájemného (${sch ? formatPeriod(sch.period) : ''}) - ${dev?.name || 'Zařízení'}`,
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
          amount: alloc.amount,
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
        id: 'acc-primary',
        accountNumber: selectedCustomer.bankAccount,
        payerName: selectedCustomer.name,
        verificationSource: 'manual',
        removable: false,
      });
    }

    return list;
  }, [selectedCustomer]);

  // Customer documents handlers
  const handleDownloadCustomerDoc = (doc: CustomerDocument) => {
    if (doc.fileUrl) {
      const a = document.createElement('a');
      a.href = doc.fileUrl;
      a.download = doc.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      const content = `Dokument: ${doc.name}\nZákazník: ${selectedCustomer?.name}\nTyp: ${doc.type}\nDatum nahrání: ${doc.uploadDate}`;
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name.endsWith('.pdf') ? doc.name.replace('.pdf', '.txt') : doc.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const handleUploadCustomerDoc = (file: File, type: DocumentType, rentalId?: string) => {
    if (!selectedCustomer) return;

    if (file.size > 10 * 1024 * 1024) {
      alert('Soubor je příliš velký (max. 10 MB)');
      return;
    }

    const formatSize = (bytes: number) => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const reader = new FileReader();
    reader.onload = () => {
      // Find the device associated with this rental to extract name if needed
      const deviceName = rentalId ? devices.find(d => d.rentalId === rentalId || d.id === rentalId)?.name : undefined;
      addCustomerDocument(selectedCustomer.id, {
        name: file.name,
        size: formatSize(file.size),
        fileUrl: typeof reader.result === 'string' ? reader.result : undefined,
        type,
        deviceId: rentalId, // Map rentalId to legacy deviceId field
        deviceName
      });
      setIsAddDocumentModalOpen(false);
      setSuccessFeedback('Dokument byl úspěšně nahrán.');
      setTimeout(() => setSuccessFeedback(null), 4000);
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteCustomerDoc = (docId: string, docName: string) => {
    if (!selectedCustomer) return;
    if (window.confirm(`Opravdu chcete smazat dokument "${docName}"?`)) {
      removeCustomerDocument(selectedCustomer.id, docId);
    }
  };

  // If a customer is selected, render DETAIL ZÁKAZNÍKA
  if (selectedCustomer) {
    const today = new Date().toLocaleDateString('en-CA');
    const totalMonthlyRent = activeCustomerDevices.reduce((sum, d) => sum + d.monthlyRent, 0);

    // Celkový dluh: POUZE neuhrazené předpisy se splatností < dnes
    const totalDebt = customerSchedules
      .filter((s) => s.status !== 'paid' && s.remainingAmount > 0 && s.dueDate < today)
      .reduce((sum, s) => sum + s.remainingAmount, 0);

    // K úhradě (předpisy na aktuální měsíc, které dosud nejsou po splatnosti)
    const unpaidCount = customerSchedules.filter(
      (s) => s.status !== 'paid' && s.remainingAmount > 0 && s.dueDate < today
    ).length;

    const paidCount = customerSchedules.filter(
      (s) => s.status === 'paid' || s.remainingAmount === 0
    ).length;

    return (
      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        {/* Top Navigation Bar & Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <button
            onClick={() => setSelectedCustomerId(null)}
            className="self-start flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 px-3 py-1.5 rounded transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zpět na seznam zákazníků</span>
          </button>

          {/* Action Buttons in Header */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Upravit údaje */}
            <button
              onClick={() => {
                setCustomerToEdit(selectedCustomer);
                setIsEditModalOpen(true);
              }}
              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 hover:text-slate-900 rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <Edit className="w-3.5 h-3.5 text-slate-500" />
              <span>Upravit údaje</span>
            </button>

            {/* Přiřadit zařízení ze skladu */}
            <button
              onClick={() => setIsAssignModalOpen(true)}
              className="px-3 py-1.5 bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 hover:text-blue-800 rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>Přiřadit zařízení ze skladu</span>
            </button>

            {/* Přijmout hotovost */}
            <button
              onClick={() => {
                setCashModalInitialScheduleId(null);
                setIsCashModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <Banknote className="w-4 h-4" />
              <span>Přijmout hotovost</span>
            </button>
          </div>
        </div>

        {/* Success Feedback Banner with Quick Action */}
        {successFeedback && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-sm text-emerald-900 text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successFeedback}</span>
            </div>
            <button
              onClick={() => setIsAssignModalOpen(true)}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold transition-colors flex items-center gap-1.5 self-start sm:self-auto shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Přiřadit zařízení ze skladu</span>
            </button>
          </div>
        )}

        {/* Customer Overview Card */}
        <div className="bg-white p-4 rounded-sm border border-slate-200 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 uppercase tracking-wider">
                <User className="w-3.5 h-3.5" />
                <span>Karta klienta</span>
                <span className="text-slate-700">•</span>
                <span className="font-mono text-slate-500">ID: {selectedCustomer.id}</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-3">
                {selectedCustomer.name}
                {Number(selectedCustomer.creditBalance) > 0 && (
                  <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-lg text-xs font-semibold">
                    Kredit: {formatCurrency(Number(selectedCustomer.creditBalance))}
                  </span>
                )}
              </h2>
              <div className="flex items-center gap-2 pt-0.5">
                <StatusBadge type="customer" status={selectedCustomer.status ?? 'active'} />
                <span className="text-[11px] text-slate-500 font-mono">
                  {selectedCustomer.phone}
                </span>
              </div>
            </div>

            {/* Four primary customer KPIs */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 w-full lg:w-auto text-xs">
              <div className="min-w-36 bg-slate-50 px-3 py-2 rounded border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-semibold">Aktivních zařízení</span>
                <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">{activeCustomerDevices.length} ks</span>
              </div>
              <div className="min-w-36 bg-blue-50/60 px-3 py-2 rounded border border-blue-100">
                <span className="text-slate-500 block text-[10px] uppercase font-semibold">Měsíční nájem celkem</span>
                <span className="text-sm font-bold text-blue-700 font-mono tabular-nums">{formatCurrency(totalMonthlyRent)}</span>
              </div>
              <div className="min-w-36 bg-rose-50/50 px-3 py-2 rounded border border-rose-100">
                <span className="text-slate-500 block text-[10px] uppercase font-semibold">Celkový dluh</span>
                <span className={`text-sm font-bold font-mono tabular-nums ${totalDebt > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                  {formatCurrency(totalDebt)}
                </span>
              </div>
              <div className="min-w-44 bg-emerald-50/60 px-3 py-2 rounded border border-emerald-200">
                <span className="text-emerald-800 block text-[10px] uppercase font-semibold">Zůstatek kreditu (přeplatky)</span>
                <span className={`text-sm font-bold font-mono tabular-nums ${Number(selectedCustomer.creditBalance) > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {Number(selectedCustomer.creditBalance) > 0 ? '+' : ''}{formatCurrency(Number(selectedCustomer.creditBalance || 0))}
                </span>
                {Number(selectedCustomer.creditBalance) > 0 && (
                  <button type="button" onClick={() => {
                    setRefundAmount(String(Number(selectedCustomer.creditBalance)));
                    setRefundAccountId(allCustomerAccounts.find((account) => account.removable)?.id || '');
                    setShowRefundModal(true);
                  }} className="block mt-1 text-[10px] font-bold text-emerald-800 hover:underline">
                    Vrátit přeplatek na účet
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 3 Columns: Kontaktní a fakturační údaje, Dokumenty a smlouvy, Bankovní účty */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 text-xs">
            {/* Box 1: KONTAKTNÍ ÚDAJE & ADRESA */}
            <div className="p-3 bg-slate-50/80 rounded-sm border border-slate-200 flex flex-col justify-between space-y-2.5">
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Building className="w-3 h-3 text-slate-500" /> Kontaktní údaje & adresa
                </div>

                <div className="space-y-1.5 text-slate-800">
                  {/* Adresa sídla */}
                  <div className="flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-tight">
                        {selectedCustomer.street || [selectedCustomer.city, selectedCustomer.zip].filter(Boolean).join(', ') || 'Adresa sídla neuvedena'}
                      </div>
                      {selectedCustomer.city && selectedCustomer.street && (
                        <div className="text-slate-500 text-[11px] leading-tight">
                          {[selectedCustomer.city, selectedCustomer.zip].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Kontaktní osoba */}
                  {selectedCustomer.contactPerson && (
                    <div className="flex items-center gap-1.5 text-slate-800">
                      <User className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span className="font-medium text-slate-800 text-[11px] truncate">
                        {selectedCustomer.contactPerson}
                      </span>
                    </div>
                  )}

                  {/* Telefon */}
                  {selectedCustomer.phone && (
                    <div className="flex items-center gap-1.5 text-slate-900 font-mono font-semibold text-[11px]">
                      <Phone className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>{selectedCustomer.phone}</span>
                    </div>
                  )}

                  {/* E-mail */}
                  {selectedCustomer.email && (
                    <div className="flex items-center gap-1.5 text-slate-700 font-mono text-[11px] truncate">
                      <Mail className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <a
                        href={`mailto:${selectedCustomer.email}`}
                        className="text-blue-700 hover:underline truncate"
                      >
                        {selectedCustomer.email}
                      </a>
                    </div>
                  )}

                  {/* Interní poznámka */}
                  {selectedCustomer.note && (
                    <div className="text-[10px] text-slate-600 italic bg-white/80 p-1.5 rounded border border-slate-200/70 mt-1">
                      "{selectedCustomer.note}"
                    </div>
                  )}
                </div>
              </div>

              {/* Kompaktní spodní patičkový řádek */}
              <div className="pt-2 border-t border-slate-200 flex items-center justify-end text-[10px] text-slate-500">
                <div>
                  Zákazníkem od: <strong className="font-mono text-slate-700">{formatDate(selectedCustomer.createdAt)}</strong>
                </div>
              </div>
            </div>

            {/* Box 2: DOKUMENTY A SMLOUVY */}
            <div className="p-3 bg-slate-50/80 rounded-sm border border-slate-200 flex flex-col justify-between space-y-2">
              <div className="space-y-2">
                {/* Hlavička dlaždice */}
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-blue-600" />
                    <span>Dokumenty a smlouvy</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800 text-[10px] font-mono font-bold">
                      {(selectedCustomer.documents || []).length}
                    </span>
                  </div>

                  {/* Tlačítko + Nahrát */}
                  <button
                    type="button"
                    onClick={() => setIsAddDocumentModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-slate-300 hover:border-blue-500 hover:text-blue-700 text-slate-700 rounded text-[11px] font-semibold transition-colors shadow-2xs"
                    title="Nahrát obecný dokument nebo smlouvu"
                  >
                    <Upload className="w-3 h-3 text-blue-600" />
                    <span>+ Nahrát</span>
                  </button>
                </div>

                {/* Seznam dokumentů zákazníka */}
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-2 thin-scrollbar">
                  {(!selectedCustomer.documents || selectedCustomer.documents.length === 0) ? (
                    <div className="py-5 px-3 text-center bg-white rounded border border-dashed border-slate-200 text-slate-600">
                      <FileText className="w-5 h-5 text-slate-700 mx-auto mb-1" />
                      <p className="text-[11px]">Zatím nebyly nahrány žádné smlouvy ani předávací protokoly.</p>
                    </div>
                  ) : (
                    selectedCustomer.documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 p-1.5 bg-white border border-slate-200 rounded text-xs hover:border-slate-300 transition-colors shadow-2xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div className="p-1 bg-blue-50 text-blue-600 rounded shrink-0">
                            <FileText className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 text-xs truncate max-w-full" title={doc.name}>
                              {doc.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5 font-mono">
                              <span className="shrink-0">{doc.size || '150 kB'}</span>
                              <span className="shrink-0">•</span>
                              <span className="shrink-0">{formatDate(doc.uploadDate)}</span>
                              <span className="shrink-0">•</span>
                              <span className="shrink-0 font-sans font-medium text-slate-700">
                                {doc.type === 'contract' ? 'Smlouva' :
                                 doc.type === 'handover_protocol' ? 'Předávací protokol' :
                                 doc.type === 'return_protocol' ? 'Protokol o vrácení' :
                                 doc.type === 'purchase_agreement' ? 'Odkup' : 'Ostatní'}
                              </span>
                              {doc.deviceName && (
                                <>
                                  <span className="shrink-0">•</span>
                                  <span
                                    className="bg-slate-100 text-slate-700 px-1 py-0.2 rounded font-sans font-medium text-[9px] truncate max-w-[120px]"
                                    title={doc.deviceName}
                                  >
                                    {doc.deviceName}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 ml-1">
                          <button
                            type="button"
                            onClick={() => handleDownloadCustomerDoc(doc)}
                            className="p-1 text-slate-500 hover:text-blue-700 hover:bg-slate-100 rounded transition-colors shrink-0"
                            title="Stáhnout dokument"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomerDoc(doc.id, doc.name)}
                            className="p-1 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors shrink-0"
                            title="Smazat dokument"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-1.5 border-t border-slate-200 text-[9px] text-slate-500">
                Protokoly ze zařízení jsou automaticky synchronizovány do této karty.
              </div>
            </div>

            {/* Box 3: BANKOVNÍ ÚČTY PRO PÁROVÁNÍ */}
            <div className="space-y-2 p-3 bg-blue-50/40 rounded-sm border border-blue-200/60 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <CreditCard className="w-3 h-3 text-blue-600" /> Bankovní účty pro párování
                  </div>
                  <button type="button" onClick={() => setShowAddAccount((value) => !value)} className="text-[10px] font-bold text-blue-700 hover:text-blue-900">
                    + Přidat účet
                  </button>
                </div>

                {showAddAccount && (
                  <form className="p-2 bg-white border border-blue-200 rounded space-y-1.5" onSubmit={async (event) => {
                    event.preventDefault();
                    if (!accountDraft.account.trim()) return;
                    setIsAccountSaving(true);
                    try {
                      await addAssociatedAccount(selectedCustomer.id, { accountNumber: accountDraft.account, payerName: accountDraft.note || selectedCustomer.name });
                      setAccountDraft({ account: '', note: '' });
                      setShowAddAccount(false);
                    } finally { setIsAccountSaving(false); }
                  }}>
                    <input required value={accountDraft.account} onChange={(event) => setAccountDraft((draft) => ({ ...draft, account: event.target.value }))} placeholder="123456789/0100 nebo IBAN" className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-[11px] focus:border-blue-500 focus:outline-hidden" />
                    <div className="flex gap-1.5">
                      <input value={accountDraft.note} onChange={(event) => setAccountDraft((draft) => ({ ...draft, note: event.target.value }))} placeholder="Majitel / poznámka" className="min-w-0 flex-1 px-2 py-1 border border-slate-300 rounded text-[11px] focus:border-blue-500 focus:outline-hidden" />
                      <button disabled={isAccountSaving} className="px-2 py-1 bg-blue-600 text-white rounded text-[10px] font-bold disabled:opacity-50">Uložit</button>
                    </div>
                  </form>
                )}

                {/* Unified Bank Accounts list */}
                <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                  {allCustomerAccounts.length === 0 ? (
                    <div className="text-slate-600 italic text-[11px] py-1">
                      Nejsou evidovány žádné bankovní účty.
                    </div>
                  ) : (
                    allCustomerAccounts.map((acc, idx) => (
                      <div
                        key={acc.id || `acc-${idx}`}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-800"
                      >
                        <CreditCard className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="font-mono font-semibold text-slate-900 text-xs shrink-0">
                          {acc.accountNumber}
                        </span>
                        <div className="min-w-0 flex-1">
                          {acc.payerName && <div className="text-slate-700 text-[10px] truncate">{acc.payerName}</div>}
                          <div className={`inline-flex items-center gap-1 text-[9px] font-semibold ${acc.verificationSource === 'automatic' ? 'text-emerald-700' : 'text-slate-500'}`}>
                            {acc.verificationSource === 'automatic' && <ShieldCheck className="w-2.5 h-2.5" />}
                            {acc.verificationSource === 'automatic' ? 'Automaticky ověřeno' : 'Přidáno ručně'}
                          </div>
                        </div>
                        {acc.removable && (
                          <button type="button" title="Odebrat účet z párování" onClick={async () => {
                            if (window.confirm(`Odebrat účet ${acc.accountNumber} z párování?`)) await removeAssociatedAccount(selectedCustomer.id, acc.id);
                          }} className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-1.5 border-t border-blue-200/60 text-[9px] text-slate-500">
                Párovací motor automaticky rozpoznává platby od všech těchto účtů.
              </div>
            </div>
          </div>
        </div>

        {/* Section: Pronajatá zařízení zákazníka (S přepínáním Aktivní / Ukončené) */}
        <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
          {/* Header with Tab Switcher */}
          <div className="p-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-blue-600" />
              <div className="flex items-center p-0.5 bg-slate-200 rounded-sm text-xs font-semibold">
                <button
                  onClick={() => setDeviceTab('active')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1.5 ${
                    deviceTab === 'active'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Aktivní pronájmy</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-sm text-[10px] font-mono tabular-nums font-bold ${
                      deviceTab === 'active' ? 'bg-blue-100 text-blue-800' : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {activeCustomerDevices.length}
                  </span>
                </button>

                <button
                  onClick={() => setDeviceTab('terminated')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1.5 ${
                    deviceTab === 'terminated'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Archive className="w-3 h-3 text-slate-500" />
                  <span>Ukončené pronájmy</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-sm text-[10px] font-mono tabular-nums font-bold ${
                      deviceTab === 'terminated' ? 'bg-slate-800 text-white' : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {terminatedCustomerDevices.length}
                  </span>
                </button>
              </div>
            </div>

            {deviceTab === 'active' ? (
              <span className="text-xs text-slate-700 shrink-0">
                Měsíčně celkem: <strong className="font-mono tabular-nums text-slate-900">{formatCurrency(totalMonthlyRent)}</strong>
              </span>
            ) : (
              <span className="text-xs text-slate-500 shrink-0">
                Ukončeno: <strong className="font-mono tabular-nums text-slate-800">{terminatedCustomerDevices.length} ks</strong>
              </span>
            )}
          </div>

          {/* Active Devices Table */}
          {deviceTab === 'active' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 sticky top-0 z-10 select-none">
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
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {activeCustomerDevices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        <HardDrive className="w-6 h-6 text-slate-700 mx-auto mb-1.5" />
                        Tento zákazník nemá aktuálně přiřazené žádné aktivní zařízení.
                        <div className="mt-2">
                          <button
                            onClick={() => setIsAssignModalOpen(true)}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-sm font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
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
                          className="hover:bg-slate-50 cursor-pointer transition-colors group"
                        >
                          <td className="py-1.5 px-3 font-semibold text-slate-900 group-hover:text-blue-700">
                            {d.name}
                          </td>
                          <td className="py-1.5 px-3 text-slate-600">{d.type}</td>
                          <td className="py-1.5 px-3 font-mono tabular-nums font-bold text-blue-700">{d.vs || '—'}</td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatCurrency(d.monthlyRent)}
                          </td>
                          <td className="py-1.5 px-3">
                            <StatusBadge type="device" status={d.status} />
                          </td>
                          <td className="py-1.5 px-3">
                            {currentSched ? (
                              <StatusBadge
                                type="schedule"
                                status={currentSched.status}
                                dueDate={currentSched.dueDate}
                                period={currentSched.period}
                                isPrepaid={currentSched.isPrepaid}
                              />
                            ) : (
                              <span className="text-slate-600 font-mono text-[11px]">—</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setTerminatingDevice(d)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-sm text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                              title="Ukončit pronájem a vrátit zařízení na sklad"
                            >
                              <Archive className="w-3 h-3 text-amber-700" />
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
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 sticky top-0 z-10 select-none">
                  <tr>
                    <th className="py-2 px-3">Ukončené zařízení</th>
                    <th className="py-2 px-3">Typ</th>
                    <th className="py-2 px-3">Doba pronájmu</th>
                    <th className="py-2 px-3 text-right">Dřívější nájem</th>
                    <th className="py-2 px-3">Stav vrácení / Důvod</th>
                    <th className="py-2 px-3">Předávací protokol</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {terminatedCustomerDevices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        <Archive className="w-6 h-6 text-slate-700 mx-auto mb-1.5" />
                        Tento zákazník nemá žádné dříve ukončené pronájmy.
                      </td>
                    </tr>
                  ) : (
                    terminatedCustomerDevices.map((d) => {
                      const custSchedulesForDev = schedules.filter(
                        (s) => s.customerId === selectedCustomer.id && s.deviceId === d.id
                      );
                      const latestCustSched = custSchedulesForDev[0];
                      const earliestCustSched = custSchedulesForDev[custSchedulesForDev.length - 1];
                      const vsDisplay = d.vs || latestCustSched?.vs || selectedCustomer.variableSymbol || '—';
                      const rentDisplay = d.monthlyRent > 0 ? d.monthlyRent : (latestCustSched?.scheduledAmount || 0);
                      const dateDisplay = (d.startDate && d.endDate)
                        ? `${formatDate(d.startDate)} — ${formatDate(d.endDate)}`
                        : earliestCustSched && latestCustSched
                        ? `${formatPeriod(earliestCustSched.period)} — ${formatPeriod(latestCustSched.period)}`
                        : 'Ukončeno';

                      return (
                        <tr
                          key={d.id}
                          onClick={() => navigateToDevice(d.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors group bg-slate-50/30"
                        >
                          <td className="py-1.5 px-3 font-semibold text-slate-800 group-hover:text-blue-700">
                            {d.name}
                            <div className="text-[10px] text-slate-600 font-mono font-normal">
                              VS: {vsDisplay}
                            </div>
                          </td>
                          <td className="py-1.5 px-3 text-slate-600">
                            {d.type}
                          </td>
                          <td className="py-1.5 px-3 font-mono tabular-nums text-slate-700">
                            <div className="font-semibold text-[11px]">{dateDisplay}</div>
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatCurrency(rentDisplay)}
                          </td>
                          <td className="py-1.5 px-3">
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.2 rounded-sm bg-slate-200 text-slate-700 border border-slate-300">
                              Ukončeno
                            </span>
                            {d.location && (
                              <div className="text-[10px] text-slate-500 truncate max-w-xs">
                                {d.location}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-3">
                            {d.handoverProtocol ? (
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 border border-blue-200 rounded-sm text-[10px] text-blue-700 font-medium">
                                <FileText className="w-3 h-3 text-blue-600 shrink-0" />
                                <span className="font-mono tabular-nums font-bold">{d.handoverProtocol.docNumber}</span>
                              </div>
                            ) : (
                              <span className="text-slate-600 font-mono text-[11px]">—</span>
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

        <div className="bg-white rounded-sm border border-slate-200 p-1.5 flex flex-wrap gap-1" role="tablist" aria-label="Finance zákazníka">
          {([
            ['schedules', 'Předpisy nájemného', customerSchedules.length],
            ['payments', 'Bankovní úhrady & pohyby', customerAllocations.length],
            ['credit', 'Kreditní kniha', creditLedger.length],
          ] as const).map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={financeTab === id} onClick={() => setFinanceTab(id)} className={`px-3 py-2 rounded text-xs font-bold transition-colors ${financeTab === id ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
              {label} <span className={`ml-1 px-1.5 py-0.5 rounded-full font-mono text-[9px] ${financeTab === id ? 'bg-white/15' : 'bg-slate-100'}`}>{count}</span>
            </button>
          ))}
        </div>

        {/* Section: Historie platebních předpisů */}
        {financeTab === 'schedules' && (
        <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  <span>Historie platebních předpisů nájemného</span>
                </h3>
              </div>

              {/* Status Filter Buttons */}
              <div className="flex items-center p-0.5 bg-slate-200 rounded-sm text-xs font-semibold self-start sm:self-auto">
                <button
                  onClick={() => setHistoryStatusFilter('all')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all ${
                    historyStatusFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Vše ({customerSchedules.length})
                </button>
                <button
                  onClick={() => setHistoryStatusFilter('unpaid')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1 ${
                    historyStatusFilter === 'unpaid'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-amber-800 hover:text-amber-950'
                  }`}
                >
                  <span>Neuhrazené ({unpaidCount})</span>
                </button>
                <button
                  onClick={() => setHistoryStatusFilter('paid')}
                  className={`px-2.5 py-0.5 rounded-sm transition-all flex items-center gap-1 ${
                    historyStatusFilter === 'paid'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-800 hover:text-emerald-950'
                  }`}
                >
                  <span>Zaplacené ({paidCount})</span>
                </button>
              </div>
            </div>

            {/* Filter Bar: Period / Year Dropdown & Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200 text-xs">
              <div className="flex items-center gap-2">
                <label className="text-slate-600 font-semibold flex items-center gap-1 text-[11px]">
                  <Filter className="w-3 h-3 text-slate-600" /> Období:
                </label>
                <select
                  value={historyPeriodFilter}
                  onChange={(e) => setHistoryPeriodFilter(e.target.value)}
                  className="px-2 py-0.5 bg-white border border-slate-300 rounded-sm font-semibold text-slate-800 text-[11px] focus:border-blue-500 focus:outline-hidden"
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

                {(historyStatusFilter !== 'all' || historyPeriodFilter !== 'all') && (
                  <button
                    onClick={() => {
                      setHistoryStatusFilter('all');
                      setHistoryPeriodFilter('all');
                    }}
                    className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 ml-1"
                  >
                    <RotateCcw className="w-2.5 h-2.5" /> Zrušit filtry
                  </button>
                )}

                {futureCustomerUnpaidCount > 0 && historyPeriodFilter === 'all' && (
                  <button
                    type="button"
                    onClick={() => setShowFutureCustomerSchedules((prev) => !prev)}
                    className="text-[11px] text-blue-600 hover:text-blue-800 font-medium hover:underline ml-2 cursor-pointer"
                  >
                    {showFutureCustomerSchedules
                      ? 'Skrýt budoucí období'
                      : `Zobrazit i budoucí období (${futureCustomerUnpaidCount})`}
                  </button>
                )}
              </div>

              <div className="text-slate-500 font-mono text-[10px]">
                Zobrazeno: <strong className="text-slate-800">{filteredCustomerSchedules.length}</strong> z {customerSchedules.length} předpisů
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 sticky top-0 z-10 select-none">
                <tr>
                  <th className="py-2 px-3 align-middle">Období</th>
                  <th className="py-2 px-3 align-middle">Zařízení</th>
                  <th className="py-2 px-3 align-middle">Faktura / VS</th>
                  <th className="py-2 px-3 text-right align-middle">Předepsáno</th>
                  <th className="py-2 px-3 text-right align-middle">Zaplaceno</th>
                  <th className="py-2 px-3 text-right align-middle">Zbývá doplatit</th>
                  <th className="py-2 px-3 align-middle">Splatnost</th>
                  <th className="py-2 px-3 align-middle">Stav</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-mono tabular-nums">
                {filteredCustomerSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500 font-sans align-middle">
                      Zadanému filtru nevyhovují žádné platební předpisy.
                    </td>
                  </tr>
                ) : (
                  paginatedCustomerSchedules.map((sch) => {
                    const dev = devices.find((d) => d.id === sch.deviceId);
                    const isFuture = sch.period > currentMonthStr;
                    const isOverdue = sch.dueDate < today && sch.status !== 'paid' && sch.remainingAmount > 0;
                    const isUnpaid = sch.status !== 'paid' && sch.remainingAmount > 0;
                    const scheduleAllocations = customerAllocations.filter((allocation) => allocation.paymentScheduleId === sch.id);
                    const isPaid = sch.status === 'paid' || sch.remainingAmount === 0;
                    return (
                      <React.Fragment key={sch.id}>
                      <tr
                        onClick={() => isPaid ? setExpandedScheduleId((id) => id === sch.id ? null : sch.id) : setSelectedScheduleId(sch.id)}
                        className={`hover:bg-slate-50 cursor-pointer transition-colors ${
                          isFuture ? 'bg-slate-50/40' : isOverdue ? 'bg-rose-50/20' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-sans font-semibold text-slate-900 align-middle">
                          <div className="flex items-center gap-1.5">
                            {isPaid && (expandedScheduleId === sch.id ? <ChevronDown className="w-3 h-3 text-slate-500" /> : <ChevronRight className="w-3 h-3 text-slate-500" />)}
                            <span>{formatPeriod(sch.period)}</span>
                            {isFuture && (
                              <span className="text-[9px] bg-slate-200/80 text-slate-600 px-1.5 py-0.2 rounded-sm font-sans font-normal">
                                Budoucí období
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-3 font-sans font-medium text-slate-800 align-middle">
                          {dev?.name}
                        </td>
                        <td className="py-1.5 px-3 align-middle">
                          <div className="text-blue-700 font-bold">{sch.vs}</div>
                          {sch.invoiceNumber && (
                            <div className="text-[10px] text-slate-600 font-normal">{sch.invoiceNumber}</div>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-right font-medium text-slate-900 align-middle">
                          {formatCurrency(sch.scheduledAmount)}
                        </td>
                        <td className="py-1.5 px-3 text-right align-middle">
                          {sch.paidAmount > 0 ? (
                            <span className="text-emerald-700 font-bold">{formatCurrency(sch.paidAmount)}</span>
                          ) : (
                            <span className="text-slate-600 font-normal font-sans">—</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-right align-middle">
                          {sch.remainingAmount > 0 ? (
                            <span className={isOverdue ? 'text-rose-600 font-bold' : isFuture ? 'text-slate-500 font-normal' : isUnpaid ? 'text-slate-800 font-medium' : 'text-slate-600'}>
                              {formatCurrency(sch.remainingAmount)}
                            </span>
                          ) : (
                            <span className="text-slate-600 font-normal">0 Kč</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-slate-700 align-middle">{formatDate(sch.dueDate)}</td>
                        <td className="py-1.5 px-3 font-sans align-middle">
                          <StatusBadge
                            type="schedule"
                            status={sch.status}
                            dueDate={sch.dueDate}
                            period={sch.period}
                            isPrepaid={sch.isPrepaid}
                          />
                        </td>
                      </tr>
                      {isPaid && expandedScheduleId === sch.id && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-8 py-3 font-sans">
                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-2">Vazba na bankovní transakci / doklad</div>
                            {scheduleAllocations.length === 0 ? (
                              <div className="text-xs text-slate-500">Detail transakce není k historickému předpisu dostupný.</div>
                            ) : scheduleAllocations.map((allocation) => {
                              const transaction = transactions.find((item) => item.id === allocation.bankTransactionId);
                              return <div key={allocation.id} className="grid grid-cols-3 gap-4 max-w-2xl p-2 bg-white border border-slate-200 rounded text-xs">
                                <div><span className="block text-[9px] uppercase text-slate-500">Datum</span><strong className="font-mono">{formatDate(transaction?.date || allocation.allocatedAt)}</strong></div>
                                <div><span className="block text-[9px] uppercase text-slate-500">Částka</span><strong className="font-mono text-emerald-700">{formatCurrency(allocation.amount)}</strong></div>
                                <div><span className="block text-[9px] uppercase text-slate-500">ID dokladu</span><strong className="font-mono">{allocation.receiptNumber || allocation.bankTransactionId}</strong></div>
                              </div>;
                            })}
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
        <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Historie plateb a úhrad
              </h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Celkem zaúčtováno:{' '}
              <strong className="text-slate-800">
                {formatCurrency(customerAllocations.reduce((sum, a) => sum + a.amount, 0))}
              </strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 sticky top-0 z-10 select-none">
                <tr>
                  <th className="py-2 px-3">Datum úhrady</th>
                  <th className="py-2 px-3">Způsob úhrady</th>
                  <th className="py-2 px-3">Číslo dokladu / ID</th>
                  <th className="py-2 px-3">Zařízení</th>
                  <th className="py-2 px-3">Období</th>
                  <th className="py-2 px-3 text-right">Částka</th>
                  <th className="py-2 px-3">Poznámka / Zpráva</th>
                  <th className="py-2 px-3 text-center w-24">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-mono tabular-nums">
                {customerAllocations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500 font-sans">
                      Zatím nebyly zaevidovány žádné platby pro tohoto zákazníka.
                    </td>
                  </tr>
                ) : (
                  customerAllocations.map((alloc) => {
                    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                    const dev = devices.find((d) => d.id === alloc.deviceId || d.id === sch?.deviceId);
                    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                    const docNumber = alloc.receiptNumber || alloc.bankTransactionId || '—';

                    return (
                      <tr key={alloc.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2 px-3">{formatDate(alloc.allocatedAt)}</td>
                        <td className="py-2 px-3 font-sans">
                          {isCash ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-sm">
                              <Banknote className="w-3 h-3 text-emerald-600" />
                              <span>Hotovost (PPD)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded-sm">
                              <span>Bankovní převod</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          <button
                            type="button"
                            onClick={() => {
                              const data = generateReceiptData(alloc);
                              if (data) setGlobalReceiptData(data);
                            }}
                            className={`inline-flex items-center gap-1.5 font-mono font-bold hover:underline cursor-pointer group ${
                              isCash ? 'text-emerald-700 hover:text-emerald-900' : 'text-blue-700 hover:text-blue-900'
                            }`}
                            title={isCash ? 'Zobrazit Příjmový pokladní doklad (PPD)' : 'Zobrazit Potvrzení o bezhotovostní úhradě'}
                          >
                            <span>{docNumber}</span>
                            <Printer className={`w-3 h-3 opacity-70 group-hover:opacity-100 transition-opacity ${
                              isCash ? 'text-emerald-500 group-hover:text-emerald-700' : 'text-blue-500 group-hover:text-blue-700'
                            }`} />
                          </button>
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-700">
                          {dev?.name || '—'}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-700">
                          {sch ? formatPeriod(sch.period) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-700 font-bold">
                          {formatCurrency(alloc.amount)}
                        </td>
                        <td className="py-2 px-3 font-sans text-slate-600 text-[11px]">
                          {alloc.note || tx?.message || '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const data = generateReceiptData(alloc);
                                if (data) setGlobalReceiptData(data);
                              }}
                              className="p-1 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-sm transition-colors cursor-pointer"
                              title="Náhled dokladu / Tisk a stažení PDF"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setStornoAlloc(alloc)}
                              className="p-1 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-sm transition-colors cursor-pointer"
                              title="Stornovat / smazat platbu"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

        {financeTab === 'credit' && (
          <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
            <div className="p-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Kreditní kniha (ledger)</h3>
                <p className="text-[10px] text-slate-500 mt-0.5">Neměnná auditní stopa vzniku, čerpání a vracení přeplatků.</p>
              </div>
              <div className="font-mono text-sm font-bold text-emerald-700">{formatCurrency(Number(selectedCustomer.creditBalance || 0))}</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-slate-700"><tr><th className="py-2 px-3">Datum</th><th className="py-2 px-3">Typ</th><th className="py-2 px-3">Reference / poznámka</th><th className="py-2 px-3 text-right">Částka</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {creditLedger.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-slate-500">Kreditní kniha zatím neobsahuje žádné pohyby.</td></tr> : creditLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono">{formatDate(entry.createdAt)}</td>
                      <td className="py-2 px-3 font-semibold">{{ overpayment: 'Vznik přeplatku', bank_payment: 'Příchozí platba', applied: 'Započteno na předpis', credit_applied: 'Automaticky započteno na předpis', refund: 'Vráceno na účet' }[entry.entryType]}</td>
                      <td className="py-2 px-3 text-slate-600">{entry.note || entry.paymentId || entry.scheduleId || '—'}</td>
                      <td className={`py-2 px-3 text-right font-mono font-bold ${entry.amount > 0 ? 'text-emerald-700' : 'text-slate-800'}`}>{entry.amount > 0 ? '+' : ''}{formatCurrency(entry.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showRefundModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form className="w-full max-w-md bg-white rounded-lg shadow-2xl border border-slate-200 overflow-hidden" onSubmit={async (event) => {
              event.preventDefault();
              const amount = Number(refundAmount);
              if (!refundAccountId || amount <= 0 || amount > Number(selectedCustomer.creditBalance)) return;
              setIsRefunding(true);
              try {
                await refundCustomerCredit(selectedCustomer.id, amount, refundAccountId);
                const ledger = await apiClient.customers.getCreditLedger(selectedCustomer.id);
                setCreditLedger(ledger);
                setFinanceTab('credit');
                setShowRefundModal(false);
              } finally { setIsRefunding(false); }
            }}>
              <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50">
                <div className="flex items-center gap-2"><WalletCards className="w-5 h-5 text-emerald-700" /><h3 className="text-sm font-bold text-slate-900">Vrátit přeplatek na účet</h3></div>
                <button type="button" onClick={() => setShowRefundModal(false)} className="p-1 text-slate-500 hover:text-slate-800"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div className="p-3 rounded border border-emerald-200 bg-emerald-50/60 flex justify-between"><span>Dostupný kredit</span><strong className="font-mono text-emerald-700">{formatCurrency(Number(selectedCustomer.creditBalance || 0))}</strong></div>
                <label className="block"><span className="block font-semibold text-slate-700 mb-1">Částka k vrácení</span><input required type="number" min="0.01" step="0.01" max={Number(selectedCustomer.creditBalance)} value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono focus:border-emerald-500 focus:outline-hidden" /></label>
                <label className="block"><span className="block font-semibold text-slate-700 mb-1">Cílový účet</span><select required value={refundAccountId} onChange={(event) => setRefundAccountId(event.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded bg-white font-mono focus:border-emerald-500 focus:outline-hidden"><option value="">Vyberte evidovaný účet</option>{allCustomerAccounts.filter((account) => account.removable).map((account) => <option key={account.id} value={account.id}>{account.accountNumber} — {account.payerName}</option>)}</select></label>
                {!allCustomerAccounts.some((account) => account.removable) && <p className="text-amber-800 bg-amber-50 border border-amber-200 p-2 rounded">Nejprve přidejte bankovní účet v panelu účtů pro párování.</p>}
              </div>
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2"><button type="button" onClick={() => setShowRefundModal(false)} className="px-3 py-2 border border-slate-300 rounded text-xs font-semibold">Zrušit</button><button disabled={isRefunding || !refundAccountId} className="px-3 py-2 bg-emerald-700 text-white rounded text-xs font-bold disabled:opacity-50">Potvrdit vrácení</button></div>
            </form>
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
          />
        )}

        {/* Terminate Lease Modal */}
        {terminatingDevice && (
          <TerminateLeaseModal
            device={terminatingDevice}
            isOpen={!!terminatingDevice}
            onClose={() => setTerminatingDevice(null)}
          />
        )}

        {/* Storno / Delete Payment Confirmation Modal */}
        {stornoAlloc && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-lg shadow-xl border border-slate-200 max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-full bg-rose-100 text-rose-600 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Opravdu si přejete stornovat tuto platbu?
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Tato akce odebere platbu ve výši{' '}
                    <strong className="text-slate-800 font-mono">{formatCurrency(stornoAlloc.amount)}</strong>{' '}
                    (doklad: <span className="font-mono font-bold text-slate-700">{stornoAlloc.receiptNumber || stornoAlloc.bankTransactionId}</span>)
                    a vrátí neuhrazený stav dotčeného předpisu nájemného.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStornoAlloc(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
                >
                  Zrušit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const idToStorno = stornoAlloc.id;
                    setStornoAlloc(null);
                    await stornoPaymentAllocation(idToStorno);
                  }}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Stornovat platbu</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Document Modal */}
        <AddDocumentModal
          isOpen={isAddDocumentModalOpen}
          onClose={() => setIsAddDocumentModalOpen(false)}
          customer={selectedCustomer}
          rentals={activeCustomerDevices.map(d => ({ 
            id: d.rentalId || d.id, 
            name: `Pronájem: ${d.name} (${d.code || d.id})`, 
            status: d.status 
          }))}
          onUpload={handleUploadCustomerDoc}
        />
      </div>
    );
  }

  // Customers Table View (List of all clients)
  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
      {/* Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Přehled zákazníků a nájemců</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Celkem evidováno {customers.length} zákazníků • {overdueCount} po splatnosti • {inTermCount} v termínu • {paidCount} uhrazeno
          </p>
        </div>

        <button
          id="btn-add-customer"
          onClick={() => {
            setCustomerToEdit(null);
            setIsEditModalOpen(true);
          }}
          className="bg-slate-900 hover:bg-slate-800 text-white font-medium px-4 py-2 rounded-xl text-sm shadow-xs transition-colors inline-flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>Přidat zákazníka</span>
        </button>
      </div>

      {/* Quick Tabs */}
      <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-xl border border-slate-200/60">
        <button
          onClick={() => setCustomerTab('all')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            customerTab === 'all'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Všichni ({customers.length})</span>
        </button>

        <button
          onClick={() => setCustomerTab('debt')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            customerTab === 'debt'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Pouze dlužníci ({debtCount})</span>
        </button>

        <button
          onClick={() => setCustomerTab('active')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            customerTab === 'active'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Aktivní</span>
        </button>

        <button
          onClick={() => setCustomerTab('archived')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            customerTab === 'archived'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <Archive className="w-3.5 h-3.5" />
          <span>Archiv</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {/* 1. Search Input */}
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-slate-600 absolute left-3 top-3 pointer-events-none" />
            <input
              id="filter-customer-search"
              type="text"
              placeholder="Hledat zákazníka, telefon, VS..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-8 bg-slate-50 border rounded-lg focus:bg-white focus:outline-hidden text-xs transition-colors ${
                searchTerm
                  ? 'border-blue-500 text-blue-900 font-semibold bg-blue-50/20'
                  : 'border-slate-200 text-slate-800 focus:border-blue-500'
              }`}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2.5 p-1 text-slate-600 hover:text-slate-700 hover:bg-slate-200/60 rounded-full transition-colors cursor-pointer"
                title="Zrušit vyhledávání"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 2. Status Filter Dropdown */}
          <div className="relative">
            <Filter className="w-4 h-4 text-slate-600 absolute left-3 top-3 pointer-events-none" />
            <select
              id="filter-customer-status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className={`w-full h-10 pl-9 pr-8 bg-slate-50 border rounded-lg focus:bg-white focus:outline-hidden text-xs transition-colors cursor-pointer appearance-none ${
                filterStatus
                  ? 'border-blue-500 text-blue-900 font-semibold bg-blue-50/20'
                  : 'border-slate-200 text-slate-800 focus:border-blue-500'
              }`}
            >
              <option value="">Všechny stavy (Aktivní i Neaktivní)</option>
              <option value="active">Pouze Aktivní</option>
              <option value="inactive">Pouze Neaktivní</option>
              <option value="paused">Pouze Pozastaveno</option>
            </select>
            <ChevronDown className="w-4 h-4 text-slate-600 absolute right-3 top-3 pointer-events-none" />
          </div>
        </div>

        {/* Reset filters bar if active */}
        {(searchTerm || filterStatus || customerTab !== 'all') && (
          <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs">
            <div className="text-slate-500">
              Aktivní filtry: {searchTerm && <span className="font-medium text-slate-700">„{searchTerm}“ </span>}
              {filterStatus && <span className="font-medium text-slate-700">Stav: {filterStatus === 'active' ? 'Aktivní' : filterStatus === 'inactive' ? 'Neaktivní' : 'Pozastaveno'} </span>}
              {customerTab !== 'all' && <span className="font-medium text-slate-700">Záložka: {customerTab === 'debt' ? 'S dluhem' : 'Po splatnosti'}</span>}
            </div>
            <button
              onClick={() => {
                setSearchTerm('');
                setFilterStatus('');
                setCustomerTab('all');
              }}
              className="flex items-center gap-1 text-slate-600 hover:text-blue-600 font-semibold text-xs cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Resetovat filtry</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Customers Table */}
      <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50/60 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 align-middle">Zákazník</th>
                <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 align-middle">Kontakt</th>
                <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 text-center align-middle">Počet zařízení</th>
                <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 align-middle">Stav</th>
                <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right align-middle">Finanční status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-slate-50 transition-colors">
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
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-sans align-middle">
                    Nenalezeni žádní zákazníci vyhovující zadaným filtrům.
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
                      onClick={() => setSelectedCustomerId(c.id)}
                      className="group cursor-pointer hover:bg-slate-50/80 transition-colors border-b border-slate-100"
                      title="Kliknutím otevřete kartu klienta"
                    >
                      {/* 1. Zákazník: [Příjmení Jméno] tučně + VS přímo pod ním */}
                      <td className="py-2.5 px-4 align-middle">
                        <div className="flex items-center gap-2">
                          <div className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors text-xs">
                            {c.name}
                          </div>
                          {Number(c.creditBalance) > 0 && (
                            <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap">
                              Kredit: {formatCurrency(Number(c.creditBalance))}
                            </span>
                          )}
                        </div>
                        {customerVs ? (
                          <div className="text-xs text-blue-600 font-mono font-medium mt-0.5">
                            VS: {customerVs}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                            VS neuveden
                          </div>
                        )}
                      </td>

                      {/* 2. Kontakt: Telefon (primárně) + E-mail (menším šedým písmem pod telefonem) */}
                      <td className="py-2.5 px-4 align-middle text-slate-700">
                        <div className="font-mono text-slate-900 font-semibold text-[11px]">{c.phone || '—'}</div>
                        {c.email && (
                          <div className="text-[10px] text-slate-500 font-normal truncate mt-0.5">{c.email}</div>
                        )}
                      </td>

                      {/* 3. Počet zařízení */}
                      <td className={`py-2.5 px-4 align-middle text-center tabular-nums text-xs ${activeDevCount > 0 ? 'font-medium text-slate-800' : 'text-slate-400'}`}>
                        {activeDevCount}
                      </td>

                      {/* 4. Stav: Aktivní / Neaktivní dle výběru ve formuláři */}
                      <td className="py-2.5 px-4 align-middle">
                        <StatusBadge type="customer" status={c.status || 'active'} />
                      </td>

                      {/* 5. Finanční status: Zelený badge / Červený badge / Modrý badge */}
                      <td className="py-2.5 px-4 align-middle text-right">
                        <div className="flex items-center justify-end gap-3">
                          {debtInfo.overallStatus === 'overdue' ? (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold shadow-xs">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Dluh: {formatCurrency(debtInfo.totalDebtAmount)}</span>
                            </div>
                          ) : debtInfo.overallStatus === 'unpaid' ? (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-bold shadow-xs">
                              <Clock className="w-3.5 h-3.5 text-blue-500" />
                              <span>K úhradě: {formatCurrency(debtInfo.totalDebtAmount)} <span className="font-medium text-[10px] text-slate-500">(v termínu)</span></span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold shadow-xs">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Vše uhrazeno</span>
                            </div>
                          )}
                          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" />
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
            setSelectedCustomerId(savedCustomer.id);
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
