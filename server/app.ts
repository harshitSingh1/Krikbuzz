import {historyRoute} from './history.js';
import {opening,teams} from './cricket.js';
import Fastify from 'fastify';
import type {Pool} from 'pg';

export function createApp(pool: Pool, logger=false) {
  const app = Fastify({logger, bodyLimit: 16384});
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/api/')) reply.header('Cache-Control','no-store');
  });
  historyRoute(app,pool);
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
    return {matches: rows.map(({last_seq,...row}) => ({...row,teams,score:Number(last_seq)===0?opening():row.score,lastSeq:Number(last_seq)}))};
  });
  app.setErrorHandler((error: Error,request,reply) => {
    request.log.error({name:error.name}, 'Request failed');
    return reply.code(500).send({error:'SERVER_ERROR'});
  });
  return app;
}
