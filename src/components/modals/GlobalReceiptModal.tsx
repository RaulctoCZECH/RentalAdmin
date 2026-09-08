import React from 'react';
import { useApp } from '../../context/AppContext';
import { ReceiptModal } from './ReceiptModal';

export const GlobalReceiptModal: React.FC = () => {
  const { globalReceiptData, setGlobalReceiptData, updateTransaction, settings } = useApp();

  if (!globalReceiptData) return null;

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
      receiptData={globalReceiptData}
      isOpen={!!globalReceiptData}
      onClose={() => setGlobalReceiptData(null)}
      onRegenerate={handleRegenerate}
    />
  );
};
