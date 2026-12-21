import {startPush} from './push.js';
import {startSummaries} from './summary.js';
import {startCommentary} from './commentary.js';
import {attachHub} from './hub.js';
import {simulate} from './tick.js';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import serveStatic from '@fastify/static';
import {createApp} from './app.js';
import {database} from './database.js';

const pool = database();
const app = createApp(pool,true);
app.addHook('onClose', async () => { await pool.end(); });
try {
  await pool.query('SELECT id FROM matches LIMIT 1');
  if (existsSync('web/dist/index.html')) {
    await app.register(serveStatic,{root:resolve('web/dist')});
  }
  const afterCommit=attachHub(app,pool);
  startCommentary(app,pool);
  startSummaries(app,pool);
  startPush(app,pool);
  await app.listen({port:Number(process.env.PORT ?? 3100),host:process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1'});
  const stop=simulate(pool,afterCommit);
  for (const signal of ['SIGINT','SIGTERM'] as const) {
    process.once(signal, () => { stop(); void app.close(); });
  }
} catch (err) {
  if((err as NodeJS.ErrnoException).code==='EADDRINUSE'){
    console.error('Port '+(process.env.PORT??3100)+' is already in use. Check the running server before starting another copy.');
  }else console.error('Startup failed. Check migrations, DATABASE_URL and port.', (err as NodeJS.ErrnoException).code);
  await app.close();
  process.exitCode=1;
}
