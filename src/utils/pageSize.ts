export const PAGE_SIZES = [5, 10, 50] as const;
export const DEFAULT_PAGE_SIZE = 5;
const STORAGE_KEY = 'rental.tablePageSize';

export function normalizePageSize(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return (PAGE_SIZES as readonly number[]).includes(parsed) ? parsed : DEFAULT_PAGE_SIZE;
}

export function readPageSize(): number {
  try {
    return normalizePageSize(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

export function writePageSize(value: number): number {
  const next = normalizePageSize(value);
  try { localStorage.setItem(STORAGE_KEY, String(next)); } catch { /* Volba platí aspoň pro otevřenou kartu. */ }
  return next;
}
