with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# I will find the exact index of `{showRefundModal && (` and the matching `)}` that closes it.
start_idx = content.find('{showRefundModal && (')

if start_idx != -1:
    # We need to find the matching ')}' that closes the outer block.
    # The block ends after `</form>\n          </div>\n        )}`
    
    end_str = "</form>\n          </div>\n        )}"
    end_idx = content.find(end_str, start_idx) + len(end_str)
    
    if end_idx > start_idx + 10:
        content = content[:start_idx] + content[end_idx:]

# Remove old states
content = content.replace("const [showRefundModal, setShowRefundModal] = useState(false);\n", "")
content = content.replace("const [refundAmount, setRefundAmount] = useState<string>('');\n", "")
content = content.replace("const [refundAccountId, setRefundAccountId] = useState<string>('');\n", "")
content = content.replace("const [isRefunding, setIsRefunding] = useState(false);\n", "")

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
