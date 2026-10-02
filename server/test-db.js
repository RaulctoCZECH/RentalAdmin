import postgres from 'postgres';
const sql = postgres(process.env.DATABASE_URL);
async function run() {
  const res = await sql`SELECT NOW()`;
  console.log(res);
  process.exit(0);
}
run();
