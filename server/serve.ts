// Two independent Fastify processes share one listening port on Linux.
// The primary never opens a database connection or starts a simulator.
import cluster from 'node:cluster';

if (!cluster.isPrimary || process.env.WEB_CONCURRENCY !== '2') {
  await import('./main.js');
} else {
  if (!process.env.REDIS_URL) throw Error('Two hubs require REDIS_URL');
  let stopping = false;
  const workers = () => Object.values(cluster.workers ?? {});
  function stop() {
    if (stopping) return;
    stopping = true;
    for (const worker of workers()) worker?.process.kill('SIGTERM');
    setTimeout(() => {
      for (const worker of workers()) worker?.process.kill('SIGKILL');
    }, 9000).unref();
  }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  cluster.on('exit', () => {
    if (!stopping) {
      // Let the host restart a broken deployment instead of a fork loop.
      process.exitCode = 1;
      stop();
    }
  });
  cluster.fork();
  cluster.fork();
}
