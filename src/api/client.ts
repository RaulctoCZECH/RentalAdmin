/// <reference types="vite/client" />
import { createRentalSchema, createEquipmentSchema, pairPaymentSchema, scheduleAdjustmentSchema, type ScheduleAdjustmentInput, type CreateRentalInput, type RentalAttachment } from '../../server/src/shared/contracts';
import type {
  AppSettings,
  BankTransaction,
  BankTransactionStatus,
  CashRefund,
  CreditLedgerEntry,
  Customer,
  CustomerBankAccountItem,
  Device,
  DeviceDetailResponse,
  DeviceStatus,
  Document,
  DocumentType,
  GpcCommitResult,
  GpcPreviewTransaction,
  PaymentAllocation,
  PaymentSchedule,
  ReceiptProviderDetails,
  Rental,
  RentalHistoryEntry,
  UserRole,
} from '../types';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

type NumericValue = string | number | null | undefined;
type ApiResult = { success?: boolean; deleted?: boolean; message?: string };

interface ApiErrorBody {
  error?: string | { code: string; message: string };
  fieldErrors?: Record<string, string>;
  success?: boolean;
  data?: unknown;
}

interface EquipmentDto extends Omit<Partial<Device>, 'monthlyPrice' | 'monthlyRent' | 'soldPrice'> {
  id: string;
  name: string;
  type: string;
  status: DeviceStatus;
  internalCode: string;
  documents?: ApiDocument[];
  initialRental?: { rental: RentalDto; schedules: PaymentScheduleDto[]; documents: ApiDocument[] };
  monthlyPrice: NumericValue;
  monthlyRent?: NumericValue;
  salePrice?: NumericValue;
  soldAt?: string | null;
  soldToCustomerId?: string | null;
}

interface RentalDto extends Omit<Partial<Rental>, 'monthlyPrice'> {
  id: string;
  customerId: string;
  monthlyPrice: NumericValue;
  startDate: string;
  status: Rental['status'];
}

interface PaymentScheduleDto extends Omit<PaymentSchedule, 'scheduledAmount' | 'paidAmount' | 'remainingAmount' | 'deviceId' | 'vs'> {
  scheduledAmount: NumericValue;
  paidAmount: NumericValue;
  remainingAmount: NumericValue;
  rentalId?: string;
  deviceId?: string | null;
  variableSymbol?: string | null;
  vs?: string | null;
}

interface PaymentAllocationDto extends Omit<Partial<PaymentAllocation>, 'amount' | 'originalAmount' | 'allocatedAt'> {
  id: string;
  bankTransactionId: string;
  paymentScheduleId: string;
  customerId: string;
  amount: NumericValue;
  originalAmount?: NumericValue;
  allocatedAt?: string | Date | null;
}

interface BankTransactionDto extends Omit<BankTransaction, 'amount' | 'allocations' | 'counterAccount' | 'vs'> {
  amount: NumericValue;
  allocations?: PaymentAllocationDto[] | null;
  counterAccount?: string | null;
  vs?: string | null;
}

interface CustomerDto {
  firstName?: string | null;
  lastName?: string | null;
  id: string;
  name: string;
  ico?: string | null;
  ic?: string | null;
  dic?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  note?: string | null;
  createdDate?: string | null;
  createdAt?: string;
  variableSymbol?: string | null;
  vs?: string | null;
  bankAccounts?: Customer['bankAccounts'];
  documents?: Customer['documents'];
  street?: string | null;
  city?: string | null;
  zip?: string | null;
  bankAccount?: string | null;
  associatedAccounts?: Customer['associatedAccounts'];
  status?: Customer['status'];
  contactPerson?: string | null;
  isArchived?: boolean;
  archivedAt?: string | null;
  activeDevicesCount?: number;
  creditBalance?: NumericValue;
}

interface DeviceDetailDto extends EquipmentDto {
  current_rental?: RentalHistoryEntryDto | null;
  rental_history?: RentalHistoryEntryDto[] | null;
}

interface RentalHistoryEntryDto extends Omit<RentalHistoryEntry, 'monthly_fee' | 'total_paid'> {
  monthly_fee: NumericValue;
  total_paid: NumericValue;
}

interface CreditLedgerEntryDto extends Omit<CreditLedgerEntry, 'amount'> {
  amount: NumericValue;
}

interface CreditRefundDto {
  creditBalance: NumericValue;
  ledgerEntry?: CreditLedgerEntryDto;
}

interface CashRefundDto extends Omit<CashRefund, 'amount'> {
  amount: NumericValue;
}

export interface PeriodSummary {
  totalSchedules: number;
  scheduledAmount: number;
  paidAmount: number;
  remainingAmount: number;
  unpaidAmount: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  overdueAmount: number;
  overdueCount: number;
  unassignedTransactionsCount: number;
  unassignedTransactionsAmount: number;
}

export interface PairPaymentPayload {
  customerId?: string;
  allocations: Array<{ scheduleId: string; amount: number }>;
  note?: string;
  rememberAccount?: {
    customerId: string;
    payerName?: string;
    relationship?: string;
    note?: string;
  };
}

export type CreateTransactionInput = Omit<Partial<BankTransaction>, 'amount' | 'allocations'> & {
  id: string;
  date: string;
  amount: NumericValue;
  counterAccount: string;
  vs: string;
  status: BankTransactionStatus;
};

export type UpdateTransactionInput = Partial<Omit<BankTransaction, 'amount' | 'allocations'>> & {
  amount?: NumericValue;
  receiptSnapshot?: { providerDetails?: ReceiptProviderDetails };
};

export type CreateScheduleInput = Omit<Partial<PaymentSchedule>, 'scheduledAmount' | 'paidAmount' | 'remainingAmount'> & {
  id: string;
  scheduledAmount: NumericValue;
  paidAmount: NumericValue;
  remainingAmount: NumericValue;
};

export type UpdateScheduleInput = Partial<Omit<PaymentSchedule, 'scheduledAmount' | 'paidAmount' | 'remainingAmount'>> & {
  scheduledAmount?: NumericValue;
  paidAmount?: NumericValue;
  remainingAmount?: NumericValue;
};

export type CreateAllocationInput = Omit<Partial<PaymentAllocation>, 'amount'> & {
  bankTransactionId: string;
  paymentScheduleId: string;
  customerId: string;
  amount: NumericValue;
};

export interface ApiDocument extends Document {
  fileSizeBytes?: number | null;
  mimeType?: string | null;
  description?: string | null;
  uploadedAt?: string;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return typeof value === 'object' && value !== null && 'error' in value;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fieldErrors?: Record<string, string>) { super(message); }
}

const pendingKeys = new Map<string, string>();
const inFlight = new Map<string, Promise<unknown>>();
async function storageKey(identity: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return 'rental-request:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function performRequest<T>(endpoint: string, options: RequestInit, identity: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(options.method ?? 'GET') && !endpoint.startsWith('/auth/');
  const persistedKey = mutation ? await storageKey(identity) : '';
  if (mutation && !headers.has('Idempotency-Key')) {
    let stored: string | null = null;
    try { stored = sessionStorage.getItem(persistedKey); } catch { /* Private browser storage may be unavailable. */ }
    const key = pendingKeys.get(identity) ?? stored ?? crypto.randomUUID();
    try { sessionStorage.setItem(persistedKey, key); } catch { /* Keep the in-memory retry key. */ }
    pendingKeys.set(identity, key);
    headers.set('Idempotency-Key', key);
  }
  const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers, credentials: 'include' });
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => {
    if (response.ok) throw new ApiError('Server vrátil neplatnou odpověď.', response.status);
    return null;
  });
  if (!response.ok) {
    if (response.status === 401 && !endpoint.startsWith('/auth/')) window.dispatchEvent(new Event('rental:unauthorized'));
    if (response.status < 500) { pendingKeys.delete(identity); try { sessionStorage.removeItem(persistedKey); } catch { /* Storage unavailable. */ } }
    const detail = isApiErrorBody(body) ? body.error : null;
    const fieldErrors = isApiErrorBody(body) ? body.fieldErrors : undefined;
    throw new ApiError(typeof detail === 'string' ? detail : detail?.message ?? `Požadavek se nepodařilo dokončit (${response.status}).`, response.status, fieldErrors);
  }
  pendingKeys.delete(identity);
  try { if (persistedKey) sessionStorage.removeItem(persistedKey); } catch { /* Storage unavailable. */ }
  if (response.status === 204) return undefined as T;
  if (isApiErrorBody(body) && body.success === true) return body.data as T;
  return body as T;
}

function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const identity = JSON.stringify([options.method ?? 'GET', endpoint, options.body ?? null]);
  // A double click shares both the pending request and its idempotency key.
  const existing = inFlight.get(identity);
  if (existing) return existing as Promise<T>;
  const promise = performRequest<T>(endpoint, options, identity).finally(() => inFlight.delete(identity));
  inFlight.set(identity, promise);
  return promise;
}

export const api = {
  put: <T = unknown>(endpoint: string, data: unknown) => fetchApi<T>(endpoint, { method:'PUT', body:JSON.stringify(data) }),
  patch: <T = unknown>(endpoint: string, data: unknown) => fetchApi<T>(endpoint, { method:'PATCH', body:JSON.stringify(data) }),
  delete: <T = unknown>(endpoint: string) => fetchApi<T>(endpoint, { method:'DELETE' }),
  get: <T = unknown>(endpoint: string, options?: RequestInit) =>
    fetchApi<T>(endpoint, { ...options, method: 'GET' }),
  post: <T = unknown, TBody = unknown>(endpoint: string, data?: TBody, options?: RequestInit) =>
    fetchApi<T>(endpoint, {
      ...options,
      method: 'POST',
      body: data === undefined ? undefined : JSON.stringify(data),
    }),
};

export default fetchApi;

const toNumber = (value: NumericValue): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toDateOnly = (value: string | Date | null | undefined, fallback = ''): string => {
  if (!value) return fallback;
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
};

const parseEquipment = (equipment: EquipmentDto): EquipmentDto & { monthlyPrice: number; monthlyRent: number; salePrice?: number } => {
  const { salePrice, ...rest } = equipment;
  return {
    ...rest,
    monthlyPrice: toNumber(equipment.monthlyPrice),
    monthlyRent: toNumber(equipment.monthlyRent ?? equipment.monthlyPrice),
    ...(salePrice == null ? {} : { salePrice: toNumber(salePrice) }),
    soldAt: equipment.soldAt ?? null,
    soldToCustomerId: equipment.soldToCustomerId ?? null,
  };
};

const parseRental = (rental: RentalDto): Rental => ({
  id: rental.id,
  customerId: rental.customerId,
  equipmentId: rental.equipmentId ?? null,
  quantity: toNumber(rental.quantity) || 1,
  monthlyPrice: toNumber(rental.monthlyPrice),
  billingDayInMonth: toNumber(rental.billingDayInMonth) || 15,
  variableSymbol: rental.variableSymbol ?? null,
  installationAddress: rental.installationAddress ?? null,
  status: rental.status,
  startDate: rental.startDate,
  endDate: rental.endDate ?? null,
  returnedAt: rental.returnedAt ?? null,
  note: rental.note ?? null,
  customerName: rental.customerName ?? null,
  customerIco: rental.customerIco ?? null,
  equipmentName: rental.equipmentName ?? null,
  equipmentType: rental.equipmentType ?? null,
  equipmentInternalCode: rental.equipmentInternalCode ?? null,
});

const parseSchedule = (schedule: PaymentScheduleDto): PaymentSchedule => ({
  ...schedule,
  deviceId: schedule.deviceId || schedule.rentalId || '',
  deviceName: schedule.deviceName ?? null,
  deviceCode: schedule.deviceCode ?? null,
  vs: schedule.vs || schedule.variableSymbol || '',
  scheduledAmount: toNumber(schedule.scheduledAmount),
  paidAmount: toNumber(schedule.paidAmount),
  remainingAmount: toNumber(schedule.remainingAmount),
});

const parseAllocation = (allocation: PaymentAllocationDto): PaymentAllocation => ({
  id: allocation.id,
  bankTransactionId: allocation.bankTransactionId,
  paymentScheduleId: allocation.paymentScheduleId,
  customerId: allocation.customerId,
  deviceId: allocation.deviceId ?? '',
  amount: toNumber(allocation.amount),
  originalAmount: allocation.originalAmount == null ? undefined : toNumber(allocation.originalAmount),
  allocatedAt: toDateOnly(allocation.allocatedAt),
  paymentType: allocation.paymentType,
  receiptNumber: allocation.receiptNumber,
  note: allocation.note,
});

const parseTransaction = (transaction: BankTransactionDto): BankTransaction => ({
  ...transaction,
  clientNote: transaction.clientNote ?? transaction.message ?? null,
  systemNote: transaction.systemNote ?? transaction.pairingReason ?? null,
  counterAccount: transaction.counterAccount ?? '',
  vs: transaction.vs ?? '',
  amount: toNumber(transaction.amount),
  creditAmount: toNumber(transaction.creditAmount),
  allocations: (transaction.allocations ?? []).map(parseAllocation),
});

const parseRefund = (refund: CashRefundDto): CashRefund => ({
  ...refund,
  amount: toNumber(refund.amount),
});

const parseCustomer = (customer: CustomerDto): Customer => ({
  ...customer,
  id: customer.id,
  firstName: customer.firstName ?? undefined,
  lastName: customer.lastName ?? undefined,
  name: [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.name,
  ico: customer.ico ?? customer.ic ?? '',
  ic: customer.ic ?? customer.ico ?? undefined,
  dic: customer.dic ?? '',
  phone: customer.phone ?? '',
  email: customer.email ?? '',
  address: customer.address ?? '',
  note: customer.note ?? '',
  createdDate: customer.createdDate ?? '',
  variableSymbol: customer.variableSymbol ?? customer.vs ?? '',
  vs: customer.vs ?? customer.variableSymbol ?? undefined,
  bankAccounts: customer.bankAccounts ?? [],
  documents: customer.documents ?? [],
  creditBalance: toNumber(customer.creditBalance),
  street: customer.street ?? undefined,
  city: customer.city ?? undefined,
  zip: customer.zip ?? undefined,
  bankAccount: customer.bankAccount ?? undefined,
  contactPerson: customer.contactPerson ?? undefined,
  archivedAt: customer.archivedAt ?? null,
});

const parseRentalHistory = (rental: RentalHistoryEntryDto): RentalHistoryEntry => ({
  ...rental,
  monthly_fee: toNumber(rental.monthly_fee),
  total_paid: toNumber(rental.total_paid),
});

export const apiClient = {
  devices: {
    getDetail: (id: string): Promise<DeviceDetailResponse> =>
      fetchApi<DeviceDetailDto>(`/equipment/${id}`).then((result) => ({
        ...parseEquipment(result),
        code: result.code ?? result.internalCode,
        customerId: result.customerId ?? null,
        customerName: result.customerName ?? null,
        variableSymbol: result.variableSymbol ?? null,
        paymentDay: result.paymentDay ?? null,
        rentStartDate: result.rentStartDate ?? null,
        rentEndDate: result.rentEndDate ?? null,
        installationAddress: result.installationAddress ?? null,
        protocolFile: result.protocolFile ?? null,
        monthlyRent: toNumber(result.monthlyRent ?? result.monthlyPrice),
        startDate: result.startDate ?? '',
        vs: result.vs ?? result.variableSymbol ?? '',
        current_rental: result.current_rental ? parseRentalHistory(result.current_rental) : null,
        rental_history: (result.rental_history ?? []).map(parseRentalHistory),
      })),
  },
  equipment: {
    getAll: (params?: { includeArchived?: boolean; status?: string }) => {
      const qs = new URLSearchParams();
      if (params?.includeArchived) qs.set('includeArchived', 'true');
      if (params?.status) qs.set('status', params.status);
      const query = qs.size ? `?${qs.toString()}` : '';
      return fetchApi<EquipmentDto[]>(`/equipment${query}`).then((rows) => rows.map(parseEquipment));
    },
    getById: (id: string) => fetchApi<EquipmentDto>(`/equipment/${id}`).then(parseEquipment),
    create: (data: { name: string; type: string; description?: string; monthlyPrice?: NumericValue; initialRental?: CreateRentalInput }) =>
      fetchApi<EquipmentDto>('/equipment', { method: 'POST', body: JSON.stringify(createEquipmentSchema.parse(data)) }).then(result => ({ ...parseEquipment(result), initialRental: result.initialRental ? { documents: result.initialRental.documents, rental: parseRental(result.initialRental.rental), schedules: result.initialRental.schedules.map(parseSchedule) } : undefined })),
    update: (id: string, data: Partial<Device> & { rental?: { attachments?: RentalAttachment[]; id: string; monthlyPrice?: number; billingDayInMonth?: number; installationAddress?: string; variableSymbol?: string; startDate?: string; endDate?: string | null } }) =>
      fetchApi<EquipmentDto>(`/equipment/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseEquipment),
    sell: (id: string, data: { salePrice: NumericValue; soldToCustomerId?: string; soldAt?: string; paymentMethod?: 'cash' | 'bank'; rentalId?: string }) =>
      fetchApi<EquipmentDto>(`/equipment/${id}/sell`, { method: 'PATCH', body: JSON.stringify(data) }).then(parseEquipment),
    archive: (id: string, data?: { reason?: string }) =>
      fetchApi<EquipmentDto>(`/equipment/${id}/archive`, { method: 'PATCH', body: data ? JSON.stringify(data) : undefined }).then(parseEquipment),
    restore: (id: string) => fetchApi<EquipmentDto>(`/equipment/${id}/restore`, { method: 'PATCH' }).then(parseEquipment),
    setStatus: (id: string, status: string) =>
      fetchApi<EquipmentDto>(`/equipment/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }).then(parseEquipment),
    delete: (id: string) => fetchApi<ApiResult>(`/equipment/${id}`, { method: 'DELETE' }),
  },

  customers: {
    getAll: (params?: { includeArchived?: boolean }) => {
      const qs = new URLSearchParams();
      if (params?.includeArchived) qs.set('includeArchived', 'true');
      const query = qs.size ? `?${qs.toString()}` : '';
      return fetchApi<CustomerDto[]>(`/customers${query}`).then((rows) => rows.map(parseCustomer));
    },
    getById: (id: string) => fetchApi<CustomerDto>(`/customers/${id}`).then(parseCustomer),
    create: (data: Omit<Customer, 'id' | 'createdAt'>) =>
      fetchApi<CustomerDto>('/customers', { method: 'POST', body: JSON.stringify(data) }).then(parseCustomer),
    update: (id: string, data: Partial<Customer>) =>
      fetchApi<CustomerDto>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseCustomer),
    archive: (id: string) => fetchApi<ApiResult>(`/customers/${id}/archive`, { method: 'PATCH' }),
    restore: (id: string) => fetchApi<ApiResult>(`/customers/${id}/restore`, { method: 'PATCH' }),
    addAccount: (id: string, data: { account: string; bankCode: string; note: string }) =>
      fetchApi<CustomerBankAccountItem>(`/customers/${id}/accounts`, { method: 'POST', body: JSON.stringify(data) }),
    updateAccount: (id: string, accountId: string, data: { account: string; bankCode: string; note: string }) =>
      fetchApi<CustomerBankAccountItem>(`/customers/${id}/accounts/${accountId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteAccount: (id: string, accountId: string) =>
      fetchApi<ApiResult>(`/customers/${id}/accounts/${accountId}`, { method: 'DELETE' }),
    getCreditLedger: (id: string) =>
      fetchApi<CreditLedgerEntryDto[]>(`/customers/${id}/credit-ledger`).then((rows) => rows.map((row) => ({ ...row, amount: toNumber(row.amount) }))),
    refundCredit: (id: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }) =>
      fetchApi<CreditRefundDto>(`/customers/${id}/credit/refund`, { method: 'POST', body: JSON.stringify(data) }).then((result) => ({
        ...result,
        creditBalance: toNumber(result.creditBalance),
        ledgerEntry: result.ledgerEntry ? { ...result.ledgerEntry, amount: toNumber(result.ledgerEntry.amount) } : undefined,
      })),
  },

  rentals: {
    getAll: () => fetchApi<RentalDto[]>('/rentals').then((rows) => rows.map(parseRental)),
    getById: (id: string) => fetchApi<RentalDto>(`/rentals/${id}`).then(parseRental),
    getByCustomer: (customerId: string, status?: string) => {
      const qs = new URLSearchParams({ customerId });
      if (status) qs.set('status', status);
      return fetchApi<RentalDto[]>(`/rentals?${qs.toString()}`).then((rows) => rows.map(parseRental));
    },
    create: (data: {
      attachments?: RentalAttachment[];
      customerId: string;
      equipmentId?: string;
      quantity?: number;
      monthlyPrice: string;
      billingDayInMonth?: number;
      variableSymbol?: string;
      installationAddress?: string;
      startDate: string;
      endDate?: string;
      note?: string;
      /** Způsob účtování prvního (neúplného) měsíce. Výchozí: 'prorated'. */
      firstMonthMode?: 'prorated' | 'full' | 'free';
      /** Výslovné potvrzení zpětného doúčtování starším než 12 měsíců. */
      allowBackfill?: boolean;
    }) => fetchApi<{ rental: RentalDto; schedules: PaymentScheduleDto[]; documents: ApiDocument[] }>('/rentals', {
      method: 'POST',
      body: JSON.stringify(createRentalSchema.parse(data)),
    }).then((result) => ({
      documents: result.documents,
      rental: parseRental(result.rental),
      schedules: result.schedules.map(parseSchedule),
    })),
    update: (id: string, data: Partial<Rental>) =>
      fetchApi<RentalDto>(`/rentals/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then(parseRental),
    returnRental: (id: string, data?: { returnedAt?: string; settlementMode?: 'end_of_month' | 'prorated' | 'none'; paymentMethod?: 'cash' | 'bank'; note?: string; isBuyout?: boolean; buyoutPrice?: number; buyoutPaymentMethod?: 'cash' | 'bank'; soldToCustomerId?: string; attachments?: RentalAttachment[] }) =>
      fetchApi<RentalDto>(`/rentals/${id}/return`, { method: 'PATCH', body: JSON.stringify(data ?? {}) }).then(parseRental),
    getSchedules: (rentalId: string) =>
      fetchApi<PaymentScheduleDto[]>(`/rentals/${rentalId}/schedules`).then((rows) => rows.map(parseSchedule)),
  },

  finance: {
    settleSchedules: (scheduleIds: string[], note?: string, useAvailableCredit = false) => fetchApi('/finance/settlements', { method: 'POST', body: JSON.stringify({ scheduleIds, note, useAvailableCredit }) }),
    cashPayment: (data: { items: Array<{ scheduleId: string; amount: number }>; paymentDate: string; receiptNumber?: string; customerId?: string; directAmount?: number; note?: string; cashierName?: string }) =>
      fetchApi<BankTransactionDto>('/finance/cash-payments', { method: 'POST', body: JSON.stringify(data) }).then(parseTransaction),
    getTransactions: () => fetchApi<BankTransactionDto[]>('/finance/transactions').then((rows) => rows.map(parseTransaction)),
    getRefunds: () => fetchApi<CashRefundDto[]>('/finance/refunds').then((rows) => rows.map(parseRefund)),
    getSchedules: () => fetchApi<PaymentScheduleDto[]>('/finance/schedules').then((rows) => rows.map(parseSchedule)),
    getAllocations: () => fetchApi<PaymentAllocationDto[]>('/finance/allocations').then((rows) => rows.map(parseAllocation)),
    getPeriodSummary: (period: string) => fetchApi<PeriodSummary>(`/finance/period-summary/${period}`),
    createTransaction: (data: CreateTransactionInput) =>
      fetchApi<BankTransactionDto>('/finance/transactions', { method: 'POST', body: JSON.stringify(data) }).then(parseTransaction),
    updateTransaction: (id: string, data: UpdateTransactionInput) =>
      fetchApi<BankTransactionDto>(`/finance/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseTransaction),
    createSchedules: (schedules: CreateScheduleInput[]) =>
      fetchApi<PaymentScheduleDto[]>('/finance/schedules', { method: 'POST', body: JSON.stringify(schedules) }).then((rows) => rows.map(parseSchedule)),
    adjustSchedule: (id: string, data: ScheduleAdjustmentInput) =>
      fetchApi<PaymentScheduleDto>(`/finance/schedules/${id}/adjustments`, { method: 'POST', body: JSON.stringify(scheduleAdjustmentSchema.parse(data)) }).then(parseSchedule),
    updateSchedule: (id: string, data: UpdateScheduleInput) =>
      fetchApi<PaymentScheduleDto>(`/finance/schedules/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(parseSchedule),
    pairPayment: (id: string, payload: PairPaymentPayload) =>
      fetchApi<{ success: true }>(`/finance/payments/${id}/pair`, { method: 'POST', body: JSON.stringify(pairPaymentSchema.parse(payload)) }),
    unpairBankPayment: (id: string, note: string) =>
      fetchApi<BankTransactionDto>(`/finance/payments/${id}/unpair`, { method: 'POST', body: JSON.stringify({ note }) }).then(parseTransaction),
    cancelCashPayment: (id: string, note?: string) =>
      fetchApi<BankTransactionDto>(`/finance/payments/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      }).then(parseTransaction),
    createAllocations: (allocations: CreateAllocationInput[]) =>
      fetchApi<PaymentAllocationDto[]>('/finance/allocations', { method: 'POST', body: JSON.stringify(allocations) }).then((rows) => rows.map(parseAllocation)),
    deleteAllocation: (id: string) => fetchApi<ApiResult>(`/finance/allocations/${id}`, { method: 'DELETE' }),
    unpairAllocation: (id: string) => fetchApi<ApiResult>(`/finance/allocations/${id}`, { method: 'DELETE' }),
    deleteTransaction: (id: string) => fetchApi<ApiResult>(`/finance/transactions/${id}`, { method: 'DELETE' }),
  },

  settings: {
    backupDownloadUrl: (filename?: string) => filename
      ? `${API_BASE_URL}/settings/backup-download?filename=${encodeURIComponent(filename)}`
      : `${API_BASE_URL}/settings/backup-download`,
    downloadBackup: async (filename?: string): Promise<{ blob: Blob; filename: string }> => {
      const response = await fetch(apiClient.settings.backupDownloadUrl(filename), {
        method: 'GET',
        credentials: 'include',
      });
      if (response.status === 401) {
        window.dispatchEvent(new Event('rental:unauthorized'));
        throw new ApiError('Relace vypršela. Přihlaste se prosím znovu.', 401);
      }
      if (!response.ok) {
        let body: unknown = null;
        try {
          body = await response.json();
        } catch {
          // Non-JSON error response falls back to generic Czech message.
        }
        const detail = isApiErrorBody(body) ? body.error : null;
        throw new ApiError(
          typeof detail === 'string'
            ? detail
            : detail?.message ?? `Vybranou zálohu se nepodařilo stáhnout (${response.status}).`,
          response.status,
        );
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const quoted = disposition.match(/filename="([^"]+)"/i);
      const unquoted = disposition.match(/filename=([^;\s]+)/i);
      const resolvedName = (quoted?.[1] ?? unquoted?.[1] ?? filename ?? 'zaloha.zip').replace(/^["']|["']$/g, '').trim() || 'zaloha.zip';
      return { blob, filename: resolvedName };
    },
    backupStatus: () => fetchApi<BackupStatus | null>('/settings/backup-status'),
    createManualBackup: () => fetchApi<BackupCreateResponse>('/settings/backup-create', { method: 'POST' }),
    uploadBackup: async (file: File, replaceToken?: string | null): Promise<BackupLoadResponse> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/zip',
        'X-Backup-Filename': encodeURIComponent(file.name),
        'Idempotency-Key': crypto.randomUUID(),
      };
      if (replaceToken) {
        headers['X-Replace-Upload-Token'] = replaceToken;
      }
      const response = await fetch(`${API_BASE_URL}/settings/backup-upload`, {
        method: 'POST',
        headers,
        body: file,
        credentials: 'include',
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event('rental:unauthorized'));
        const detail = isApiErrorBody(body) ? body.error : null;
        throw new ApiError(
          typeof detail === 'string' ? detail : detail?.message ?? `Zálohu se nepodařilo načíst (${response.status}).`,
          response.status,
        );
      }
      if (isApiErrorBody(body) && body.success === true) return body.data as BackupLoadResponse;
      return body as BackupLoadResponse;
    },
    discardUploadedBackup: async (uploadToken: string, opts?: { keepalive?: boolean }): Promise<{ discarded: boolean }> => {
      const response = await fetch(`${API_BASE_URL}/settings/backup-upload/${encodeURIComponent(uploadToken)}`, {
        method: 'DELETE',
        headers: {
          'Idempotency-Key': crypto.randomUUID(),
        },
        credentials: 'include',
        keepalive: Boolean(opts?.keepalive),
      });
      if (!response.ok) {
        return { discarded: false };
      }
      const body: unknown = await response.json();
      if (isApiErrorBody(body) && body.success === true) return body.data as { discarded: boolean };
      return body as { discarded: boolean };
    },
    verifyBackupRestore: (uploadToken: string) => fetchApi<BackupVerifyRestoreResponse>('/settings/backup-verify-restore', {
      method: 'POST',
      body: JSON.stringify({ uploadToken }),
    }),
    restoreBackup: (uploadToken: string, password: string) => fetchApi<BackupRestoreResponse>('/settings/backup-restore', {
      method: 'POST',
      body: JSON.stringify({ uploadToken, password }),
    }),
    get: () => fetchApi<Partial<AppSettings>>('/settings'),
    update: (data: Partial<AppSettings>) => fetchApi<Partial<AppSettings>>('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  },

  billing: {
    previewPeriod: (period:string) => fetchApi<{period:string;created:number;scheduledAmount:string;creditApplied:string}>(`/billing/preview-period?period=${encodeURIComponent(period)}`),
    getPeriods: () => fetchApi<{ periods: string[] }>('/billing/periods'),
    ensurePeriod: (period: string) =>
      fetchApi<{ period: string; created: number; creditApplied: string; paidByCredit: number }>(
        '/billing/ensure-period',
        { method: 'POST', body: JSON.stringify({ period }) },
      ),
  },

  bank: {
    previewGpc: (content: string) => fetchApi<import('../types').GpcStatementPreview>('/bank/parse?summary=true', { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: content }),
    parseGpc: (content: string) => fetchApi<GpcPreviewTransaction[]>('/bank/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: content,
    }),
    commitGpc: (payments: GpcPreviewTransaction[]) => fetchApi<GpcCommitResult>('/bank/commit', {
      method: 'POST',
      body: JSON.stringify(payments),
    }),
  },

  documents: {
    contentUrl: (id: string) => `${API_BASE_URL}/documents/${encodeURIComponent(id)}/content`,
    getAll: (params?: { customerId?: string; rentalId?: string; documentType?: string }) => {
      const qs = new URLSearchParams();
      if (params?.customerId) qs.set('customerId', params.customerId);
      if (params?.rentalId) qs.set('rentalId', params.rentalId);
      if (params?.documentType) qs.set('documentType', params.documentType);
      const query = qs.size ? `?${qs.toString()}` : '';
      return fetchApi<ApiDocument[]>(`/documents${query}`);
    },
    getByCustomer: (customerId: string) => fetchApi<ApiDocument[]>(`/documents?customerId=${encodeURIComponent(customerId)}`),
    getByRental: (rentalId: string) => fetchApi<ApiDocument[]>(`/documents?rentalId=${encodeURIComponent(rentalId)}`),
    create: (data: {
      customerId: string;
      rentalId?: string | null;
      fileName: string;
      fileUrl: string;
      fileSizeBytes?: number;
      mimeType?: string;
      documentType?: DocumentType;
      description?: string;
      storage?: 'database' | 'filesystem';
    }) => fetchApi<ApiDocument>('/documents', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: { documentType?: DocumentType; description?: string; fileName?: string }) =>
      fetchApi<ApiDocument>(`/documents/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi<ApiResult>(`/documents/${id}`, { method: 'DELETE' }),
  },
};

export interface AuthSuccessResponse {
  status: 'success';
  user: AuthApiUser;
}

export interface AuthApiUser {
  id: string;
  email: string;
  fullName?: string;
  role: UserRole;
  roleId?: string;
  roleName?: string;
  permissions?: readonly import('../../server/src/shared/access').Permission[];
  twoFactorEnabled: boolean;
}

export interface AuthMeResponse {
  user?: AuthApiUser;
}

export interface AuthTwoFactorResponse {
  status: '2fa_required';
  tempToken: string;
}

export interface AuthPasswordChangeResponse {
  status: 'password_change_required';
  tempToken: string;
}

export type AuthLoginResponse = AuthSuccessResponse | AuthTwoFactorResponse | AuthPasswordChangeResponse;

export interface TwoFactorSetupResponse {
  secret: string;
  qrCode: string;
}

export type AccessAccountState = 'active' | 'pending_first_login' | 'expired_initial_password' | 'inactive';

export interface AccessRole {
  id: string;
  name: string;
  builtIn?: boolean;
  editable?: boolean;
  isCustomized?: boolean;
  revision?: number;
  permissions: import('../../server/src/shared/access').Permission[];
}

export interface AccessAccount {
  id: string;
  email: string;
  fullName: string;
  roleId: string | null;
  twoFactorEnabled: boolean;
  initialPasswordExpiresAt: string | null;
  isHistoricalCashier: boolean;
  state: AccessAccountState;
}

export interface AccessDirectory {
  roles: AccessRole[];
  accounts: AccessAccount[];
}

export interface OneTimePasswordResult {
  initialPassword: string;
  expiresAt: string;
}

export interface CreateAccessAccountResponse extends OneTimePasswordResult {
  account: AccessAccount;
}

export interface ActivateAccessAccountResponse extends OneTimePasswordResult {
  id: string;
  roleId: string;
}

export interface ResetAccessPasswordResponse extends OneTimePasswordResult {
  id: string;
}

export type AuditCategory = 'accounts' | 'payments' | 'adjustments' | 'organization';
export type AuditDetailKind = 'payment' | 'adjustment' | 'cancellation' | 'diff' | 'info';
export type AuditBadgeTone = 'success' | 'neutral' | 'warning' | 'danger';
export type AuditTargetKind = 'payment' | 'schedule' | 'customer' | 'accounts' | 'organization';

export interface AuditChangeDiff {
  label: string;
  before: string | null;
  after: string | null;
}

export interface AuditDetailItem {
  label: string;
  value?: string | null;
  before?: string | null;
  after?: string | null;
}

export interface AuditAdjustmentComparison {
  originalAmount: string;
  resultingAmount: string;
}

export interface AuditSubjectPart {
  label: string;
  targetKind?: AuditTargetKind;
}

export type AuditResolvedTarget =
  | { kind: 'payment'; transactionId: string; searchQuery: string }
  | { kind: 'schedule'; scheduleId: string; customerId: string }
  | { kind: 'customer'; customerId: string; tab?: 'credit' | 'schedules' }
  | { kind: 'accounts' }
  | { kind: 'organization' };

export interface ReadableAuditEvent {
  id: number;
  eventNumber: number;
  category: AuditCategory;
  categoryLabel: string;
  badgeLabel: string;
  badgeTone: AuditBadgeTone;
  createdAt: string;
  actorName: string;
  actorRoleName: string | null;
  title: string;
  subtitle: string | null;
  subjectParts: AuditSubjectPart[];
  detailLabel: string;
  detailKind: AuditDetailKind;
  detailSummary: string | null;
  adjustmentAmounts: AuditAdjustmentComparison | null;
  details: AuditDetailItem[];
  summary: string;
  targetLabel: string | null;
  reason: string | null;
  changes: AuditChangeDiff[];
}

export interface AuditFeedResponse {
  items: ReadableAuditEvent[];
  nextCursor: number | null;
  hasMore: boolean;
}

export function getDocumentLinkProps(doc: { id: string; fileName: string; fileUrl: string }): {
  href: string;
  download?: string;
  target?: string;
  rel?: string;
} {
  if (/^data:/i.test(doc.fileUrl)) {
    return { href: doc.fileUrl, download: doc.fileName };
  }
  if (/^https?:\/\//i.test(doc.fileUrl)) {
    return { href: doc.fileUrl, target: '_blank', rel: 'noopener noreferrer' };
  }
  return {
    href: `${API_BASE_URL}/documents/${encodeURIComponent(doc.id)}/content`,
    download: doc.fileName,
  };
}

export type BackupKind = 'automatic' | 'manual';

export interface BackupHistoryItem {
  filename: string;
  kind: BackupKind;
  slotKey: string | null;
  createdAt: string;
  recordedAt?: string;
  size: number;
  sha256: string | null;
  format?: 'rental-full-zip-v2' | 'rental-pg-zip-v1' | null;
  integrityVerifiedAt: string | null;
  restoreVerifiedAt: string | null;
  managedAttachments: number | null;
  embeddedAttachments: number | null;
  externalUrls: number | null;
}

export interface BackupAttemptInfo {
  at: string;
  status: 'success' | 'failed';
  stage: string | null;
  message: string | null;
  missingAttachments: string[];
}

export interface BackupStatus {
  createdAt: string | null;
  slotKey: string | null;
  verifiedAt: string | null;
  verifiedBackupAt: string | null;
  verifiedBackupFilename: string | null;
  verifiedBackupKind?: BackupKind | null;
  verifiedBackupRetained?: boolean;
  integrityVerifiedAt: string | null;
  restoreVerifiedAt: string | null;
  remoteVerifiedAt: string | null;
  nextScheduledAt: string | null;
  size: number | null;
  sha256: string | null;
  filename: string | null;
  failure: string | null;
  lastAttempt: BackupAttemptInfo | null;
  lastManualAttempt?: BackupAttemptInfo | null;
  externalAttachments: number | null;
  managedAttachments: number | null;
  embeddedAttachments: number | null;
  externalUrls: number | null;
  retention?: {
    automatic: number;
    manual: number;
  };
  history: BackupHistoryItem[];
}

export interface BackupCreateResponse {
  backup: BackupHistoryItem;
  status: BackupStatus;
}

export interface BackupLoadResponse {
  uploadToken: string;
  expiresAt: string;
  filename: string;
  createdAt: string | null;
  issues: string[];
}

export interface BackupVerifyRestoreResponse {
  verified: boolean;
  filename: string;
  createdAt: string | null;
  verifiedAt: string;
  message: string;
}

export interface BackupRestoreResponse {
  restored: boolean;
  requiresRelogin: boolean;
  filename: string;
  createdAt: string | null;
  restoredAt: string;
  safetyBackupFilename: string | null;
  counts?: {
    customers?: number;
    payments?: number;
    schedules?: number;
    documents?: number;
  } | null;
}
