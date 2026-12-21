import {expect,it} from 'vitest';
import {database} from '../server/database.js';
import {createApp} from '../server/app.js';
import {tick} from '../server/tick.js';

it('allows one concurrent writer, preserves a wide and returns exclusive history',async()=>{
  const pool=database();
  const app=createApp(pool);
  const id=crypto.randomUUID();
  const url='/api/matches/'+id+'/balls?since=';
  try {
    expect((await app.inject(url+'0')).statusCode).toBe(404);
    await pool.query('INSERT INTO matches(id) VALUES($1)',[id]);
    const results=await Promise.all(Array.from({length:5},()=>tick(pool,id,'Wd')));
    expect(results.filter(Boolean)).toHaveLength(1);
    const {rows:[over]}=await pool.query('SELECT * FROM overs WHERE match_id=$1',[id]);
    expect(over).toMatchObject({first_seq:'1',status:'started',total:1});
    await pool.query('UPDATE matches SET next_due_at=now() WHERE id=$1',[id]);
    await tick(pool,id,4);
    const {balls}=(await app.inject(url+'1')).json();
    expect(balls).toHaveLength(1);
    expect(balls[0]).toMatchObject({seq:2,score:{legalBalls:1,runs:5}});
    expect((await app.inject(url+'2')).json()).toEqual({balls:[]});
    expect((await app.inject(url+'-1')).statusCode).toBe(400);
  } finally {
    await app.close();
    try {
      await pool.query('DELETE FROM balls WHERE match_id=$1',[id]);
      await pool.query('DELETE FROM overs WHERE match_id=$1',[id]);
      await pool.query('DELETE FROM matches WHERE id=$1',[id]);
    } finally { await pool.end(); }
  }
});
