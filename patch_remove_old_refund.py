import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Delete old modal block
content = re.sub(r'\{showRefundModal && \([\s\S]*?\)\}', '', content)

# Remove old states
content = re.sub(r'const \[showRefundModal, setShowRefundModal\] = useState\(false\);\n', '', content)
content = re.sub(r'const \[refundAmount, setRefundAmount\] = useState<string>\(\'\'\);\n', '', content)
content = re.sub(r'const \[refundAccountId, setRefundAccountId\] = useState<string>\(\'\'\);\n', '', content)
content = re.sub(r'const \[isRefunding, setIsRefunding\] = useState\(false\);\n', '', content)

# Let's write it back
with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
