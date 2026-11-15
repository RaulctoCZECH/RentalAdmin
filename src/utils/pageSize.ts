export const PAGE_SIZES = [5, 10, 50] as const;
export const DEFAULT_PAGE_SIZE = 5;
const STORAGE_KEY = 'rental.tablePageSize';

export function normalizePageSize(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return (PAGE_SIZES as readonly number[]).includes(parsed) ? parsed : DEFAULT_PAGE_SIZE;
}

export function readPageSize(fallback: number = DEFAULT_PAGE_SIZE): number {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored == null || stored === '') return fallback;
    const parsed = Number(stored);
    return (PAGE_SIZES as readonly number[]).includes(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function writePageSize(value: number): number {
  const next = normalizePageSize(value);
  try { localStorage.setItem(STORAGE_KEY, String(next)); } catch { /* Volba platí aspoň pro otevřenou kartu. */ }
  return next;
}

const LEDGER_PAGE_SIZE_KEY = 'rental.customerLedgerPageSize';
export const LEDGER_DEFAULT_PAGE_SIZE = 10;

export function readLedgerPageSize(): number {
  try {
    const stored = localStorage.getItem(LEDGER_PAGE_SIZE_KEY);
    if (stored == null || stored === '') return LEDGER_DEFAULT_PAGE_SIZE;
    const parsed = Number(stored);
    return (PAGE_SIZES as readonly number[]).includes(parsed) ? parsed : LEDGER_DEFAULT_PAGE_SIZE;
  } catch {
    return LEDGER_DEFAULT_PAGE_SIZE;
  }
}

export function writeLedgerPageSize(value: number): number {
  const next = (PAGE_SIZES as readonly number[]).includes(value) ? value : LEDGER_DEFAULT_PAGE_SIZE;
  try { localStorage.setItem(LEDGER_PAGE_SIZE_KEY, String(next)); } catch { /* Volba platí aspoň pro otevřenou kartu. */ }
  return next;
}
