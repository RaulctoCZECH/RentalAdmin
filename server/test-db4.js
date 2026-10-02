import postgres from 'postgres';
const sql = postgres('postgresql://rentadmin:rentpass123@localhost:5432/rental_db');
async function run() {
  const res = await sql`SELECT count(*) FROM equipment`;
  console.log('Equipment count:', res[0].count);
  process.exit(0);
}
run();
