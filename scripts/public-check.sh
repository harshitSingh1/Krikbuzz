#!/bin/sh
# Only run on explicit opt-in, against an already running deployment.
set -eu
origin="$1"
node -e 'const u=new URL(process.argv[1]); if (u.protocol!=="https:" || u.origin!==process.argv[1]) process.exit(1)' "$origin"
node scripts/live-check.mjs "$origin" 20
node scripts/release-check.mjs "$origin"
node scripts/hubs-check.mjs "$origin"
