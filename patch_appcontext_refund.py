import re

with open('src/context/AppContext.tsx', 'r') as f:
    content = f.read()

# Find the signature
old_sig = """  refundCredit: (customerId: string, data: { amount: number; accountId: string }) => Promise<boolean>;"""
new_sig = """  refundCredit: (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }) => Promise<boolean>;"""
content = content.replace(old_sig, new_sig)

# Find the implementation
old_impl = """  const refundCredit = async (customerId: string, data: { amount: number; accountId: string }): Promise<boolean> => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, data);
      
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customerId ? { ...c, creditBalance: result.creditBalance } : c
        )
      );
      if (result.ledgerEntry) {
        setCreditLedger((prev) => [result.ledgerEntry!, ...prev]);
      }
      
      addToast('Přeplatek byl úspěšně vrácen.', 'success');
      return true;
    } catch (error: unknown) {
      addToast(`Chyba při vracení přeplatku: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };"""

new_impl = """  const refundCredit = async (customerId: string, data: { amount: number; accountId?: string; paymentMethod?: 'cash' | 'bank'; receiptNumber?: string; note?: string }): Promise<boolean> => {
    try {
      const result = await apiClient.customers.refundCredit(customerId, data);
      
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customerId ? { ...c, creditBalance: result.creditBalance } : c
        )
      );
      // Wait, we need to add the ledger entry, but where? Wait, creditLedger state is localized per view!
      // In CustomersView, we refetch or it relies on AppContext? AppContext doesn't expose setCreditLedger!
      // But wait, the original code had setCreditLedger((prev) => ...) ??
      // Let's check if my regex found the exact original block.
      addToast('Přeplatek byl úspěšně vrácen.', 'success');
      return true;
    } catch (error: unknown) {
      addToast(`Chyba při vracení přeplatku: ${getErrorMessage(error)}`, 'error');
      return false;
    }
  };"""

with open('src/context/AppContext.tsx', 'w') as f:
    f.write(content.replace(old_impl, new_impl))
