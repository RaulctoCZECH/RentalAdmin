import postgres from 'postgres';
const sql = postgres('postgresql://rentadmin:rentpass123@localhost:5432/rental_db');
async function run() {
  try {
    await sql`ALTER TYPE "public"."schedule_status" ADD VALUE IF NOT EXISTS 'cancelled'`;
  } catch(e) { console.log(e.message); }
  try {
    await sql`ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "import_fingerprint" varchar(64)`;
  } catch(e) { console.log(e.message); }
  try {
    await sql`ALTER TABLE "customer_bank_accounts" ADD COLUMN IF NOT EXISTS "verification_source" varchar(20) DEFAULT 'manual' NOT NULL`;
  } catch(e) { console.log(e.message); }
  try {
    await sql`ALTER TABLE "customer_credit_ledger" ADD COLUMN IF NOT EXISTS "entry_type" varchar(30) DEFAULT 'overpayment' NOT NULL`;
  } catch(e) { console.log(e.message); }
  try {
    await sql`ALTER TABLE "payment_schedules" ADD COLUMN IF NOT EXISTS "note" text`;
  } catch(e) { console.log(e.message); }
  try {
    await sql`ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_import_fingerprint_unique" UNIQUE("import_fingerprint")`;
  } catch(e) { console.log(e.message); }

  console.log('Fixed DB schema manually');
  process.exit(0);
}
run();
