import React from 'react';
import { useApp } from '../../context/AppContext';
import { ReceiptModal } from './ReceiptModal';

export const GlobalReceiptModal: React.FC = () => {
  const { globalReceiptData, setGlobalReceiptData, updateTransaction, settings, transactions, schedules, devices, customers } = useApp();

  if (!globalReceiptData) return null;

  const transaction = transactions.find(t => t.id === globalReceiptData.bankTransactionId);
  const items = transaction?.allocations.map(allocation => {
    const schedule = schedules.find(s => s.id === allocation.paymentScheduleId);
    const device = devices.find(d => d.id === (allocation.deviceId || schedule?.deviceId));
    return { scheduleId: allocation.paymentScheduleId, period: schedule?.period || '',
      customerName: customers.find(c => c.id === allocation.customerId)?.name || globalReceiptData.payerName,
      deviceName: device?.name || 'Zařízení', deviceCode: device?.code,
      vs: schedule?.vs || '', amount: allocation.amount };
  });

  const handleRegenerate = () => {
    const txId = globalReceiptData.bankTransactionId;
    if (txId && updateTransaction) {
      updateTransaction(txId, {
        receiptSnapshot: {
          providerDetails: {
            companyName: settings.companyName,
            ico: settings.ico,
            dic: settings.dic,
            address: settings.address,
            contactEmail: settings.contactEmail,
            contactPhone: settings.contactPhone,
            bankAccount: settings.bankAccount,
            bankCode: settings.bankCode,
          }
        }
      });
      // Optionally re-fetch or assume it works
    }
  };

  return (
    <ReceiptModal
      receiptData={{ ...globalReceiptData, totalAmount: transaction?.amount ?? globalReceiptData.totalAmount, items: items?.length ? items : globalReceiptData.items, cancelled: transaction?.status === 'cancelled', cancellationNote: [transaction?.systemNote, transaction?.cancelledAt ? `Datum storna: ${new Date(transaction.cancelledAt).toLocaleString('cs-CZ')}` : ''].filter(Boolean).join(' • ') }}
      isOpen={!!globalReceiptData}
      onClose={() => setGlobalReceiptData(null)}
      onRegenerate={handleRegenerate}
    />
  );
};
