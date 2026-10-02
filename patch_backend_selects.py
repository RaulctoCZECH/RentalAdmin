import os
import re

directories = ['server/src/routes', 'server/src/services']

def process_file(filepath):
    with open(filepath, 'r') as f:
        content = f.read()
    
    # We look for blocks like:
    # invoiceNumber: paymentSchedules.invoiceNumber,
    # createdAt: paymentSchedules.createdAt,
    
    old_text = "invoiceNumber: paymentSchedules.invoiceNumber,\n"
    new_text = "invoiceNumber: paymentSchedules.invoiceNumber,\n          note: paymentSchedules.note,\n          cancelledBy: paymentSchedules.cancelledBy,\n          cancelledAt: paymentSchedules.cancelledAt,\n"
    
    if old_text in content:
        content = content.replace(old_text, new_text)
        with open(filepath, 'w') as f:
            f.write(content)
        print(f"Patched {filepath}")

for root, _, files in os.walk('server/src/routes'):
    for file in files:
        if file.endswith('.ts'):
            process_file(os.path.join(root, file))

