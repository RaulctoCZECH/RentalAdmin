import re

with open('src/components/views/CustomersView.tsx', 'r') as f:
    content = f.read()

old_line = 'className="grid grid-cols-3 gap-4 max-w-2xl p-2 bg-white border border-slate-200 rounded text-xs"'
new_line = 'className="grid grid-cols-3 gap-4 w-full p-3 bg-white border border-slate-200 rounded text-xs"'
content = content.replace(old_line, new_line)

with open('src/components/views/CustomersView.tsx', 'w') as f:
    f.write(content)

