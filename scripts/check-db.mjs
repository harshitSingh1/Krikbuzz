import { database } from '../server/database.ts';
import { checkSchema, databaseHint } from '../server/schema.ts';

let pool;
try {
  pool = database();
  await checkSchema(pool);
  console.log('PostgreSQL, required tables and demo match are ready.');
} catch (error) {
  console.error(databaseHint(error));
  process.exitCode = 1;
} finally {
  await pool?.end();
}
