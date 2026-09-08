import { Customer, Device, PaymentSchedule, BankTransaction, PaymentAllocation, AppSettings } from '../types';
import { AppUser } from '../types';
export declare const INITIAL_USERS: AppUser[];
export declare const INITIAL_SETTINGS: AppSettings;
export declare const INITIAL_CUSTOMERS: Customer[];
export declare const INITIAL_DEVICES: Device[];
export declare function generateInitialSchedulesAndTransactions(): {
    schedules: PaymentSchedule[];
    transactions: BankTransaction[];
    allocations: PaymentAllocation[];
};
//# sourceMappingURL=mockData.d.ts.map