import { Customer, Device, PaymentSchedule, BankTransaction, MatchCandidate, BankTransactionStatus } from '../types';
/**
 * Normalizes a bank account number for comparison (removes whitespace, normalizes prefixes)
 */
export declare function normalizeAccountNumber(acc?: string): string;
/**
 * Checks whether an account matches another account string
 */
export declare function isAccountMatch(acc1?: string, acc2?: string): boolean;
/**
 * Normalizes text for string matching (lowercase, removes diacritics)
 */
export declare function normalizeText(text?: string): string;
/**
 * Finds all known accounts of a customer (primary, secondary array, and associated payers)
 */
export declare function getCustomerAllAccounts(customer: Customer): Array<{
    accountNumber: string;
    payerName: string;
    relationship?: string;
    isPrimary: boolean;
}>;
/**
 * Comprehensive analysis of a bank transaction against customers and schedules.
 * Calculates all matching candidates, their evidence reasons, score, and conservative recommendation.
 */
export declare function evaluateTransactionPairing(tx: BankTransaction, customers: Customer[], devices: Device[], schedules: PaymentSchedule[]): {
    status: BankTransactionStatus;
    pairingReason?: string;
    pairingPriority?: 1 | 2 | 3 | 4;
    topCandidate?: MatchCandidate;
    candidates: MatchCandidate[];
};
//# sourceMappingURL=pairingEngine.d.ts.map