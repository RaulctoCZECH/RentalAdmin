import {
  Customer,
  Device,
  PaymentSchedule,
  BankTransaction,
  PaymentAllocation,
  AppSettings,
  AppUser
} from '../types';

export const INITIAL_USERS: AppUser[] = [
  {
    id: 'user-1',
    login: 'admin',
    fullName: 'Jana Nováková',
    role: 'admin',
    isActive: true,
    email: 'jana.novakova@techrent.cz'
  }
];

export const INITIAL_SETTINGS: AppSettings = {
  companyName: 'Půjčovna zdravotních pomůcek',
  ico: '',
  dic: '',
  address: 'Náměstí Míru 12, Praha 2',
  contactEmail: 'info@pujcovna-pomucek.cz',
  contactPhone: '+420 222 333 444',
  bankAccount: '123456789/0100',
  bankCode: '0100',
  receiptPrefix: 'PPD-2026-',
  nextReceiptNumber: 1,
  defaultDueDays: 15,
  overdueGraceDays: 14,
  autoPairByName: true,
  allowPartialPayments: true,
  defaultPeriod: '2026-09',
  currencyFormat: 'Kč',
  tableDensity: 'standard',
  autoPairToleranceDays: 7,
  overdueThresholdDays: 14,
};

/**
 * Zákazníci – 6 fyzických osob, bez IČO/DIČ.
 * Bankovní účty v platném formátu ČR (předčíslí-číslo/kód nebo číslo/kód).
 */
export const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: 'CUST-001',
    name: 'Marie Nováková',
    ico: 'FO-2026-001',   // generované pseudo-IČO pro FO (seed potřebuje unikátní hodnotu)
    dic: '',
    phone: '+420 602 111 222',
    email: 'marie.novakova@email.cz',
    address: 'Lipová 1, 110 00 Praha 1',
    street: 'Lipová 1',
    city: 'Praha 1',
    zip: '11000',
    note: '',
    createdDate: '2026-08-01',
    variableSymbol: '2026001',
    status: 'active',
    bankAccount: '198273645/0300',
    bankAccounts: [{ account: '198273645/0300', note: '' }],
    documents: [],
  },
  {
    id: 'CUST-002',
    name: 'Josef Dvořák',
    ico: 'FO-2026-002',
    dic: '',
    phone: '+420 603 222 333',
    email: 'josef.dvorak@email.cz',
    address: 'Dubová 2, 602 00 Brno',
    street: 'Dubová 2',
    city: 'Brno',
    zip: '60200',
    note: '',
    createdDate: '2026-08-01',
    variableSymbol: '2026002',
    status: 'active',
    bankAccount: '2101248765/2010',
    bankAccounts: [{ account: '2101248765/2010', note: '' }],
    documents: [],
  },
  {
    id: 'CUST-003',
    name: 'František Černý',
    ico: 'FO-2026-003',
    dic: '',
    phone: '+420 604 333 444',
    email: 'frantisek.cerny@email.cz',
    address: 'Smrková 3, 700 30 Ostrava',
    street: 'Smrková 3',
    city: 'Ostrava',
    zip: '70030',
    note: '',
    createdDate: '2026-07-01',
    variableSymbol: '2026003',
    status: 'active',
    // Bankovní účet zákazníka – ale platba přišla z jiného účtu (nespárovaná)
    bankAccount: '670100-2214589632/6210',
    bankAccounts: [{ account: '670100-2214589632/6210', note: '' }],
    documents: [],
  },
  {
    id: 'CUST-004',
    name: 'Věra Kučerová',
    ico: 'FO-2026-004',
    dic: '',
    phone: '+420 605 444 555',
    email: 'vera.kucerova@email.cz',
    address: 'Březová 4, 301 00 Plzeň',
    street: 'Březová 4',
    city: 'Plzeň',
    zip: '30100',
    note: '',
    createdDate: '2026-08-01',
    variableSymbol: '2026004',
    status: 'active',
    bankAccount: '198273645/0300',
    bankAccounts: [{ account: '198273645/0300', note: '' }],
    documents: [],
  },
  {
    id: 'CUST-005',
    name: 'Stanislav Procházka',
    ico: 'FO-2026-005',
    dic: '',
    phone: '+420 606 555 666',
    email: 'stanislav.prochazka@email.cz',
    address: 'Javorová 5, 460 01 Liberec',
    street: 'Javorová 5',
    city: 'Liberec',
    zip: '46001',
    note: '',
    createdDate: '2026-09-01',
    variableSymbol: '2026005',
    status: 'active',
    bankAccount: '2401889922/2010',
    bankAccounts: [{ account: '2401889922/2010', note: '' }],
    documents: [],
  },
  {
    id: 'CUST-006',
    name: 'Helena Veselá',
    ico: 'FO-2026-006',
    dic: '',
    phone: '+420 607 666 777',
    email: 'helena.vesela@email.cz',
    address: 'Topolová 6, 779 00 Olomouc',
    street: 'Topolová 6',
    city: 'Olomouc',
    zip: '77900',
    note: '',
    createdDate: '2026-09-01',
    variableSymbol: '2026006',
    status: 'active',
    bankAccount: '107-5544220287/0100',
    bankAccounts: [{ account: '107-5544220287/0100', note: '' }],
    documents: [],
  },
];

/**
 * Zařízení – identifikace pouze názvem a kategorií.
 * S/N a interní kódy jsou volitelné (skryté v UI).
 */
export const INITIAL_DEVICES: Device[] = [
  {
    id: 'DEV-001',
    name: 'Polohovací lůžko Eleganza',
    type: 'Lůžko',
    code: 'LUZ-01',
    status: 'rented',
    customerId: 'CUST-001',
    customerName: 'Marie Nováková',
    variableSymbol: '2026001',
    vs: '2026001',
    monthlyPrice: 1800,
    monthlyRent: 1800,
    paymentDay: 15,
    dueDay: 15,
    rentStartDate: '2026-08-01',
    startDate: '2026-08-01',
    rentEndDate: null,
    installationAddress: 'Lipová 1, Praha 1',
    protocolFile: null,
  },
  {
    id: 'DEV-002',
    name: 'Oxygenerátor DeVilbiss Compact 525',
    type: 'Oxygenerátor',
    code: 'OXY-01',
    status: 'rented',
    customerId: 'CUST-002',
    customerName: 'Josef Dvořák',
    variableSymbol: '2026002',
    vs: '2026002',
    monthlyPrice: 1200,
    monthlyRent: 1200,
    paymentDay: 15,
    dueDay: 15,
    rentStartDate: '2026-08-01',
    startDate: '2026-08-01',
    rentEndDate: null,
    installationAddress: 'Dubová 2, Brno',
    protocolFile: null,
  },
  {
    id: 'DEV-003',
    name: 'Invalidní vozík mechanický odlehčený',
    type: 'Vozík',
    code: 'VOZ-01',
    status: 'rented',
    customerId: 'CUST-003',
    customerName: 'František Černý',
    variableSymbol: '2026003',
    vs: '2026003',
    monthlyPrice: 600,
    monthlyRent: 600,
    paymentDay: 15,
    dueDay: 15,
    // Pronájem začal 1.7.2026 – generuje historický dluh za červenec+srpen
    rentStartDate: '2026-07-01',
    startDate: '2026-07-01',
    rentEndDate: null,
    installationAddress: 'Smrková 3, Ostrava',
    protocolFile: null,
  },
  {
    id: 'DEV-004',
    name: 'Aktivní antidekubitní matrace s kompresorem',
    type: 'Matrace',
    code: 'MAT-01',
    status: 'rented',
    customerId: 'CUST-004',
    customerName: 'Věra Kučerová',
    variableSymbol: '2026004',
    vs: '2026004',
    monthlyPrice: 850,
    monthlyRent: 850,
    paymentDay: 15,
    dueDay: 15,
    rentStartDate: '2026-08-01',
    startDate: '2026-08-01',
    rentEndDate: null,
    installationAddress: 'Březová 4, Plzeň',
    protocolFile: null,
  },
  {
    id: 'DEV-005',
    name: 'Chodítko pojízdné se sedátkem',
    type: 'Chodítko',
    code: 'CHD-01',
    status: 'rented',
    customerId: 'CUST-005',
    customerName: 'Stanislav Procházka',
    variableSymbol: '2026005',
    vs: '2026005',
    monthlyPrice: 350,
    monthlyRent: 350,
    paymentDay: 15,
    dueDay: 15,
    rentStartDate: '2026-09-01',
    startDate: '2026-09-01',
    rentEndDate: null,
    installationAddress: 'Javorová 5, Liberec',
    protocolFile: null,
  },
  {
    id: 'DEV-006',
    name: 'Elektrická odsávačka Aspeed',
    type: 'Odsávačka',
    code: 'ODS-01',
    status: 'available',
    customerId: null,
    customerName: null,
    variableSymbol: null,
    monthlyPrice: null,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '',
  },
  {
    id: 'DEV-007',
    name: 'Sprchovací pojízdná židle',
    type: 'Sprchová židle',
    code: 'SPR-01',
    status: 'available',
    customerId: null,
    customerName: null,
    variableSymbol: null,
    monthlyPrice: null,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '',
  },
  {
    id: 'DEV-008',
    name: 'Stolek k lůžku s jídelní deskou',
    type: 'Stolek',
    code: 'STL-01',
    status: 'available',
    customerId: null,
    customerName: null,
    variableSymbol: null,
    monthlyPrice: null,
    monthlyRent: 0,
    paymentDay: null,
    rentStartDate: null,
    startDate: '',
    rentEndDate: null,
    installationAddress: null,
    protocolFile: null,
    vs: '',
  },
];

/**
 * Generuje payment_schedules, transakce a alokace.
 *
 * Pravidla:
 * - Marie Nováková: Srpen zaplacen (1800 Kč), Září k úhradě
 * - Josef Dvořák: Předplatil srpen+září+říjen (3600 Kč jednou platbou)
 * - František Černý: Start 1.7.2026 → historický dluh za Červenec+Srpen (overdue), Září nezaplaceno
 * - Věra Kučerová: Srpen po splatnosti (850 Kč), Září nezaplaceno
 * - Stanislav Procházka: Září 2026 – první měsíc, nezaplaceno
 * - Helena Veselá: Žádné zařízení – žádné předpisy
 *
 * Nespárované platby (pouze 2):
 * - Věra Kučerová: 850 Kč (chybný VS nebo přišlo bez VS)
 * - František Černý: 600 Kč (přišlo z jiného účtu)
 */
export function generateInitialSchedulesAndTransactions() {
  const schedules: PaymentSchedule[] = [];
  const transactions: BankTransaction[] = [];
  const allocations: PaymentAllocation[] = [];

  // Pomocná funkce pro vytvoření schedule s periodMonth/periodYear
  const mkSchedule = (
    id: string,
    period: string,
    deviceId: string,
    customerId: string,
    vs: string,
    dueDate: string,
    amount: number,
    paidAmount: number,
    status: PaymentSchedule['status']
  ): PaymentSchedule & { periodMonth: number; periodYear: number } => {
    const [year, month] = period.split('-').map(Number);
    return {
      id,
      period,
      periodMonth: month,
      periodYear: year,
      deviceId,
      customerId,
      vs,
      dueDate,
      scheduledAmount: amount,
      paidAmount,
      remainingAmount: amount - paidAmount,
      status,
    } as any;
  };

  // ── 1. Marie Nováková (VS: 2026001, Lůžko 1800 Kč, start 2026-08) ──────────
  // Srpen zaplacen, Září čeká
  schedules.push(mkSchedule('SCH-001-AUG', '2026-08', 'DEV-001', 'CUST-001', '2026001', '2026-08-15', 1800, 1800, 'paid'));
  schedules.push(mkSchedule('SCH-001-SEP', '2026-09', 'DEV-001', 'CUST-001', '2026001', '2026-09-15', 1800, 0, 'unpaid'));

  transactions.push({
    id: 'TX-001',
    date: '2026-08-14',
    amount: 1800,
    vs: '2026001',
    status: 'paired',
    paymentType: 'bank',
    message: 'Nájem lůžko',
    counterAccount: '198273645/0300',
    counterAccountName: 'Marie Nováková',
    allocations: [],
  });
  allocations.push({
    id: 'AL-001',
    bankTransactionId: 'TX-001',
    paymentScheduleId: 'SCH-001-AUG',
    customerId: 'CUST-001',
    deviceId: 'DEV-001',
    amount: 1800,
    allocatedAt: '2026-08-14',
    paymentType: 'bank',
  });

  // ── 2. Josef Dvořák (VS: 2026002, Oxygenerátor 1200 Kč, start 2026-08) ──────
  // Předplatil srpen + září + říjen (3600 Kč)
  schedules.push(mkSchedule('SCH-002-AUG', '2026-08', 'DEV-002', 'CUST-002', '2026002', '2026-08-15', 1200, 1200, 'paid'));
  schedules.push(mkSchedule('SCH-002-SEP', '2026-09', 'DEV-002', 'CUST-002', '2026002', '2026-09-15', 1200, 1200, 'paid'));
  schedules.push(mkSchedule('SCH-002-OCT', '2026-10', 'DEV-002', 'CUST-002', '2026002', '2026-10-15', 1200, 1200, 'prepaid'));

  transactions.push({
    id: 'TX-002',
    date: '2026-08-10',
    amount: 3600,
    vs: '2026002',
    status: 'paired',
    paymentType: 'bank',
    message: 'Kvartalní předplatba',
    counterAccount: '2101248765/2010',
    counterAccountName: 'Josef Dvořák',
    allocations: [],
  });
  allocations.push({ id: 'AL-002-1', bankTransactionId: 'TX-002', paymentScheduleId: 'SCH-002-AUG', customerId: 'CUST-002', deviceId: 'DEV-002', amount: 1200, allocatedAt: '2026-08-10', paymentType: 'bank' });
  allocations.push({ id: 'AL-002-2', bankTransactionId: 'TX-002', paymentScheduleId: 'SCH-002-SEP', customerId: 'CUST-002', deviceId: 'DEV-002', amount: 1200, allocatedAt: '2026-08-10', paymentType: 'bank' });
  allocations.push({ id: 'AL-002-3', bankTransactionId: 'TX-002', paymentScheduleId: 'SCH-002-OCT', customerId: 'CUST-002', deviceId: 'DEV-002', amount: 1200, allocatedAt: '2026-08-10', paymentType: 'bank' });

  // ── 3. František Černý (VS: 2026003, Vozík 600 Kč, start 2026-07-01) ────────
  // HISTORICKÝ DLuh: Červenec + Srpen po splatnosti (overdue), Září nezaplaceno
  schedules.push(mkSchedule('SCH-003-JUL', '2026-07', 'DEV-003', 'CUST-003', '2026003', '2026-07-15', 600, 0, 'overdue'));
  schedules.push(mkSchedule('SCH-003-AUG', '2026-08', 'DEV-003', 'CUST-003', '2026003', '2026-08-15', 600, 0, 'overdue'));
  schedules.push(mkSchedule('SCH-003-SEP', '2026-09', 'DEV-003', 'CUST-003', '2026003', '2026-09-15', 600, 0, 'unpaid'));

  // ── 4. Věra Kučerová (VS: 2026004, Matrace 850 Kč, start 2026-08-01) ────────
  // Srpen po splatnosti, Září nezaplaceno
  schedules.push(mkSchedule('SCH-004-AUG', '2026-08', 'DEV-004', 'CUST-004', '2026004', '2026-08-15', 850, 0, 'overdue'));
  schedules.push(mkSchedule('SCH-004-SEP', '2026-09', 'DEV-004', 'CUST-004', '2026004', '2026-09-15', 850, 0, 'unpaid'));

  // ── 5. Stanislav Procházka (VS: 2026005, Chodítko 350 Kč, start 2026-09-01) ─
  // Září – první měsíc, splatnost 15.9., nezaplaceno (splatnost ještě nenastala)
  schedules.push(mkSchedule('SCH-005-SEP', '2026-09', 'DEV-005', 'CUST-005', '2026005', '2026-09-15', 350, 0, 'unpaid'));

  // ── 6. Helena Veselá – zatím bez zařízení, žádné předpisy ───────────────────

  // ── Nespárované platby (pouze 2) ─────────────────────────────────────────────
  // 1) Věra Kučerová poslala 850 Kč, ale s chybným variabilním symbolem
  transactions.push({
    id: 'TX-UNMATCHED-1',
    date: '2026-09-02',
    amount: 850,
    vs: '9999999',
    counterAccount: '198273645/0300',
    counterAccountName: 'Věra Kučerová',
    status: 'unassigned',
    paymentType: 'bank',
    message: 'Platba za matraci',
    allocations: [],
  });

  // 2) František Černý poslal 600 Kč bez VS, z jiného účtu než evidovaného
  transactions.push({
    id: 'TX-UNMATCHED-2',
    date: '2026-09-02',
    amount: 600,
    vs: '',
    counterAccount: '123-9876543210/0800',
    counterAccountName: 'František Černý',
    status: 'unassigned',
    paymentType: 'bank',
    message: 'Pronajem voziku',
    allocations: [],
  });

  return { schedules, transactions, allocations };
}
