import {pushRoutes} from './push.js';
import {summaryRoute} from './summary.js';
import {askRoute} from './ask.js';
import {commentaryRoute} from './commentary.js';
import {chatRoutes} from './chat.js';
import {moderate,type Moderator} from './moderation.js';
import {predictionRoutes} from './predictions.js';
import {nextPrediction} from './picks.js';
import {snapshotRoute} from './snapshot.js';
import rateLimit from '@fastify/rate-limit';
import {authRoutes} from './auth.js';
import {historyRoute} from './history.js';
import {opening,teams} from './cricket.js';
import Fastify from 'fastify';
import type {Pool} from 'pg';

export function createApp(pool: Pool, logger=false, review:Moderator=moderate) {
  const app = Fastify({logger, bodyLimit: 16384});
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/api/')) reply.header('Cache-Control','no-store');
  });
  app.register(rateLimit,{global:false});
  app.register(async scoped=>{pushRoutes(scoped,pool);authRoutes(scoped,pool);askRoute(scoped,pool);});
  commentaryRoute(app,pool);
  summaryRoute(app,pool);
  chatRoutes(app,pool,review);
  predictionRoutes(app,pool);
  historyRoute(app,pool);
  snapshotRoute(app,pool);
  app.get('/api/health', async () => ({status:'ok'}));
  app.get('/api/ready', async (_, reply) => {
    try {
      const result = await pool.query("SELECT id FROM matches WHERE id='demo'");
      if (result.rowCount === 1) return {status:'ready'};
    } catch { /* Do not expose connection details. */ }
    return reply.code(503).send({status:'unavailable'});
  });
  app.get('/api/matches', async () => {
    const {rows} = await pool.query('SELECT id, cycle, innings, last_seq, score FROM matches ORDER BY id');
    return {matches: rows.map(({last_seq,...row}) => ({...row,teams,nextPrediction:nextPrediction(row),score:Number(last_seq)===0?opening():row.score,lastSeq:Number(last_seq)}))};
  });
  app.setErrorHandler((error: Error,request,reply) => {
    const status=(error as Error & {statusCode?:number}).statusCode;
    if (status && status>=400 && status<500)
      return reply.code(status).send({error:status===429?'RATE_LIMITED':'INVALID_REQUEST'});
    request.log.error({name:error.name}, 'Request failed');
    return reply.code(500).send({error:'SERVER_ERROR'});
  });
  return app;
}
