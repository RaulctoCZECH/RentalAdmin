import { hideInternalIds } from '../../utils/paymentPresentation';
import React from 'react';
import { useApp } from '../../context/AppContext';
import { ReceiptModal } from './ReceiptModal';

export const GlobalReceiptModal: React.FC = () => {
  const { globalReceiptData, setGlobalReceiptData, transactions, schedules, devices, customers } = useApp();

  if (!globalReceiptData) return null;

  const transaction = transactions.find(t => t.id === globalReceiptData.bankTransactionId);
  const cash = transaction?.paymentType === 'cash';
  const items = transaction?.allocations.map(allocation => {
    if (cash) return { scheduleId: allocation.paymentScheduleId, period: '', deviceName: '—',
      vs: '', amount: allocation.originalAmount ?? allocation.amount };
    const schedule = schedules.find(s => s.id === allocation.paymentScheduleId);
    const device = devices.find(d => d.id === (allocation.deviceId || schedule?.deviceId));
    return { scheduleId: allocation.paymentScheduleId, period: schedule?.period || '',
      customerName: customers.find(c => c.id === allocation.customerId)?.name || globalReceiptData.payerName,
      deviceName: device?.name || 'Zařízení', deviceCode: device?.code,
      vs: schedule?.vs || '', amount: allocation.originalAmount ?? allocation.amount };
  });


  return (
    <ReceiptModal
      receiptData={{
        ...globalReceiptData,
        ...transaction?.receiptSnapshot,
        ...(cash && {
          providerDetails: transaction.receiptSnapshot?.providerDetails ?? {},
          payerName: transaction.receiptSnapshot?.payerName ?? 'Neuvedeno',
          payerIc: transaction.receiptSnapshot?.payerIc,
          payerAddress: transaction.receiptSnapshot?.payerAddress,
        }),
        cashierName:
          transaction?.receiptSnapshot?.cashierName ||
          (transaction ? (cash ? 'Neuvedeno' : transaction.receivedByUsername || 'Neznámý uživatel') : globalReceiptData.cashierName),
        historicalDetailsUnverified:
          Boolean(globalReceiptData.historicalDetailsUnverified || (cash && !transaction.receiptSnapshot?.items)),
        totalAmount: transaction?.amount ?? globalReceiptData.totalAmount,
        items: cash ? (transaction.receiptSnapshot?.items ?? items ?? []) : items?.length ? items : globalReceiptData.items,
        cancelled: transaction?.status === 'cancelled',
        purpose: hideInternalIds(globalReceiptData.purpose),
        cancellationNote: [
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
