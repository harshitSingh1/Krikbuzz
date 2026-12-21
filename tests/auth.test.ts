import {it,expect} from 'vitest';
import {createApp} from '../server/app.js';
import {database} from '../server/database.js';

it('enforces fan/admin roles, expiry, login and revocation on a disposable fixture',async()=>{
  const pool=database();
  const app=createApp(pool);
  const id=crypto.randomUUID();
  const email=id+'@example.com';
  const account={name:'Local fan',email,password:crypto.randomUUID(),role:'admin'};
  const path='/api/matches/'+id+'/simulate';
  const post=(url:string,payload:object={},key='')=>app.inject({method:'POST',url,payload,
    headers:key?{authorization:'Bearer '+key}:{}});
  try {
    await pool.query('INSERT INTO matches(id) VALUES ($1)',[id]);
    expect((await post(path)).statusCode).toBe(401);
    expect((await post(path,{},'bad')).statusCode).toBe(401);
    expect((await post('/api/auth/signup',{...account,password:'tiny'})).statusCode).toBe(400);
    const res=await post('/api/auth/signup',account);
    expect(res.statusCode).toBe(201);
    const {user,token}=res.json();
    expect(user).toEqual({name:account.name,id:expect.any(String),role:'fan',email});
    expect((await post('/api/auth/signup',{...account,email:email.toUpperCase()})).statusCode).toBe(409);
    expect((await post(path,{role:'admin'},token)).statusCode).toBe(403);
    expect((await post('/api/auth/login',{...account,password:'wrongpassword'})).statusCode).toBe(401);
    const logged=await post('/api/auth/login',account);
    expect(logged.statusCode).toBe(200);
    const second=logged.json().token;
    expect(second).not.toEqual(token);
    expect((await post('/api/auth/logout',{},second)).statusCode).toBe(204);
    expect((await post(path,{},second)).statusCode).toBe(401);
    await pool.query("UPDATE users SET role='admin' WHERE id=$1",[user.id]);
    expect((await post(path,{},token)).statusCode).toBe(200);
    expect((await post(path,{},token)).statusCode).toBe(200);
    const balls=(await app.inject('/api/matches/'+id+'/balls?since=0')).json().balls;
    expect(balls.map((b:{seq:number})=>b.seq)).toEqual([1,2]);
    await pool.query("UPDATE users SET role='fan' WHERE id=$1",[user.id]);
    expect((await post(path,{},token)).statusCode).toBe(403);
    await pool.query("UPDATE sessions SET expires_at=now() WHERE user_id=$1",[user.id]);
    expect((await post(path,{},token)).statusCode).toBe(401);
  } finally {
    await app.close();
    try {
      await pool.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email_normalized=$1)',[email]);
      await pool.query('DELETE FROM users WHERE email_normalized=$1',[email]);
      for (const table of ['balls','overs']) await pool.query('DELETE FROM '+table+' WHERE match_id=$1',[id]);
      await pool.query('DELETE FROM matches WHERE id=$1',[id]);
    } finally {await pool.end();}
  }
},20000);

it('limits authentication attempts without limiting public health',async()=>{
  const pool=database();
  const app=createApp(pool);
  try {
    for(let i=0;i<31;i++){
      const res=await app.inject({method:'POST',url:'/api/auth/login',payload:{}});
      expect(res.statusCode).toBe(i===30?429:400);
    }
    expect((await app.inject('/api/health')).statusCode).toBe(200);
  } finally {await app.close();await pool.end();}
});
