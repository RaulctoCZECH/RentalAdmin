import { Printer } from 'lucide-react';
import { formatRealIco } from '../../../server/src/shared/ico';
import { useApp } from '../../context/AppContext';
import type { BankTransaction } from '../../types';
import { paymentConfirmationNumber } from '../../utils/paymentPresentation';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';

export function PaymentReceiptButton({ transaction, onOpen, disabled }: { transaction: BankTransaction; onOpen?: () => void; disabled?: boolean }) {
  const { setGlobalReceiptData, customers, devices, schedules } = useApp();
  const receiptNumber = paymentConfirmationNumber(transaction);
  if (!receiptNumber) return null;
  const isCash = transaction.paymentType === 'cash';
  return <button
    type="button"
    disabled={disabled}
    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
      isCash
        ? 'text-success bg-success-soft/80 hover:bg-success-soft border-success-border'
        : 'text-primary-ink bg-primary-soft/80 hover:bg-primary-soft border-primary/25'
    }`}
    onClick={() => {
      const customer = customers.find(c => c.id === (transaction.customerId || transaction.allocations[0]?.customerId));
      onOpen?.();
      setGlobalReceiptData({
        receiptNumber, date: transaction.date, totalAmount: transaction.amount,
        paymentType: isCash ? 'cash' : 'bank', bankTransactionId: transaction.id,
        cashierName: transaction.receivedByUsername || 'Neznámý uživatel', payerName: customer?.name || transaction.counterAccountName || 'Plátce',
        payerIc: formatRealIco(customer?.ic || customer?.ico), payerAddress: [customer?.street, customer?.city, customer?.zip].filter(Boolean).join(', ') || customer?.address || '',
        purpose: getPaymentDisplayNote(transaction),
        items: transaction.allocations.map(a => {
          const schedule = schedules.find(s => s.id === a.paymentScheduleId);
          const device = devices.find(d => d.id === (a.deviceId || schedule?.deviceId));
          return { scheduleId: a.paymentScheduleId, period: schedule?.period || '', customerName: customer?.name || 'Zákazník', deviceName: device?.name || 'Zařízení', deviceCode: device?.code, vs: schedule?.vs || '', amount: a.originalAmount ?? a.amount };
        }),
        providerDetails: transaction.receiptSnapshot?.providerDetails || undefined,
      });
    }}
  >
    <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span>{isCash ? 'Náhled PPD' : 'Potvrzení o platbě'}</span>
  </button>;
}
