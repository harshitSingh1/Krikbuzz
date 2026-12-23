#!/bin/sh
# Disposable build container only. Never read the deployed credentials.
set -eu
pg_ctlcluster 15 main start
redis-server --bind 127.0.0.1 --daemonize yes --save "" --appendonly no
trap 'redis-cli shutdown nosave; pg_ctlcluster 15 main stop' EXIT
runuser -u postgres -- createuser root
runuser -u postgres -- createdb -O root krik_test
export DATABASE_URL='postgresql://root@localhost/krik_test?host=/var/run/postgresql'
export REDIS_URL=redis://127.0.0.1:6379
export ENABLE_AI_COMMENTARY=false
node dist/migrate.js
node node_modules/vitest/vitest.mjs run --maxWorkers=1
node scripts/cluster-check.mjs
