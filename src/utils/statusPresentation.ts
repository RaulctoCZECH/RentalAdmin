export const statusTones = {
  green: 'border-success-border/60 bg-success-soft text-success',
  red: 'border-danger-border/60 bg-danger-soft text-danger',
  amber: 'border-warning-border/60 bg-warning-soft text-warning',
  gray: 'border-rule bg-surface-raised text-ink-secondary',
} as const;
export const statusTextTones = {
  green: 'text-success',
  red: 'text-danger',
  amber: 'text-warning',
  gray: 'text-muted',
} as const;
export const statusDots = { green: 'bg-success-solid', red: 'bg-danger-solid', amber: 'bg-warning-solid', gray: 'bg-muted' } as const;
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
    partially_allocated: { label: 'Částečně přiřazeno', tone: 'amber' },
    requires_confirmation: { label: 'K potvrzení', tone: 'amber' },
    unassigned: { label: 'K vyřízení', tone: 'amber' },
    cancelled: { label: 'Stornováno', tone: 'red' },
  },
  customer: {
    active: { label: 'Aktivní', tone: 'green' },
    'Aktivní': { label: 'Aktivní', tone: 'green' },
    inactive: { label: 'Neaktivní', tone: 'gray' },
    'Neaktivní': { label: 'Neaktivní', tone: 'gray' },
    'Ukončeno': { label: 'Neaktivní', tone: 'gray' },
    archived: { label: 'Archivovaný', tone: 'gray' },
    'Archivovaný': { label: 'Archivovaný', tone: 'gray' },
  },
};
