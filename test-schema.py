import re
with open('server/src/db/schema.ts', 'r') as f:
    print('customer_credit_ledger' in f.read())
