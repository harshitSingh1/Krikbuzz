import pg from 'pg';

export function database() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Missing DATABASE_URL');
  const pool = new pg.Pool({connectionString, max: 8, connectionTimeoutMillis: 4000});
  pool.on('error', e => console.error('Idle database client error', e.name));
  return pool;
}
