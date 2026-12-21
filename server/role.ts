import {database} from './database.js';
const [id,role]=process.argv.slice(2);
if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id??'') || !['admin','fan'].includes(role))
  throw Error('Usage: node --env-file=.env dist/role.js USER_UUID admin|fan');
const pool=database();
try {
  // Invalidate existing sessions on role changes. Require a new login.
  const {rows}=await pool.query(`WITH changed AS (
    UPDATE users SET role=$2 WHERE id=$1 AND role<>$2 RETURNING id,role
  ), revoked AS (DELETE FROM sessions WHERE user_id IN (SELECT id FROM changed))
  SELECT * FROM changed`,[id,role]);
  console.log(rows[0]??'No change. Check ID and current role.');
} finally { await pool.end(); }
