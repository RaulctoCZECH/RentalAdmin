import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_modals = """      {selectedCustomer && isCashModalOpen && (
        <CashPaymentModal
          isOpen={isCashModalOpen}
          onClose={() => setIsCashModalOpen(false)}
          initialCustomerId={selectedCustomer.id}
          initialScheduleId={cashModalInitialScheduleId || undefined}
        />
      )}"""

new_modals = """      {selectedCustomer && isCashModalOpen && (
        <CashPaymentModal
          isOpen={isCashModalOpen}
          onClose={() => setIsCashModalOpen(false)}
          initialCustomerId={selectedCustomer.id}
          initialScheduleId={cashModalInitialScheduleId || undefined}
        />
      )}
      
      {selectedCustomer && isRefundModalOpen && (
        <CreditRefundModal
          isOpen={isRefundModalOpen}
          onClose={() => {
            setIsRefundModalOpen(false);
            setFinanceTab('credit');
          }}
          customer={selectedCustomer}
        />
      )}"""

content = content.replace(old_modals, new_modals)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
