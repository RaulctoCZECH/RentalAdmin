import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_end = """      {/* Cash Payment Modal if opened from list */}
      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={cashModalInitialScheduleId}
          isOpen={isCashModalOpen}
          onClose={() => {
            setIsCashModalOpen(false);
            setCashModalInitialScheduleId(null);
          }}
        />
      )}
    </div>
  );
};"""

new_end = """      {/* Cash Payment Modal if opened from list */}
      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={cashModalInitialScheduleId}
          isOpen={isCashModalOpen}
          onClose={() => {
            setIsCashModalOpen(false);
            setCashModalInitialScheduleId(null);
          }}
        />
      )}
      
      {/* Credit Refund Modal */}
      {selectedCustomer && isRefundModalOpen && (
        <CreditRefundModal
          isOpen={isRefundModalOpen}
          onClose={() => {
            setIsRefundModalOpen(false);
            setFinanceTab('credit');
          }}
          customer={selectedCustomer}
        />
      )}
    </div>
  );
};"""

content = content.replace(old_end, new_end)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
