import type { Pool } from 'pg';

const required = [
  'matches',
  'users',
  'sessions',
  'overs',
  'balls',
  'predictions',
  'chat',
  'rate_attempts',
  'jobs',
  'commentary',
  'summaries',
  'ai_cache',
  'wicket_subscriptions',
  'wicket_queue',
];

export class SchemaError extends Error {}

export async function checkSchema(pool: Pool) {
  const { rows } = await pool.query(
    'SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(name) IS NULL',
    [required],
  );
  if (rows.length) {
    throw new SchemaError(
      'Missing tables: ' +
        rows.map((r) => r.name).join(', ') +
        '. Check DATABASE_URL, then run npm run build:server and npm run migrate.',
    );
  }
  const result = await pool.query("SELECT id FROM matches WHERE id='demo'");
  if (!result.rowCount)
    throw new SchemaError(
      'Missing demo match. Check the selected database and seed data.',
    );
}

export function databaseHint(err: unknown) {
  if (err instanceof SchemaError) return err.message;
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'ECONNREFUSED')
    return 'PostgreSQL refused the connection. Check Docker Desktop, docker start krik-db and DATABASE_URL.';
  if (code === '28P01')
    return 'PostgreSQL authentication failed. Check DATABASE_URL.';
  return 'Check PostgreSQL and DATABASE_URL. Error code ' + (code ?? 'unknown');
}
