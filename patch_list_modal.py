import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_cpm_2 = """      {/* Cash Payment Modal if opened from list */}
      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={cashModalInitialScheduleId}
          isOpen={isCashModalOpen}
          onClose={() => {
            setIsCashModalOpen(false);
            setCashModalInitialScheduleId(null);
          }}
          onSuccess={() => {
            if (selectedCustomer) {
              apiClient.customers.getCreditLedger(selectedCustomer.id).then(setCreditLedger);
              setFinanceTab('credit');
            }
          }}
        />
      )}"""

new_cpm_2 = """      {/* Cash Payment Modal if opened from list */}
      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={cashModalInitialScheduleId}
          isOpen={isCashModalOpen}
          onClose={() => {
            setIsCashModalOpen(false);
            setCashModalInitialScheduleId(null);
          }}
        />
      )}"""

content = content.replace(old_cpm_2, new_cpm_2)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
