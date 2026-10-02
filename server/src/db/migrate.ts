import 'dotenv/config';
import { runMigrations } from './runMigrations.js';
runMigrations().catch(error => {
  console.error('Migration failed; no API will start with an incomplete schema.', error);
  process.exitCode = 1;
});
