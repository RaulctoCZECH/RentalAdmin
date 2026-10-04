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
  return `${new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value)} ${currency}`;
}
export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
export function formatPhone(phone?: string) {
  if (!phone) return '';
  const value = phone.trim();
  return value.startsWith('+') ? value : value.startsWith('420') ? `+${value}` : `+420 ${value}`;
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
