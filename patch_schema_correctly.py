import re

with open('server/src/db/schema.ts', 'r') as f:
    content = f.read()

# Only add to paymentSchedules
old_payment_schedule = """    invoiceNumber: varchar('invoice_number', { length: 50 }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),"""

new_payment_schedule = """    invoiceNumber: varchar('invoice_number', { length: 50 }),
    note: text('note'),
    cancelledBy: varchar('cancelled_by', { length: 255 }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),"""

content = content.replace(old_payment_schedule, new_payment_schedule)

old_enum = """  'unpaid',
  'overdue',
  'prepaid',
]);"""

new_enum = """  'unpaid',
  'overdue',
  'prepaid',
  'cancelled',
]);"""

content = content.replace(old_enum, new_enum)

with open('server/src/db/schema.ts', 'w') as f:
    f.write(content)
