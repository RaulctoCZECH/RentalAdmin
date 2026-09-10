import React, { createContext, useContext, useState, useMemo, useEffect } from 'react';
import { useAuth } from './AuthContext';
import {
  Customer,
  CustomerDocument,
  Device,
  PaymentSchedule,
  BankTransaction,
  PaymentAllocation,
  AppSettings,
  NavigationView,
  ScheduleStatus,
  AssociatedBankAccount,
  DEFAULT_DEVICE_TYPES,
  AppUser,
  UserRole,
  ReceiptData,
} from '../types';
const DEFAULT_SETTINGS: AppSettings = {
  companyName: 'Firma s.r.o.',
  ico: '12345678',
  dic: 'CZ12345678',
  address: 'Hlavní 1, Praha',
  contactEmail: 'info@firma.cz',
  contactPhone: '123456789',
  bankAccount: '1234567890',
  bankCode: '0100',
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
import { apiClient } from '../api/client';
import { getNextPeriod } from '../utils/exportUtils';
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
>>;

export interface AppContextType {
  isLoading: boolean;
  customers: Customer[];
  devices: Device[];
  deviceTypes: string[];
  addDeviceType: (newType: string) => void;
  removeDeviceType: (typeToRemove: string) => void;
  schedules: PaymentSchedule[];
  transactions: BankTransaction[];
  allocations: PaymentAllocation[];
  settings: AppSettings;
  selectedPeriod: string;
  setSelectedPeriod: (period: string) => Promise<void>;
  availablePeriods: string[];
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
  users: AppUser[];
  currentUser: AppUser | null;
  setCurrentUser: (user: AppUser | null) => void;
  addUser: (userData: Omit<AppUser, 'id'>) => void;
  updateUserRole: (id: string, role: UserRole) => void;
  updateUser: (id: string, data: Partial<AppUser>) => void;
  toggleUserStatus: (id: string, isActive: boolean) => void;
  deleteUser: (id: string) => void;

  // Actions
  currentUserStr: string; // for backward compatibility where string was used
  addDevice: (deviceData: CreateDeviceInput) => Promise<Device>;
  updateDevice: (device: Device) => Promise<void>;
  deleteDevice: (deviceId: string) => Promise<void>;
  archiveDevice: (deviceId: string, reason: string) => Promise<void>;
  restoreDevice: (deviceId: string) => Promise<void>;
  terminateLease: (deviceId: string, returnDate?: string, note?: string, settlementMode?: 'end_of_month' | 'prorated') => Promise<void>;
  assignDeviceToCustomer: (deviceId: string, data: { customerId: string; startDate: string; endDate?: string; monthlyRent: number; dueDay: number; vs: string; location?: string; protocol?: import('../types').HandoverProtocol }) => Promise<void>;
  recordBatchCashPayment: (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber: string;
    note?: string;
    cashierName?: string;
  }) => Promise<boolean>;
  addCustomer: (custData: Omit<Customer, 'id' | 'createdAt'>) => Promise<Customer>;
  updateCustomer: (customer: Customer) => Promise<void>;
  
  // Associated bank accounts management
  addAssociatedAccount: (customerId: string, account: Omit<AssociatedBankAccount, 'id' | 'addedAt'>) => Promise<void>;
  removeAssociatedAccount: (customerId: string, accountId: string) => Promise<void>;
  updateAssociatedAccount: (customerId: string, account: AssociatedBankAccount) => void;
  refundCustomerCredit: (customerId: string, amount: number, accountId: string) => Promise<void>;

  // Customer documents management
  addCustomerDocument: (customerId: string, doc: Omit<CustomerDocument, 'id' | 'uploadDate'> & { uploadDate?: string }) => void;
  removeCustomerDocument: (customerId: string, documentId: string) => void;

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
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string }
  ) => Promise<boolean>;

  batchMarkSchedulesPaid: (scheduleIds: string[]) => Promise<void>;
  manualMarkSchedulePaid: (scheduleId: string, note?: string) => Promise<void>;
  stornoPaymentAllocation: (allocationId: string) => Promise<boolean>;
  updateSettings: (newSettings: Partial<AppSettings>) => void;

  refreshFinanceData: () => Promise<void>;
  navigateToDevice: (deviceId: string) => void;
  navigateToCustomer: (customerId: string, scheduleFilter?: 'all' | 'unpaid' | 'paid') => void;
  customerScheduleFilter: 'all' | 'unpaid' | 'paid';
  navigateToSchedule: (scheduleId: string) => void;

  // Computeds & Helpers
  getCustomer: (id: string) => Customer | undefined;
  getDevice: (id: string) => Device | undefined;
  getSchedule: (id: string) => PaymentSchedule | undefined;
  getTransaction: (id: string) => BankTransaction | undefined;
  updateTransaction: (id: string, updates: Partial<BankTransaction>) => void;
  getCustomerDevices: (customerId: string) => Device[];
  getDeviceSchedules: (deviceId: string) => PaymentSchedule[];
  getOrCreateScheduleForDevice: (deviceId: string, period: string) => PaymentSchedule;
  getDeviceAllocations: (deviceId: string) => PaymentAllocation[];
  getPeriodSummary: (period: string) => {
    totalSchedules: number;
    scheduledAmount: number;
    paidAmount: number;
    remainingAmount: number;
    overdueAmount: number;
    paidCount: number;
    partialCount: number;
    unpaidCount: number;
    overdueCount: number;
    unassignedTransactionsCount: number;
    unassignedTransactionsAmount: number;
  };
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
  isFetching: boolean;
  setIsFetching: (loading: boolean) => void;
  setIsLoading: (loading: boolean) => void;
}

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const { user } = useAuth();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const currentAccountingPeriod = new Date().toISOString().slice(0, 7);
  const [selectedPeriod, setSelectedPeriodState] = useState<string>(currentAccountingPeriod);
  const [billingPeriods, setBillingPeriods] = useState<string[]>([]);
  const [currentView, setCurrentView] = useState<NavigationView>('dashboard');

  useEffect(() => {
    if (user) {
      setCurrentUser({
        id: user.id,
        login: user.email,
        fullName: user.email,
        role: user.role,
        isActive: true,
        email: user.email,
      });
    } else {
      setCurrentUser(null);
    }
  }, [user]);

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
  }, [devices, customDeviceTypes]);

  const addDeviceType = (newType: string) => {
    const trimmed = newType.trim();
    if (!trimmed) return;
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
  const [allocations, setAllocations] = useState<PaymentAllocation[]>([]);

  // Selection states
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerScheduleFilter, setCustomerScheduleFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [pairingTransaction, setPairingTransaction] = useState<BankTransaction | null>(null);

  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [globalReceiptData, setGlobalReceiptData] = useState<ReceiptData | null>(null);

  // Fetch data from API on mount
  useEffect(() => {
    async function loadData() {
      try {
        await apiClient.billing.ensurePeriod(currentAccountingPeriod);
        const [apiCustomers, apiEquipment, apiRentals, apiSchedules, apiTransactions, apiAllocations, apiPeriods] = await Promise.all([
          apiClient.customers.getAll(),
          apiClient.equipment.getAll(),
          apiClient.rentals.getAll(),
          apiClient.finance.getSchedules(),
          apiClient.finance.getTransactions(),
          apiClient.finance.getAllocations().catch(() => []),
          apiClient.billing.getPeriods(),
        ]);
        
        // Merge equipment and rentals to match frontend Device interface
        const mergedDevices: Device[] = apiEquipment.map((equipment) => {
          const activeRental = apiRentals.find((rental) => rental.equipmentId === equipment.id && rental.status === 'active');
          return {
            id: equipment.id,
            name: equipment.name,
            type: equipment.type,
            internalCode: equipment.internalCode,
            serialNumber: equipment.serialNumber,
            status: activeRental ? 'rented' : equipment.status,
            code: equipment.internalCode || equipment.id,
            rentalId: activeRental?.id || null,
            customerId: activeRental?.customerId || null,
            customerName: activeRental?.customerName || null,
            variableSymbol: activeRental?.variableSymbol || null,
            monthlyPrice: activeRental ? activeRental.monthlyPrice : equipment.monthlyPrice,
            monthlyRent: activeRental ? activeRental.monthlyPrice : equipment.monthlyPrice,
            paymentDay: activeRental?.billingDayInMonth || 15,
            dueDay: activeRental?.billingDayInMonth || 15,
            rentStartDate: activeRental?.startDate || null,
            startDate: activeRental?.startDate || '',
            rentEndDate: activeRental?.endDate || null,
            endDate: activeRental?.endDate || undefined,
            installationAddress: activeRental?.installationAddress || null,
            location: activeRental?.installationAddress || undefined,
            protocolFile: equipment.protocolFile ?? null,
            vs: activeRental?.variableSymbol || '',
            archivedAt: equipment.archivedAt,
            archiveReason: equipment.archiveReason,
            soldPrice: equipment.salePrice,
            note: equipment.note,
          };
        });

        const equipmentlessRentals: Device[] = apiRentals.filter((rental) => !rental.equipmentId && rental.status === 'active').map((rental) => ({
          id: rental.id,
          name: rental.note || 'Služba',
          type: 'Služba',
          code: `R-${rental.id.substring(0, 6)}`,
          status: 'rented',
          rentalId: rental.id,
          customerId: rental.customerId,
          customerName: rental.customerName ?? null,
          variableSymbol: rental.variableSymbol,
          monthlyPrice: rental.monthlyPrice,
          monthlyRent: rental.monthlyPrice,
          paymentDay: rental.billingDayInMonth,
          dueDay: rental.billingDayInMonth,
          rentStartDate: rental.startDate,
          startDate: rental.startDate,
          rentEndDate: rental.endDate,
          endDate: rental.endDate ?? undefined,
          installationAddress: rental.installationAddress,
          location: rental.installationAddress ?? undefined,
          protocolFile: null,
          vs: rental.variableSymbol || '',
        }));

        setCustomers(apiCustomers || []);
        setDevices([...mergedDevices, ...equipmentlessRentals]);
        setSchedules(apiSchedules || []);
        setBillingPeriods(apiPeriods.periods || []);
        
        // Ensure allocations is always an array to prevent "Cannot read properties of undefined (reading 'length')"
        const safeTransactions = apiTransactions;
        setTransactions(safeTransactions);

        // Load allocations from both database payment_allocations and embedded transactions.allocations
        const loadedAllocations: PaymentAllocation[] = [...apiAllocations];

        safeTransactions.forEach((transaction) => {
          transaction.allocations.forEach((allocation) => {
            if (!loadedAllocations.some((item) => item.id === allocation.id)) {
              loadedAllocations.push({
                ...allocation,
                bankTransactionId: allocation.bankTransactionId || transaction.id,
                allocatedAt: allocation.allocatedAt || transaction.date,
                paymentType: allocation.paymentType || transaction.paymentType || 'bank',
                receiptNumber: allocation.receiptNumber || transaction.receiptNumber,
              });
            }
          });
        });

        setAllocations(loadedAllocations);
      } catch {
        addToast('Chyba při načítání dat ze serveru. Zkontrolujte připojení k internetu.', 'error');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const availablePeriods = useMemo(() => {
    const pSet = new Set<string>(billingPeriods);
    schedules.forEach((s) => pSet.add(s.period));
    const now = new Date();
    for (let offset = 0; offset <= 3; offset += 1) {
      pSet.add(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 7));
    }
    return Array.from(pSet).sort().reverse();
  }, [billingPeriods, schedules]);

  const setSelectedPeriod = async (period: string) => {
    if (period === selectedPeriod) return;
    setIsFetching(true);
    try {
      await apiClient.billing.ensurePeriod(period);
      const [freshSchedules, freshCustomers, freshPeriods] = await Promise.all([
        apiClient.finance.getSchedules(),
        apiClient.customers.getAll(),
        apiClient.billing.getPeriods(),
      ]);
      setSchedules(freshSchedules || []);
      setCustomers(freshCustomers || []);
      setBillingPeriods(freshPeriods.periods || []);
      setSelectedPeriodState(period);
    } catch (error) {
      addToast('Zúčtovací období se nepodařilo připravit.', 'error');
      throw error;
    } finally {
      setIsFetching(false);
    }
  };

  // Helpers
  const getCustomer = (id: string) => customers.find((c) => c.id === id);
  const getDevice = (id: string) => devices.find((d) => d.id === id);
  const getSchedule = (id: string) => schedules.find((s) => s.id === id);
  const getTransaction = (id: string) => transactions.find((t) => t.id === id);

  const updateTransaction = (id: string, updates: Partial<BankTransaction>) => {
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
  };

  const getCustomerDevices = (customerId: string) =>
    devices.filter((d) => d.customerId === customerId);

  const getDeviceSchedules = (deviceId: string) =>
    schedules.filter((s) => s.deviceId === deviceId);

  const getDeviceAllocations = (deviceId: string) =>
    allocations.filter((a) => a.deviceId === deviceId);

  const getPeriodSummary = (period: string) => {
    const today = new Date().toLocaleDateString('en-CA');
    
    // Scoped to selected period
    const periodSchedules = schedules.filter((s) => s.period === period);
    const scheduledAmount = periodSchedules.reduce((sum, s) => sum + s.scheduledAmount, 0);
    // Oprava: Zaplaceno bere sumu všech PŘEDPISŮ se stavem 'paid'
    const paidAmount = periodSchedules
      .filter((s) => s.status === 'paid')
      .reduce((sum, s) => sum + s.scheduledAmount, 0);
    const remainingAmount = periodSchedules.reduce((sum, s) => sum + s.remainingAmount, 0);

    const paidCount = periodSchedules.filter((s) => s.status === 'paid' || s.remainingAmount <= 0).length;
    const partialCount = periodSchedules.filter((s) => s.status === 'partially_paid' && s.remainingAmount > 0).length;
    const unpaidCount = periodSchedules.filter((s) => s.remainingAmount > 0 && s.paidAmount === 0).length;

    const unpaidAmount = periodSchedules
      .filter((s) => s.remainingAmount > 0)
      .reduce((sum, s) => sum + s.remainingAmount, 0);

    // Global overdue (scoped to selected period and past periods)
    const overdueSchedulesToPeriod = schedules.filter(
      (s) => s.remainingAmount > 0 && s.period <= period && (s.status === 'overdue' || s.dueDate < today)
    );
    const overdueAmount = overdueSchedulesToPeriod.reduce((sum, s) => sum + s.remainingAmount, 0);
    const overdueCount = overdueSchedulesToPeriod.length;

    const unassignedTx = transactions.filter(
      (t) => t.status === 'unassigned' || t.status === 'requires_confirmation'
    );
    const unassignedTransactionsCount = unassignedTx.length;
    const unassignedTransactionsAmount = unassignedTx.reduce((sum, t) => sum + t.amount, 0);

    return {
      totalSchedules: periodSchedules.length,
      scheduledAmount,
      paidAmount,
      remainingAmount,
      unpaidAmount,
      overdueAmount,
      paidCount,
      partialCount,
      unpaidCount,
      overdueCount,
      unassignedTransactionsCount,
      unassignedTransactionsAmount,
    };
  };

  const formatCurrency = (amount: number) => {
    const formatted = Math.round(amount).toLocaleString('cs-CZ');
    return `${formatted} ${settings.currencyFormat}`;
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const [y, m, d] = dateStr.split('-');
      if (!y || !m || !d) return dateStr;
      return `${parseInt(d, 10)}. ${parseInt(m, 10)}. ${y}`;
    } catch {
      return dateStr;
    }
  };

  const formatPeriod = (periodStr: string) => {
    if (!periodStr) return '';
    const [year, month] = periodStr.split('-');
    const months = [
      'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
      'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'
    ];
    const mIdx = parseInt(month, 10) - 1;
    return `${months[mIdx] || month} ${year}`;
  };

  // Associated Bank Accounts Management
  const addAssociatedAccount = async (
    customerId: string,
    accountData: Omit<AssociatedBankAccount, 'id' | 'addedAt'>
  ) => {
    try {
      const created = await apiClient.customers.addAccount(customerId, {
        account: accountData.accountNumber,
        note: accountData.payerName || accountData.relationship || accountData.note,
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
      setCustomers((prev) => prev.map((c) => c.id === customerId
        ? {
            ...c,
            bankAccounts: (c.bankAccounts || []).filter((account) => typeof account === 'string' || account.id !== accountId),
            associatedAccounts: (c.associatedAccounts || []).filter((a) => a.id !== accountId),
          }
        : c));
      addToast('Vazba bankovního účtu byla odstraněna.', 'success');
    } catch (error: unknown) {
      addToast(`Účet se nepodařilo odebrat: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const updateAssociatedAccount = (customerId: string, account: AssociatedBankAccount) => {
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id === customerId && c.associatedAccounts) {
          return {
            ...c,
            associatedAccounts: c.associatedAccounts.map((a) => (a.id === account.id ? account : a)),
          };
        }
        return c;
      })
    );
  };

  const refundCustomerCredit = async (customerId: string, amount: number, accountId: string) => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, { amount, accountId });
      setCustomers((prev) => prev.map((customer) => customer.id === customerId
        ? { ...customer, creditBalance: result.creditBalance }
        : customer));
      addToast('Přeplatek byl zaevidován k vrácení na účet.', 'success');
    } catch (error: unknown) {
      addToast(`Přeplatek se nepodařilo vrátit: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  // Customer Documents Management
  const addCustomerDocument = (
    customerId: string,
    doc: Omit<CustomerDocument, 'id' | 'uploadDate'> & { uploadDate?: string }
  ) => {
    const docId = `DOC-${customerId}-${Date.now()}`;
    const newDoc: CustomerDocument = {
      id: docId,
      name: doc.name,
      fileUrl: doc.fileUrl,
      size: doc.size || '150 kB',
      uploadDate: doc.uploadDate || new Date().toISOString().slice(0, 10),
      rentalId: doc.rentalId,
      type: doc.type || 'smlouva',
    };

    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id === customerId) {
          const existing = c.documents || [];
          return {
            ...c,
            documents: [newDoc, ...existing],
          };
        }
        return c;
      })
    );

    // If attached to a rental as protocol, also update device.handoverProtocol
    if (doc.rentalId && doc.type === 'protokol') {
      const rentalId = doc.rentalId;
      setDevices((prev) =>
        prev.map((d) => {
          if (d.rentalId === rentalId) {
            return {
              ...d,
              handoverProtocol: {
                id: docId,
                fileName: doc.name,
                fileSize: doc.size || '150 kB',
                uploadedAt: newDoc.uploadDate,
                fileType: doc.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'other',
                fileDataUrl: doc.fileUrl,
                docNumber: `PP-${new Date().getFullYear()}-${rentalId.slice(-4)}`,
              },
            };
          }
          return d;
        })
      );
    }
  };

  const removeCustomerDocument = (customerId: string, documentId: string) => {
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id === customerId && c.documents) {
          return {
            ...c,
            documents: c.documents.filter((d) => d.id !== documentId),
          };
        }
        return c;
      })
    );
  };

  // CRUD Actions
  const addToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => removeToast(id), 5000);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  
  const addUser = (userData: Omit<AppUser, 'id'>) => {
    const newUser: AppUser = {
      ...userData,
      id: `user-${Date.now()}`
    };
    setUsers(prev => [...prev, newUser]);
    addToast(`Uživatel ${newUser.fullName} byl přidán.`, 'success');
  };

  
  const updateUser = (id: string, data: Partial<AppUser>) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...data } : u));
    addToast(`Údaje uživatele byly aktualizovány.`, 'success');
  };

  const updateUserRole = (id: string, role: UserRole) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, role } : u));
    addToast(`Role uživatele byla změněna.`, 'success');
  };

  const toggleUserStatus = (id: string, isActive: boolean) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, isActive } : u));
    addToast(`Stav uživatele byl změněn.`, 'success');
  };

  const deleteUser = (id: string) => {
    setUsers(prev => prev.filter(u => u.id !== id));
    addToast(`Uživatel byl odebrán.`, 'success');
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
      });
      
      // Merge with deviceData to ensure any missing frontend-only properties are present, but prioritize API response
      const newDevice: Device = {
        ...deviceData,
        ...newDeviceFromApi,
        code: deviceData.code || newDeviceFromApi.internalCode,
        customerId: deviceData.customerId,
        customerName: null,
        variableSymbol: deviceData.vs || null,
        paymentDay: deviceData.dueDay ?? null,
        rentStartDate: deviceData.startDate || null,
        rentEndDate: deviceData.endDate || null,
        installationAddress: deviceData.location || null,
        protocolFile: null,
        monthlyRent: Number(newDeviceFromApi.monthlyPrice ?? deviceData.monthlyRent),
        startDate: deviceData.startDate,
        vs: deviceData.vs,
      };
      const newDeviceId = newDevice.id;
      setDevices((prev) => [newDevice, ...prev]);

      // Synchronize handover protocol with customer.documents
      const activeProtocol = newDevice.handoverProtocol || newDevice.protocolFile;
      if (newDevice.customerId && activeProtocol) {
        const docId = activeProtocol.id || `DOC-${newDeviceId}-${Date.now()}`;
        const newDoc: CustomerDocument = {
          id: docId,
          name: activeProtocol.fileName || ('name' in activeProtocol ? activeProtocol.name : 'Předávací protokol'),
          fileUrl: activeProtocol.fileDataUrl,
          size: activeProtocol.fileSize || '150 kB',
          uploadDate: activeProtocol.uploadedAt || new Date().toISOString().slice(0, 10),
          rentalId: newDevice.rentalId || undefined,
          type: 'protokol',
        };
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === newDevice.customerId) {
              const existing = c.documents || [];
              return {
                ...c,
                documents: [newDoc, ...existing.filter((d) => d.rentalId !== newDevice.rentalId)],
              };
            }
            return c;
          })
        );
      }

      return newDevice;
    } catch (error: unknown) {
      addToast(`Nepodařilo se přidat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const updateDevice = async (updatedDevice: Device): Promise<void> => {
    try {
      if (updatedDevice.type) {
        addDeviceType(updatedDevice.type);
      }
      
      await apiClient.equipment.update(updatedDevice.id, updatedDevice);
      
      setDevices((prev) => prev.map((d) => (d.id === updatedDevice.id ? updatedDevice : d)));

    // Synchronize handover protocol with customer.documents
    const activeProtocol = updatedDevice.handoverProtocol || updatedDevice.protocolFile;
    if (updatedDevice.customerId) {
      if (activeProtocol) {
        const docId = activeProtocol.id || `DOC-${updatedDevice.id}`;
        const newDoc: CustomerDocument = {
          id: docId,
          name: activeProtocol.fileName || ('name' in activeProtocol ? activeProtocol.name : 'Předávací protokol'),
          fileUrl: activeProtocol.fileDataUrl,
          size: activeProtocol.fileSize || '150 kB',
          uploadDate: activeProtocol.uploadedAt || new Date().toISOString().slice(0, 10),
          rentalId: updatedDevice.rentalId || undefined,
          type: 'protokol',
        };
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === updatedDevice.customerId) {
              const existing = c.documents || [];
              return {
                ...c,
                documents: [newDoc, ...existing.filter((d) => d.id !== docId && d.rentalId !== updatedDevice.rentalId)],
              };
            }
            return c;
          })
        );
      } else {
        // If protocol was removed/cleared from device, remove it from customer documents
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === updatedDevice.customerId && c.documents) {
              return {
                ...c,
                documents: c.documents.filter((d) => d.rentalId !== updatedDevice.rentalId || d.type !== 'protokol'),
              };
            }
            return c;
          })
        );
      }
    }
    } catch (error: unknown) {
      addToast(`Nepodařilo se upravit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const deleteDevice = async (deviceId: string): Promise<void> => {
    try {
      await apiClient.equipment.delete(deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setSchedules((prev) => prev.filter((s) => s.deviceId !== deviceId));
    } catch (error: unknown) {
      addToast(`Nepodařilo se smazat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const archiveDevice = async (deviceId: string, reason: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.archive(deviceId, { reason });
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
    } catch (error: unknown) {
      addToast(`Nepodařilo se archivovat zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const restoreDevice = async (deviceId: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.update(deviceId, { status: 'available', archiveReason: null });
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
    } catch (error: unknown) {
      addToast(`Nepodařilo se obnovit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const terminateLease = async (deviceId: string, returnDate?: string, note?: string, settlementMode: 'end_of_month' | 'prorated' = 'end_of_month'): Promise<void> => {
    try {
      const device = devices.find(d => d.id === deviceId);
      if (!device) throw new Error('Zařízení nenalezeno.');
      const rentalId = device.rentalId || deviceId;
      
      await apiClient.rentals.returnRental(rentalId, { returnedAt: returnDate, note, settlementMode });

      setDevices((prev) =>
      prev.map((d) => {
        if (d.id === deviceId) {
          return {
            ...d,
            status: 'available', // available instead of in_stock for new backend
            customerId: null,
            customerName: null,
            rentalId: null,
            previousCustomerId: d.customerId || d.previousCustomerId || undefined,
            variableSymbol: null,
            monthlyPrice: null,
            paymentDay: null,
            rentStartDate: null,
            rentEndDate: returnDate || new Date().toISOString().slice(0, 10),
            installationAddress: null,
            monthlyRent: 0,
            dueDay: undefined,
            startDate: d.startDate || '',
            endDate: returnDate || new Date().toISOString().slice(0, 10),
            vs: '',
            location: '',
            protocolFile: null,
            handoverProtocol: undefined,
            note: note ? `${d.note ? d.note + ' | ' : ''}${note}` : d.note,
          };
        }
        return d;
      })
    );

    addToast('Pronájem byl úspěšně ukončen a zařízení vráceno na sklad.', 'success');
    } catch (error: unknown) {
      addToast(`Nepodařilo se ukončit výpůjčku: ${getErrorMessage(error)}`, 'error');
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
        endDate: cleanEndDate || undefined
      });

      const targetCust = customers.find((c) => c.id === data.customerId);

      // Update device in local state from API response
      setDevices((prev) =>
        prev.map((d) => {
          if (d.id === deviceId) {
            return {
              ...d,
              rentalId: result.rental.id,
              customerId: data.customerId,
              customerName: targetCust?.name || result.rental.customerName || null,
              status: 'rented',
              variableSymbol: data.vs,
              monthlyPrice: Math.max(0, data.monthlyRent),
              paymentDay: dueDay,
              rentStartDate: data.startDate,
              rentEndDate: cleanEndDate,
              installationAddress: cleanLocation,
              startDate: data.startDate,
              endDate: cleanEndDate || undefined,
              monthlyRent: Math.max(0, data.monthlyRent),
              dueDay,
              vs: data.vs,
              location: cleanLocation || undefined,
              handoverProtocol: data.protocol,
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

      // Synchronize protocol with customer.documents
      if (data.protocol) {
        const proto = data.protocol;
        const docId = proto.id || `DOC-${deviceId}-${Date.now()}`;
        const newDoc: CustomerDocument = {
          id: docId,
          name: proto.fileName,
          fileUrl: proto.fileDataUrl,
          size: proto.fileSize || '150 kB',
          uploadDate: proto.uploadedAt || new Date().toISOString().slice(0, 10),
          type: 'protokol',
        };
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === data.customerId) {
              const existing = c.documents || [];
              return {
                ...c,
                documents: [newDoc, ...existing.filter((d) => d.deviceId !== deviceId)],
              };
            }
            return c;
          })
        );
      }
    } catch (error: unknown) {
      addToast(`Nepodařilo se přiřadit zařízení: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };

  const getOrCreateScheduleForDevice = (deviceId: string, period: string): PaymentSchedule => {
    const existing = schedules.find((s) => s.deviceId === deviceId && s.period === period);
    if (existing) return existing;

    const dev = devices.find((d) => d.id === deviceId);
    const dueDay = dev?.dueDay || 15;
    const dueDayStr = String(dueDay).padStart(2, '0');
    return {
      id: `SCH-${deviceId}-${period}`,
      period,
      deviceId,
      customerId: dev?.customerId || '',
      vs: dev?.vs || '',
      dueDate: `${period}-${dueDayStr}`,
      scheduledAmount: dev?.monthlyRent || 0,
      paidAmount: 0,
      remainingAmount: dev?.monthlyRent || 0,
      status: 'unpaid',
      isPrepaid: period > '2026-09',
      invoiceNumber: `FV-${period.replace('-', '')}-${dev?.vs ? dev.vs.slice(-4) : '0000'}`,
    };
  };

  const recordBatchCashPayment = async (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber: string;
    note?: string;
    cashierName?: string;
  }): Promise<boolean> => {
    if (!data.items || data.items.length === 0) return false;

    const validItems = data.items.filter((item) => item.amount > 0);
    if (validItems.length === 0) return false;

    const totalAmount = validItems.reduce((sum, item) => sum + item.amount, 0);
    const txId = `TX-CASH-${Date.now()}`;
    const cashier = data.cashierName || currentUser?.fullName || 'Uživatel';

    const newAllocations: PaymentAllocation[] = [];
    const scheduleUpdates: Map<string, { paidAmount: number; remainingAmount: number; status: ScheduleStatus; isPrepaid?: boolean }> = new Map();
    const newSchedulesCreated: PaymentSchedule[] = [];

    const todayStr = new Date().toLocaleDateString('en-CA');
    const currentMonth = todayStr.slice(0, 7);

    validItems.forEach((item, idx) => {
      let sch = schedules.find((s) => s.id === item.scheduleId);
      if (!sch && item.scheduleId.startsWith('SCH-')) {
        const parts = item.scheduleId.replace('SCH-', '').split('-');
        if (parts.length >= 3) {
          const period = `${parts[parts.length - 2]}-${parts[parts.length - 1]}`;
          const devId = parts.slice(0, parts.length - 2).join('-');
          sch = getOrCreateScheduleForDevice(devId, period);
          newSchedulesCreated.push(sch);
        }
      }
      if (!sch) return;

      const needed = Math.max(0, sch.remainingAmount);

      if (item.amount <= needed || needed === 0) {
        // Normal payment
        const allocId = `ALLOC-CASH-${Date.now()}-${idx}-${newAllocations.length}`;
        newAllocations.push({
          id: allocId,
          bankTransactionId: txId,
          paymentScheduleId: sch.id,
          customerId: sch.customerId,
          deviceId: sch.deviceId,
          amount: item.amount,
          allocatedAt: data.paymentDate,
          paymentType: 'cash',
          receiptNumber: data.receiptNumber,
          note: data.note || `Příjmový pokladní doklad ${data.receiptNumber}`,
        });

        const newPaid = sch.paidAmount + item.amount;
        const newRemaining = Math.max(0, sch.scheduledAmount - newPaid);
        let newStatus: ScheduleStatus = 'partially_paid';
        if (newRemaining === 0) {
          newStatus = sch.period > currentMonth ? 'prepaid' : 'paid';
        } else if (newPaid === 0) {
          newStatus = sch.status === 'overdue' ? 'overdue' : 'unpaid';
        }

        scheduleUpdates.set(sch.id, {
          paidAmount: newPaid,
          remainingAmount: newRemaining,
          status: newStatus,
          isPrepaid: sch.period > currentMonth || sch.isPrepaid,
        });
      } else {
        // OVERPAYMENT: Plně uhradíme aktuální předpis a přebytek alokujeme do budoucích období
        const allocId = `ALLOC-CASH-${Date.now()}-${idx}-${newAllocations.length}`;
        newAllocations.push({
          id: allocId,
          bankTransactionId: txId,
          paymentScheduleId: sch.id,
          customerId: sch.customerId,
          deviceId: sch.deviceId,
          amount: needed,
          allocatedAt: data.paymentDate,
          paymentType: 'cash',
          receiptNumber: data.receiptNumber,
          note: data.note || `Příjmový pokladní doklad ${data.receiptNumber}`,
        });

        const newPaid = sch.paidAmount + needed;
        scheduleUpdates.set(sch.id, {
          paidAmount: newPaid,
          remainingAmount: 0,
          status: sch.period > currentMonth ? 'prepaid' : 'paid',
          isPrepaid: sch.period > currentMonth || sch.isPrepaid,
        });

        // Alokace přeplatku na následující měsíce
        let remainder = item.amount - needed;
        let currPeriod = sch.period;
        const devId = sch.deviceId;

        while (remainder > 0) {
          currPeriod = getNextPeriod(currPeriod, 1);
          let nextSch = schedules.find((s) => s.deviceId === devId && s.period === currPeriod);
          if (!nextSch) {
            nextSch = getOrCreateScheduleForDevice(devId, currPeriod);
            newSchedulesCreated.push(nextSch);
          }

          const nextNeeded = Math.max(0, nextSch.remainingAmount);
          const takeAmount = nextNeeded > 0 ? Math.min(remainder, nextNeeded) : remainder;
          remainder -= takeAmount;

          const nextAllocId = `ALLOC-CASH-${Date.now()}-${idx}-${newAllocations.length}`;
          newAllocations.push({
            id: nextAllocId,
            bankTransactionId: txId,
            paymentScheduleId: nextSch.id,
            customerId: nextSch.customerId || sch.customerId,
            deviceId: nextSch.deviceId || sch.deviceId,
            amount: takeAmount,
            allocatedAt: data.paymentDate,
            paymentType: 'cash',
            receiptNumber: data.receiptNumber,
            note: `Předplatba na období ${currPeriod} (PPD ${data.receiptNumber})`,
          });

          const nextNewPaid = nextSch.paidAmount + takeAmount;
          const nextNewRemaining = Math.max(0, nextSch.scheduledAmount - nextNewPaid);
          scheduleUpdates.set(nextSch.id, {
            paidAmount: nextNewPaid,
            remainingAmount: nextNewRemaining,
            status: nextNewRemaining === 0 ? 'prepaid' : 'partially_paid',
            isPrepaid: true,
          });

          if (takeAmount <= 0) break;
        }
      }
    });

    const firstSch = schedules.find((s) => s.id === validItems[0].scheduleId) || newSchedulesCreated[0];
    const primaryCust = firstSch ? customers.find((c) => c.id === firstSch.customerId) : null;

    try {
      // 1. Persist transaction
      const txPayload = {
        id: txId,
        date: data.paymentDate,
        amount: String(totalAmount),
        counterAccount: 'POKLADNA',
        counterAccountName: primaryCust ? `Hotovost • ${primaryCust.name}` : 'Příjmový pokladní doklad',
        vs: validItems.length === 1 && firstSch ? firstSch.vs : 'Hromadná platba',
        message: data.note
          ? `[Hotovost - ${data.receiptNumber}] ${data.note}`
          : `[Hotovost - ${data.receiptNumber}] Úhrada ${validItems.length} předpisů v hotovosti`,
        status: 'paired' as const,
        paymentType: 'cash' as const,
        receiptNumber: data.receiptNumber,
        cashierName: cashier,
      };
      const savedTx = await apiClient.finance.createTransaction(txPayload);

      // 2. Persist newly created schedules if any FIRST to guarantee FK integrity
      if (newSchedulesCreated.length > 0) {
        await apiClient.finance.createSchedules(newSchedulesCreated);
      }

      // 3. Persist allocations (batch)
      const allocPayloads = newAllocations.map((a) => ({
        ...a,
        bankTransactionId: savedTx.id,
        amount: String(a.amount),
        allocatedAt: a.allocatedAt,
      }));
      if (allocPayloads.length > 0) {
        await apiClient.finance.createAllocations(allocPayloads);
      }

      // 4. Persist schedule updates
      await Promise.all(
        Array.from(scheduleUpdates.entries()).map(([schId, upd]) =>
          apiClient.finance.updateSchedule(schId, {
            paidAmount: String(upd.paidAmount),
            remainingAmount: String(upd.remainingAmount),
            status: upd.status,
            lastPaymentDate: data.paymentDate,
            isPrepaid: upd.isPrepaid ?? false,
          })
        )
      );

      // 5. Update local state
      const newTx: BankTransaction = {
        ...savedTx,
        customerId: primaryCust?.id || firstSch?.customerId,
        deviceId: firstSch?.deviceId,
        amount: totalAmount,
        allocations: newAllocations,
      };

      setSchedules((prev) => {
        const existingIds = new Set(prev.map((s) => s.id));
        const newOnes = newSchedulesCreated.filter((s) => !existingIds.has(s.id));
        const all = [...newOnes, ...prev];
        return all.map((s) => {
          const update = scheduleUpdates.get(s.id);
          if (update) {
            return {
              ...s,
              paidAmount: update.paidAmount,
              remainingAmount: update.remainingAmount,
              status: update.status,
              isPrepaid: update.isPrepaid || s.isPrepaid,
              lastPaymentDate: data.paymentDate,
            };
          }
          return s;
        });
      });

      setAllocations((prev) => [...newAllocations, ...prev]);
      setTransactions((prev) => [newTx, ...prev]);

      return true;
    } catch (error: unknown) {
      addToast(`Nepodařilo se zaznamenat platbu: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };

  const addCustomer = async (custData: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer> => {
    try {
      const newCustomerFromApi = await apiClient.customers.create(custData);
      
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
      await apiClient.customers.update(updatedCustomer.id, updatedCustomer);
      setCustomers((prev) => prev.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c)));
      
      // Update customer name in devices if it changed
      setDevices((prev) =>
        prev.map((d) => {
          if (d.customerId === updatedCustomer.id && d.customerName !== updatedCustomer.name) {
            return { ...d, customerName: updatedCustomer.name };
          }
          return d;
        })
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
    rememberAccountForCustomer?: { customerId: string; payerName?: string; relationship?: string; note?: string }
  ): Promise<boolean> => {
    try {
      if (allocationsList.length === 0) return false;
      const customerId = rememberAccountForCustomer?.customerId || schedules.find(s => s.id === allocationsList[0].scheduleId)?.customerId;
      
      await apiClient.finance.pairPayment(transactionId, {
        customerId,
        allocations: allocationsList,
        note,
        rememberAccount: rememberAccountForCustomer
      });

      // Reload data to reflect new credit balance, schedules, allocations, and transactions
      const [apiTransactions, apiSchedules, apiAllocations, apiCustomers] = await Promise.all([
        apiClient.finance.getTransactions(),
        apiClient.finance.getSchedules(),
        apiClient.finance.getAllocations(),
        apiClient.customers.getAll()
      ]);
      setTransactions(apiTransactions);
      setSchedules(apiSchedules);
      setAllocations(apiAllocations);
      setCustomers(apiCustomers);

      return true;
    } catch (error: unknown) {
      addToast(`Nepodařilo se přiřadit platbu: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };

  const batchMarkSchedulesPaid = async (scheduleIds: string[], customNote?: string): Promise<void> => {
    const today = new Date().toISOString().slice(0, 10);
    const newAllocations: PaymentAllocation[] = [];
    const newTransactions: BankTransaction[] = [];

    scheduleIds.forEach((id) => {
      const sch = schedules.find((s) => s.id === id);
      if (sch && sch.remainingAmount > 0) {
        const txId = `MAN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const cust = customers.find((c) => c.id === sch.customerId);
        const allocation: PaymentAllocation = {
          id: `ALLOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          bankTransactionId: txId,
          paymentScheduleId: sch.id,
          customerId: sch.customerId,
          deviceId: sch.deviceId,
          amount: sch.remainingAmount,
          allocatedAt: today,
          receiptNumber: 'Ruční vyrovnání / Zápočet',
          note: customNote || 'Ruční vyrovnání / Zápočet',
        };
        newAllocations.push(allocation);
        newTransactions.push({
          id: txId,
          date: today,
          amount: sch.remainingAmount,
          counterAccount: 'RUČNÍ VYROVNÁNÍ',
          counterAccountName: cust ? `Zápočet • ${cust.name}` : 'Ruční vyrovnání / Zápočet',
          vs: sch.vs,
          message: `[Ruční vyrovnání / Zápočet] Úhrada předpisu ${sch.period}`,
          status: 'paired',
          allocations: [allocation],
        });
      }
    });

    try {
      // 1. Persist transactions + allocations in DB
      for (const tx of newTransactions) {
        const { allocations: txAllocs, ...txPayload } = tx;
        await apiClient.finance.createTransaction({
          ...txPayload,
          amount: String(txPayload.amount),
        });
        if (txAllocs && txAllocs.length > 0) {
          await apiClient.finance.createAllocations(
            txAllocs.map((a) => ({ ...a, amount: String(a.amount) }))
          );
        }
      }

      // 2. Update schedules in DB
      await Promise.all(
        scheduleIds.map((id) => {
          const sch = schedules.find((s) => s.id === id);
          if (!sch || sch.remainingAmount <= 0) return Promise.resolve();
          return apiClient.finance.updateSchedule(id, {
            paidAmount: String(sch.scheduledAmount),
            remainingAmount: '0',
            status: 'paid',
            lastPaymentDate: today,
          });
        })
      );

      // 3. Update local state
      setSchedules((prev) =>
        prev.map((s) => {
          if (scheduleIds.includes(s.id)) {
            return {
              ...s,
              paidAmount: s.scheduledAmount,
              remainingAmount: 0,
              status: 'paid' as ScheduleStatus,
              lastPaymentDate: today,
            };
          }
          return s;
        })
      );

      if (newAllocations.length > 0) {
        setAllocations((prev) => [...newAllocations, ...prev]);
        setTransactions((prev) => [...newTransactions, ...prev]);
      }
    } catch (error: unknown) {
      addToast(`Nepodařilo se označit předpisy jako zaplacené: ${getErrorMessage(error)}`, 'error');
    }
  };

  const manualMarkSchedulePaid = async (scheduleId: string, note?: string): Promise<void> => {
    await batchMarkSchedulesPaid([scheduleId], note || 'Ruční vyrovnání / Zápočet');
  };

  const stornoPaymentAllocation = async (allocationId: string): Promise<boolean> => {
    let alloc = allocations.find((a) => a.id === allocationId);
    if (!alloc) {
      alloc = allocations.find((a) => a.bankTransactionId === allocationId || a.receiptNumber === allocationId);
    }
    if (!alloc) {
      for (const tx of transactions) {
        const found = (tx.allocations || []).find((a) => a.id === allocationId || a.bankTransactionId === allocationId || a.receiptNumber === allocationId);
        if (found) {
          alloc = found;
          break;
        }
      }
    }

    try {
      const targetId = alloc ? alloc.id : allocationId;
      await apiClient.finance.unpairAllocation(targetId);
    } catch (error: unknown) {
      addToast(`Platbu se nepodařilo odpárovat: ${getErrorMessage(error)}`, 'error');
      return false;
    }

    if (!alloc) {
      addToast('Platba byla úspěšně odpárována.', 'success');
      return true;
    }

    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);

    // 1. Recalculate the associated schedule
    if (sch) {
      const newPaidAmount = Math.max(0, sch.paidAmount - alloc.amount);
      const newRemainingAmount = Math.max(0, sch.scheduledAmount - newPaidAmount);

      let newStatus: ScheduleStatus;
      if (newRemainingAmount === 0) {
        newStatus = 'paid';
      } else if (newPaidAmount > 0) {
        newStatus = 'partially_paid';
      } else {
        // newPaidAmount === 0 -> determine if overdue or unpaid
        newStatus = 'unpaid';
      }

      // Check remaining allocations for lastPaymentDate
      const remainingAllocs = allocations.filter(
        (a) => a.paymentScheduleId === sch.id && a.id !== allocationId
      );
      const lastPaymentDate =
        remainingAllocs.length > 0
          ? [...remainingAllocs].sort((a, b) => b.allocatedAt.localeCompare(a.allocatedAt))[0].allocatedAt
          : undefined;

      setSchedules((prev) =>
        prev.map((s) =>
          s.id === sch.id
            ? {
                ...s,
                paidAmount: newPaidAmount,
                remainingAmount: newRemainingAmount,
                status: newStatus,
                lastPaymentDate,
              }
            : s
        )
      );
    }

    // 2. Remove allocation
    setAllocations((prev) => prev.filter((a) => a.id !== allocationId));

    // 3. Update or remove associated transaction
    if (alloc.bankTransactionId) {
      const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
      if (tx) {
        const remainingTxAllocations = (tx.allocations || []).filter((a) => a.id !== allocationId);

        // Účetní transakci zachováme bez ohledu na způsob platby; mění se jen vazba.
        setTransactions((prev) =>
          prev.map((t) => {
            if (t.id !== tx.id) return t;
            return {
              ...t,
              status: remainingTxAllocations.length === 0 ? 'unassigned' : 'partially_allocated',
              allocations: remainingTxAllocations,
            };
          })
        );
      }
    }

    addToast('Platba byla úspěšně odpárována a vrácena k vyřešení.', 'success');
    return true;
  };

  const updateSettings = (newSettings: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };


  const refreshFinanceData = async (): Promise<void> => {
    const [freshCustomers, freshSchedules, freshTransactions, freshAllocations] = await Promise.all([
      apiClient.customers.getAll(),
      apiClient.finance.getSchedules(),
      apiClient.finance.getTransactions(),
      apiClient.finance.getAllocations(),
    ]);

    setCustomers(freshCustomers);
    setSchedules(freshSchedules);
    setTransactions(freshTransactions);
    setAllocations(freshAllocations);
  };

  const navigateToDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setSelectedCustomerId(null);
    setSelectedScheduleId(null);
    setCurrentView('devices');
  };

  const navigateToCustomer = (customerId: string, scheduleFilter: 'all' | 'unpaid' | 'paid' = 'all') => {
    setSelectedCustomerId(customerId);
    setCustomerScheduleFilter(scheduleFilter);
    setSelectedDeviceId(null);
    setSelectedScheduleId(null);
    setCurrentView('customers');
  };

  const navigateToSchedule = (scheduleId: string) => {
    const sch = schedules.find((s) => s.id === scheduleId);
    if (sch) {
      setSelectedPeriod(sch.period);
    }
    setSelectedScheduleId(scheduleId);
  };

  return (
    <AppContext.Provider
      value={{
        isLoading,
        setIsLoading,
        isFetching,
        setIsFetching,
        customers,
        devices,
        deviceTypes,
        addDeviceType,
        removeDeviceType,
        schedules,
        transactions,
        allocations,
        settings,
        selectedPeriod,
        setSelectedPeriod,
        availablePeriods,
        currentView,
        setCurrentView,
        selectedDeviceId,
        setSelectedDeviceId,
        selectedCustomerId,
        setSelectedCustomerId,
        customerScheduleFilter,
        selectedScheduleId,
        setSelectedScheduleId,
        selectedTransactionId,
        setSelectedTransactionId,
        pairingTransaction,
        setPairingTransaction,
        users,
        currentUser,
        setCurrentUser,
        addUser,
        updateUser,
        updateUserRole,
        toggleUserStatus,
        deleteUser,
        currentUserStr: currentUser?.fullName || 'Neznámý',
        addDevice,
        updateDevice,
        deleteDevice,
        archiveDevice,
        restoreDevice,
        terminateLease,
        assignDeviceToCustomer,
        recordBatchCashPayment,
        addCustomer,
        updateCustomer,
        addAssociatedAccount,
        removeAssociatedAccount,
        updateAssociatedAccount,
        refundCustomerCredit,
        addCustomerDocument,
        removeCustomerDocument,
        allocateTransactionToSchedule,
        allocateTransactionToMultipleSchedules,
        batchMarkSchedulesPaid,
        manualMarkSchedulePaid,
        stornoPaymentAllocation,
        updateSettings,

        refreshFinanceData,
        navigateToDevice,
        navigateToCustomer,
        navigateToSchedule,
        getCustomer,
        getDevice,
        getSchedule,
        getTransaction,
        updateTransaction,
        getCustomerDevices,
        getDeviceSchedules,
        getOrCreateScheduleForDevice,
        getDeviceAllocations,
        getPeriodSummary,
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
