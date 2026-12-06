import type { SettlementExpectation } from '../../server/src/shared/terminationSettlement';
import type { ScheduleAdjustmentInput } from '../../server/src/shared/contracts';
import type { RentalAttachment } from '../../server/src/shared/contracts';
import type { ApiDocument } from '../api/client';
import { formatCurrency as currencyText, formatDate, formatPeriod, formatFileSize } from '../utils/formatters';
import React, { createContext, useContext, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation, useMatch, useNavigationType } from 'react-router-dom';
import { useAuth, useCan } from './AuthContext';
import {
  Customer,
  CustomerDocument,
  Device,
  PaymentSchedule,
  BankTransaction,
  CashRefund,
  PaymentAllocation,
  AppSettings,
  NavigationView,
  DEFAULT_DEVICE_TYPES,
  AppUser,
  ReceiptData,
} from '../types';

function payerVariableSymbol(customer: { variableSymbol?: string | null } | undefined, rentalSymbol?: string | null): string {
  return customer?.variableSymbol || rentalSymbol || '';
}

function equipmentlessDevices(rentals: Awaited<ReturnType<typeof apiClient.rentals.getAll>>, customersById: ReadonlyMap<string, Customer>): Device[] {
  return rentals.filter((rental) => !rental.equipmentId && rental.status === 'active').map((rental) => {
    const payerVs = payerVariableSymbol(customersById.get(rental.customerId), rental.variableSymbol);
    return {
      id: rental.id,
      name: rental.note || 'Služba',
      type: 'Služba',
      code: `R-${rental.id.substring(0, 6)}`,
      status: 'rented',
      rentalId: rental.id,
      customerId: rental.customerId,
      customerName: rental.customerName ?? null,
      variableSymbol: payerVs || null,
      monthlyPrice: rental.monthlyPrice,
      monthlyRent: rental.monthlyPrice,
      rentalQuantity: rental.quantity,
      firstMonthMode: rental.firstMonthMode,
      paymentDay: rental.billingDayInMonth,
      dueDay: rental.billingDayInMonth,
      rentStartDate: rental.startDate,
      startDate: rental.startDate,
      rentEndDate: rental.endDate,
      endDate: rental.endDate ?? undefined,
      installationAddress: rental.installationAddress,
      location: rental.installationAddress ?? undefined,
      protocolFile: null,
      vs: payerVs,
    };
  });
}

const DEFAULT_SETTINGS: AppSettings = {
  companyName: '',
  ico: '',
  dic: '',
  address: '',
  contactEmail: '',
  contactPhone: '',
  bankAccount: '',
  bankCode: '',
  receiptPrefix: 'V',
  nextReceiptNumber: 1,
  defaultDueDays: 15,
  overdueGraceDays: 5,
  autoPairByName: true,
  allowPartialPayments: true,
  defaultPeriod: '2026-09',
  currencyFormat: 'Kč',
  tableDensity: 'standard',
  autoPairToleranceDays: 3,
  overdueThresholdDays: 5,
};
import { ApiError, apiClient } from '../api/client';
import { getCurrentBillingPeriod } from '../utils/financeUtils';

export interface BankAccountInput {
  accountNumber: string;
  bankCode: string;
  ownerName: string;
}
import { getErrorMessage } from '../utils/errors';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

type CreateDeviceInput = Pick<
  Device,
  'name' | 'code' | 'type' | 'customerId' | 'monthlyRent' | 'startDate' | 'vs' | 'status'
> & Partial<Pick<
  Device,
  'serialNumber' | 'monthlyPrice' | 'dueDay' | 'endDate' | 'location' | 'handoverProtocol'
>> & { attachments?: RentalAttachment[]; firstMonthMode?: 'prorated' | 'full' | 'free'; allowBackfill?: boolean };

export interface AppContextType {
  isLoading: boolean;
  customers: Customer[];
  allCustomers: Customer[];
  devices: Device[];
  deviceTypes: string[];
  addDeviceType: (newType: string) => void;
  removeDeviceType: (typeToRemove: string) => void;
  schedules: PaymentSchedule[];
  transactions: BankTransaction[];
  refunds: CashRefund[];
  allocations: PaymentAllocation[];
  settings: AppSettings;
  currentBillingPeriod: string;
  currentView: NavigationView;
  setCurrentView: (view: NavigationView) => void;

  // Navigation & Detail states
  selectedDeviceId: string | null;
  setSelectedDeviceId: (id: string | null) => void;
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;
  selectedScheduleId: string | null;
  setSelectedScheduleId: (id: string | null) => void;
  selectedTransactionId: string | null;
  setSelectedTransactionId: (id: string | null) => void;
  pairingTransaction: BankTransaction | null;
  setPairingTransaction: (tx: BankTransaction | null) => void;

  // User Management
  currentUser: AppUser | null;

  // Actions
  addDevice: (deviceData: CreateDeviceInput) => Promise<Device>;
  updateDevice: (device: Device, attachments?: RentalAttachment[]) => Promise<void>;
  archiveDevice: (deviceId: string, reason?: string) => Promise<void>;
  sellDevice: (deviceId: string, data: { salePrice: number; soldToCustomerId?: string; soldAt?: string; paymentMethod?: 'cash' | 'bank' }) => Promise<void>;
  restoreDevice: (deviceId: string) => Promise<void>;
  terminateLease: (deviceId: string, returnDate?: string, note?: string, settlementMode?: 'end_of_month' | 'prorated' | 'none', paymentMethod?: 'cash' | 'bank', isBuyout?: boolean, buyoutPrice?: number, buyoutPaymentMethod?: 'cash' | 'bank', soldToCustomerId?: string, attachments?: RentalAttachment[], expectedSettlement?: SettlementExpectation) => Promise<void>;
  assignDeviceToCustomer: (deviceId: string, data: { customerId: string; startDate: string; endDate?: string; monthlyRent: number; dueDay: number; vs: string; location?: string; protocol?: import('../types').HandoverProtocol; protocols?: import('../types').HandoverProtocol[]; firstMonthMode?: 'prorated' | 'full' | 'free'; allowBackfill?: boolean }) => Promise<void>;
  recordBatchCashPayment: (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber?: string;
    note?: string;
    cashierName?: string;
    customerId?: string;
    directAmount?: number;
  }) => Promise<boolean>;
  addCustomer: (custData: Omit<Customer, 'id' | 'createdAt'>) => Promise<Customer>;
  updateCustomer: (customer: Customer) => Promise<void>;

  // Associated bank accounts management
  addAssociatedAccount: (customerId: string, account: BankAccountInput) => Promise<void>;
  removeAssociatedAccount: (customerId: string, accountId: string) => Promise<void>;
  updateAssociatedAccount: (customerId: string, accountId: string, account: BankAccountInput) => Promise<void>;
  refundCredit: (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }) => Promise<boolean>;

  allocateTransactionToSchedule: (
    transactionId: string,
    scheduleId: string,
    amount: number,
    note?: string,
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string }
  ) => Promise<boolean>;

  allocateTransactionToMultipleSchedules: (
    transactionId: string,
    allocationsList: Array<{ scheduleId: string; amount: number }>,
    note?: string,
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string },
    customerId?: string
  ) => Promise<boolean>;

  batchMarkSchedulesPaid: (scheduleIds: string[], note?: string, useAvailableCredit?: boolean) => Promise<void>;
  adjustSchedule: (scheduleId: string, input: ScheduleAdjustmentInput) => Promise<void>;
  cancelCashPayment: (transactionId: string, note?: string) => Promise<boolean>;
  unpairBankPayment: (transactionId: string, note: string) => Promise<boolean>;
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<AppSettings>;

  refreshFinanceData: () => Promise<{ transactions: BankTransaction[]; schedules: PaymentSchedule[] }>;
  refreshDevices: () => Promise<void>;
  navigateToDevice: (deviceId: string) => void;
  navigateToCustomer: (customerId: string, scheduleFilter?: 'all' | 'unpaid' | 'paid') => void;
  navigateToSchedule: (scheduleId: string) => void;

  // Computeds & Helpers
  getCustomer: (id: string) => Customer | undefined;
  getDevice: (id: string) => Device | undefined;
  getSchedule: (id: string) => PaymentSchedule | undefined;
  getTransaction: (id: string) => BankTransaction | undefined;
  getCustomerDevices: (customerId: string) => Device[];
  getDeviceSchedules: (deviceId: string) => PaymentSchedule[];
  getDeviceAllocations: (deviceId: string) => PaymentAllocation[];
  formatCurrency: (amount: number) => string;
  formatDate: (dateStr?: string) => string;
  formatPeriod: (periodStr: string) => string;
  globalSearchQuery: string;
  globalReceiptData: ReceiptData | null;
  setGlobalReceiptData: (data: ReceiptData | null) => void;
  setGlobalSearchQuery: (query: string) => void;
  toasts: ToastMessage[];
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
  loadErrors: string[];
  retryLoad: () => void;
}

function mergeAllocations(apiAllocations: PaymentAllocation[], apiTransactions: BankTransaction[]): PaymentAllocation[] {
  const merged: PaymentAllocation[] = [...apiAllocations];
  const seenIds = new Set(merged.map((item) => item.id));
  for (const transaction of apiTransactions) {
    if (transaction.status === 'cancelled') continue;
    for (const allocation of transaction.allocations) {
      if (seenIds.has(allocation.id)) continue;
      seenIds.add(allocation.id);
      merged.push({
        ...allocation,
        bankTransactionId: allocation.bankTransactionId || transaction.id,
        allocatedAt: allocation.allocatedAt || transaction.date,
        paymentType: allocation.paymentType || transaction.paymentType || 'bank',
        receiptNumber: allocation.receiptNumber || transaction.receiptNumber,
      });
    }
  }
  return merged;
}

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [allCustomers, setCustomers] = useState<Customer[]>([]);
  const allCustomersRef = useRef(allCustomers);
  allCustomersRef.current = allCustomers;
  const customers = useMemo(() => allCustomers.filter(customer => !customer.isArchived), [allCustomers]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const { user, reauthenticationRequired } = useAuth();
  const can = useCan();
  const loadCustomers = () => can('customers.read') ? apiClient.customers.getAll({ includeArchived: true }) : Promise.resolve([]);
  const loadEquipment = () => can('devices.read') ? apiClient.equipment.getAll({ includeArchived: true }) : Promise.resolve([]);
  const loadRentals = () => can('rentals.read') ? apiClient.rentals.getAll() : Promise.resolve([]);
  const loadSchedules = () => can('schedules.read') ? apiClient.finance.getSchedules() : Promise.resolve([]);
  const loadTransactions = () => can('payments.read') ? apiClient.finance.getTransactions() : Promise.resolve([]);
  const loadRefunds = () => can('payments.read') ? apiClient.finance.getRefunds() : Promise.resolve([]);
  const loadAllocations = () => can('payments.read') && can('customers.read') && can('schedules.read') ? apiClient.finance.getAllocations() : Promise.resolve([]);
  const loadSettings = () => can('organization.manage')
    ? apiClient.settings.get()
    : apiClient.settings.getOperational().catch(() => ({}));
  const wasReauthRequired = React.useRef(false);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const currentBillingPeriod = getCurrentBillingPeriod();

  // URL-based navigation (React Router)
  const navigate = useNavigate();
  const location = useLocation();
  const recordOrigin = { recordOrigin: location.pathname + location.search };
  const navigationType = useNavigationType();

  // Derive currentView from the URL pathname so App state always mirrors the address bar.
  const currentView = useMemo((): NavigationView => {
    const path = location.pathname;
    if (path.startsWith('/devices')) return 'devices';
    if (path.startsWith('/customers')) return 'customers';
    if (path.startsWith('/payments')) return 'payments';
    if (path.startsWith('/import')) return 'bank_import';
    if (path.startsWith('/settings')) return 'settings';
    return 'dashboard';
  }, [location.pathname]);

  // setCurrentView is kept for backward compatibility – callers that still use it will navigate via the router.
  const setCurrentView = (view: NavigationView) => {
    const pathMap: Record<NavigationView, string> = {
      dashboard: '/dashboard',
      devices: '/devices',
      customers: '/customers',
      payments: '/payments',
      bank_import: '/import',
      settings: '/settings',
    };
    navigate(pathMap[view]);
  };


  useEffect(() => {
    if (user) {
      setCurrentUser({
        id: user.id,
        login: user.email,
        fullName: user.fullName?.trim() || user.email,
        role: user.role,
        isActive: true,
        email: user.email,
      });
    } else {
      setCurrentUser(null);
    }
  }, [user]);

  useEffect(() => {
    if (reauthenticationRequired) {
      wasReauthRequired.current = true;
      return;
    }
    if (wasReauthRequired.current && user) {
      wasReauthRequired.current = false;
      void (async () => {
        await Promise.allSettled([
          loadSettings().then((storedSettings) => setSettings((previous) => ({ ...previous, ...storedSettings }))),
          refreshFinanceData(),
        ]);
        await refreshDevices().catch(() => undefined);
      })();
    }
  }, [reauthenticationRequired, user]);

  const [customDeviceTypes, setCustomDeviceTypes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_custom_device_types');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });


  const [hiddenDeviceTypes, setHiddenDeviceTypes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_hidden_device_types');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const deviceTypes = useMemo(() => {

    const set = new Set<string>();
    DEFAULT_DEVICE_TYPES.forEach((t) => set.add(t));
    devices.forEach((d) => {
      if (d.type) set.add(d.type);
    });
    customDeviceTypes.forEach((t) => {
      if (t) set.add(t);
    });
    return Array.from(set).filter(t => !hiddenDeviceTypes.some(ht => ht.toLowerCase() === t.toLowerCase()));
  }, [devices, customDeviceTypes, hiddenDeviceTypes]);

  const addDeviceType = (newType: string) => {
    const trimmed = newType.trim();
    if (!trimmed) return;
    // Re-adding a removed category restores it instead of leaving a hidden selection.
    setHiddenDeviceTypes((prev) => {
      const next = prev.filter((type) => type.toLowerCase() !== trimmed.toLowerCase());
      try { localStorage.setItem('app_hidden_device_types', JSON.stringify(next)); } catch { /* The current tab still updates. */ }
      return next;
    });
    setCustomDeviceTypes((prev) => {
      if (prev.some((t) => t.toLowerCase() === trimmed.toLowerCase())) return prev;
      const next = [...prev, trimmed];
      try {
        localStorage.setItem('app_custom_device_types', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };



  const removeDeviceType = (typeToRemove: string) => {
    // 1. Remove from custom types if it exists there
    setCustomDeviceTypes((prev) => {
      const next = prev.filter(t => t.toLowerCase() !== typeToRemove.toLowerCase());
      try {
        localStorage.setItem('app_custom_device_types', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    // 2. Add to hidden types to hide it even if it's a default or used in a device
    setHiddenDeviceTypes((prev) => {
      if (prev.some(t => t.toLowerCase() === typeToRemove.toLowerCase())) return prev;
      const next = [...prev, typeToRemove];
      try {
        localStorage.setItem('app_hidden_device_types', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const [schedules, setSchedules] = useState<PaymentSchedule[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [refunds, setRefunds] = useState<CashRefund[]>([]);
  const [allocations, setAllocations] = useState<PaymentAllocation[]>([]);

  // Selection states
  const selectedDeviceId = useMatch('/devices/:deviceId')?.params.deviceId ?? null;
  const setSelectedDeviceId = (id: string | null) => {
    if (id) navigate(`/devices/${encodeURIComponent(id)}`, { state: recordOrigin });
    else if (location.pathname.startsWith('/devices/')) navigate('/devices');
  };
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedScheduleId, _setSelectedScheduleId] = useState<string | null>(null);
  const [selectedTransactionId, _setSelectedTransactionId] = useState<string | null>(null);
  const [pairingTransaction, _setPairingTransaction] = useState<BankTransaction | null>(null);

  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [globalReceiptData, _setGlobalReceiptData] = useState<ReceiptData | null>(null);

  const closeGlobalOverlays = useCallback(() => {
    _setSelectedScheduleId(null);
    _setSelectedTransactionId(null);
    _setPairingTransaction(null);
    _setGlobalReceiptData(null);
  }, []);

  // Mutual exclusion: never stack global drawers/receipt overlays on top of one another.
  const setSelectedScheduleId = useCallback((id: string | null) => {
    _setSelectedScheduleId(id);
    if (id) {
      _setSelectedTransactionId(null);
      _setPairingTransaction(null);
      _setGlobalReceiptData(null);
    }
  }, []);

  const setSelectedTransactionId = useCallback((id: string | null) => {
    _setSelectedTransactionId(id);
    if (id) {
      _setSelectedScheduleId(null);
      _setPairingTransaction(null);
      _setGlobalReceiptData(null);
    }
  }, []);

  const setPairingTransaction = useCallback((tx: BankTransaction | null) => {
    _setPairingTransaction(tx);
    if (tx) {
      _setSelectedScheduleId(null);
      _setSelectedTransactionId(null);
      _setGlobalReceiptData(null);
    }
  }, []);

  const setGlobalReceiptData = useCallback((data: ReceiptData | null) => {
    _setGlobalReceiptData(data);
    if (data) {
      _setPairingTransaction(null);
    }
  }, []);

  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const prevPathnameRef = useRef(location.pathname);
  const handledNavKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevPathnameRef.current !== location.pathname) {
      prevPathnameRef.current = location.pathname;
      closeGlobalOverlays();
    }
    if (navigationType === 'POP' || handledNavKeyRef.current === location.key) return;
    const navState = location.state as {
      closeOverlays?: boolean;
      openScheduleId?: string;
      openTransactionId?: string;
      openPairingTransactionId?: string;
    } | null;
    if (!navState) return;
    if (navState.closeOverlays) closeGlobalOverlays();
    if (navState.openScheduleId) {
      handledNavKeyRef.current = location.key;
      _setSelectedScheduleId(navState.openScheduleId);
    } else if (navState.openTransactionId) {
      handledNavKeyRef.current = location.key;
      _setSelectedTransactionId(navState.openTransactionId);
    } else if (navState.openPairingTransactionId) {
      if (isLoading) return;
      handledNavKeyRef.current = location.key;
      const tx = transactionsRef.current.find(t => t.id === navState.openPairingTransactionId);
      if (tx) _setPairingTransaction(tx);
      else _setSelectedTransactionId(navState.openPairingTransactionId);
    }
  }, [location.pathname, location.key, location.state, navigationType, closeGlobalOverlays, isLoading]);

  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = () => setLoadAttempt(value => value + 1);

  // Fetch data from API on mount
  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      setIsLoading(true);
      setLoadErrors([]);
      const failed: string[] = [];
      const readSource = async <T,>(source: string, load: () => Promise<T>, fallback: T) => {
        try {
          return await load();
        } catch {
          failed.push(source);
          return fallback;
        }
      };
      try {
        const [apiCustomers, apiEquipment, apiRentals, apiSchedules, apiTransactions, apiRefunds, apiAllocations, storedSettings] = await Promise.all([
          readSource('customers', loadCustomers, []),
          readSource('devices', loadEquipment, []),
          readSource('rentals', loadRentals, []),
          readSource('schedules', loadSchedules, []),
          readSource('payments', loadTransactions, []),
          readSource('payments', loadRefunds, []),
          readSource('allocations', loadAllocations, []),
          readSource('settings', loadSettings, {}),
        ]);

        if (cancelled) return;
        setLoadErrors(failed);
        setSettings((previous) => ({ ...previous, ...storedSettings }));
        const customersById = new Map((apiCustomers || []).map((customer) => [customer.id, customer]));
        // Merge equipment and rentals to match frontend Device interface
        const mergedDevices: Device[] = apiEquipment.map((equipment) => {
          const activeRental = apiRentals.find((rental) => rental.equipmentId === equipment.id && rental.status === 'active');
          const payerVs = payerVariableSymbol(activeRental ? customersById.get(activeRental.customerId) : undefined, activeRental?.variableSymbol);
          return {
            id: equipment.id,
            name: equipment.name,
            type: equipment.type,
            internalCode: equipment.internalCode,
            serialNumber: equipment.serialNumber,
            status: activeRental ? 'rented' : equipment.status,
            code: equipment.internalCode || equipment.id,
            rentalId: activeRental?.id || null,
            rentalQuantity: activeRental?.quantity,
            firstMonthMode: activeRental?.firstMonthMode,
            customerId: activeRental?.customerId || null,
            customerName: activeRental?.customerName || null,
            variableSymbol: payerVs || null,
            monthlyPrice: activeRental ? activeRental.monthlyPrice : equipment.monthlyPrice,
            monthlyRent: activeRental ? activeRental.monthlyPrice : equipment.monthlyPrice,
            paymentDay: activeRental ? (activeRental.billingDayInMonth || 15) : null,
            dueDay: activeRental ? (activeRental.billingDayInMonth || 15) : undefined,
            rentStartDate: activeRental?.startDate || null,
            startDate: activeRental?.startDate || '',
            rentEndDate: activeRental?.endDate || null,
            endDate: activeRental?.endDate || undefined,
            installationAddress: activeRental?.installationAddress || null,
            location: activeRental?.installationAddress || undefined,
            protocolFile: equipment.protocolFile ?? null,
            vs: payerVs,
            archivedAt: equipment.archivedAt,
            archiveReason: equipment.archiveReason,
            soldPrice: equipment.salePrice,
            soldAt: equipment.soldAt ?? null,
            soldToCustomerId: equipment.soldToCustomerId ?? null,
            note: equipment.note,
          };
        });



        allCustomersRef.current = apiCustomers || [];
        setCustomers(apiCustomers || []);
        setDevices([...mergedDevices, ...equipmentlessDevices(apiRentals, customersById)]);
        setSchedules(apiSchedules || []);

        const safeTransactions = apiTransactions;
        setTransactions(safeTransactions);
        setRefunds(apiRefunds || []);
        setAllocations(mergeAllocations(apiAllocations, safeTransactions));
      } catch {
        if (!cancelled) setLoadErrors(['application']);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void loadData();
    return () => { cancelled = true; };
  }, [loadAttempt]);

  // Helpers
  const getCustomer = (id: string) => customers.find((c) => c.id === id);
  const getDevice = (id: string) => devices.find((d) => d.id === id);
  const getSchedule = (id: string) => schedules.find((s) => s.id === id);
  const getTransaction = (id: string) => transactions.find((t) => t.id === id);

  const getCustomerDevices = (customerId: string) =>
    devices.filter((d) => d.customerId === customerId);

  const getDeviceSchedules = (deviceId: string) =>
    schedules.filter((s) => s.deviceId === deviceId);

  const getDeviceAllocations = (deviceId: string) =>
    allocations.filter((a) => a.deviceId === deviceId);

  const formatCurrency = (amount: number) => currencyText(amount, settings.currencyFormat);

  // Associated Bank Accounts Management
  const addAssociatedAccount = async (customerId: string, accountData: BankAccountInput) => {
    try {
      const created = await apiClient.customers.addAccount(customerId, {
        account: accountData.accountNumber,
        bankCode: accountData.bankCode,
        note: accountData.ownerName,
      });
      setCustomers((prev) => prev.map((c) => c.id === customerId
        ? { ...c, bankAccounts: [...(c.bankAccounts || []), created] }
        : c));
      addToast('Bankovní účet byl přidán pro párování.', 'success');
    } catch (error: unknown) {
      addToast(`Účet se nepodařilo přidat: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const removeAssociatedAccount = async (customerId: string, accountId: string) => {
    try {
      await apiClient.customers.deleteAccount(customerId, accountId);
      const freshCustomers = await loadCustomers();
      setCustomers(freshCustomers);
      addToast('Vazba bankovního účtu byla odstraněna.', 'success');
    } catch (error: unknown) {
      addToast(`Účet se nepodařilo odebrat: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const updateAssociatedAccount = async (customerId: string, accountId: string, accountData: BankAccountInput) => {
    try {
      await apiClient.customers.updateAccount(customerId, accountId, {
        account: accountData.accountNumber,
        bankCode: accountData.bankCode,
        note: accountData.ownerName,
      });
      setCustomers(await loadCustomers());
      addToast('Bankovní účet byl upraven.', 'success');
    } catch (error: unknown) {
      addToast(`Účet se nepodařilo upravit: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const refundCredit = async (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }): Promise<boolean> => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, data);
      setCustomers((prev) => prev.map((customer) => customer.id === customerId
        ? { ...customer, creditBalance: result.creditBalance }
        : customer));
      await loadRefunds().then(setRefunds).catch(() => {});
      addToast(
        result.ledgerEntry?.receiptNumber
          ? `Přeplatek byl vrácen. Výdajový doklad ${result.ledgerEntry.receiptNumber}.`
          : 'Přeplatek byl úspěšně vrácen.',
        'success',
      );
      return true;
    } catch (error: unknown) {
      addToast(`Přeplatek se nepodařilo vrátit: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // CRUD Actions
  const addToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((prev) => {
      const next = [...prev, { id, message, type }];
      if (next.length <= 4) return next;
      const nonErrorIdx = next.findIndex((item, idx) => idx < next.length - 1 && item.type !== 'error');
      const dropIdx = nonErrorIdx !== -1 ? nonErrorIdx : 0;
      return next.filter((_, idx) => idx !== dropIdx);
    });
  }, []);

  const mergeRentalDocuments = (customerId: string, rows: ApiDocument[]) => {
    const mapped: CustomerDocument[] = rows.map(row => ({
      id: row.id, name: row.fileName, fileUrl: row.fileUrl, uploadDate: row.uploadedAt || row.createdAt || new Date().toISOString(), size: row.fileSizeBytes ? formatFileSize(row.fileSizeBytes) : '—',
      rentalId: row.rentalId || undefined, documentType: row.documentType,
      type: row.documentType === 'contract' || row.documentType === 'purchase_agreement' ? 'smlouva' : 'protokol',
    }));
    setCustomers(previous => previous.map(customer => customer.id === customerId ? {
      ...customer, documents: [...mapped, ...(customer.documents || []).filter(doc => !mapped.some(item => item.id === doc.id))],
    } : customer));
  };

  const addDevice = async (deviceData: CreateDeviceInput): Promise<Device> => {
    try {
      if (deviceData.type) {
        addDeviceType(deviceData.type);
      }

      const newDeviceFromApi = await apiClient.equipment.create({
        name: deviceData.name,
        type: deviceData.type,
        monthlyPrice: deviceData.monthlyPrice ?? deviceData.monthlyRent,
        ...(deviceData.customerId ? { initialRental: {
          customerId: deviceData.customerId, monthlyPrice: String(deviceData.monthlyRent),
          billingDayInMonth: deviceData.dueDay || 15, startDate: deviceData.startDate,
          endDate: deviceData.endDate || undefined, variableSymbol: deviceData.vs,
          installationAddress: deviceData.location, attachments: deviceData.attachments,
          firstMonthMode: deviceData.firstMonthMode, allowBackfill: deviceData.allowBackfill,
        } } : {}),
      });

      const resolvedCustomerName = newDeviceFromApi.initialRental?.rental.customerName
        || (deviceData.customerId ? allCustomersRef.current.find((c) => c.id === deviceData.customerId)?.name ?? null : null);
      // Merge with deviceData to ensure any missing frontend-only properties are present, but prioritize API response
      const newDevice: Device = {
        ...deviceData,
        ...newDeviceFromApi,
        code: deviceData.code || newDeviceFromApi.internalCode,
        rentalId: newDeviceFromApi.initialRental?.rental.id ?? null,
        rentalQuantity: newDeviceFromApi.initialRental?.rental.quantity,
        firstMonthMode: newDeviceFromApi.initialRental?.rental.firstMonthMode,
        customerId: deviceData.customerId,
        customerName: resolvedCustomerName,
        variableSymbol: newDeviceFromApi.initialRental?.rental.variableSymbol || deviceData.vs || null,
        paymentDay: deviceData.customerId ? (deviceData.dueDay ?? null) : null,
        rentStartDate: deviceData.customerId ? (deviceData.startDate || null) : null,
        rentEndDate: deviceData.endDate || null,
        installationAddress: deviceData.location || null,
        protocolFile: null,
        monthlyRent: Number(newDeviceFromApi.monthlyPrice ?? deviceData.monthlyRent),
        startDate: deviceData.customerId ? deviceData.startDate : '',
        vs: newDeviceFromApi.initialRental?.rental.variableSymbol || deviceData.vs,
      };
      setDevices((prev) => [newDevice, ...prev]);
      if (newDeviceFromApi.initialRental) {
        setSchedules(previous => [...previous, ...newDeviceFromApi.initialRental!.schedules]);
        if (newDevice.customerId) {
          setCustomers((prev) => prev.map((c) => (c.id === newDevice.customerId
            ? { ...c, status: 'active', activeDevicesCount: (c.activeDevicesCount ?? 0) + 1 }
            : c)));
          mergeRentalDocuments(newDevice.customerId, newDeviceFromApi.initialRental.documents);
        }
      }

      return newDevice;
    } catch (error: unknown) {
      addToast(`Nepodařilo se přidat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const updateDevice = async (updatedDevice: Device, attachments?: RentalAttachment[]): Promise<void> => {
    try {
      if (updatedDevice.type) {
        addDeviceType(updatedDevice.type);
      }

      const mayEditRentalMoney = can('rentals.finance');
      const saved = await apiClient.equipment.update(updatedDevice.id, mayEditRentalMoney ? {
        name: updatedDevice.name, type: updatedDevice.type, status: updatedDevice.status,
        monthlyPrice: updatedDevice.monthlyRent,
        ...(updatedDevice.rentalId ? { rental: {
          attachments, id: updatedDevice.rentalId, monthlyPrice: updatedDevice.monthlyRent,
          billingDayInMonth: updatedDevice.dueDay || 15, installationAddress: updatedDevice.location,
          variableSymbol: updatedDevice.vs, startDate: updatedDevice.startDate,
          endDate: updatedDevice.endDate || null,
        } } : {}),
      } : {
        name: updatedDevice.name, type: updatedDevice.type,
        ...(updatedDevice.rentalId && can('rentals.edit') ? {
          rental: {id:updatedDevice.rentalId,installationAddress:updatedDevice.location}
        } : null),
      });

      setDevices((prev) => prev.map((d) => (d.id === updatedDevice.id ? {
        ...d,
        name: saved.name,
        type: saved.type,
        status: d.rentalId ? d.status : saved.status,
        monthlyPrice: d.rentalId ? (mayEditRentalMoney ? updatedDevice.monthlyRent : d.monthlyPrice) : saved.monthlyPrice,
        monthlyRent: d.rentalId ? (mayEditRentalMoney ? updatedDevice.monthlyRent : d.monthlyRent) : saved.monthlyRent,
        ...(updatedDevice.rentalId && can('rentals.edit') ? {
          installationAddress: updatedDevice.location || null,
          location: updatedDevice.location || undefined,
        } : {}),
        ...(updatedDevice.rentalId && mayEditRentalMoney ? {
          paymentDay: updatedDevice.dueDay || 15,
          dueDay: updatedDevice.dueDay || 15,
          variableSymbol: updatedDevice.vs || null,
          vs: updatedDevice.vs || '',
          rentStartDate: updatedDevice.startDate || null,
          startDate: updatedDevice.startDate,
          rentEndDate: updatedDevice.endDate || null,
          endDate: updatedDevice.endDate || undefined,
        } : {}),
      } : d)));

      if (updatedDevice.customerId) mergeRentalDocuments(updatedDevice.customerId, saved.documents || []);
      await Promise.allSettled([
        refreshDevices(),
        ...(updatedDevice.rentalId && mayEditRentalMoney ? [loadSchedules().then(setSchedules)] : []),
      ]);
    } catch (error: unknown) {
      addToast(`Nepodařilo se upravit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const archiveDevice = async (deviceId: string, reason?: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.archive(deviceId, reason ? { reason } : {});
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
    } catch (error: unknown) {
      addToast(`Nepodařilo se archivovat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const sellDevice = async (deviceId: string, data: { salePrice: number; soldToCustomerId?: string; soldAt?: string; paymentMethod?: 'cash' | 'bank' }): Promise<void> => {
    try {
      await apiClient.equipment.sell(deviceId, data);

      try {
        const [freshTransactions, freshSchedules, freshAllocations, freshCustomers, freshRefunds] = await Promise.all([
          loadTransactions(),
          loadSchedules(),
          loadAllocations(),
          loadCustomers(),
          loadRefunds(),
        ]);
        allCustomersRef.current = freshCustomers;
        setTransactions(freshTransactions);
        setSchedules(freshSchedules);
        setAllocations(mergeAllocations(freshAllocations, freshTransactions));
        setCustomers(freshCustomers);
        setRefunds(freshRefunds);
        await refreshDevices(freshCustomers);
      } catch {
        await refreshDevices().catch(() => undefined);
        addToast('Prodej byl uložen. Část přehledu se nepodařilo obnovit; načtěte data znovu.', 'info');
      }
    } catch (error: unknown) {
      addToast(`Nepodařilo se prodat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const restoreDevice = async (deviceId: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.restore(deviceId);
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
      addToast('Zařízení bylo obnoveno na sklad.', 'success');
    } catch (error: unknown) {
      addToast(`Nepodařilo se obnovit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const terminateLease = async (
    deviceId: string,
    returnDate?: string,
    note?: string,
    settlementMode: 'end_of_month' | 'prorated' | 'none' = 'end_of_month',
    paymentMethod: 'cash' | 'bank' = 'bank',
    isBuyout?: boolean,
    buyoutPrice?: number,
    buyoutPaymentMethod?: 'cash' | 'bank',
    soldToCustomerId?: string,
    attachments: RentalAttachment[] = [],
    expectedSettlement?: SettlementExpectation
  ): Promise<void> => {
    try {
      const device = devices.find(d => d.id === deviceId);
      if (!device) throw new Error('Zařízení nenalezeno.');
      const rentalId = device.rentalId || deviceId;

      await apiClient.rentals.returnRental(rentalId, {
        returnedAt: returnDate,
        note,
        settlementMode,
        paymentMethod,
        isBuyout,
        buyoutPrice,
        buyoutPaymentMethod,
        soldToCustomerId,
        expectedSettlement,
        attachments: attachments.length > 0 ? attachments : undefined,
      });

      try {
        // Zákazníci se obnovují kvůli kreditu, který ukončení může vytvořit (přeplatek po zkrácení předpisu).
        const [freshTransactions, freshSchedules, freshAllocations, freshCustomers, freshRefunds] = await Promise.all([
          loadTransactions(),
          loadSchedules(),
          loadAllocations(),
          loadCustomers(),
          loadRefunds(),
        ]);
        allCustomersRef.current = freshCustomers;
        setTransactions(freshTransactions);
        setSchedules(freshSchedules);
        setAllocations(mergeAllocations(freshAllocations, freshTransactions));
        setCustomers(freshCustomers);
        setRefunds(freshRefunds);
        await refreshDevices(freshCustomers);
      } catch {
        await refreshDevices().catch(() => undefined);
        addToast('Ukončení pronájmu bylo uloženo. Část přehledu se nepodařilo obnovit; načtěte data znovu.', 'info');
      }

      if (!isBuyout) {
        addToast('Pronájem byl úspěšně ukončen a zařízení vráceno na sklad.', 'success');
      }

    } catch (error: unknown) {
      addToast(`Nepodařilo se ukončit pronájem: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const assignDeviceToCustomer = async (
    deviceId: string,
    data: {
      customerId: string;
      startDate: string;
      endDate?: string;
      monthlyRent: number;
      dueDay: number;
      vs: string;
      location?: string;
      protocol?: import('../types').HandoverProtocol;
      protocols?: import('../types').HandoverProtocol[];
      firstMonthMode?: 'prorated' | 'full' | 'free';
      allowBackfill?: boolean;
    }
  ): Promise<void> => {
    try {
      const dueDay = Math.min(28, Math.max(1, data.dueDay || 15));
      const cleanLocation = data.location && data.location.trim() !== '' ? data.location.trim() : null;
      const cleanEndDate = data.endDate && data.endDate.trim() !== '' ? data.endDate.trim() : null;

      // Send to backend – creates rental + schedules in DB
      const result = await apiClient.rentals.create({
        equipmentId: deviceId,
        customerId: data.customerId,
        startDate: data.startDate,
        monthlyPrice: String(data.monthlyRent),
        variableSymbol: data.vs,
        billingDayInMonth: dueDay,
        installationAddress: cleanLocation || undefined,
        endDate: cleanEndDate || undefined,
        firstMonthMode: data.firstMonthMode ?? 'prorated',
        allowBackfill: data.allowBackfill,
        attachments: (data.protocols?.length ? data.protocols : data.protocol ? [data.protocol] : []).filter(protocol => !!protocol.fileDataUrl).map(protocol => ({ fileName: protocol.fileName, fileUrl: protocol.fileDataUrl!, documentType: protocol.category || 'handover_protocol' })),
      });

      const targetCust = customers.find((c) => c.id === data.customerId);

      // Update device in local state from API response
      setDevices((prev) =>
        prev.map((d) => {
          if (d.id === deviceId) {
            return {
              ...d,
              rentalId: result.rental.id,
              rentalQuantity: result.rental.quantity,
              firstMonthMode: result.rental.firstMonthMode,
              customerId: data.customerId,
              customerName: targetCust?.name || result.rental.customerName || null,
              status: 'rented',
              variableSymbol: result.rental.variableSymbol || targetCust?.variableSymbol || data.vs,
              monthlyPrice: Math.max(0, data.monthlyRent),
              paymentDay: dueDay,
              rentStartDate: data.startDate,
              rentEndDate: cleanEndDate,
              installationAddress: cleanLocation,
              startDate: data.startDate,
              endDate: cleanEndDate || undefined,
              monthlyRent: Math.max(0, data.monthlyRent),
              dueDay,
              vs: result.rental.variableSymbol || targetCust?.variableSymbol || data.vs,
              location: cleanLocation || undefined,
              handoverProtocol: (data.protocols && data.protocols[0]) || data.protocol,
            };
          }
          return d;
        })
      );

      // Add schedules returned from DB to local state
      if (result.schedules && result.schedules.length > 0) {
        setSchedules((prev) => {
          const existingIds = new Set(prev.map((s) => s.id));
          const newOnes = result.schedules.filter((s) => !existingIds.has(s.id));
          return [...newOnes, ...prev];
        });
      }

      setCustomers((prev) => prev.map((c) => (c.id === data.customerId
        ? { ...c, status: 'active', activeDevicesCount: (c.activeDevicesCount ?? 0) + 1 }
        : c)));

      mergeRentalDocuments(data.customerId, result.documents);
    } catch (error: unknown) {
      addToast(`Nepodařilo se přiřadit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const recordBatchCashPayment = async (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber?: string;
    note?: string;
    cashierName?: string;
    // For direct credit deposits:
    customerId?: string;
    directAmount?: number;
  }): Promise<boolean> => {
    try {
      const payment = await apiClient.finance.cashPayment({ ...data, cashierName: data.cashierName || currentUser?.fullName || 'Uživatel' });
      addToast(`Uloženo ${payment.receiptNumber || 'PPD'}. Doklad otevřete v přehledu Plateb.`, 'success');

      const [freshTransactions, freshSchedules, freshAllocations, freshCustomers] = await Promise.all([
        loadTransactions(),
        loadSchedules(),
        loadAllocations(),
        loadCustomers(),
      ]);
      allCustomersRef.current = freshCustomers;
      setTransactions(freshTransactions);
      setSchedules(freshSchedules);
      setAllocations(mergeAllocations(freshAllocations, freshTransactions));
      setCustomers(freshCustomers);
      return true;
    } catch (error: unknown) {
      addToast(`Nepodařilo se zaznamenat platbu: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const addCustomer = async (custData: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer> => {
    try {
      const { variableSymbol, vs, bankAccount, bankAccounts, associatedAccounts, ...contact } = custData;
      const newCustomerFromApi = await apiClient.customers.create(
        can('customers.matching') ? custData : contact,
      );

      const newCustomer: Customer = {
        ...custData,
        ...newCustomerFromApi,
      };
      setCustomers((prev) => [newCustomer, ...prev]);
      return newCustomer;
    } catch (error: unknown) {
      addToast(`Nepodařilo se přidat zákazníka: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const updateCustomer = async (updatedCustomer: Customer): Promise<void> => {
    try {
      const { status: _ignoredStatus, ...payload } = updatedCustomer;
      const { variableSymbol, vs, bankAccount, bankAccounts, associatedAccounts, ...contact } = payload;
      const saved = await apiClient.customers.update(updatedCustomer.id,
        can('customers.matching') ? payload : contact);
      setCustomers((prev) => prev.map((c) => (c.id === updatedCustomer.id
        ? {
            ...c,
            ...updatedCustomer,
            ...saved,
            status: saved.status ?? c.status,
            activeDevicesCount: saved.activeDevicesCount ?? c.activeDevicesCount,
          }
        : c)));

      setDevices((prev) =>
        prev.map((d) => {
          if (d.customerId !== updatedCustomer.id) return d;
          return {
            ...d,
            customerName: saved.name,
            vs: saved.variableSymbol || d.vs,
            variableSymbol: saved.variableSymbol || d.variableSymbol,
          };
        })
      );
      setSchedules((prev) =>
        prev.map((s) => (s.customerId === updatedCustomer.id ? { ...s, customerName: saved.name } : s)),
      );
    } catch (error: unknown) {
      addToast(`Nepodařilo se upravit zákazníka: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const allocateTransactionToSchedule = async (
    transactionId: string,
    scheduleId: string,
    amount: number,
    note?: string,
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string }
  ): Promise<boolean> => {
    return allocateTransactionToMultipleSchedules(
      transactionId,
      [{ scheduleId, amount }],
      note,
      rememberAccountForCustomer
    );
  };

  const allocateTransactionToMultipleSchedules = async (
    transactionId: string,
    allocationsList: Array<{ scheduleId: string; amount: number }>,
    note?: string,
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string },
    targetCustomerId?: string
  ): Promise<boolean> => {
    try {
      const customerId = targetCustomerId || rememberAccountForCustomer?.customerId || schedules.find(s => s.id === allocationsList[0]?.scheduleId)?.customerId;
      if (!customerId) throw new Error('Vyberte zákazníka pro přiřazení platby.');

      await apiClient.finance.pairPayment(transactionId, {
        customerId,
        allocations: allocationsList,
        note,
        rememberAccount: rememberAccountForCustomer
      });

      // Reload data to reflect new credit balance, schedules, allocations, and transactions
      const [apiTransactions, apiSchedules, apiAllocations, apiCustomers] = await Promise.all([
        loadTransactions(),
        loadSchedules(),
        loadAllocations(),
        loadCustomers()
      ]);
      allCustomersRef.current = apiCustomers;
      setTransactions(apiTransactions);
      setSchedules(apiSchedules);
      setAllocations(mergeAllocations(apiAllocations, apiTransactions));
      setCustomers(apiCustomers);

      return true;
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 409) {
        await refreshFinanceData().catch(() => {});
      }
      addToast(`Nepodařilo se přiřadit platbu: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };

  const batchMarkSchedulesPaid = async (scheduleIds: string[], customNote?: string, useAvailableCredit = false): Promise<void> => {
    try {
      await apiClient.finance.settleSchedules(scheduleIds, customNote, useAvailableCredit);
      await refreshFinanceData();
      addToast('Kredit byl započten na vybrané předpisy.', 'success');
    } catch (error: unknown) {
      addToast(`Předpisy se nepodařilo vyrovnat: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const adjustSchedule = async (scheduleId: string, input: ScheduleAdjustmentInput): Promise<void> => {
    const updated = await apiClient.finance.adjustSchedule(scheduleId, input);
    setSchedules(previous => previous.map(schedule => schedule.id === scheduleId ? { ...schedule, ...updated, deviceId: schedule.deviceId, vs: schedule.vs } : schedule));
    await reloadFinanceAfterPaymentChange().catch(() => addToast('Změna byla uložena. Přehled obnovte opětovným načtením stránky.', 'info'));
    addToast(input.kind === 'discount' ? 'Sleva / částečný odpis byly uloženy pro tento předpis.' : 'Zbývající nedoplatek byl odepsán.', 'success');
  };

  const reloadFinanceAfterPaymentChange = async (): Promise<void> => {
    const [apiTransactions, apiRefunds, apiSchedules, apiAllocations, apiCustomers] = await Promise.all([
      loadTransactions(),
      loadRefunds(),
      loadSchedules(),
      loadAllocations(),
      loadCustomers(),
    ]);
    allCustomersRef.current = apiCustomers;
    setTransactions(apiTransactions);
    setRefunds(apiRefunds);
    setSchedules(apiSchedules);
    setAllocations(mergeAllocations(apiAllocations, apiTransactions));
    setCustomers(apiCustomers);
  };

  const cancelCashPayment = async (transactionId: string, note?: string): Promise<boolean> => {
    try {
      await apiClient.finance.cancelCashPayment(transactionId, note);
      await reloadFinanceAfterPaymentChange();
      addToast('PPD (Hotovost) byl účetně stornován.', 'success');
      return true;
    } catch (error: unknown) {
      addToast(`Hotovostní platbu se nepodařilo stornovat: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };

  const unpairBankPayment = async (transactionId: string, note: string): Promise<boolean> => {
    try {
      await apiClient.finance.unpairBankPayment(transactionId, note);
      await reloadFinanceAfterPaymentChange();
      addToast('Bankovní platba byla odpárována a vrácena k dořešení.', 'success');
      return true;
    } catch (error: unknown) {
      addToast(`Bankovní platbu se nepodařilo odpárovat: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };

  // Ukládá se jen to, co server umí uchovat; ostatní pole zůstávají výchozí hodnoty aplikace.
  const PERSISTED_SETTING_KEYS = [
    'companyName', 'ico', 'dic', 'address', 'contactEmail', 'contactPhone', 'bankAccount', 'bankCode',
    'receiptPrefix', 'defaultDueDays', 'overdueGraceDays', 'autoPairByName', 'allowPartialPayments',
  ] as const;
  const updateSettings = async (newSettings: Partial<AppSettings>): Promise<AppSettings> => {
    const payload: Partial<AppSettings> = {};
    for (const key of PERSISTED_SETTING_KEYS) {
      if (newSettings[key] !== undefined) (payload as Record<string, unknown>)[key] = newSettings[key];
    }
    const saved = await apiClient.settings.update(payload);
    const merged: AppSettings = { ...settingsRef.current, ...saved };
    settingsRef.current = merged;
    setSettings(merged);
    if (payload.autoPairByName !== undefined && can('payments.read')) {
      try {
        const freshTransactions = await loadTransactions();
        setTransactions(freshTransactions);
      } catch {
        // Obnova plateb po uložení nastavení nesmí zhatit potvrzení uložení.
      }
    }
    return merged;
  };


  const refreshFinanceData = async (): Promise<{ transactions: BankTransaction[]; schedules: PaymentSchedule[] }> => {
    const [freshCustomers, freshSchedules, freshTransactions, freshRefunds, freshAllocations] = await Promise.all([
      loadCustomers(),
      loadSchedules(),
      loadTransactions(),
      loadRefunds(),
      loadAllocations(),
    ]);

    allCustomersRef.current = freshCustomers;
    setCustomers(freshCustomers);
    setSchedules(freshSchedules);
    setTransactions(freshTransactions);
    setRefunds(freshRefunds);
    setAllocations(mergeAllocations(freshAllocations, freshTransactions));
    return { transactions: freshTransactions, schedules: freshSchedules };
  };

  /**
   * Obnoví seznam zařízení z backendu – volejte po operacích, které mění status
   * zařízení (odkup, archivace apod.), aby se lokální stav synchronizoval s DB.
   */
  const refreshDevices = async (customersOverride?: Customer[]): Promise<void> => {
    const [freshEquipment, freshRentals] = await Promise.all([
      loadEquipment(),
      loadRentals(),
    ]);

    const customersSource = customersOverride ?? allCustomersRef.current;
    const customersById = new Map(customersSource.map((customer) => [customer.id, customer]));
    const mergedDevices: Device[] = freshEquipment.map((eq) => {
      const activeRental = freshRentals.find((r) => r.equipmentId === eq.id && r.status === 'active');
      const payerVs = payerVariableSymbol(activeRental ? customersById.get(activeRental.customerId) : undefined, activeRental?.variableSymbol);
      return {
        id: eq.id,
        name: eq.name,
        type: eq.type,
        internalCode: eq.internalCode,
        serialNumber: eq.serialNumber,
        status: activeRental ? 'rented' : eq.status,
        code: eq.internalCode || eq.id,
        rentalId: activeRental?.id || null,
        rentalQuantity: activeRental?.quantity,
        firstMonthMode: activeRental?.firstMonthMode,
        customerId: activeRental?.customerId || null,
        customerName: activeRental?.customerName || null,
        variableSymbol: payerVs || null,
        monthlyPrice: activeRental ? activeRental.monthlyPrice : eq.monthlyPrice,
        monthlyRent: activeRental ? activeRental.monthlyPrice : eq.monthlyPrice,
        paymentDay: activeRental ? (activeRental.billingDayInMonth || 15) : null,
        dueDay: activeRental ? (activeRental.billingDayInMonth || 15) : undefined,
        rentStartDate: activeRental?.startDate || null,
        startDate: activeRental?.startDate || '',
        rentEndDate: activeRental?.endDate || null,
        endDate: activeRental?.endDate || undefined,
        installationAddress: activeRental?.installationAddress || null,
        location: activeRental?.installationAddress || undefined,
        protocolFile: eq.protocolFile ?? null,
        vs: payerVs,
        archivedAt: eq.archivedAt,
        archiveReason: eq.archiveReason,
        soldPrice: eq.salePrice,
        soldAt: eq.soldAt ?? null,
        soldToCustomerId: eq.soldToCustomerId ?? null,
        note: eq.note,
      };
    });

    setDevices([...mergedDevices, ...equipmentlessDevices(freshRentals, customersById)]);
  };

  const navigateToDevice = (deviceId: string) => {
    const targetPath = `/devices/${encodeURIComponent(deviceId)}`;
    setSelectedCustomerId(null);
    closeGlobalOverlays();
    const nextState = location.pathname === targetPath ? location.state : recordOrigin;
    navigate(targetPath, { state: nextState });
  };

  const navigateToCustomer = (customerId: string, scheduleFilter: 'all' | 'unpaid' | 'paid' = 'all') => {
    // Navigate to the customer detail URL – CustomersView will read :customerId from useParams.
    const targetPath = `/customers/${encodeURIComponent(customerId)}`;
    const params = scheduleFilter !== 'all' ? `?tab=schedules&filter=${scheduleFilter}` : '';
    const nextState = location.pathname === targetPath ? location.state : recordOrigin;
    navigate(`${targetPath}${params}`, { state: nextState });
  };

  const navigateToSchedule = (scheduleId: string) => {
    setSelectedScheduleId(scheduleId);
  };

  return (
    <AppContext.Provider
      value={{
        isLoading,
      loadErrors,
      retryLoad,
        customers,
        allCustomers,
        devices,
        deviceTypes,
        addDeviceType,
        removeDeviceType,
        schedules,
        transactions,
        refunds,
        allocations,
        settings,
        currentBillingPeriod,
        currentView,
        setCurrentView,
        selectedDeviceId,
        setSelectedDeviceId,
        selectedCustomerId,
        setSelectedCustomerId,
        selectedScheduleId,
        setSelectedScheduleId,
        selectedTransactionId,
        setSelectedTransactionId,
        pairingTransaction,
        setPairingTransaction,
        currentUser,
        addDevice,
        updateDevice,
        archiveDevice,
        sellDevice,
        restoreDevice,
        terminateLease,
        assignDeviceToCustomer,
        recordBatchCashPayment,
        addCustomer,
        updateCustomer,
        addAssociatedAccount,
        removeAssociatedAccount,
        updateAssociatedAccount,
        refundCredit,
        allocateTransactionToSchedule,
        allocateTransactionToMultipleSchedules,
        batchMarkSchedulesPaid,
        adjustSchedule,
        cancelCashPayment,
        unpairBankPayment,
        updateSettings,

        refreshFinanceData,
        refreshDevices,
        navigateToDevice,
        navigateToCustomer,
        navigateToSchedule,
        getCustomer,
        getDevice,
        getSchedule,
        getTransaction,
        getCustomerDevices,
        getDeviceSchedules,
        getDeviceAllocations,
        formatCurrency,
        formatDate,
        formatPeriod,
        globalSearchQuery,
        setGlobalSearchQuery,
        globalReceiptData,
        setGlobalReceiptData,
        toasts,
        addToast,
        removeToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
