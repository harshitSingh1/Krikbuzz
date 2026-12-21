import { generateVAPIDKeys } from 'web-push';
import { readFileSync, appendFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
const env = parseEnv(readFileSync('.env', 'utf8'));
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  console.log('Existing push keys retained.');
} else if ('VAPID_PUBLIC_KEY' in env || 'VAPID_PRIVATE_KEY' in env) {
  throw Error(
    'Incomplete push configuration. Restore the matching key pair first.',
  );
} else {
  const { publicKey, privateKey } = generateVAPIDKeys();
  appendFileSync(
    '.env',
    '\nVAPID_PUBLIC_KEY=' +
      publicKey +
      '\nVAPID_PRIVATE_KEY=' +
      privateKey +
      '\n',
  );
  console.log('Added local push keys to .env. Keep the private key secret.');
}
