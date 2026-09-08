import 'dotenv/config';
import { db } from './index.js';
import {
  appSettings,
  appUsers,
  customers,
  customerDocuments,
  customerBankAccounts,
  devices,
  paymentSchedules,
  bankTransactions,
  paymentAllocations,
} from './schema.js';
import {
  INITIAL_CUSTOMERS,
  INITIAL_DEVICES,
  INITIAL_SETTINGS,
  INITIAL_USERS,
  generateInitialSchedulesAndTransactions
} from '../../../src/data/mockData.js';

async function seed() {
  console.log('🌱 Starting database seed...');

  try {
    console.log('Clearing existing data...');
    await db.delete(paymentAllocations);
    await db.delete(bankTransactions);
    await db.delete(paymentSchedules);
    await db.delete(devices);
    await db.delete(customerDocuments);
    await db.delete(customerBankAccounts);
    await db.delete(customers);
    await db.delete(appUsers);
    await db.delete(appSettings);

    console.log('Seeding settings...');
    await db.insert(appSettings).values({
      id: 1,
      companyName: INITIAL_SETTINGS.companyName,
      ico: INITIAL_SETTINGS.ico,
      dic: INITIAL_SETTINGS.dic,
      address: INITIAL_SETTINGS.address,
      contactEmail: INITIAL_SETTINGS.contactEmail,
      contactPhone: INITIAL_SETTINGS.contactPhone,
      bankAccount: INITIAL_SETTINGS.bankAccount,
      bankCode: INITIAL_SETTINGS.bankCode,
      receiptPrefix: INITIAL_SETTINGS.receiptPrefix,
      nextReceiptNumber: INITIAL_SETTINGS.nextReceiptNumber,
      defaultDueDays: INITIAL_SETTINGS.defaultDueDays,
      overdueGraceDays: INITIAL_SETTINGS.overdueGraceDays,
      autoPairByName: INITIAL_SETTINGS.autoPairByName,
      allowPartialPayments: INITIAL_SETTINGS.allowPartialPayments,
      defaultPeriod: INITIAL_SETTINGS.defaultPeriod,
      currencyFormat: INITIAL_SETTINGS.currencyFormat,
      tableDensity: INITIAL_SETTINGS.tableDensity,
      autoPairToleranceDays: INITIAL_SETTINGS.autoPairToleranceDays,
      overdueThresholdDays: INITIAL_SETTINGS.overdueThresholdDays,
    });

    console.log('Seeding users...');
    if (INITIAL_USERS.length > 0) {
      await db.insert(appUsers).values(
        INITIAL_USERS.map(u => ({
          id: u.id,
          login: u.login,
          fullName: u.fullName,
          role: u.role as any,
          isActive: u.isActive,
          email: u.email,
        }))
      );
    }

    console.log('Seeding customers...');
    for (const c of INITIAL_CUSTOMERS) {
      await db.insert(customers).values({
        id: c.id,
        name: c.name,
        ico: c.ic || c.ico,
        dic: c.dic || null,
        phone: c.phone || null,
        email: c.email || null,
        address: c.address || null,
        note: c.note || null,
        createdDate: c.createdAt || c.createdDate,
        variableSymbol: c.variableSymbol || '',
        status: (c.status as any) || 'active',
        contactPerson: c.contactPerson || null,
        street: c.street || null,
        city: c.city || null,
        zip: c.zip || null,
        bankAccount: c.bankAccount || null,
      });

      if (c.documents && c.documents.length > 0) {
        await db.insert(customerDocuments).values(
          c.documents.map(d => ({
            id: d.id,
            customerId: c.id,
            name: d.name,
            size: d.size,
            uploadDate: d.uploadDate,
            deviceCode: d.deviceCode,
            deviceId: d.deviceId,
            deviceName: d.deviceName,
            fileUrl: d.fileUrl || (d as any).url,
            type: d.type,
          }))
        );
      }

      if (c.associatedAccounts && c.associatedAccounts.length > 0) {
        await db.insert(customerBankAccounts).values(
          c.associatedAccounts.map(a => ({
            customerId: c.id,
            account: a.accountNumber,
            note: a.note || a.payerName,
          }))
        );
      }
    }

    console.log('Seeding devices...');
    if (INITIAL_DEVICES.length > 0) {
      await db.insert(devices).values(
        INITIAL_DEVICES.map(d => ({
          id: d.id,
          name: d.name,
          type: d.type || 'Neznámý',
          code: d.code,
          serialNumber: d.serialNumber || null,
          status: (d.status as any) || 'available',
          customerId: d.customerId || null,
          customerName: d.customerName || null,
          variableSymbol: d.variableSymbol || d.vs || null,
          monthlyPrice: d.monthlyPrice ? String(d.monthlyPrice) : null,
          monthlyRent: d.monthlyRent ? String(d.monthlyRent) : null,
          paymentDay: d.paymentDay || (d as any).dueDay || null,
          rentStartDate: d.rentStartDate || d.startDate || null,
          rentEndDate: d.rentEndDate || d.endDate || null,
          startDate: d.startDate || null,
          endDate: d.endDate || null,
          installationAddress: d.installationAddress || d.location || null,
          location: d.location || null,
          vs: d.vs || null,
          protocolFile: (d as any).protocolFile,
          handoverProtocol: d.handoverProtocol,
        }))
      );
    }

    console.log('Seeding schedules, transactions, and allocations...');
    const { schedules: mockSchedules, transactions: mockTransactions, allocations: mockAllocations } = generateInitialSchedulesAndTransactions();
    
    if (mockSchedules.length > 0) {
      await db.insert(paymentSchedules).values(
        mockSchedules.map(s => {
          const periodParts = String(s.period || '').split('-');
          const pYear = parseInt(periodParts[0], 10) || new Date().getFullYear();
          const pMonth = parseInt(periodParts[1], 10) || new Date().getMonth() + 1;
          return {
            id: s.id,
            period: s.period,
            periodMonth: (s as any).periodMonth ?? pMonth,
            periodYear: (s as any).periodYear ?? pYear,
            deviceId: s.deviceId,
            customerId: s.customerId,
            vs: s.vs,
            dueDate: s.dueDate,
            scheduledAmount: String(s.scheduledAmount),
            paidAmount: String(s.paidAmount),
            remainingAmount: String(s.remainingAmount),
            status: (s.status as any),
            invoiceNumber: (s as any).invoiceNumber || null,
          };
        }) as any[]
      );
    }


    if (mockTransactions.length > 0) {
      await db.insert(bankTransactions).values(
        mockTransactions.map(t => ({
          id: t.id,
          date: t.date,
          amount: String(t.amount),
          counterAccount: t.counterAccount || null,
          counterAccountName: t.counterAccountName || null,
          vs: t.vs || null,
          message: t.message || null,
          status: (t.status as any),
          paymentType: ((t as any).type as any) || 'bank',
          receiptNumber: (t as any).receiptNumber || null,
          cashierName: (t as any).cashierName || null,
        }))
      );
    }

    if (mockAllocations.length > 0) {
      await db.insert(paymentAllocations).values(
        mockAllocations.map(a => ({
          id: a.id,
          bankTransactionId: (a as any).bankTransactionId || (a as any).transactionId,
          paymentScheduleId: (a as any).paymentScheduleId || (a as any).scheduleId,
          customerId: a.customerId,
          deviceId: a.deviceId,
          amount: String(a.amount),
          paymentType: ((a as any).type as any) || 'bank',
        }))
      );
    }

    console.log('✅ Seeding completed successfully!');
    process.exit(0);
  } catch (err) {
    console.error('❌ Seeding failed:', err);
    process.exit(1);
  }
}

seed();
