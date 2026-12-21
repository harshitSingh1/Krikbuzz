import {expect,it} from 'vitest';
import {createApp} from '../server/app.js';
import {database} from '../server/database.js';

it('serves the exact health contract without accessing the database', async () => {
  const pool = database(); const app = createApp(pool);
  try {
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({status:'ok'});
  } finally { await app.close(); await pool.end(); }
});

it('reads the demo and rolls back a duplicate-prediction test', async () => {
  const pool = database();
  const app = createApp(pool);
  try {
    expect((await app.inject('/api/ready')).statusCode).toBe(200);
    const {matches} = (await app.inject('/api/matches')).json();
    expect(matches.find((m:{id:string}) => m.id==='demo').lastSeq).toBeTypeOf('number');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const id = crypto.randomUUID();
      await c.query("INSERT INTO matches(id) VALUES ($1)",[id]);
      await c.query("INSERT INTO overs(match_id,cycle,innings,over_no,status) VALUES ($1,1,1,1,'open')",[id]);
      await c.query("INSERT INTO users(id,email_normalized,name,password_hash) VALUES ($1,$2,'Fixture','disabled')",[id,id+'@example.invalid']);
      const pick = () => c.query("INSERT INTO predictions(match_id,cycle,innings,over_no,user_id,bucket) VALUES ($1,1,1,1,$2,'11+')",[id,id]);
      await pick();
      await expect(pick()).rejects.toMatchObject({code:'23505'});
    } finally { await c.query('ROLLBACK'); c.release(); }
  } finally { await app.close(); await pool.end(); }
});
