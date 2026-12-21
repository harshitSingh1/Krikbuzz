import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {database} from './database.js';

const pool = database();
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(27501221)');
    await client.query('CREATE TABLE IF NOT EXISTS krik_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz DEFAULT now())');
    const files = (await readdir('db')).filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
    if (!files.length) throw new Error('Missing db migrations');
    for (const file of files) {
      const sql = (await readFile('db/' + file, 'utf8')).replaceAll('\r\n','\n');
      const hash = createHash('sha256').update(sql).digest('hex');
      const {rows} = await client.query('SELECT checksum FROM krik_migrations WHERE name=$1',[file]);
      if (rows.length) {
        if (rows[0].checksum !== hash) throw new Error('Applied migration changed: '+file);
        console.log('Already applied',file);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO krik_migrations(name,checksum) VALUES ($1,$2)',[file,hash]);
      console.log('Prepared',file);
    }
    await client.query('COMMIT');
    console.log('Migrations committed');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
} finally { await pool.end(); }
