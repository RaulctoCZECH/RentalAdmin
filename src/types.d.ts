export declare const DEFAULT_DEVICE_TYPES: readonly ["Multifunkční tiskárna", "Velkoformátový plotter", "Kávovar & automat", "Serverový rack", "POS pokladní systém", "Výrobní 3D tiskárna", "Průmyslový kompresor", "Fotovoltaický měnič"];
export type DeviceType = (typeof DEFAULT_DEVICE_TYPES)[number] | (string & {});
export type DeviceStatus = 'in_rental' | 'in_stock' | 'Aktivní' | 'Skladem' | 'V pronájmu' | 'Pozastavené' | 'Ukončené';
export type ScheduleStatus = 'paid' | 'partially_paid' | 'unpaid' | 'overdue' | 'prepaid';
export type BankTransactionStatus = 'paired' | 'partially_allocated' | 'requires_confirmation' | 'unassigned';
export type PaymentType = 'bank' | 'cash';
export interface HandoverProtocol {
    id?: string;
    fileName: string;
    fileSize?: string;
    uploadedAt: string;
    docNumber?: string;
    fileType?: 'pdf' | 'docx' | 'image' | 'other';
    note?: string;
    fileDataUrl?: string;
}
export interface DeviceProtocolFile {
    name: string;
    url: string;
    uploadDate: string;
    id?: string;
    size?: string;
    fileName?: string;
    fileSize?: string;
    uploadedAt?: string;
    docNumber?: string;
    fileType?: 'pdf' | 'docx' | 'image' | 'other';
    fileDataUrl?: string;
}
export interface AssociatedBankAccount {
    id: string;
    accountNumber: string;
    payerName: string;
    relationship?: string;
    addedAt: string;
    note?: string;
}
export interface CustomerBankAccountItem {
    account: string;
    note: string;
}
export type CustomerStatus = 'active' | 'paused' | 'inactive';
export interface CustomerDocument {
    id: string;
    name: string;
    size: string;
    uploadDate: string;
    deviceCode?: string;
    deviceId?: string;
    deviceName?: string;
    fileUrl?: string;
    type?: 'protokol' | 'smlouva' | string;
}
export interface Customer {
    id: string;
    name: string;
    ico: string;
    dic: string;
    phone: string;
    email: string;
    address: string;
    note: string;
    createdDate: string;
    variableSymbol: string;
    bankAccounts: CustomerBankAccountItem[] | any;
    documents: CustomerDocument[];
    ic?: string;
    street?: string;
    city?: string;
    zip?: string;
    bankAccount?: string;
    associatedAccounts?: AssociatedBankAccount[];
    status?: CustomerStatus;
    contactPerson?: string;
    createdAt?: string;
}
export interface Device {
    id: string;
    name: string;
    type: string;
    code: string;
    serialNumber: string;
    status: 'in_rental' | 'in_stock' | 'Aktivní' | 'Skladem' | 'V pronájmu' | 'Pozastavené' | 'Ukončené';
    customerId: string | null;
    customerName: string | null;
    variableSymbol: string | null;
    monthlyPrice: number | null;
    paymentDay: number | null;
    rentStartDate: string | null;
    rentEndDate: string | null;
    installationAddress: string | null;
    protocolFile: DeviceProtocolFile | null;
    monthlyRent: number;
    dueDay?: number;
    startDate: string;
    endDate?: string;
    vs: string;
    location?: string;
    handoverProtocol?: HandoverProtocol;
}
export interface PaymentSchedule {
    id: string;
    period: string;
    deviceId: string;
    customerId: string;
    vs: string;
    dueDate: string;
    scheduledAmount: number;
    paidAmount: number;
    remainingAmount: number;
    status: ScheduleStatus;
    isPrepaid?: boolean;
    lastPaymentDate?: string;
    invoiceNumber?: string;
}
export interface PaymentAllocation {
    id: string;
    bankTransactionId: string;
    paymentScheduleId: string;
    customerId: string;
    deviceId: string;
    amount: number;
    allocatedAt: string;
    paymentType?: PaymentType;
    receiptNumber?: string;
    note?: string;
}
export interface MatchCandidateSchedule {
    scheduleId: string;
    period: string;
    scheduledAmount: number;
    remainingAmount: number;
    allocatedAmount: number;
    vs: string;
    deviceCode?: string;
    deviceName?: string;
}
export interface MatchCandidate {
    customerId: string;
    customerName: string;
    customerIc: string;
    score: number;
    isRecommended: boolean;
    priority: 1 | 2 | 3 | 4;
    reasons: string[];
    matchedSchedules: MatchCandidateSchedule[];
    totalCoveredAmount: number;
    isMultiSchedule: boolean;
    suggestedAction: 'auto_pair' | 'requires_confirmation' | 'manual_review';
    matchedAccount?: AssociatedBankAccount | {
        accountNumber: string;
        payerName: string;
        relationship?: string;
    };
    confidenceText: string;
}
export interface BankTransaction {
    id: string;
    date: string;
    amount: number;
    counterAccount: string;
    counterAccountName?: string;
  matchSuggestion?: any;
    vs: string;
    message: string;
    status: BankTransactionStatus;
    paymentType?: PaymentType;
    receiptNumber?: string;
    cashierName?: string;
    allocations: PaymentAllocation[];
    isSuspiciousDuplicate?: boolean;
    rawCsvRow?: string;
    pairingReason?: string;
    pairingPriority?: 1 | 2 | 3 | 4;
    suggestedCandidate?: MatchCandidate;
    suggestedCandidates?: MatchCandidate[];
}
export interface AppSettings {
    companyName: string;
    ico: string;
    dic: string;
    address: string;
    contactEmail: string;
    contactPhone: string;
    bankAccount: string;
    bankCode: string;
    receiptPrefix: string;
    nextReceiptNumber: number;
    defaultDueDays: number;
    overdueGraceDays: number;
    autoPairByName: boolean;
    allowPartialPayments: boolean;
    defaultPeriod: string;
    currencyFormat: 'Kč' | 'CZK';
    tableDensity: 'compact' | 'standard' | 'spacious';
    autoPairToleranceDays: number;
    overdueThresholdDays: number;
}
export type UserRole = 'admin' | 'cashier';
export interface AppUser {
    id: string;
    login: string;
    fullName: string;
    role: UserRole;
    isActive: boolean;
    email?: string;
    requirePasswordChange?: boolean;
}
export type NavigationView = 'dashboard' | 'devices' | 'customers' | 'payments' | 'bank_import' | 'settings';
//# sourceMappingURL=types.d.ts.map