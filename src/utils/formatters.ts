const months = ['Leden','Únor','Březen','Duben','Květen','Červen','Červenec','Srpen','Září','Říjen','Listopad','Prosinec'];
export function formatDate(value?: string, empty = '-') {
  if (!value) return empty;
  const [year, month, day] = value.slice(0, 10).split('-');
  if (!year || !month || !day) return value;
  return `${Number(day)}. ${Number(month)}. ${year}`;
}
export function formatPeriod(value: string) {
  if (!value) return '';
  if (value === 'ODKUP') return 'Odkup (jednorázově)';
  const [year, month] = value.split('-');
  return `${months[Number(month) - 1] || month} ${year}`;
}
export function formatCurrency(value: number, currency = 'Kč') {
  return `${new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value)} ${currency}`;
}

/** Prázdný vstup je v pořádku. Desetinná nebo jiná necelá částka vrátí českou hlášku. */
export function wholeCrownsError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? null : 'Zadejte částku v celých korunách.';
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
  return value.startsWith('+') ? value : value.startsWith('420') ? `+${value}` : `+420 ${value}`;
}

/** Nominative Czech plural. 1 and 21 use one, 2–4 use few, 0, 5+ and 11–14 use many. */
export function czechPluralForm(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(count));
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function czechCount(count: number, one: string, few: string, many: string): string {
  return `${count} ${czechPluralForm(count, one, few, many)}`;
}

/** Genitive after „u“: u 1 zákazníka, u 2 zákazníků, u 21 zákazníka. */
export function czechCountGenitive(count: number, one: string, many: string): string {
  const n = Math.abs(Math.trunc(count));
  const mod100 = n % 100;
  const mod10 = n % 10;
  return `${count} ${mod10 === 1 && mod100 !== 11 ? one : many}`;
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
