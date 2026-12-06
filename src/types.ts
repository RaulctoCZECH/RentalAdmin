export const DEFAULT_DEVICE_TYPES = [
  'Multifunkční tiskárna',
  'Velkoformátový plotter',
  'Kávovar & automat',
  'Serverový rack',
  'POS pokladní systém',
  'Výrobní 3D tiskárna',
  'Průmyslový kompresor',
  'Fotovoltaický měnič',
] as const;

export type DeviceType = (typeof DEFAULT_DEVICE_TYPES)[number] | (string & {});

export type DeviceStatus =
  | 'available'    // Skladem / volné k pronájmu
  | 'rented'       // Aktivně pronajato
  | 'archived'     // Vyřazeno z provozu
  | 'sold'         // Prodáno zákazníkovi
  // Zpětná kompatibilita se starými hodnotami z DB
  | 'in_rental' | 'in_stock' | 'Aktivní' | 'Skladem' | 'V pronájmu' | 'Ukončené';

export type ArchiveReason = 'scrapped_damage' | 'sold_to_customer' | 'lost' | 'other';

export type DocumentType =
  | 'contract'           // Nájemní smlouva
  | 'handover_protocol'  // Předávací protokol
  | 'return_protocol'    // Protokol o vrácení
  | 'purchase_agreement' // Kupní smlouva / Odkup
  | 'other';             // Ostatní

export type ScheduleStatus = 'paid' | 'partially_paid' | 'unpaid' | 'overdue' | 'prepaid' | 'cancelled';

export type BankTransactionStatus =
  | 'paired' // 🟢 Zaplaceno / Spárováno
  | 'partially_allocated' // 🟠 Částečně zaplaceno
  | 'requires_confirmation' // ⚠️ Vyžaduje potvrzení
  | 'unassigned' // ⚪ Nepřiřazeno
  | 'cancelled'; // Účetně stornovaný hotovostní doklad

export type PaymentType = 'bank' | 'cash';

export interface HandoverProtocol {
  id?: string;
  fileName: string;
  fileSize?: string;
  uploadedAt: string; // YYYY-MM-DD
  docNumber?: string; // e.g. PROTOKOL-2026-089
  fileType?: 'pdf' | 'docx' | 'image' | 'other';
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  fileDataUrl?: string;
  category?: DocumentType;
}

export interface DeviceProtocolFile {
  name: string;
  url: string;
  uploadDate: string; // YYYY-MM-DD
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
  relationship?: string; // e.g. "dcera", "syn", "manžel", "účetní", "hlavní účet"
  addedAt: string; // YYYY-MM-DD
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
}

export interface CustomerBankAccountItem {
  id: string;
  account: string;
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  verificationSource?: 'automatic' | 'manual';
  createdAt?: string;
}

export type CreditLedgerEntryType = 'overpayment' | 'bank_payment' | 'applied' | 'credit_applied' | 'credit_released' | 'refund';

export interface CreditLedgerEntry {
  receiptNumber?: string | null;
  receiptSnapshot?: BankTransaction['receiptSnapshot'];
  id: number;
  customerId: string;
  paymentId?: string | null;
  scheduleId?: string | null;
  amount: number;
  entryType: CreditLedgerEntryType;
  note?: string | null;
  createdAt: string;
}

export type CustomerStatus = 'active' | 'inactive' | 'archived';

export interface CustomerDocument {
  id: string;
  name: string;
  size: string;
  uploadDate: string; // YYYY-MM-DD or formatted date
  rentalId?: string;
  deviceId?: string;
  deviceName?: string;
  fileUrl?: string;
  type?: 'protokol' | 'smlouva' | string;
}

/** Centrální evidence dokumentů (nová tabulka /api/documents) */
export interface Document {
  id: string;
  customerId: string;
  rentalId?: string | null;
  fileName: string;
  fileUrl: string;
  documentType: DocumentType;
  createdAt: string;
}

export interface Customer {
  id: string;
  firstName?: string;
  lastName?: string;
  name: string;
  ico: string;
  dic: string;
  phone: string;
  email: string;
  address: string;
  note: string;
  /**
   * Datum zahájení vztahu se zákazníkem (může být historické, např. při importu starých dat).
   * NEZAMĚŇOVAT s `createdAt` (datum vytvoření záznamu v systému) ani `importedAt`.
   */
  createdDate: string;
  variableSymbol: string; // Jednotný VS zákazníka
  bankAccounts: Array<CustomerBankAccountItem | string>;
  documents: CustomerDocument[];

  // Zpětná kompatibilita pro stávající views a pomocné funkce
  ic?: string;
  vs?: string;
  street?: string;
  city?: string;
  zip?: string;
  bankAccount?: string;
  associatedAccounts?: AssociatedBankAccount[];
  status?: CustomerStatus;
  contactPerson?: string;
  createdAt?: string;
  /**
   * Datum importu záznamu do systému (volitelné).
   * Vyplněno pouze u historicky migrovaných zákazníků.
   * Odlišuje systémový `createdAt` od skutečného data zahájení vztahu (`createdDate`).
   */
  importedAt?: string | null;
  isArchived?: boolean;
  archivedAt?: string | null;
  creditBalance?: number | string;
  activeDevicesCount?: number;
  devices?: Device[];
}

export interface Device {
  id: string;
  name: string;
  type: string;
  code: string;
  serialNumber?: string | null;
  /** Interní kód (volitelný, skrytý v běžném UI) */
  internalCode?: string | null;
  status: DeviceStatus;
  customerId: string | null;
  customerName: string | null;
  variableSymbol: string | null;
  monthlyPrice: number | null;
  paymentDay: number | null; // 1–28
  rentStartDate: string | null; // YYYY-MM-DD
  rentEndDate: string | null;
  installationAddress: string | null;
  protocolFile: DeviceProtocolFile | null;
  /** Archivace */
  archivedAt?: string | null;
  archiveReason?: ArchiveReason | null;
  soldPrice?: number | null;
  soldAt?: string | null;        // ISO date of sale (YYYY-MM-DD)
  soldToCustomerId?: string | null;

  // Zpětná kompatibilita pro stávající views
  monthlyRent: number;
  rentalQuantity?: number;
  firstMonthMode?: 'prorated' | 'full' | 'free';
  dueDay?: number;
  startDate: string;
  endDate?: string;
  vs: string;
  location?: string;
  handoverProtocol?: HandoverProtocol;
  rentalId?: string | null;
  previousCustomerId?: string;
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
}

export interface RentalHistoryEntry {
  id: string;
  device_id: string | null;
  customer_id: string;
  customer_name: string;
  start_date: string;
  end_date: string | null;
  status: 'active' | 'terminated';
  monthly_fee: number;
  total_paid: number;
  handover_protocol: {
    id: string;
    file_name: string;
    file_url: string;
    uploaded_at: string;
  } | null;
}

export interface DeviceDetailResponse extends Device {
  current_rental: RentalHistoryEntry | null;
  rental_history: RentalHistoryEntry[];
}

export interface Rental {
  id: string;
  customerId: string;
  equipmentId: string | null;
  quantity: number;
  monthlyPrice: number;
  billingDayInMonth: number;
  variableSymbol: string | null;
  installationAddress: string | null;
  status: 'active' | 'terminated' | 'ended' | 'cancelled' | 'archived';
  firstMonthMode?: 'prorated' | 'full' | 'free';
  startDate: string;
  endDate: string | null;
  returnedAt: string | null;
  note: string | null;
  customerName?: string | null;
  customerIco?: string | null;
  equipmentName?: string | null;
  equipmentType?: string | null;
  equipmentInternalCode?: string | null;
}

export interface PaymentSchedule {
  adjustments?: { id: string; kind: 'discount' | 'writeoff'; amount: number; occurredAt: string; reason: string }[];
  writeOff?: { amount: number; occurredAt: string; reason: string };
  rentalId?: string;
  id: string;
  period: string; // YYYY-MM (e.g. '2026-09')
  deviceId: string;
  deviceName?: string | null;
  deviceCode?: string | null;
  customerId: string;
  customerName?: string | null;
  customerIsArchived?: boolean;
  vs: string;
  dueDate: string; // YYYY-MM-DD
  scheduledAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: ScheduleStatus;
  isPrepaid?: boolean;
  lastPaymentDate?: string;
  invoiceNumber?: string;
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
}

export interface PaymentAllocation {
  id: string;
  bankTransactionId: string;
  paymentScheduleId: string;
  customerId: string;
  deviceId: string;
  amount: number;
  originalAmount?: number;
  allocatedAt: string; // ISO or YYYY-MM-DD
  paymentType?: PaymentType;
  receiptNumber?: string; // e.g. PPD-2026-0012
  note?: string;
  cancelledBy?: string;
  cancelledAt?: string;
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
  reasons: string[]; // List of formatted reason strings, e.g. "✓ Bankovní účet je evidován u zákazníka (dcera: Jana Nováková)"
  matchedSchedules: MatchCandidateSchedule[];
  totalCoveredAmount: number;
  isMultiSchedule: boolean;
  suggestedAction: 'auto_pair' | 'requires_confirmation' | 'manual_review';
  matchedAccount?: AssociatedBankAccount | { accountNumber: string; payerName: string; relationship?: string };
  confidenceText: string;
}

export interface TransactionMatchSuggestion {
  customerId: string;
  customerName: string;
  confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  matchType?: 'EXACT_VS' | 'SAVED_ACCOUNT' | 'TEXT_SUBSTRING' | string;
  matchDetails?: {
    field: string;
    matchedValue: string;
    explanation: string;
  };
  suggestedPrescriptionIds?: string[];
}

export interface ReceiptProviderDetails {
  companyName?: string;
  ico?: string;
  dic?: string;
  address?: string;
  contactEmail?: string;
  contactPhone?: string;
  bankAccount?: string;
  bankCode?: string;
}

export interface ReceiptData {
  historicalDetailsUnverified?: boolean;
  receiptKind?: 'income' | 'expense';
  cancelled?: boolean;
  cancellationNote?: string;
  receiptNumber: string;
  date: string;
  totalAmount: number;
  cashierName?: string;
  payerName: string;
  payerIc?: string;
  payerAddress?: string;
  purpose?: string;
  paymentType?: 'cash' | 'bank' | 'bank_transfer' | 'prevod';
  bankTransactionId?: string;
  providerDetails?: ReceiptProviderDetails;
  items: Array<{
    scheduleId: string;
    period: string;
    customerName?: string;
    deviceName: string;
    deviceCode?: string;
    vs: string;
    amount: number;
  }>;
}

export interface BankTransaction {
  payerDisplayName?: string | null;
  receivedByUsername?: string;
  cancelledByUsername?: string;
  cancellationNote?: string | null;
  matchWarning?: string | null;
  creditAmount?: number;
  cancelledAt?: string | null;
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  counterAccount: string;
  counterAccountName?: string | null;
  matchSuggestion?: TransactionMatchSuggestion;
  vs: string;
  message: string | null;
  /** Zpráva zadaná klientem / převzatá přímo z banky. */
  clientNote?: string | null;
  /** Interní systémová poznámka; zobrazuje se jen bez clientNote. */
  systemNote?: string | null;
  status: BankTransactionStatus;
  paymentType?: PaymentType; // 'bank' | 'cash'
  receiptNumber?: string; // For cash payments (Příjmový pokladní doklad)
  cashierName?: string;
  allocations: PaymentAllocation[];
  customerId?: string;
  deviceId?: string;
  isSuspiciousDuplicate?: boolean;
  rawCsvRow?: string;
  pairingReason?: string; // Zpětně dohledatelný důvod automatického spárování
  pairingPriority?: 1 | 2 | 3 | 4;
  suggestedCandidate?: MatchCandidate;
  suggestedCandidates?: MatchCandidate[];
  receiptSnapshot?: {
    date?: string;
    purpose?: string;
    initialCreditAmount?: number;
    cashierName?: string;
    payerName?: string;
    payerAddress?: string;
    payerIc?: string;
    providerDetails?: ReceiptProviderDetails;
    items?: ReceiptData['items'];
  };
}

export interface CashRefund {
  id: number;
  customerId: string;
  date: string;
  createdAt: string;
  amount: number;
  receiptNumber?: string | null;
  receiptSnapshot?: BankTransaction['receiptSnapshot'] | null;
  note?: string | null;
  payerDisplayName?: string | null;
}

export type GpcMatchStatus = 'MATCHED' | 'UNMATCHED';

export interface GpcStatementPreview {
  payments: GpcPreviewTransaction[];
  totalRecords: number;
  ignoredRecords: Array<{line:number;reason:string;sourceAmountHellers:number;rawLine:string}>;
  sourceIncomingHellers: number;
  roundedIncomingHellers: number;
  roundingDeltaHellers: number;
}

export interface GpcPreviewTransaction {
  isDuplicate?: boolean;
  matchWarning?: string | null;
  sourceAmountHellers?: number;
  roundingDeltaHellers?: number;
  date: string;
  amount: number;
  counterAccount: string;
  counterAccountName: string | null;
  vs: string;
  message: string | null;
  rawLine: string;
  status: GpcMatchStatus;
  customerId: string | null;
  customerName: string | null;
}

export interface GpcCommitResult {
  committed: number;
  matched: number;
  unmatched: number;
  duplicates: number;
  results: Array<{
    transactionId: string;
    status: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE';
    allocatedAmount: number;
    creditedAmount: number;
  }>;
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
  overdueGraceDays: number; // tolerance po splatnosti
  
  autoPairByName: boolean;
  allowPartialPayments: boolean;
  
  defaultPeriod: string;
  currencyFormat: 'Kč' | 'CZK';
  tableDensity: 'compact' | 'standard' | 'spacious';
  autoPairToleranceDays: number; // keep it if used elsewhere
  overdueThresholdDays: number; // keep it if used elsewhere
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

export type NavigationView =
  | 'dashboard'
  | 'devices'
  | 'customers'
  | 'payments'
  | 'bank_import'
  | 'settings';
