import { db } from './dist/db/index.js';
import { rentals, equipment } from './dist/db/schema.js';
import { eq } from 'drizzle-orm';
async function run() {
  const rs = await db.select().from(rentals);
  console.log("Rentals:", JSON.stringify(rs, null, 2));
  process.exit(0);
}
run();
