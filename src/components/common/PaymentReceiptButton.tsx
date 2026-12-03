import { Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { BankTransaction } from '../../types';
import { paymentConfirmationNumber } from '../../utils/paymentPresentation';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';

export function PaymentReceiptButton({ transaction, onOpen }: { transaction: BankTransaction; onOpen: () => void }) {
  const { setGlobalReceiptData, getCustomerById, devices, schedules } = useApp();
  const receiptNumber = paymentConfirmationNumber(transaction);
  if (!receiptNumber) return null;
  const isCash = transaction.paymentType === 'cash';
  return <button
    type="button"
    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
      isCash
        ? 'text-success bg-success-soft/80 hover:bg-success-soft border-success-border'
        : 'text-primary-ink bg-primary-soft/80 hover:bg-primary-soft border-primary/25'
    }`}
    onClick={() => {
      const customer = getCustomerById(transaction.customerId || transaction.allocations[0]?.customerId);
      const note = getPaymentDisplayNote(transaction);
      onOpen();
      setGlobalReceiptData({
        receiptNumber, date: transaction.date, totalAmount: transaction.amount,
        paymentType: isCash ? 'cash' : 'bank', bankTransactionId: transaction.id,
        cashierName: transaction.receivedByUsername || 'Neznámý uživatel', payerName: customer?.name || transaction.payerDisplayName || transaction.counterAccountName || 'Plátce',
        payerIc: customer?.ic, payerAddress: [customer?.street, customer?.city, customer?.zip].filter(Boolean).join(', '),
        creditAmount: transaction.creditAmount,
        purpose: note === '—' ? undefined : note,
        items: transaction.allocations.map(a => {
          const schedule = schedules.find(s => s.id === a.paymentScheduleId);
          const device = devices.find(d => d.id === (a.deviceId || schedule?.deviceId));
          return { scheduleId: a.paymentScheduleId, period: schedule?.period || '', customerName: getCustomerById(a.customerId)?.name || schedule?.customerName || customer?.name || 'Zákazník', deviceName: device?.name || 'Zařízení', deviceCode: device?.code, vs: schedule?.vs || '', amount: a.originalAmount ?? a.amount };
        }),
        providerDetails: transaction.receiptSnapshot?.providerDetails || undefined,
      });
    }}
  >
    <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span>{isCash ? 'Náhled PPD' : 'Potvrzení o platbě'}</span>
  </button>;
}
