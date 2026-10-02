import re

with open('src/components/modals/CashPaymentModal.tsx', 'r') as f:
    content = f.read()

# Add states for direct credit deposit
old_states = """  const [receiptNumber, setReceiptNumber] = useState<string>(
    `PD${new Date().getFullYear()}${Math.floor(1000 + Math.random() * 9000)}-HOTOVOST`
  );
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);"""

new_states = """  const [receiptNumber, setReceiptNumber] = useState<string>(
    `PD${new Date().getFullYear()}${Math.floor(1000 + Math.random() * 9000)}-HOTOVOST`
  );
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isDirectCredit, setIsDirectCredit] = useState<boolean>(false);
  const [directCreditAmount, setDirectCreditAmount] = useState<string>('');"""

content = content.replace(old_states, new_states)

# Reset state on open
content = content.replace("setNote('');", "setNote('');\n      setIsDirectCredit(false);\n      setDirectCreditAmount('');")

# Form submission logic
old_submit = """  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedScheduleIds.length === 0) return;

    setIsSubmitting(true);
    try {
      const items = selectedScheduleIds.map((id) => ({
        scheduleId: id,
        amount: itemAmounts[id] || 0,
      }));"""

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
        if (success) onClose();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (selectedScheduleIds.length === 0) return;

    setIsSubmitting(true);
    try {
      const items = selectedScheduleIds.map((id) => ({
        scheduleId: id,
        amount: itemAmounts[id] || 0,
      }));"""

content = content.replace(old_submit, new_submit)

# Disable submit button correctly
old_button = """disabled={isSubmitting || selectedScheduleIds.length === 0}"""
new_button = """disabled={isSubmitting || (!isDirectCredit && !isCustomerFullySettled && selectedScheduleIds.length === 0) || ((isDirectCredit || isCustomerFullySettled) && (!directCreditAmount || parseFloat(directCreditAmount) <= 0))}"""
content = content.replace(old_button, new_button)

with open('src/components/modals/CashPaymentModal.tsx', 'w') as f:
    f.write(content)
