import re

with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

old_signature = """  const recordBatchCashPayment = async (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber: string;
    note?: string;
    cashierName?: string;
  }): Promise<boolean> => {"""

new_signature = """  const recordBatchCashPayment = async (data: {
    items: Array<{ scheduleId: string; amount: number }>;
    paymentDate: string;
    receiptNumber: string;
    note?: string;
    cashierName?: string;
    // For direct credit deposits:
    customerId?: string;
    directAmount?: number;
  }): Promise<boolean> => {"""

content = content.replace(old_signature, new_signature)

old_logic = """    try {
      if (!data.items || data.items.length === 0) return false;

      const validItems = data.items.filter((item) => item.amount > 0);
      if (validItems.length === 0) return false;

      const totalAmount = validItems.reduce((sum, item) => sum + item.amount, 0);
      const txId = `TX-CASH-${Date.now()}`;
      const cashier = data.cashierName || currentUser?.fullName || 'Uživatel';

      const firstSch = schedules.find((s) => s.id === validItems[0].scheduleId);
      const primaryCust = firstSch ? customers.find((c) => c.id === firstSch.customerId) : null;"""

new_logic = """    try {
      const validItems = data.items ? data.items.filter((item) => item.amount > 0) : [];
      const totalAmount = data.directAmount || validItems.reduce((sum, item) => sum + item.amount, 0);
      
      if (totalAmount <= 0) return false;

      const txId = `TX-CASH-${Date.now()}`;
      const cashier = data.cashierName || currentUser?.fullName || 'Uživatel';

      let primaryCust = null;
      let vs = 'Hromadná platba';
      if (data.customerId) {
        primaryCust = customers.find(c => c.id === data.customerId) || null;
        vs = 'Vklad na kredit';
      } else if (validItems.length > 0) {
        const firstSch = schedules.find((s) => s.id === validItems[0].scheduleId);
        primaryCust = firstSch ? customers.find((c) => c.id === firstSch.customerId) : null;
        if (validItems.length === 1 && firstSch) vs = firstSch.vs;
      }"""

content = content.replace(old_logic, new_logic)

old_vs_logic = """        counterAccountName: primaryCust ? `Hotovost • ${primaryCust.name}` : 'Příjmový pokladní doklad',
        vs: validItems.length === 1 && firstSch ? firstSch.vs : 'Hromadná platba',
        message: data.note"""

new_vs_logic = """        counterAccountName: primaryCust ? `Hotovost • ${primaryCust.name}` : 'Příjmový pokladní doklad',
        vs: vs,
        message: data.note"""

content = content.replace(old_vs_logic, new_vs_logic)

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content)
