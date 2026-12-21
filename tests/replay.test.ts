import {it,expect} from 'vitest';
import {createApp} from '../server/app.js';
import {attachHub} from '../server/hub.js';
import {database} from '../server/database.js';
import {WebSocket} from 'ws';

it('crosses two history pages and recovers a new commit without an explicit wake',async()=>{
  const pool=database();
  const app=createApp(pool);
  const id=crypto.randomUUID();
  const key='/api/matches/'+id+'/balls?since=';
  let ws:WebSocket|undefined;
  const insert=async(start:number,end:number)=>{
    await pool.query(`WITH added AS (
      INSERT INTO balls(match_id,cycle,innings,over_no,seq,delivery_in_over,batter_id,bowler_id,kind,bat_runs,extras,wicket,score_after)
      SELECT $1,1,1,1,i,i,'A','B','wide',0,1,false,jsonb_build_object('runs',i)
      FROM generate_series($2::int,$3::int) i RETURNING seq
    ) UPDATE matches SET last_seq=(SELECT max(seq) FROM added) WHERE id=$1`,[id,start,end]);
  };
  try {
    await pool.query("INSERT INTO matches(id) VALUES($1)",[id]);
    await pool.query("INSERT INTO overs(match_id,cycle,innings,over_no,status) VALUES ($1,1,1,1,'started')",[id]);
    await insert(1,530);
    attachHub(app,pool);
    const url=await app.listen({host:'127.0.0.1',port:0});
    const received:number[]=[];
    const socket=ws=new WebSocket(url.replace('http:','ws:')+'/ws?matchId='+id+'&since=5');
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('missing replay or live frame')),6500);
      socket.on('error',reject);
      socket.on('message',raw=>{
        const {seq}=JSON.parse(raw.toString());
        received.push(seq);
        if (seq===6) void insert(531,531).catch(reject);
        if (seq===531) {clearTimeout(timer);resolve();}
      });
    });
    const balls=(await app.inject(key+'5')).json().balls;
    expect(received).toEqual(Array.from({length:526},(_,i)=>i+6));
    expect(balls.map((b:{seq:number})=>b.seq)).toEqual(received);
  } finally {
    ws?.terminate();
    await app.close();
    try {
      await pool.query('DELETE FROM balls WHERE match_id=$1',[id]);
      await pool.query('DELETE FROM overs WHERE match_id=$1',[id]);
      await pool.query('DELETE FROM matches WHERE id=$1',[id]);
    } finally {await pool.end();}
  }
},12000);
