#!/bin/sh
# Disposable container only. Run with an empty environment and an isolated DB.
set -eu
pg_ctlcluster 15 main start
redis-server --bind 127.0.0.1 --daemonize yes --save "" --appendonly no
export DATABASE_URL='postgresql://root@localhost/krik_test?host=/var/run/postgresql'
export REDIS_URL=redis://127.0.0.1:6379
export CHROME_PATH=/usr/bin/chromium
export WEB_CONCURRENCY=2
touch .env
node scripts/setup-push.mjs
node --env-file=.env dist/serve.js > /tmp/match-test.log 2>&1 &
pid=$!
trap 'kill "$pid" || true; wait "$pid" || true; redis-cli shutdown nosave; pg_ctlcluster 15 main stop; rm -f .env /tmp/match-test.log' EXIT
node --input-type=module -e '
  for (let i=0;i<60;i++){
    const r=await fetch("http://127.0.0.1:3100/api/ready").catch(()=>null);
    if (r?.ok) process.exit(0);
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  process.exit(1)'
node scripts/create-test-fan.mjs >/dev/null
echo "PASS: generated fan signup, login and logout"
result=0
for check in ui offline voice alerts pick; do
  echo "Browser test: $check"
  node scripts/$check-check.mjs || result=1
done
exit "$result"
