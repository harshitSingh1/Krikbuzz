import {enabled} from './commentary.js';
import {settle} from './picks.js';
import type {Pool} from 'pg';
import {advance,opening,randomDelivery} from './cricket.js';
import type {Outcome} from './cricket.js';

export async function tick(pool:Pool, id='demo', delivery?:Outcome, manual=false) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const {rows:[row]} = await c.query(
      manual ? 'SELECT * FROM matches WHERE id=$1 FOR UPDATE'
             : 'SELECT * FROM matches WHERE id=$1 AND next_due_at<=clock_timestamp() FOR UPDATE SKIP LOCKED' ,[id]);
    if (!row) {
      await c.query('ROLLBACK');
      return false;
    }
    const seq = Number(row.last_seq)+1;
    const b = advance({cycle:row.cycle,innings:row.innings,
      score: seq===1 ? opening() : row.score}, delivery ?? randomDelivery());
    const key = [id,b.cycle,b.innings,b.over];
    // first_seq is set even if the over opens with an illegal delivery.
    await c.query(`INSERT INTO overs(match_id,cycle,innings,over_no,first_seq,last_seq,total,status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (match_id,cycle,innings,over_no) DO UPDATE SET
        first_seq=COALESCE(overs.first_seq,excluded.first_seq),last_seq=excluded.last_seq,
        total=excluded.total,status=excluded.status`,
      [...key,seq,b.overEnded?seq:null,b.score.overRuns,b.overEnded?'closed':'started']);
    if (b.overEnded) {
      await settle(c,id,b.cycle,b.innings,b.over,b.score.overRuns);
      if (b.score.finished) {
        await c.query(`UPDATE overs SET status='cancelled'
          WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no>$4 AND status='open'`,key);
      }
    }
    const {rows:[ball]} = await c.query(`INSERT INTO balls(match_id,cycle,innings,over_no,seq,
      delivery_in_over,batter_id,bowler_id,kind,bat_runs,extras,wicket,score_after)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING created_at`,
      [...key,seq,b.deliveryInOver,b.batter,b.bowler,b.kind,b.batRuns,b.extras,b.wicket,b.score]);
    if (id==='demo' && b.wicket) {
      await c.query(`INSERT INTO wicket_queue(subscriber,match_id,seq)
        SELECT id,$1,$2 FROM wicket_subscriptions WHERE expires_at>now() FOR KEY SHARE`,[id,seq]);
    }
    if (id==='demo' && enabled()) {
      await c.query("INSERT INTO jobs(kind,match_id,seq) VALUES ('commentary',$1,$2)",[id,seq]);
      if (b.score.finished) await c.query("INSERT INTO jobs(kind,match_id,seq) VALUES ('summary',$1,$2)",[id,seq]);
    }
    await c.query(`UPDATE matches SET cycle=$2,innings=$3,last_seq=$4,score=$5,
      next_due_at=$6::timestamptz + interval '2400 milliseconds' WHERE id=$1`,
      [id,b.cycle,b.innings,seq,b.score,ball.created_at]);
    await c.query('COMMIT');
    return true;
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally { c.release(); }
}

export function simulate(pool:Pool, wake:()=>void) {
  let stopped=false;
  let timer:NodeJS.Timeout;
  async function run() {
    try { if (await tick(pool)) wake(); }
    catch (error) { console.error('Tick failed', (error as NodeJS.ErrnoException).code); }
    if (!stopped) timer=setTimeout(run,100);
  }
  void run();
  return () => { stopped=true; clearTimeout(timer); };
}
