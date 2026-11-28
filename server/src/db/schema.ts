import {
  pgTable,
  pgEnum,
  text,
  varchar,
  integer,
  numeric,
  serial,
  boolean,
  timestamp,
  date,
  uuid,
  unique,
  index,
  jsonb,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

/**
 * Životní cyklus zařízení.
 * Zařízení jsou zaměnitelné komodity – žádná sériová čísla ani štítky.
 * Přechod do 'sold' se děje přes PATCH /:id/sell, nikoli fyzickým smazáním.
 */
export const equipmentStatusEnum = pgEnum('equipment_status', [
  'available',    // na skladě, volné k pronájmu
  'rented',       // aktivně pronajato
  'sold',         // prodáno zákazníkovi
  'archived',     // trvale vyřazeno z evidence
]);

/** Typ dokumentu v centrální evidenci */
export const documentTypeEnum = pgEnum('document_type', [
  'contract',           // nájemní smlouva
  'handover_protocol',  // předávací protokol
  'return_protocol',    // protokol o vrácení
  'purchase_agreement', // kupní smlouva (prodej zařízení)
  'identity_document',  // doklad totožnosti zákazníka
  'invoice',            // faktura
  'other',              // ostatní
]);

export const rentalStatusEnum = pgEnum('rental_status', [
  'active',     // aktivní pronájem
  'terminated', // řádně ukončeno (kanonický stav)
  'ended',      // ukončeno (vráceno)
  'cancelled',  // zrušeno
  'archived',   // archivováno
]);

export const scheduleStatusEnum = pgEnum('schedule_status', [
  'paid',
  'partially_paid',
  'unpaid',
  'overdue',
  'prepaid',
  'cancelled',
]);

export const bankTransactionStatusEnum = pgEnum('bank_transaction_status', [
  'paired',
  'partially_allocated',
  'requires_confirmation',
  'unassigned',
  'cancelled',
]);

export const paymentTypeEnum = pgEnum('payment_type', ['bank', 'cash']);

export const userRoleEnum = pgEnum('user_role', ['admin', 'cashier']);

export const customerStatusEnum = pgEnum('customer_status', [
  'active',
  'paused',
  'inactive',
]);

// ---------------------------------------------------------------------------
// Users (Auth & 2FA)
// ---------------------------------------------------------------------------
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).unique().notNull(),
  fullName: text('full_name').default('').notNull(),
  credentialsVerifiedAt: timestamp('credentials_verified_at', { withTimezone: true }),
  passwordHash: text('password_hash').notNull(),
  role: userRoleEnum('role').default('admin').notNull(),
  accessRoleId: text('access_role_id'),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  initialPasswordExpiresAt: timestamp('initial_password_expires_at', { withTimezone: true }),
  twoFactorSecret: text('two_factor_secret'),
  twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
  twoFactorBackupCodes: text('two_factor_backup_codes').array(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  firstName: text('first_name'),
  lastName: text('last_name'),
  name: text('name').notNull(),
  ico: varchar('ico', { length: 20 }).notNull().unique(),
  dic: varchar('dic', { length: 20 }),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  note: text('note'),
  createdDate: date('created_date'),
  variableSymbol: varchar('variable_symbol', { length: 20 }).notNull(),
  status: customerStatusEnum('status').default('active'),
  contactPerson: text('contact_person'),
  street: text('street'),
  city: text('city'),
  zip: varchar('zip', { length: 10 }),
  bankAccount: text('bank_account'),
  /** Soft-delete: při archivaci se nastaví true, záznamy zůstávají v DB */
  creditBalance: numeric('credit_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
  isArchived: boolean('is_archived').default(false).notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  /** Datum importu / migrace historických dat (odděleno od technického createdAt a vztahového createdDate) */
  importedAt: timestamp('imported_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  creditCheck: check('ck_customer_credit', sql`${t.creditBalance} >= 0`),
  isArchivedIdx: index('idx_customers_is_archived').on(t.isArchived),
}));

// ---------------------------------------------------------------------------
// Customer Bank Accounts (1:N)
// ---------------------------------------------------------------------------

export const customerBankAccounts = pgTable('customer_bank_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  customerId: text('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  account: text('account').notNull(),
  note: text('note'),
  verificationSource: varchar('verification_source', { length: 20 }).default('manual').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Equipment (dříve "devices")
// Zaměnitelné komodity – BEZ sériových čísel, BEZ štítků.
// ---------------------------------------------------------------------------

export const equipment = pgTable(
  'equipment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /**
     * Interní kód generovaný backendem ve formátu EQ-0001.
     * Slouží výhradně pro interní přehled admina – není exponován uživateli.
     */
    internalCode: varchar('internal_code', { length: 20 }).notNull().unique(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    description: text('description'),
    monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull().default('0'),
    status: equipmentStatusEnum('status').default('available').notNull(),
    /** Soft-delete flag */
  creditBalance: numeric('credit_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    isArchived: boolean('is_archived').default(false).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** Prodej zákazníkovi */
    soldAt: timestamp('sold_at', { withTimezone: true }),
    salePrice: numeric('sale_price', { precision: 12, scale: 2 }),
    soldToCustomerId: text('sold_to_customer_id').references(() => customers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    priceCheck: check('ck_equipment_price', sql`${t.monthlyPrice} >= 0 AND (${t.salePrice} IS NULL OR ${t.salePrice} >= 0)`),
    internalCodeIdx: index('idx_equipment_internal_code').on(t.internalCode),
    statusIdx: index('idx_equipment_status').on(t.status),
    isArchivedIdx: index('idx_equipment_is_archived').on(t.isArchived),
  }),
);

// ---------------------------------------------------------------------------
// Rentals – každý pronájem = N kusů zařízení daného typu pro zákazníka
// ---------------------------------------------------------------------------

export const rentals = pgTable(
  'rentals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    /**
     * Volitelný odkaz na konkrétní kus zařízení. Protože jsou zařízení
     * zaměnitelné, může být tento FK null (pronájem kategorie, ne kusu).
     */
    equipmentId: uuid('equipment_id').references(() => equipment.id, {
      onDelete: 'set null',
    }),
    /** Počet kusů */
    quantity: integer('quantity').notNull().default(1),
    monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull(),
    /** Den splatnosti v měsíci (1–28) */
    billingDayInMonth: integer('billing_day_in_month').notNull().default(15),
    variableSymbol: varchar('variable_symbol', { length: 20 }),
    installationAddress: text('installation_address'),
    status: rentalStatusEnum('status').default('active').notNull(),
    firstMonthMode: varchar('first_month_mode', { length: 10 }).default('prorated').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    /** Skutečné datum ukončení (vrácení) */
    returnedAt: date('returned_at'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    oneActive: uniqueIndex('uq_rentals_one_active_per_equipment').on(t.equipmentId).where(sql`${t.equipmentId} IS NOT NULL AND ${t.status} = 'active'`),
    dates: check('ck_rental_dates', sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
    returned: check('ck_rental_return', sql`${t.returnedAt} IS NULL OR ${t.returnedAt} >= ${t.startDate}`),
    values: check('ck_rental_values', sql`${t.quantity} > 0 AND (${t.equipmentId} IS NULL OR ${t.quantity} = 1) AND ${t.monthlyPrice} >= 0 AND ${t.billingDayInMonth} BETWEEN 1 AND 28`),
    customerIdx: index('idx_rentals_customer_id').on(t.customerId),
    equipmentIdx: index('idx_rentals_equipment_id').on(t.equipmentId),
    statusIdx: index('idx_rentals_status').on(t.status),
    startDateIdx: index('idx_rentals_start_date').on(t.startDate),
  }),
);

// ---------------------------------------------------------------------------
// Documents – centrální evidence dokumentů
// Vázány VÝHRADNĚ na customerId (povinné) a rentalId (volitelné).
// Dokumenty přežívají archivaci/zrušení pronájmu i zákazníka.
// ---------------------------------------------------------------------------

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /**
     * Zákazník – povinný FK.
     * onDelete: 'restrict' → zákazníka nelze fyzicky smazat, pokud má dokumenty.
     * Archivace zákazníka (soft-delete) dokumenty neodstraní.
     */
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    /**
     * Pronájem – volitelný FK.
     * onDelete: 'set null' → po ukončení/archivaci pronájmu dokument zůstane
     * dohledatelný přes customerId; rentalId se nulluje.
     */
    rentalId: uuid('rental_id').references(() => rentals.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    fileUrl: text('file_url').notNull(),
    fileSizeBytes: integer('file_size_bytes'),
    mimeType: varchar('mime_type', { length: 100 }),
    documentType: documentTypeEnum('document_type').notNull().default('other'),
    description: text('description'),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    customerIdx: index('idx_documents_customer_id').on(t.customerId),
    rentalIdx: index('idx_documents_rental_id').on(t.rentalId),
    documentTypeIdx: index('idx_documents_type').on(t.documentType),
  }),
);

// ---------------------------------------------------------------------------
// Payment Schedules – platební předpisy generované při vytvoření pronájmu
// ---------------------------------------------------------------------------

export const paymentSchedules = pgTable(
  'payment_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rentalId: uuid('rental_id')
      .references(() => rentals.id, { onDelete: 'restrict' }),
    saleEquipmentId: uuid('sale_equipment_id').references(() => equipment.id, { onDelete: 'restrict' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    /** Fakturační období ve formátu 'YYYY-MM' */
    period: varchar('period', { length: 7 }).notNull(),
    periodMonth: integer('period_month').notNull(),
    periodYear: integer('period_year').notNull(),
    variableSymbol: varchar('variable_symbol', { length: 20 }),
    /** Začátek fakturovaného období */
    periodStartDate: date('period_start_date').notNull(),
    /** Konec fakturovaného období */
    periodEndDate: date('period_end_date').notNull(),
    dueDate: date('due_date').notNull(),
    scheduledAmount: numeric('scheduled_amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).default('0').notNull(),
    remainingAmount: numeric('remaining_amount', { precision: 12, scale: 2 }).notNull(),
    status: scheduleStatusEnum('status').default('unpaid').notNull(),
    isPrepaid: boolean('is_prepaid').default(false),
    lastPaymentDate: date('last_payment_date'),
    invoiceNumber: varchar('invoice_number', { length: 50 }),
    note: text('note'),
    cancelledBy: varchar('cancelled_by', { length: 255 }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    /** Příznak historicky importovaného předpisu */
    isImported: boolean('is_imported').default(false).notNull(),
    /** Datum importu / migrace historických předpisů */
    importedAt: timestamp('imported_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    sourceCheck: check('ck_schedule_source', sql`(
      (${t.rentalId} IS NOT NULL AND ${t.saleEquipmentId} IS NULL)
      OR (${t.rentalId} IS NULL AND ${t.saleEquipmentId} IS NOT NULL AND ${t.period} = 'ODKUP')
    )`),
    uniqueSaleEquipment: uniqueIndex('uq_schedule_sale_equipment').on(t.saleEquipmentId).where(sql`${t.saleEquipmentId} IS NOT NULL`),
    uniqRentalPeriod: unique('uq_payment_schedule_rental_period').on(
      t.rentalId,
      t.periodMonth,
      t.periodYear,
    ),
    rentalIdx: index('idx_payment_schedules_rental_id').on(t.rentalId),
    customerIdx: index('idx_payment_schedules_customer_id').on(t.customerId),
    statusIdx: index('idx_payment_schedules_status').on(t.status),
    dueDateIdx: index('idx_payment_schedules_due_date').on(t.dueDate),
  }),
);

/** Immutable concessions on a single charge; these never represent received money. */
export const scheduleAdjustments = pgTable('schedule_adjustments', {
  id: uuid('id').defaultRandom().primaryKey(),
  scheduleId: uuid('schedule_id').notNull().references(() => paymentSchedules.id, { onDelete: 'restrict' }),
  kind: varchar('kind', { length: 16 }).notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  scheduledBefore: numeric('scheduled_before', { precision: 12, scale: 2 }).notNull(),
  scheduledAfter: numeric('scheduled_after', { precision: 12, scale: 2 }).notNull(),
  reason: text('reason').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, t => ({ scheduleIdx: index('idx_schedule_adjustments_schedule').on(t.scheduleId) }));

// ---------------------------------------------------------------------------
// Bank Transactions
// ---------------------------------------------------------------------------

export const bankTransactions = pgTable('bank_transactions', {
  id: text('id').primaryKey(),
  /** Stabilní SHA-256 klíč pro idempotentní import bankovního výpisu. */
  importFingerprint: varchar('import_fingerprint', { length: 64 }).unique(),
  date: date('date').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  counterAccount: text('counter_account'),
  counterAccountName: text('counter_account_name'),
  vs: varchar('vs', { length: 20 }),
  message: text('message'),
  status: bankTransactionStatusEnum('status').default('unassigned').notNull(),
  paymentType: paymentTypeEnum('payment_type').default('bank'),
  receiptNumber: varchar('receipt_number', { length: 50 }),
  receiptSnapshot: jsonb('receipt_snapshot'),
  cashierName: text('cashier_name'),
  isSuspiciousDuplicate: boolean('is_suspicious_duplicate').default(false),
  rawCsvRow: text('raw_csv_row'),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  pairingReason: text('pairing_reason'),
  pairingPriority: integer('pairing_priority'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Payment Allocations
// ---------------------------------------------------------------------------

export const paymentAllocations = pgTable('payment_allocations', {
  id: text('id').primaryKey(),
  bankTransactionId: text('bank_transaction_id')
    .notNull()
    .references(() => bankTransactions.id, { onDelete: 'restrict' }),
  paymentScheduleId: uuid('payment_schedule_id')
    .notNull()
    .references(() => paymentSchedules.id, { onDelete: 'restrict' }),
  customerId: text('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'restrict' }),
  rentalId: uuid('rental_id').references(() => rentals.id, { onDelete: 'set null' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  originalAmount: numeric('original_amount', { precision: 12, scale: 2 }),
  allocatedAt: timestamp('allocated_at', { withTimezone: true }).defaultNow().notNull(),
  paymentType: paymentTypeEnum('payment_type').default('bank'),
  receiptNumber: varchar('receipt_number', { length: 50 }),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// App Users
// ---------------------------------------------------------------------------

export const appUsers = pgTable('app_users', {
  id: text('id').primaryKey(),
  login: varchar('login', { length: 100 }).notNull().unique(),
  fullName: text('full_name').notNull(),
  role: userRoleEnum('role').default('cashier').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  email: text('email'),
  passwordHash: text('password_hash'),
  requirePasswordChange: boolean('require_password_change').default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// App Settings (singleton – one row, id = 1)
// ---------------------------------------------------------------------------

export const appSettings = pgTable('app_settings', {
  id: integer('id').primaryKey().default(1),
  companyName: text('company_name'),
  ico: varchar('ico', { length: 20 }),
  dic: varchar('dic', { length: 20 }),
  address: text('address'),
  contactEmail: text('contact_email'),
  contactPhone: text('contact_phone'),
  bankAccount: text('bank_account'),
  bankCode: varchar('bank_code', { length: 10 }),
  receiptPrefix: varchar('receipt_prefix', { length: 30 }),
  nextReceiptNumber: integer('next_receipt_number').default(1),
  defaultDueDays: integer('default_due_days').default(15),
  overdueGraceDays: integer('overdue_grace_days').default(14),
  autoPairByName: boolean('auto_pair_by_name').default(true),
  allowPartialPayments: boolean('allow_partial_payments').default(true),
  defaultPeriod: varchar('default_period', { length: 7 }),
  currencyFormat: varchar('currency_format', { length: 5 }).default('Kč'),
  tableDensity: varchar('table_density', { length: 20 }).default('standard'),
  autoPairToleranceDays: integer('auto_pair_tolerance_days').default(7),
  overdueThresholdDays: integer('overdue_threshold_days').default(14),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const customersRelations = relations(customers, ({ many }) => ({
  bankAccounts: many(customerBankAccounts),
  rentals: many(rentals),
  documents: many(documents),
  paymentSchedules: many(paymentSchedules),
  soldEquipment: many(equipment, { relationName: 'soldToCustomer' }),
}));

export const customerBankAccountsRelations = relations(customerBankAccounts, ({ one }) => ({
  customer: one(customers, {
    fields: [customerBankAccounts.customerId],
    references: [customers.id],
  }),
}));

export const equipmentRelations = relations(equipment, ({ one, many }) => ({
  soldToCustomer: one(customers, {
    fields: [equipment.soldToCustomerId],
    references: [customers.id],
    relationName: 'soldToCustomer',
  }),
  rentals: many(rentals),
}));

export const rentalsRelations = relations(rentals, ({ one, many }) => ({
  customer: one(customers, {
    fields: [rentals.customerId],
    references: [customers.id],
  }),
  equipment: one(equipment, {
    fields: [rentals.equipmentId],
    references: [equipment.id],
  }),
  documents: many(documents),
  paymentSchedules: many(paymentSchedules),
  paymentAllocations: many(paymentAllocations),
}));

export const documentsRelations = relations(documents, ({ one }) => ({
  customer: one(customers, {
    fields: [documents.customerId],
    references: [customers.id],
  }),
  rental: one(rentals, {
    fields: [documents.rentalId],
    references: [rentals.id],
  }),
}));

export const paymentSchedulesRelations = relations(paymentSchedules, ({ one, many }) => ({
  rental: one(rentals, {
    fields: [paymentSchedules.rentalId],
    references: [rentals.id],
  }),
  customer: one(customers, {
    fields: [paymentSchedules.customerId],
    references: [customers.id],
  }),
  allocations: many(paymentAllocations),
}));

export const bankTransactionsRelations = relations(bankTransactions, ({ many }) => ({
  allocations: many(paymentAllocations),
}));

export const paymentAllocationsRelations = relations(paymentAllocations, ({ one }) => ({
  bankTransaction: one(bankTransactions, {
    fields: [paymentAllocations.bankTransactionId],
    references: [bankTransactions.id],
  }),
  paymentSchedule: one(paymentSchedules, {
    fields: [paymentAllocations.paymentScheduleId],
    references: [paymentSchedules.id],
  }),
  customer: one(customers, {
    fields: [paymentAllocations.customerId],
    references: [customers.id],
  }),
  rental: one(rentals, {
    fields: [paymentAllocations.rentalId],
    references: [rentals.id],
  }),
}));


export const customerCreditLedger = pgTable('customer_credit_ledger', {
  id: serial('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id).notNull(),
  paymentId: text('payment_id').references(() => bankTransactions.id),
  scheduleId: uuid('schedule_id').references(() => paymentSchedules.id),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  entryType: varchar('entry_type', { length: 30 }).default('overpayment').notNull(),
  receiptNumber: varchar('receipt_number', { length: 50 }),
  receiptSnapshot: jsonb('receipt_snapshot'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const apiIdempotency = pgTable('api_idempotency', {
  scope: text('scope').primaryKey(),
  fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
  statusCode: integer('status_code').notNull(),
  response: jsonb('response').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditEvents = pgTable('audit_events', {
  id: serial('id').primaryKey(),
  tableName: text('table_name').notNull(),
  operation: text('operation').notNull(),
  actor: text('actor').notNull(),
  actorRole: text('actor_role'),
  actorName: text('actor_name'),
  actorRoleName: text('actor_role_name'),
  txId: uuid('tx_id'),
  oldRow: jsonb('old_row'),
  newRow: jsonb('new_row'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
