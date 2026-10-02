import { db } from './server/dist/db/index.js';
import { rentals, equipment } from './server/dist/db/schema.js';
import { eq } from 'drizzle-orm';
async function run() {
  const rs = await db.select().from(rentals);
  console.log("Rentals:", rs);
  const eqs = await db.select().from(equipment);
  console.log("Equipment:", eqs);
  process.exit(0);
}
run();
