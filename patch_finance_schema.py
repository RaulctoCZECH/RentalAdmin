import re

with open('server/src/routes/finance.ts', 'r') as f:
    content = f.read()

old_schema = """const pairPaymentSchema = z.object({
  customerId: z.string().min(1).optional(),
  allocations: z.array(z.object({
    scheduleId: z.string().min(1),
    amount: z.coerce.number().positive(),
  })).min(1),
  note: z.string().max(1000).optional(),"""

new_schema = """const pairPaymentSchema = z.object({
  customerId: z.string().min(1).optional(),
  allocations: z.array(z.object({
    scheduleId: z.string().min(1),
    amount: z.coerce.number().positive(),
  })).default([]),
  note: z.string().max(1000).optional(),"""

content = content.replace(old_schema, new_schema)

with open('server/src/routes/finance.ts', 'w') as f:
    f.write(content)
