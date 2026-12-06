import { pragueDateFromTimestamp } from '../../server/src/shared/dates';

const months = ['Leden','Únor','Březen','Duben','Květen','Červen','Červenec','Srpen','Září','Říjen','Listopad','Prosinec'];
const currencyFormatter = new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isFinite(date.getTime())
    && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function formatDate(value?: string, empty = '-') {
  if (!value) return empty;
  const trimmed = value.trim();
  if (!trimmed) return empty;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) return value;
    return `${day}. ${month}. ${year}`;
  }
  if (trimmed.includes('T')) {
    const pragueDate = pragueDateFromTimestamp(trimmed);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(pragueDate);
    if (match) {
      return `${Number(match[3])}. ${Number(match[2])}. ${Number(match[1])}`;
    }
  }
  return value;
}

export function formatPeriod(value: string) {
  if (!value) return '';
  if (value === 'ODKUP') return 'Odkup (jednorázově)';
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value.trim());
  if (!match) return value;
  return `${months[Number(match[2]) - 1]} ${match[1]}`;
}

export function formatCurrency(value: number, currency = 'Kč') {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(safe);
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return `${currencyFormatter.format(normalized)} ${currency}`;
}

/** Prázdný vstup je v pořádku. Desetinná, záporná nebo příliš vysoká částka vrátí českou hlášku. */
export function wholeCrownsError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'Zadejte částku v celých korunách.';
  if (trimmed.length > 10) return 'Částka je příliš vysoká (max. 9 999 999 999 Kč).';
  return null;
}
export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
export function formatPhone(phone?: string) {
  if (!phone) return '';
  const value = phone.trim();
  if (!value || value === '—' || value === '-') return value;
  if (value.startsWith('+')) return value;
  if (value.startsWith('00')) return `+${value.slice(2).trimStart()}`;
  const digits = value.replace(/\D/g, '');
  if (value.startsWith('420') && digits.length >= 12) return `+${value}`;
  return `+420 ${value}`;
}

/** Nominative Czech plural: 1 uses one, 2–4 use few, 0 and 5+ (including 21, 22…) use many. */
export function czechPluralForm(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(count));
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

export function czechCount(count: number, one: string, few: string, many: string): string {
  return `${count} ${czechPluralForm(count, one, few, many)}`;
}

/** Genitive after „u“: u 1 zákazníka, u 2 zákazníků, u 21 zákazníků. */
export function czechCountGenitive(count: number, one: string, many: string): string {
  const n = Math.abs(Math.trunc(count));
  return `${count} ${n === 1 ? one : many}`;
}

export const getDeviceStatusLabel = (status: string) => {
  switch (status) {
    case 'rented':
    case 'in_rental':
    case 'Aktivní':
    case 'V pronájmu':
      return 'V pronájmu';
    case 'available':
    case 'in_stock':
    case 'Skladem':
      return 'Skladem';
    case 'archived':
    case 'Ukončené':
      return 'Vyřazeno';
    case 'sold':
      return 'Prodáno';
    default:
      return status;
  }
};

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  contract: 'Smlouva',
  handover_protocol: 'Předávací protokol',
  return_protocol: 'Protokol o vrácení',
  purchase_agreement: 'Kupní smlouva / Odkup',
  other: 'Ostatní',
};

export const formatDocumentType = (type?: string): string =>
  (type && DOCUMENT_TYPE_LABELS[type]) || 'Dokument';
