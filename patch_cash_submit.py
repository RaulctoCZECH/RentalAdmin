import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

# Add addToast to useApp
content = content.replace("formatPeriod,\n  } = useApp();", "formatPeriod,\n    addToast,\n  } = useApp();")

# Replace handleSubmit
old_submit = """  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isDirectCredit || isCustomerFullySettled) {
      if (!lockedCustomer) return;
      const amount = parseFloat(directCreditAmount);
      if (isNaN(amount) || amount <= 0) return;
      
      setIsSubmitting(true);
      try {
        const success = await recordBatchCashPayment({
          items: [],
          customerId: lockedCustomer.id,
          directAmount: amount,
          paymentDate,
          receiptNumber,
          note: note.trim() || 'Mimořádná záloha / vklad na kredit',
        });
        if (success) onClose();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }"""

new_submit = """  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isDirectCredit || isCustomerFullySettled) {
      if (!lockedCustomer) return;
      const amount = parseFloat(directCreditAmount);
      if (isNaN(amount) || amount <= 0) return;
      
      setIsSubmitting(true);
      try {
        const success = await recordBatchCashPayment({
          items: [],
          customerId: lockedCustomer.id,
          directAmount: amount,
          paymentDate,
          receiptNumber,
          note: note.trim() || 'Mimořádná záloha / vklad na kredit',
        });
        if (success) {
          addToast(`PPD ${receiptNumber} vystaven, kredit ${amount} Kč připsán.`, 'success');
          onSuccess?.();
          onClose();
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }"""

content = content.replace(old_submit, new_submit)

# Also fix the general submit to fire onSuccess
old_submit_general = """      const items = selectedScheduleIds.map((id) => ({
        scheduleId: id,
        amount: itemAmounts[id] || 0,
      }));

      const success = await recordBatchCashPayment({
        items,
        paymentDate,
        receiptNumber,
        note,
      });

      if (success) onClose();
    } finally {
      setIsSubmitting(false);
    }"""

new_submit_general = """      const items = selectedScheduleIds.map((id) => ({
        scheduleId: id,
        amount: itemAmounts[id] || 0,
      }));

      const success = await recordBatchCashPayment({
        items,
        paymentDate,
        receiptNumber,
        note,
      });

      if (success) {
        addToast(`Hotovostní úhrada (PPD ${receiptNumber}) byla úspěšně zanesena.`, 'success');
        onSuccess?.();
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }"""

content = content.replace(old_submit_general, new_submit_general)

# And fix the loading button states to say "Zapisuji..." if isSubmitting
old_submit_btn_1 = """                  <span>Zaevidovat vklad a vystavit PPD</span>"""
new_submit_btn_1 = """                  <span>{isSubmitting ? 'Zapisuji...' : 'Zaevidovat vklad a vystavit PPD'}</span>"""
content = content.replace(old_submit_btn_1, new_submit_btn_1)

old_submit_btn_2 = """                  <span>Zaevidovat platbu & vystavit PPD</span>"""
new_submit_btn_2 = """                  <span>{isSubmitting ? 'Zapisuji...' : 'Zaevidovat platbu & vystavit PPD'}</span>"""
content = content.replace(old_submit_btn_2, new_submit_btn_2)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
