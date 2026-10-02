import re

with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

old_sig = """  refundCustomerCredit: (customerId: string, amount: number, accountId: string) => Promise<void>;"""
new_sig = """  refundCredit: (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }) => Promise<boolean>;"""
content = content.replace(old_sig, new_sig)

old_impl = """  const refundCustomerCredit = async (customerId: string, amount: number, accountId: string) => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, { amount, accountId });
      setCustomers((prev) => prev.map((customer) => customer.id === customerId
        ? { ...customer, creditBalance: result.creditBalance }
        : customer));
      addToast('Přeplatek byl zaevidován k vrácení na účet.', 'success');
    } catch (error: unknown) {
      addToast(`Přeplatek se nepodařilo vrátit: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  };"""

new_impl = """  const refundCredit = async (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }): Promise<boolean> => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, data);
      setCustomers((prev) => prev.map((customer) => customer.id === customerId
        ? { ...customer, creditBalance: result.creditBalance }
        : customer));
      addToast('Přeplatek byl úspěšně vrácen.', 'success');
      return true;
    } catch (error: unknown) {
      addToast(`Přeplatek se nepodařilo vrátit: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };"""

content = content.replace(old_impl, new_impl)

# Also update the export at the bottom
content = content.replace("refundCustomerCredit,", "refundCredit,")

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content)
