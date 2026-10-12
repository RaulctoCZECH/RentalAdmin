export const statusTones = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  red: 'border-rose-200 bg-rose-50 text-rose-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  gray: 'border-slate-300 bg-slate-100 text-slate-700',
} as const;
export const statusDots = { green: 'bg-emerald-500', red: 'bg-rose-500', amber: 'bg-amber-500', gray: 'bg-slate-500' } as const;
type Presentation = { label: string; tone: keyof typeof statusTones };
export const statusPresentation: Record<string, Record<string, Presentation>> = {
  schedule: {
    cancelled: { label: 'Odpis / Storno', tone: 'red' },
    paid: { label: 'Zaplaceno', tone: 'green' },
    prepaid: { label: 'Předplaceno', tone: 'green' },
    overdue: { label: 'Po splatnosti', tone: 'red' },
    partially_paid: { label: 'Částečně', tone: 'amber' },
    unpaid: { label: 'Čeká na úhradu', tone: 'amber' },
    pending: { label: 'Čeká na úhradu', tone: 'amber' },
    future: { label: 'Budoucí období', tone: 'amber' },
    waived: { label: 'Odpuštěno / Neúčtováno', tone: 'gray' },
  },
  device: {
    rented: { label: 'V pronájmu', tone: 'green' },
    in_rental: { label: 'V pronájmu', tone: 'green' },
    'Aktivní': { label: 'V pronájmu', tone: 'green' },
    'V pronájmu': { label: 'V pronájmu', tone: 'green' },
    available: { label: 'Skladem', tone: 'gray' },
    in_stock: { label: 'Skladem', tone: 'gray' },
    'Skladem': { label: 'Skladem', tone: 'gray' },
    archived: { label: 'Vyřazeno', tone: 'gray' },
    'Ukončené': { label: 'Vyřazeno', tone: 'gray' },
    'Vyřazeno': { label: 'Vyřazeno', tone: 'gray' },
    sold: { label: 'Prodáno', tone: 'gray' },
  },
  transaction: {
    paired: { label: 'Spárováno', tone: 'green' },
    matched: { label: 'Spárováno', tone: 'green' },
    partially_allocated: { label: 'Částečně', tone: 'amber' },
    requires_confirmation: { label: 'K potvrzení', tone: 'amber' },
    unassigned: { label: 'K vyřízení', tone: 'amber' },
    cancelled: { label: 'Stornováno', tone: 'red' },
  },
  customer: {
    active: { label: 'Aktivní', tone: 'green' },
    'Aktivní': { label: 'Aktivní', tone: 'green' },
    paused: { label: 'Pozastaveno', tone: 'amber' },
    'Pozastaveno': { label: 'Pozastaveno', tone: 'amber' },
    inactive: { label: 'Neaktivní', tone: 'gray' },
    'Neaktivní': { label: 'Neaktivní', tone: 'gray' },
    'Ukončeno': { label: 'Neaktivní', tone: 'gray' },
  },
};
