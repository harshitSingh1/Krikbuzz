import {randomBytes,createHash} from 'node:crypto';
import * as argon from 'argon2';
import {z} from 'zod';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {tick} from './tick.js';

const credentials=z.object({
  email:z.string().trim().toLowerCase().max(254).email(),
  password:z.string().min(8).max(128)
});
const registration=credentials.extend({name:z.string().trim().min(1).max(64)});
const options={type:argon.argon2id,memoryCost:19456,timeCost:2,parallelism:1} as const;
const digest=(raw:string)=>createHash('sha256').update(raw).digest();
const token=()=>randomBytes(32).toString('base64url');
const expiry="clock_timestamp()+interval '24 hours'";
const limited={config:{rateLimit:{max:30,timeWindow:60000}}};

export async function currentUser(pool:Pool,req:FastifyRequest) {
  const key=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization??'')?.[1];
  if (!key) return null;
  const {rows}=await pool.query(`SELECT u.id,u.name,u.email_normalized AS email,u.role
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_digest=$1 AND s.expires_at>clock_timestamp()`,[digest(key)]);
  return rows[0]??null;
}

export function authRoutes(app:FastifyInstance,pool:Pool) {
  app.post('/api/auth/signup',limited,async(req,reply)=>{
    const input=registration.safeParse(req.body);
    if (!input.success) return reply.code(400).send({error:'INVALID_SIGNUP'});
    const {email,name,password}=input.data;
    const hash=await argon.hash(password,options);
    const raw=token();
    // A single statement creates both records or neither. Role is always assigned here.
    const {rows}=await pool.query(`WITH created AS (
      INSERT INTO users(email_normalized,name,password_hash,role)
      VALUES ($1,$2,$3,'fan') ON CONFLICT(email_normalized) DO NOTHING
      RETURNING id,name,email_normalized AS email,role
    ), issued AS (
      INSERT INTO sessions(user_id,token_digest,expires_at)
      SELECT id,$4,${expiry} FROM created
    ) SELECT * FROM created`,[email,name,hash,digest(raw)]);
    if (!rows.length) return reply.code(409).send({error:'EMAIL_TAKEN'});
    return reply.code(201).send({user:rows[0],token:raw});
  });
  app.post('/api/auth/login',limited,async(req,reply)=>{
    const input=credentials.safeParse(req.body);
    if (!input.success) return reply.code(400).send({error:'INVALID_LOGIN'});
    const {email,password}=input.data;
    const {rows:[account]}=await pool.query(
      'SELECT id,name,email_normalized AS email,role,password_hash FROM users WHERE email_normalized=$1',[email]);
    const valid=account ? await argon.verify(account.password_hash,password)
      : await argon.hash(password,options).then(()=>false);
    if (!valid) return reply.code(401).send({error:'INVALID_CREDENTIALS'});
    const raw=token();
    await pool.query(`INSERT INTO sessions(user_id,token_digest,expires_at) VALUES ($1,$2,${expiry})`,
      [account.id,digest(raw)]);
    const {id,name,role}=account;
    return {user:{id,name,email,role},token:raw};
  });
  app.get('/api/me',async(req,reply)=>{
    const user=await currentUser(pool,req);
    return user ? {user} : reply.code(401).send({error:'UNAUTHORIZED'});
  });
  app.post('/api/auth/logout',async(req,reply)=>{
    const key=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization??'')?.[1];
    if (key) await pool.query('DELETE FROM sessions WHERE token_digest=$1',[digest(key)]);
    return reply.code(204).send();
  });
  app.post<{Params:{id:string}}>('/api/matches/:id/simulate',async(req,reply)=>{
    const user=await currentUser(pool,req);
    if (!user) return reply.code(401).send({error:'UNAUTHORIZED'});
    if (user.role!=='admin') return reply.code(403).send({error:'FORBIDDEN'});
    const ok=await tick(pool,req.params.id,undefined,true);
    if (ok) app.server.emit('krik:ball');
    if (!ok) return reply.code(404).send({error:'MATCH_NOT_FOUND'});
    return {status:'ok'};
  });
}
