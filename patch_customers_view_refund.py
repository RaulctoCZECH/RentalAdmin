import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Add import
import_str = "import { CreditRefundModal } from '../modals/CreditRefundModal';"
if import_str not in content:
    content = content.replace("import { CashPaymentModal } from '../modals/CashPaymentModal';", "import { CashPaymentModal } from '../modals/CashPaymentModal';\n" + import_str)

# Add state
old_state = "const [isCashModalOpen, setIsCashModalOpen] = useState(false);"
new_state = "const [isCashModalOpen, setIsCashModalOpen] = useState(false);\n  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);"
content = content.replace(old_state, new_state)

# Add button in header
old_buttons = """            {/* Přijmout hotovost */}
            <button
              onClick={() => {
                setCashModalInitialScheduleId(null);
                setIsCashModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <Banknote className="w-4 h-4" />
              <span>Přijmout hotovost</span>
            </button>
          </div>
        </div>"""

new_buttons = """            {/* Vrátit přeplatek */}
            {Number(selectedCustomer.creditBalance) > 0 && (
              <button
                onClick={() => setIsRefundModalOpen(true)}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
              >
                <Banknote className="w-4 h-4" />
                <span>Vrátit přeplatek (VPD)</span>
              </button>
            )}

            {/* Přijmout hotovost */}
            <button
              onClick={() => {
                setCashModalInitialScheduleId(null);
                setIsCashModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <Banknote className="w-4 h-4" />
              <span>Přijmout hotovost</span>
            </button>
          </div>
        </div>"""

content = content.replace(old_buttons, new_buttons)

# Add modal to render tree at the bottom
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
            // Refresh ledger
            setFinanceTab('credit');
          }}
          customer={selectedCustomer}
        />
      )}"""

content = content.replace(old_modals, new_modals)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
