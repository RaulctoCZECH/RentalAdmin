import re

with open('server/src/db/schema.ts', 'r') as f:
    content = f.read()

# Replace all occurrences EXCEPT the one inside paymentSchedules
# The one inside paymentSchedules has note: text('note') before it
# Actually, the string to remove is:
#     cancelledBy: varchar('cancelled_by', { length: 255 }),
#     cancelledAt: timestamp('cancelled_at', { withTimezone: true }),

# A safer way: keep only the one in payment_schedules
parts = content.split('export const paymentSchedules')

# Clean part 0
parts[0] = parts[0].replace("    cancelledBy: varchar('cancelled_by', { length: 255 }),\n    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),\n", "")
# Clean part 1 (after paymentSchedules)
sub_parts = parts[1].split('export const paymentAllocations')
sub_parts[1] = sub_parts[1].replace("    cancelledBy: varchar('cancelled_by', { length: 255 }),\n    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),\n", "")

parts[1] = sub_parts[0] + 'export const paymentAllocations' + sub_parts[1]

with open('server/src/db/schema.ts', 'w') as f:
    f.write(parts[0] + 'export const paymentSchedules' + parts[1])
