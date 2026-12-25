// Creates one ordinary fan. Keep stdout private. Automated tests discard it.
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const base = process.argv[2] ?? 'http://127.0.0.1:3100';
assert(['http://127.0.0.1:3100', 'https://krikbuzz-live-ybu7.onrender.com'].includes(base),
  'Use the local server or the published demo origin.');
const email = 'fan-' + randomUUID() + '@example.invalid';
const password = randomBytes(18).toString('base64url');
async function post(action, data, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(base + '/api/auth/' + action, {
    method: 'POST', redirect: 'error', headers, body: JSON.stringify(data),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw Error(action + ' returned HTTP ' + res.status);
  if (res.status !== 204) return res.json();
}
const created = await post('signup', { name:'Test Fan', email, password });
assert.equal(created.user.role, 'fan');
await post('logout', {}, created.token);
const login = await post('login', { email, password });
assert.equal(login.user.id, created.user.id);
await post('logout', {}, login.token);
console.log('Sign in at', base, 'with this new test fan. Keep these details private.');
console.log('Email:', email);
console.log('Password:', password);
if (base.startsWith('http://127.')) console.log('Local user ID:', created.user.id);
