import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

# Replace the messy replacement
content = re.sub(
    r"const paidCount = customerSchedules\.filter\([\s\S]*?_paidCount = customerSchedules\.filter\([\s\S]*?\.length;",
    r"""const paidCount = customerSchedules.filter(
      (s) => s.status === 'paid' || (s.remainingAmount === 0 && s.status !== 'cancelled')
    ).length;

    const cancelledCount = customerSchedules.filter(
      (s) => s.status === 'cancelled'
    ).length;""",
    content
)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)
