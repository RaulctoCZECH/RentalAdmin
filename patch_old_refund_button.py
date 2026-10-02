import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_button = """                {Number(selectedCustomer.creditBalance) > 0 && (
                  <button type="button" onClick={() => {
                    setRefundAmount(String(Number(selectedCustomer.creditBalance)));
                    setRefundAccountId(allCustomerAccounts.find((account) => account.removable)?.id || '');
                    setShowRefundModal(true);
                  }} className="block mt-1 text-[10px] font-bold text-emerald-800 hover:underline">
                    Vrátit přeplatek na účet
                  </button>
                )}"""

new_button = """                {Number(selectedCustomer.creditBalance) > 0 && (
                  <button type="button" onClick={() => {
                    setIsRefundModalOpen(true);
                  }} className="block mt-1 text-[10px] font-bold text-emerald-800 hover:underline">
                    Vrátit přeplatek (VPD)
                  </button>
                )}"""

content = content.replace(old_button, new_button)

# Also remove the stray variables
content = content.replace("const [refundAccountId, setRefundAccountId] = useState('');\n", "")
content = content.replace("const [refundAmount, setRefundAmount] = useState('');\n", "")
content = content.replace("WalletCards,\n", "")

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
