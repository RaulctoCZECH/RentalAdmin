import { useCan } from '../../context/AuthContext';
import { rentalBillingPreview, type FirstMonthMode } from '../../../server/src/shared/rentalBillingPreview';
import { dateOnlySchema, equipmentSchema } from '../../../server/src/shared/contracts';
import { czechCount, formatCurrency, formatDate, formatPeriod } from '../../utils/formatters';

const monthModes = [
  ['prorated', 'Poměrná část', 'Podle počtu dnů pronájmu.'],
  ['full', 'Celý první měsíc', 'V plné výši měsíčního nájmu.'],
  ['free', 'První měsíc zdarma', 'Účtování začne v následujícím měsíci.'],
] as const;

export function FirstMonthBillingOptions({ startDate, mode, onChange }: {
  startDate: string;
  mode: FirstMonthMode;
  onChange: (mode: FirstMonthMode) => void;
}) {
  const mayWaiveFirstMonth = useCan()('rentals.finance');
  if (!startDate || startDate.endsWith('-01')) return null;
  return (
    <fieldset className="space-y-2.5">
      <legend className="text-xs font-semibold text-ink-secondary mb-1.5">Účtování prvního měsíce</legend>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {monthModes.filter(([value]) => value !== 'free' || mayWaiveFirstMonth).map(([value, label, description]) => (
          <label key={value} className={`p-3 rounded-control border cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${mode === value ? 'border-primary bg-primary-soft' : 'border-rule bg-surface hover:border-rule-strong'}`}>
            <input type="radio" name="firstMonthMode" value={value} className="sr-only" checked={mode === value} onChange={() => onChange(value)} />
            <span className="block font-semibold text-ink">{label}</span>
            <span className="block text-xs text-ink-secondary mt-1">{description}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function getRentalStartPreview(startDate: string, endDate: string, monthlyRent: string | number, dueDay: string | number, mode: FirstMonthMode) {
  const rent = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
  if (monthlyRent === '' || !rent.success || !dateOnlySchema.safeParse(startDate).success ||
    (endDate && (!dateOnlySchema.safeParse(endDate).success || endDate < startDate))) return null;
  const billingDayInMonth = Number(dueDay);
  if (!Number.isInteger(billingDayInMonth) || billingDayInMonth < 1 || billingDayInMonth > 28) return null;
  return {
    monthlyRent: Number(rent.data),
    ...rentalBillingPreview({ startDate, endDate: endDate || undefined, monthlyPrice: String(rent.data), billingDayInMonth, firstMonthMode: startDate.endsWith('-01') ? 'full' : mode }),
  };
}

export function RentalStartBillingPreview({ preview, footer }: {
  preview: ReturnType<typeof getRentalStartPreview>;
  footer?: boolean;
}) {
  const first = preview?.first;
  const amount = first ? formatCurrency(Number(first.scheduledAmount)) : '-';
  if (footer) return (
    <div className="payment-balance-strip tabular-nums" aria-live="polite">
      <div><span>{preview?.createdCount ? 'První předpis' : 'První plánovaný předpis'}</span><strong>{amount}</strong></div>
      {first && <div><span>Splatnost</span><strong>{formatDate(first.dueDate)}</strong></div>}
    </div>
  );
  return (
    <section className="p-3.5 bg-surface-subtle border border-rule rounded-panel text-xs space-y-2">
      <h3 className="font-semibold text-ink">Náhled prvního předpisu</h3>
      {!preview ? <p className="text-muted">Vyplňte cenu, datum a den splatnosti.</p> : <>
        {preview.firstMonthFree && <p className="text-ink-secondary">První neúplný měsíc je zdarma.</p>}
        {preview.startingInFuture && <p className="text-ink-secondary">Pronájem začne v budoucnu. Při uložení předpis nevznikne.</p>}
        {preview.createdCount > 1 && <p className="text-ink-secondary">Při uložení vzniknou předpisy za {czechCount(preview.createdCount, 'měsíc', 'měsíce', 'měsíců')}.</p>}
        {first ? <dl className="grid grid-cols-2 gap-2 tabular-nums">
          <div><dt className="text-muted">Měsíční nájem</dt><dd>{formatCurrency(preview.monthlyRent)}</dd></div>
          <div><dt className="text-muted">Období ({formatPeriod(first.period)})</dt><dd>{formatDate(first.periodStartDate)} až {formatDate(first.periodEndDate)}</dd></div>
          {first.prorated && <div><dt className="text-muted">Poměrná část</dt><dd>{first.billedDays} z {first.daysInMonth} dní</dd></div>}
          <div><dt className="text-muted">Splatnost</dt><dd>{formatDate(first.dueDate)}</dd></div>
          <div><dt className="text-muted">První předpis</dt><dd className="font-semibold">{amount}</dd></div>
        </dl> : <p className="text-ink-secondary">V zadaném období předpis nevznikne.</p>}
      </>}
    </section>
  );
}
