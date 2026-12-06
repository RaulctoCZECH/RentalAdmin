export function PaymentCancellationNote({ value, onChange, disabled, unpair = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  unpair?: boolean;
}) {
  return (
    <label className="block text-xs font-medium text-ink-secondary">
      {unpair ? 'Důvod odpárování' : 'Důvod storna'} *
      <textarea data-payment-cancellation
        className="form-control mt-1 block w-full min-w-0 resize-none border border-field-border bg-surface px-2.5 py-1.5 text-ink focus:border-primary focus:outline-hidden"
        rows={2}
        maxLength={1000}
        value={value}
        onChange={event => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
