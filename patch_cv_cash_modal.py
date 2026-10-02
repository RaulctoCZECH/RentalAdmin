import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Replace the first one (detail view)
old_cpm_1 = """        {/* Cash Payment Modal */}
        {isCashModalOpen && (
          <CashPaymentModal
            initialScheduleId={cashModalInitialScheduleId}
            initialCustomerId={selectedCustomer.id}
            isOpen={isCashModalOpen}
            onClose={() => {
              setIsCashModalOpen(false);
              setCashModalInitialScheduleId(null);
            }}
          />
        )}"""

new_cpm_1 = """        {/* Cash Payment Modal */}
        {isCashModalOpen && (
          <CashPaymentModal
            initialScheduleId={cashModalInitialScheduleId}
            initialCustomerId={selectedCustomer.id}
            isOpen={isCashModalOpen}
            onClose={() => {
              setIsCashModalOpen(false);
              setCashModalInitialScheduleId(null);
            }}
            onSuccess={() => {
              apiClient.customers.getCreditLedger(selectedCustomer.id).then(setCreditLedger);
              setFinanceTab('credit');
            }}
          />
        )}"""

content = content.replace(old_cpm_1, new_cpm_1)

# Replace the second one (list view)
old_cpm_2 = """      {/* Cash Payment Modal if opened from list */}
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

new_cpm_2 = """      {/* Cash Payment Modal if opened from list */}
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

content = content.replace(old_cpm_2, new_cpm_2)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
