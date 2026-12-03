import { hideInternalIds } from '../../utils/paymentPresentation';
import React from 'react';
import { useApp } from '../../context/AppContext';
import { ReceiptModal } from './ReceiptModal';

export const GlobalReceiptModal: React.FC = () => {
  const { globalReceiptData, setGlobalReceiptData, transactions, schedules, devices, getCustomerById } = useApp();

  if (!globalReceiptData) return null;

  const transaction = transactions.find(t => t.id === globalReceiptData.bankTransactionId);
  const items = transaction?.allocations.map(allocation => {
    const schedule = schedules.find(s => s.id === allocation.paymentScheduleId);
    const device = devices.find(d => d.id === (allocation.deviceId || schedule?.deviceId));
    return { scheduleId: allocation.paymentScheduleId, period: schedule?.period || '',
      customerName: getCustomerById(allocation.customerId)?.name || schedule?.customerName || globalReceiptData.payerName,
      deviceName: device?.name || 'Zařízení', deviceCode: device?.code,
      vs: schedule?.vs || '', amount: allocation.originalAmount ?? allocation.amount };
  });


  return (
    <ReceiptModal
      receiptData={{
        ...globalReceiptData,
        ...transaction?.receiptSnapshot,
        cashierName:
          transaction?.receiptSnapshot?.cashierName ||
          (transaction ? transaction.receivedByUsername || 'Neznámý uživatel' : globalReceiptData.cashierName),
        historicalDetailsUnverified:
          globalReceiptData.historicalDetailsUnverified ??
          (transaction?.paymentType === 'cash' && !transaction.receiptSnapshot),
        totalAmount: transaction?.amount ?? globalReceiptData.totalAmount,
        items: items?.length ? items : globalReceiptData.items,
        creditAmount: transaction?.creditAmount ?? globalReceiptData.creditAmount,
        cancelled: transaction ? transaction.status === 'cancelled' : globalReceiptData.cancelled,
        purpose: hideInternalIds(globalReceiptData.purpose) || (transaction?.creditAmount ? 'Vklad na kredit zákazníka' : undefined),
        cancellationNote: [
          hideInternalIds(transaction?.cancellationNote || globalReceiptData.cancellationNote),
          transaction?.status === 'cancelled'
            ? `Stornoval: ${transaction.cancelledByUsername || 'Neznámý uživatel'}`
            : hideInternalIds(transaction?.systemNote),
          transaction?.cancelledAt
            ? `Datum storna: ${new Date(transaction.cancelledAt).toLocaleString('cs-CZ')}`
            : '',
        ]
          .filter(Boolean)
          .join('; '),
      }}
      isOpen={!!globalReceiptData}
      onClose={() => setGlobalReceiptData(null)}
    />
  );
};
