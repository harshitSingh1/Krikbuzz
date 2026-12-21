import {nextPrediction} from './picks.js';
import type {Pool} from 'pg';
import {Readable} from 'node:stream';
import type {FastifyInstance} from 'fastify';

export function cursor(input:unknown) {
  if (input === undefined || input === null) return 0;
  if (typeof input !== 'string' || !/^\d+$/.test(input)) return null;
  const n=Number(input);
  return Number.isSafeInteger(n) ? n : null;
}
export async function head(pool:Pool,id:string) {
  const {rows} = await pool.query('SELECT last_seq FROM matches WHERE id=$1',[id]);
  return rows.length ? Number(rows[0].last_seq) : null;
}
export async function page(pool:Pool,id:string,after:number,until=Number.MAX_SAFE_INTEGER) {
  const {rows}=await pool.query(`SELECT * FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3
    ORDER BY seq LIMIT 256`,[id,after,until]);
  return rows.map(r=>({
    type:'ball',matchId:id,seq:Number(r.seq),cycle:r.cycle,innings:r.innings,
    nextPrediction:nextPrediction({cycle:r.cycle,innings:r.innings,score:r.score_after}),
    over:r.over_no,deliveryInOver:r.delivery_in_over,batter:r.batter_id,bowler:r.bowler_id,
    kind:r.kind,legal:r.legal,runs:r.bat_runs+r.extras,batRuns:r.bat_runs,extras:r.extras,
    wicket:r.wicket,score:r.score_after,createdAtMs:r.created_at.getTime()
  }));
}
async function* history(pool:Pool,id:string,after:number,until:number) {
  yield '{"balls":[';
  let comma='';
  while (after<until) {
    const batch=await page(pool,id,after,until);
    if (!batch.length) throw Error('Missing history');
    for (const ball of batch) {
      if (ball.seq!==after+1) throw Error('Non-contiguous history');
      yield comma+JSON.stringify(ball);
      comma=',';
      after=ball.seq;
    }
  }
  yield ']}';
}
export function historyRoute(app:FastifyInstance,pool:Pool) {
  app.get<{Params:{id:string};Querystring:{since?:string}}>('/api/matches/:id/balls',async (req,reply)=>{
    const after=cursor(req.query.since);
    if (after===null) return reply.code(400).send({error:'INVALID_CURSOR'});
    const id=req.params.id;
    const until=await head(pool,id);
    if (until===null) return reply.code(404).send({error:'MATCH_NOT_FOUND'});
    return reply.type('application/json').send(Readable.from(history(pool,id,after,until),{objectMode:false}));
  });
}
