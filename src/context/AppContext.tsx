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
  MatchCandidate,
  DEFAULT_DEVICE_TYPES,
  AppUser,
  UserRole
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
import { evaluateTransactionPairing, isAccountMatch } from '../utils/pairingEngine';
import { apiClient } from '../api/client';
import { getNextPeriod } from '../utils/exportUtils';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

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
  setSelectedPeriod: (period: string) => void;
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
  addDevice: (deviceData: Omit<Device, 'id'>) => Promise<Device>;
  updateDevice: (device: Device) => Promise<void>;
  deleteDevice: (deviceId: string) => Promise<void>;
  archiveDevice: (deviceId: string, reason: string) => Promise<void>;
  restoreDevice: (deviceId: string) => Promise<void>;
  terminateLease: (deviceId: string, returnDate?: string, note?: string) => Promise<void>;
  assignDeviceToCustomer: (deviceId: string, data: { customerId: string; startDate: string; endDate?: string; monthlyRent: number; dueDay: number; vs: string; location?: string; protocol?: import('../types').HandoverProtocol }) => Promise<void>;
  recordCashPayment: (data: { scheduleId: string; amount: number; paymentDate: string; receiptNumber: string; note?: string; cashierName?: string }) => Promise<boolean>;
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
  addAssociatedAccount: (customerId: string, account: Omit<AssociatedBankAccount, 'id' | 'addedAt'>) => void;
  removeAssociatedAccount: (customerId: string, accountId: string) => void;
  updateAssociatedAccount: (customerId: string, account: AssociatedBankAccount) => void;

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

  confirmRecommendedPairing: (transactionId: string, rememberAccount?: boolean) => Promise<boolean>;

  batchMarkSchedulesPaid: (scheduleIds: string[]) => Promise<void>;
  manualMarkSchedulePaid: (scheduleId: string, note?: string) => Promise<void>;
  stornoPaymentAllocation: (allocationId: string) => Promise<boolean>;
  updateSettings: (newSettings: Partial<AppSettings>) => void;

  importBankTransactions: (newTransactions: BankTransaction[]) => void;
  navigateToDevice: (deviceId: string) => void;
  navigateToCustomer: (customerId: string) => void;
  navigateToSchedule: (scheduleId: string) => void;

  // Computeds & Helpers
  getCustomer: (id: string) => Customer | undefined;
  getDevice: (id: string) => Device | undefined;
  getSchedule: (id: string) => PaymentSchedule | undefined;
  getTransaction: (id: string) => BankTransaction | undefined;
  updateTransaction: (id: string, updates: Partial<BankTransaction>) => void;
  getCustomerTotalRent: (customerId: string) => number;
  getCustomerTotalDebt: (customerId: string) => number;
  getCustomerOverdueAmount: (customerId: string) => number;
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
  globalReceiptData: any;
  setGlobalReceiptData: (data: any) => void;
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
  const [selectedPeriod, setSelectedPeriod] = useState<string>('2026-09');
  const [currentView, setCurrentView] = useState<NavigationView>('dashboard');

  useEffect(() => {
    if (user) {
      setCurrentUser({
        id: user.id,
        login: user.email,
        fullName: user.email,
        role: user.role as any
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
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [pairingTransaction, setPairingTransaction] = useState<BankTransaction | null>(null);

  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [globalReceiptData, setGlobalReceiptData] = useState<any | null>(null);

  // Fetch data from API on mount
  useEffect(() => {
    async function loadData() {
      try {
        const [apiCustomers, apiEquipment, apiRentals, apiSchedules, apiTransactions, apiAllocations] = await Promise.all([
          apiClient.customers.getAll(),
          apiClient.equipment.getAll(),
          apiClient.rentals.getAll(),
          apiClient.finance.getSchedules(),
          apiClient.finance.getTransactions(),
          apiClient.finance.getAllocations().catch(() => []),
        ]);
        
        // Merge equipment and rentals to match frontend Device interface
        const mergedDevices = apiEquipment.map((eq: any) => {
          const activeRental = apiRentals.find((r: any) => r.equipmentId === eq.id && r.status === 'active');
          return {
            ...eq,
            status: activeRental ? 'rented' : eq.status,
            code: eq.internalCode || eq.id,
            rentalId: activeRental?.id || null,
            customerId: activeRental?.customerId || null,
            customerName: activeRental?.customerName || null,
            variableSymbol: activeRental?.variableSymbol || null,
            monthlyPrice: activeRental ? activeRental.monthlyPrice : eq.monthlyPrice,
            monthlyRent: activeRental ? activeRental.monthlyPrice : eq.monthlyPrice,
            paymentDay: activeRental?.billingDayInMonth || 15,
            dueDay: activeRental?.billingDayInMonth || 15,
            rentStartDate: activeRental?.startDate || null,
            startDate: activeRental?.startDate || null,
            rentEndDate: activeRental?.endDate || null,
            endDate: activeRental?.endDate || null,
            installationAddress: activeRental?.installationAddress || null,
            location: activeRental?.installationAddress || null,
            vs: activeRental?.variableSymbol || '',
          };
        });

        const equipmentlessRentals = apiRentals.filter((r: any) => !r.equipmentId && r.status === 'active').map((r: any) => ({
          id: r.id,
          name: r.note || 'Služba',
          type: 'Služba',
          code: `R-${r.id.substring(0, 6)}`,
          status: 'rented',
          rentalId: r.id,
          customerId: r.customerId,
          customerName: r.customerName,
          variableSymbol: r.variableSymbol,
          monthlyPrice: r.monthlyPrice,
          monthlyRent: r.monthlyPrice,
          paymentDay: r.billingDayInMonth,
          dueDay: r.billingDayInMonth,
          rentStartDate: r.startDate,
          startDate: r.startDate,
          rentEndDate: r.endDate,
          endDate: r.endDate,
          installationAddress: r.installationAddress,
          location: r.installationAddress,
          vs: r.variableSymbol || '',
        }));

        setCustomers(apiCustomers || []);
        setDevices([...mergedDevices, ...equipmentlessRentals]);
        setSchedules(apiSchedules || []);
        
        // Ensure allocations is always an array to prevent "Cannot read properties of undefined (reading 'length')"
        const safeTransactions = (apiTransactions || []).map((tx: any) => ({
          ...tx,
          allocations: tx.allocations || []
        }));
        setTransactions(safeTransactions);

        // Load allocations from both database payment_allocations and embedded transactions.allocations
        const loadedAllocations: PaymentAllocation[] = [];
        (apiAllocations || []).forEach((a: any) => {
          loadedAllocations.push({
            ...a,
            amount: Number(a.amount || 0),
            allocatedAt: a.allocatedAt
              ? (typeof a.allocatedAt === 'string' ? a.allocatedAt.slice(0, 10) : new Date(a.allocatedAt).toISOString().slice(0, 10))
              : new Date().toISOString().slice(0, 10),
            paymentType: a.paymentType || 'bank',
          });
        });

        safeTransactions.forEach((tx: any) => {
          if (Array.isArray(tx.allocations)) {
            tx.allocations.forEach((ta: any) => {
              if (!loadedAllocations.some((la) => la.id === ta.id)) {
                loadedAllocations.push({
                  ...ta,
                  bankTransactionId: ta.bankTransactionId || tx.id,
                  amount: Number(ta.amount || 0),
                  allocatedAt: ta.allocatedAt
                    ? (typeof ta.allocatedAt === 'string' ? ta.allocatedAt.slice(0, 10) : new Date(ta.allocatedAt).toISOString().slice(0, 10))
                    : tx.date,
                  paymentType: ta.paymentType || tx.paymentType || 'bank',
                  receiptNumber: ta.receiptNumber || tx.receiptNumber,
                });
              }
            });
          }
        });

        setAllocations(loadedAllocations);
      } catch (err) {
        console.error('Failed to load data from API', err);
        addToast('Chyba při načítání dat ze serveru. Zkontrolujte připojení k internetu.', 'error');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const availablePeriods = useMemo(() => {
    const pSet = new Set<string>();
    schedules.forEach((s) => pSet.add(s.period));
    pSet.add('2026-09');
    pSet.add('2026-08');
    pSet.add('2026-07');
    pSet.add('2026-06');
    pSet.add('2026-05');
    pSet.add('2026-04');
    return Array.from(pSet).sort().reverse();
  }, [schedules]);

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

  const getCustomerTotalRent = (customerId: string) => {
    return devices
      .filter((d) => d.customerId === customerId && d.status === 'Aktivní')
      .reduce((sum, d) => sum + d.monthlyRent, 0);
  };

  const getCustomerTotalDebt = (customerId: string) => {
    const today = new Date().toLocaleDateString('en-CA');
    return schedules
      .filter((s) => s.customerId === customerId && s.status !== 'paid' && s.remainingAmount > 0 && s.dueDate < today)
      .reduce((sum, s) => sum + s.remainingAmount, 0);
  };

  const getCustomerOverdueAmount = (customerId: string) => {
    const today = new Date().toLocaleDateString('en-CA');
    return schedules
      .filter((s) => s.customerId === customerId && s.status !== 'paid' && s.remainingAmount > 0 && s.dueDate < today)
      .reduce((sum, s) => sum + s.remainingAmount, 0);
  };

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
  const addAssociatedAccount = (
    customerId: string,
    accountData: Omit<AssociatedBankAccount, 'id' | 'addedAt'>
  ) => {
    const newAcc: AssociatedBankAccount = {
      ...accountData,
      id: `ACC-${Date.now()}`,
      addedAt: new Date().toISOString().slice(0, 10),
    };

    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id === customerId) {
          const list = c.associatedAccounts || [];
          const secondary = c.bankAccounts || (c.bankAccount ? [c.bankAccount] : []);
          const exists = secondary.some((a: any) => (typeof a === 'string' ? a : a?.account) === newAcc.accountNumber);
          const updatedSecondary = exists
            ? secondary
            : [...secondary, { account: newAcc.accountNumber, note: newAcc.payerName || newAcc.relationship || c.name }];
          return {
            ...c,
            bankAccounts: updatedSecondary,
            associatedAccounts: [...list, newAcc],
          };
        }
        return c;
      })
    );
  };

  const removeAssociatedAccount = (customerId: string, accountId: string) => {
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id === customerId && c.associatedAccounts) {
          return {
            ...c,
            associatedAccounts: c.associatedAccounts.filter((a) => a.id !== accountId),
          };
        }
        return c;
      })
    );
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
      setDevices((prev) =>
        prev.map((d) => {
          if (d.rentalId === doc.rentalId) {
            return {
              ...d,
              handoverProtocol: {
                id: docId,
                fileName: doc.name,
                fileSize: doc.size || '150 kB',
                uploadedAt: newDoc.uploadDate,
                fileType: doc.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'other',
                fileDataUrl: doc.fileUrl,
                docNumber: `PP-${new Date().getFullYear()}-${doc.rentalId.slice(-4)}`,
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

  const addDevice = async (deviceData: Omit<Device, 'id'>): Promise<Device> => {
    try {
      if (deviceData.type) {
        addDeviceType(deviceData.type);
      }
      
      const newDeviceFromApi = await apiClient.equipment.create(deviceData);
      
      // Merge with deviceData to ensure any missing frontend-only properties are present, but prioritize API response
      const newDevice: Device = {
        ...deviceData,
        ...newDeviceFromApi,
      };
      const newDeviceId = newDevice.id;
      setDevices((prev) => [newDevice, ...prev]);

      // Synchronize handover protocol with customer.documents
      const activeProtocol = newDevice.handoverProtocol || (newDevice as any).protocolFile;
      if (newDevice.customerId && activeProtocol) {
        const docId = activeProtocol.id || `DOC-${newDeviceId}-${Date.now()}`;
        const newDoc: CustomerDocument = {
          id: docId,
          name: activeProtocol.fileName,
          fileUrl: activeProtocol.fileDataUrl,
          size: activeProtocol.fileSize || '150 kB',
          uploadDate: activeProtocol.uploadedAt || new Date().toISOString().slice(0, 10),
          rentalId: (newDevice as any).rentalId || undefined,
          type: 'protokol',
        };
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === newDevice.customerId) {
              const existing = c.documents || [];
              return {
                ...c,
                documents: [newDoc, ...existing.filter((d) => d.rentalId !== (newDevice as any).rentalId)],
              };
            }
            return c;
          })
        );
      }

      return newDevice;
    } catch (error: any) {
      console.error('[addDevice] Failed:', error);
      addToast(`Nepodařilo se přidat zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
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
    const activeProtocol = updatedDevice.handoverProtocol || (updatedDevice as any).protocolFile;
    if (updatedDevice.customerId) {
      if (activeProtocol) {
        const docId = activeProtocol.id || `DOC-${updatedDevice.id}`;
        const newDoc: CustomerDocument = {
          id: docId,
          name: activeProtocol.fileName,
          fileUrl: activeProtocol.fileDataUrl,
          size: activeProtocol.fileSize || '150 kB',
          uploadDate: activeProtocol.uploadedAt || new Date().toISOString().slice(0, 10),
          rentalId: (updatedDevice as any).rentalId || undefined,
          type: 'protokol',
        };
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === updatedDevice.customerId) {
              const existing = c.documents || [];
              return {
                ...c,
                documents: [newDoc, ...existing.filter((d) => d.id !== docId && d.rentalId !== (updatedDevice as any).rentalId)],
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
                documents: c.documents.filter((d) => d.rentalId !== (updatedDevice as any).rentalId || d.type !== 'protokol'),
              };
            }
            return c;
          })
        );
      }
    }
    } catch (error: any) {
      addToast(`Nepodařilo se upravit zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
      throw error;
    }
  };

  const deleteDevice = async (deviceId: string): Promise<void> => {
    try {
      await apiClient.equipment.delete(deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setSchedules((prev) => prev.filter((s) => s.deviceId !== deviceId));
    } catch (error: any) {
      addToast(`Nepodařilo se smazat zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
      throw error;
    }
  };

  const archiveDevice = async (deviceId: string, reason: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.archive(deviceId, { reason });
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
    } catch (error: any) {
      addToast(`Nepodařilo se archivovat zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
      throw error;
    }
  };

  const restoreDevice = async (deviceId: string): Promise<void> => {
    try {
      const updated = await apiClient.equipment.update(deviceId, { status: 'available', archiveReason: null });
      setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...updated } : d)));
    } catch (error: any) {
      addToast(`Nepodařilo se obnovit zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
      throw error;
    }
  };

  const terminateLease = async (deviceId: string, returnDate?: string, note?: string): Promise<void> => {
    try {
      const device = devices.find(d => d.id === deviceId);
      if (!device) throw new Error('Zařízení nenalezeno.');
      const rentalId = (device as any).rentalId || deviceId; // Fallback for synthetic rentals
      
      await apiClient.rentals.returnRental(rentalId, returnDate);

      setDevices((prev) =>
      prev.map((d) => {
        if (d.id === deviceId) {
          return {
            ...d,
            status: 'available', // available instead of in_stock for new backend
            customerId: null,
            customerName: null,
            rentalId: null,
            previousCustomerId: d.customerId || (d as any).previousCustomerId || undefined,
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
    } catch (error: any) {
      addToast(`Nepodařilo se ukončit výpůjčku: ${error.message || 'Neznámá chyba'}`, 'error');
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
      const dueDayStr = String(dueDay).padStart(2, '0');

      // Build schedules to insert – from startDate month up to current+1 month
      const today = new Date();
      const currentPeriod = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      const nextPeriod = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`;
      const periodsToGen = [currentPeriod, nextPeriod].filter(
        (period) => data.startDate.slice(0, 7) <= period
      );

      const schedulesToInsert = periodsToGen.map((period) => ({
        id: `SCH-${deviceId}-${period}`,
        period,
        deviceId,
        customerId: data.customerId,
        vs: data.vs,
        dueDate: `${period}-${dueDayStr}`,
        scheduledAmount: String(data.monthlyRent),
        paidAmount: '0',
        remainingAmount: String(data.monthlyRent),
        status: 'unpaid' as const,
        isPrepaid: false,
        invoiceNumber: `FV-${period.replace('-', '')}-${data.vs.slice(-4)}`,
      }));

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
              ...result.rental,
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
              location: cleanLocation,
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
                documents: [newDoc, ...existing.filter((d) => (d as any).deviceId !== deviceId)],
              };
            }
            return c;
          })
        );
      }
    } catch (error: any) {
      console.error('[assignDeviceToCustomer] Failed:', error);
      addToast(`Nepodařilo se přiřadit zařízení: ${error.message || 'Neznámá chyba'}`, 'error');
      throw error;
    }
  };

  const recordCashPayment = async (data: {
    scheduleId: string;
    amount: number;
    paymentDate: string;
    receiptNumber: string;
    note?: string;
    cashierName?: string;
  }): Promise<boolean> => {
    const sch = schedules.find((s) => s.id === data.scheduleId);
    if (!sch || data.amount <= 0) return false;

    const txId = `TX-CASH-${Date.now()}`;
    const allocId = `ALLOC-CASH-${Date.now()}`;
    const cust = customers.find((c) => c.id === sch.customerId);

    const newPaidAmount = sch.paidAmount + data.amount;
    const newRemainingAmount = Math.max(0, sch.scheduledAmount - newPaidAmount);
    let newStatus: ScheduleStatus = 'partially_paid';
    if (newRemainingAmount === 0) {
      newStatus = 'paid';
    } else if (newPaidAmount === 0) {
      newStatus = sch.status === 'overdue' ? 'overdue' : 'unpaid';
    }

    try {
      // 1. Persist transaction to DB
      const txPayload = {
        id: txId,
        date: data.paymentDate,
        amount: String(data.amount),
        counterAccount: 'POKLADNA',
        counterAccountName: cust ? `Hotovost • ${cust.name}` : 'Příjmový pokladní doklad',
        vs: sch.vs,
        message: data.note ? `[Hotovost - ${data.receiptNumber}] ${data.note}` : `[Hotovost - ${data.receiptNumber}] Úhrada nájmu ${formatPeriod(sch.period)}`,
        status: 'paired' as const,
        paymentType: 'cash' as const,
        receiptNumber: data.receiptNumber,
        cashierName: data.cashierName || currentUser?.fullName || 'Uživatel',
      };
      const savedTx = await apiClient.finance.createTransaction(txPayload);

      // 2. Persist allocation to DB
      const allocPayload = {
        id: allocId,
        bankTransactionId: savedTx.id,
        paymentScheduleId: sch.id,
        customerId: sch.customerId,
        deviceId: sch.deviceId,
        amount: String(data.amount),
        allocatedAt: data.paymentDate,
        paymentType: 'cash' as const,
        receiptNumber: data.receiptNumber,
        note: data.note || `Příjmový pokladní doklad ${data.receiptNumber}`,
      };
      await apiClient.finance.createAllocations([allocPayload]);

      // 3. Update schedule in DB
      await apiClient.finance.updateSchedule(sch.id, {
        paidAmount: String(newPaidAmount),
        remainingAmount: String(newRemainingAmount),
        status: newStatus,
        lastPaymentDate: data.paymentDate,
      });

      // 4. Update local state
      const allocation: PaymentAllocation = {
        id: allocId,
        bankTransactionId: savedTx.id,
        paymentScheduleId: sch.id,
        customerId: sch.customerId,
        deviceId: sch.deviceId,
        amount: data.amount,
        allocatedAt: data.paymentDate,
        paymentType: 'cash',
        receiptNumber: data.receiptNumber,
        note: data.note || `Příjmový pokladní doklad ${data.receiptNumber}`,
      };
      const newTx: BankTransaction = {
        ...savedTx,
        amount: data.amount,
        allocations: [allocation],
      };

      setSchedules((prev) =>
        prev.map((s) =>
          s.id === sch.id
            ? { ...s, paidAmount: newPaidAmount, remainingAmount: newRemainingAmount, status: newStatus, lastPaymentDate: data.paymentDate }
            : s
        )
      );
      setAllocations((prev) => [allocation, ...prev]);
      setTransactions((prev) => [newTx, ...prev]);

      return true;
    } catch (error: any) {
      console.error('[recordCashPayment] Failed:', error);
      addToast(`Nepodařilo se zaznamenat platbu: ${error.message || 'Neznámá chyba'}`, 'error');
      return false;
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
        try {
          await apiClient.finance.createSchedules(newSchedulesCreated);
        } catch (sErr) {
          console.warn('[recordBatchCashPayment] createSchedules warning:', sErr);
        }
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
    } catch (error: any) {
      console.error('[recordBatchCashPayment] Failed:', error);
      addToast(`Nepodařilo se zaznamenat platbu: ${error.message || 'Neznámá chyba'}`, 'error');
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
    } catch (error: any) {
      addToast(`Nepodařilo se přidat zákazníka: ${error.message || 'Neznámá chyba'}`, 'error');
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
    } catch (error: any) {
      addToast(`Nepodařilo se upravit zákazníka: ${error.message || 'Neznámá chyba'}`, 'error');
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
    const tx = transactions.find((t) => t.id === transactionId);
    if (!tx || allocationsList.length === 0) return false;

    const today = new Date().toISOString().slice(0, 10);
    const newAllocations: PaymentAllocation[] = [];
    const scheduleUpdates: Map<string, { paidAmount: number; remainingAmount: number; status: ScheduleStatus; isPrepaid?: boolean }> = new Map();
    const newSchedulesCreated: PaymentSchedule[] = [];

    let totalNewAllocated = 0;

    allocationsList.forEach((item, idx) => {
      if (item.amount <= 0) return;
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

      const allocId = `ALLOC-${Date.now()}-${idx}`;
      newAllocations.push({
        id: allocId,
        bankTransactionId: transactionId,
        paymentScheduleId: sch.id,
        customerId: sch.customerId,
        deviceId: sch.deviceId,
        amount: item.amount,
        allocatedAt: tx.date || today,
        note: note || `Přiřazeno k předpisu ${sch.period} (${sch.vs})`,
      });

      totalNewAllocated += item.amount;
      const newPaid = sch.paidAmount + item.amount;
      const newRemaining = Math.max(0, sch.scheduledAmount - newPaid);
      let newStatus: ScheduleStatus = 'partially_paid';
      if (newRemaining === 0) {
        newStatus = sch.period > '2026-09' ? 'prepaid' : 'paid';
      } else if (newPaid === 0) {
        newStatus = sch.status === 'overdue' ? 'overdue' : 'unpaid';
      }

      scheduleUpdates.set(sch.id, {
        paidAmount: newPaid,
        remainingAmount: newRemaining,
        status: newStatus,
        isPrepaid: sch.period > '2026-09' || sch.isPrepaid,
      });
    });

    if (newAllocations.length === 0) return false;

    // Calculate new transaction status
    const totalAllocatedOnTx = tx.allocations.reduce((sum, a) => sum + a.amount, 0) + totalNewAllocated;
    let newTxStatus = tx.status;
    if (totalAllocatedOnTx >= tx.amount) {
      newTxStatus = 'paired';
    } else if (totalAllocatedOnTx > 0) {
      newTxStatus = 'partially_allocated';
    }
    const pairingReason = tx.pairingReason || (allocationsList.length > 1
      ? `Ručně přiřazeno k ${allocationsList.length} předpisům`
      : `Ručně přiřazeno k předpisu`);

    try {
      // 1. Persist new schedules if any were created on-the-fly
      if (newSchedulesCreated.length > 0) {
        const schPayloads = newSchedulesCreated.map(s => ({
          ...s,
          scheduledAmount: String(s.scheduledAmount),
          paidAmount: String(s.paidAmount),
          remainingAmount: String(s.remainingAmount),
        }));
        await apiClient.finance.createSchedules(schPayloads);
      }

      // 2. Persist allocations
      const allocPayloads = newAllocations.map(a => ({
        ...a,
        amount: String(a.amount),
      }));
      await apiClient.finance.createAllocations(allocPayloads);

      // 3. Update schedules in DB
      await Promise.all(
        Array.from(scheduleUpdates.entries()).map(([schId, upd]) =>
          apiClient.finance.updateSchedule(schId, {
            paidAmount: String(upd.paidAmount),
            remainingAmount: String(upd.remainingAmount),
            status: upd.status,
            lastPaymentDate: tx.date || today,
            isPrepaid: upd.isPrepaid ?? false,
          })
        )
      );

      // 4. Update transaction status in DB
      await apiClient.finance.updateTransaction(transactionId, {
        status: newTxStatus,
        pairingReason,
      });

      // 5. Update local state
      setSchedules((prev) => {
        const all = [...newSchedulesCreated, ...prev];
        return all.map((s) => {
          const update = scheduleUpdates.get(s.id);
          if (update) {
            return {
              ...s,
              paidAmount: update.paidAmount,
              remainingAmount: update.remainingAmount,
              status: update.status,
              isPrepaid: update.isPrepaid || s.isPrepaid,
              lastPaymentDate: tx.date || today,
            };
          }
          return s;
        });
      });

      setTransactions((prev) =>
        prev.map((t) =>
          t.id === transactionId
            ? {
                ...t,
                status: newTxStatus,
                allocations: [...t.allocations, ...newAllocations],
                pairingReason,
              }
            : t
        )
      );

      setAllocations((prev) => [...newAllocations, ...prev]);

      // Remember bank account if requested
      if (rememberAccountForCustomer && tx.counterAccount && tx.counterAccount !== 'POKLADNA') {
        const { customerId, payerName, relationship, note: accNote } = rememberAccountForCustomer;
        addAssociatedAccount(customerId, {
          accountNumber: tx.counterAccount,
          payerName: payerName || tx.counterAccountName || 'Plátce',
          relationship: relationship || 'Přidružený plátce',
          note: accNote || `Uloženo při ručním párování platby ${tx.id}`,
        });
      }

      return true;
    } catch (error: any) {
      console.error('[allocateTransactionToMultipleSchedules] Failed:', error);
      addToast(`Nepodařilo se přiřadit platbu: ${error.message || 'Neznámá chyba'}`, 'error');
      return false;
    }
  };

  const confirmRecommendedPairing = async (transactionId: string, rememberAccount = false): Promise<boolean> => {
    const tx = transactions.find((t) => t.id === transactionId);
    if (!tx) return false;

    // Evaluate candidates
    const evalRes = evaluateTransactionPairing(tx, customers, devices, schedules);
    const candidate = evalRes.topCandidate || tx.suggestedCandidate;
    if (!candidate || candidate.matchedSchedules.length === 0) return false;

    const allocationsProposal = candidate.matchedSchedules.map((ms) => ({
      scheduleId: ms.scheduleId,
      amount: ms.allocatedAmount,
    }));

    const reason = candidate.priority === 1
      ? `P1: Potvrzená shoda dle VS ${tx.vs}`
      : candidate.matchedAccount
      ? `P2: Potvrzená shoda známého účtu plátce (${candidate.matchedAccount.relationship || 'Plátce'}: ${candidate.matchedAccount.payerName})`
      : `P3: Potvrzená doporučená shoda se zákazníkem ${candidate.customerName}`;

    const res = await allocateTransactionToMultipleSchedules(
      transactionId,
      allocationsProposal,
      reason,
      rememberAccount
        ? {
            customerId: candidate.customerId,
            payerName: tx.counterAccountName,
            relationship: candidate.matchedAccount?.relationship || 'Přidružený plátce',
          }
        : undefined
    );

    return res;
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
    } catch (error: any) {
      console.error('[batchMarkSchedulesPaid] Failed:', error);
      addToast(`Nepodařilo se označit předpisy jako zaplacené: ${error.message || 'Neznámá chyba'}`, 'error');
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
      await apiClient.finance.deleteAllocation(targetId);
    } catch (error: any) {
      console.error('[stornoPaymentAllocation] Failed to delete from DB:', error);
      addToast(`Nepodařilo se stornovat alokaci: ${error.message || 'Neznámá chyba'}`, 'error');
      return false;
    }

    if (!alloc) {
      addToast('Platba byla úspěšně stornována.', 'success');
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
        const today = new Date().toISOString().slice(0, 10);
        const currentMonth = today.slice(0, 7);
        const isOverdue = sch.dueDate < today || sch.period < currentMonth;
        newStatus = isOverdue ? 'overdue' : 'unpaid';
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

        const isCashOrManual =
          alloc.paymentType === 'cash' ||
          tx.paymentType === 'cash' ||
          tx.id.startsWith('TX-CASH-') ||
          tx.id.startsWith('MAN-') ||
          tx.counterAccount === 'POKLADNA' ||
          tx.counterAccount === 'RUČNÍ VYROVNÁNÍ';

        if (isCashOrManual) {
          if (remainingTxAllocations.length === 0) {
            // Remove the cash/manual transaction completely
            setTransactions((prev) => prev.filter((t) => t.id !== tx.id));
          } else {
            // Adjust transaction amount
            setTransactions((prev) =>
              prev.map((t) =>
                t.id === tx.id
                  ? {
                      ...t,
                      amount: Math.max(0, t.amount - alloc.amount),
                      allocations: remainingTxAllocations,
                    }
                  : t
              )
            );
          }
        } else {
          // Bank transfer transaction: unpair if no allocations remain
          setTransactions((prev) =>
            prev.map((t) => {
              if (t.id !== tx.id) return t;
              if (remainingTxAllocations.length === 0) {
                return {
                  ...t,
                  status: 'unpaired',
                  allocations: [],
                };
              }
              return {
                ...t,
                allocations: remainingTxAllocations,
              };
            })
          );
        }
      }
    }

    addToast('Platba byla úspěšně stornována.', 'success');
    return true;
  };

  const updateSettings = (newSettings: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };


  const importBankTransactions = (newTransactions: BankTransaction[]) => {
    // Process new transactions with conservative pairing engine
    const processed: BankTransaction[] = [];
    const newAllocations: PaymentAllocation[] = [];
    let currentSchedules = [...schedules];

    newTransactions.forEach((rawTx) => {
      const evalRes = evaluateTransactionPairing(rawTx, customers, devices, currentSchedules);
      const topCand = evalRes.topCandidate;

      if (evalRes.status === 'paired' || evalRes.status === 'partially_allocated') {
        if (topCand && topCand.matchedSchedules.length > 0) {
          const txAllocations: PaymentAllocation[] = [];
          topCand.matchedSchedules.forEach((ms, idx) => {
            const sch = currentSchedules.find((s) => s.id === ms.scheduleId);
            if (!sch) return;
            const allocId = `ALLOC-IMP-${Date.now()}-${idx}`;
            const alloc: PaymentAllocation = {
              id: allocId,
              bankTransactionId: rawTx.id,
              paymentScheduleId: sch.id,
              customerId: sch.customerId,
              deviceId: sch.deviceId,
              amount: ms.allocatedAmount,
              allocatedAt: rawTx.date,
              note: evalRes.pairingReason || 'Automatické spárování při importu',
            };
            txAllocations.push(alloc);
            newAllocations.push(alloc);

            // Update local copy of schedule
            const newPaid = sch.paidAmount + ms.allocatedAmount;
            const newRem = Math.max(0, sch.scheduledAmount - newPaid);
            sch.paidAmount = newPaid;
            sch.remainingAmount = newRem;
            sch.status = newRem === 0 ? 'paid' : 'partially_paid';
            sch.lastPaymentDate = rawTx.date;
          });

          processed.push({
            ...rawTx,
            status: evalRes.status,
            pairingReason: evalRes.pairingReason,
            pairingPriority: evalRes.pairingPriority,
            allocations: txAllocations,
            suggestedCandidate: topCand,
            suggestedCandidates: evalRes.candidates,
          });
          return;
        }
      }

      // If requires_confirmation or unassigned
      processed.push({
        ...rawTx,
        status: evalRes.status,
        pairingReason: evalRes.pairingReason,
        pairingPriority: evalRes.pairingPriority,
        suggestedCandidate: topCand,
        suggestedCandidates: evalRes.candidates,
      });
    });

    setSchedules(currentSchedules);
    setAllocations((prev) => [...newAllocations, ...prev]);
    setTransactions((prev) => [...processed, ...prev]);
  };

  const navigateToDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setSelectedCustomerId(null);
    setSelectedScheduleId(null);
    setCurrentView('devices');
  };

  const navigateToCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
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
        recordCashPayment,
        recordBatchCashPayment,
        addCustomer,
        updateCustomer,
        addAssociatedAccount,
        removeAssociatedAccount,
        updateAssociatedAccount,
        addCustomerDocument,
        removeCustomerDocument,
        allocateTransactionToSchedule,
        allocateTransactionToMultipleSchedules,
        confirmRecommendedPairing,
        batchMarkSchedulesPaid,
        manualMarkSchedulePaid,
        stornoPaymentAllocation,
        updateSettings,

        importBankTransactions,
        navigateToDevice,
        navigateToCustomer,
        navigateToSchedule,
        getCustomer,
        getDevice,
        getSchedule,
        getTransaction,
        updateTransaction,
        getCustomerTotalRent,
        getCustomerTotalDebt,
        getCustomerOverdueAmount,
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
