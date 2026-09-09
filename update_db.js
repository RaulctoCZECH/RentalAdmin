import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { eq, and } from 'drizzle-orm';
import { paymentSchedules } from './server/dist/db/schema.js';

const client = postgres(process.env.DATABASE_URL);
const db = drizzle(client);

async function main() {
  await db.update(paymentSchedules)
    .set({ status: 'paid', paidAmount: '3500.00', remainingAmount: '0.00' })
    .where(
      and(
        eq(paymentSchedules.customerId, 'CUST-006'),
        eq(paymentSchedules.period, '2026-09')
      )
    );
  console.log('Updated CUST-006 to paid');
  process.exit(0);
}
main();
