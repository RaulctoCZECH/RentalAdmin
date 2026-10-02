import re

# Fix CreditRefundModal.tsx
with open('src/components/modals/CreditRefundModal.tsx', 'r') as f:
    content = f.read()

content = content.replace("import { formatCurrency } from '../../utils/financeUtils';", "")
content = content.replace("import { useAppContext } from '../../context/AppContext';", "import { useApp } from '../../context/AppContext';")
content = content.replace("const { refundCredit } = useAppContext();", "const { refundCredit, formatCurrency } = useApp();")

with open('src/components/modals/CreditRefundModal.tsx', 'w') as f:
    f.write(content)

# Fix CustomersView.tsx
with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

content = content.replace("refundCustomerCredit,", "refundCredit,")
content = content.replace("transaction?.counterpartyAccount", "transaction?.counterAccount")

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
