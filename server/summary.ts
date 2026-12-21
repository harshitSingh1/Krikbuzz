import type { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { teams } from './cricket.js';
import { gemini, ProviderError } from './gemini.js';
import { modelName, remember } from './cached.js';

type Event = {
  bat_runs: number;
  extras: number;
  over_no: number;
  batter_id: string;
  score_after: {
    finished: boolean;
    runs: number;
    wickets: number;
    overs: string;
    result: string | null;
  };
};
export function report(events: Event[], innings: number) {
  const end = events.at(-1)?.score_after;
  if (!end?.finished) throw Error('Innings still open');
  const batting = new Map<string, number>(),
    overs = new Map<number, number>();
  let boundaries = 0,
    extras = 0;
  for (const b of events) {
    batting.set(b.batter_id, (batting.get(b.batter_id) ?? 0) + b.bat_runs);
    overs.set(b.over_no, (overs.get(b.over_no) ?? 0) + b.bat_runs + b.extras);
    if (b.bat_runs === 4 || b.bat_runs === 6) boundaries++;
    extras += b.extras;
  }
  const [over, total] = [...overs].sort((a, b) => b[1] - a[1])[0];
  const high = Math.max(...batting.values());
  const leaders = [...batting]
    .filter(([, n]) => n === high)
    .map(([name]) => name);
  const facts: Record<string, string> = {
    finish:
      teams[innings - 1] +
      ' finished on ' +
      end.runs +
      '/' +
      end.wickets +
      ' in ' +
      end.overs +
      ' ov. ' +
      (end.result ? end.result + '.' : 'Target ' + (end.runs + 1) + '.'),
    batting: high
      ? leaders.join(' and ') +
        ' ' +
        (leaders.length > 1
          ? 'shared the lead on ' + high + ' each.'
          : 'top-scored with ' + high + '.')
      : 'No runs came off the bat.',
    over:
      'Over ' +
      over +
      ' yielded ' +
      total +
      ' ' +
      (total === 1 ? 'run' : 'runs') +
      '.',
  };
  if (boundaries)
    facts.boundaries =
      boundaries + (boundaries === 1 ? ' boundary.' : ' boundaries.');
  if (extras) facts.extras = extras + (extras === 1 ? ' extra.' : ' extras.');
  // Only categorical inputs are sent. All figures come from this innings.
  const profile = {
    phase: innings === 1 ? 'setting target' : 'chase',
    wickets: end.wickets >= 5 ? 'five or more' : 'under five',
    boundaryHeavy: boundaries >= 5,
    choices: Object.keys(facts),
  };
  return { facts, profile };
}
type Profile = ReturnType<typeof report>['profile'];
export async function selectHighlights(profile: Profile) {
  const key = process.env.GEMINI_API_KEY?.trim(),
    model = modelName();
  if (!key || !/^[-a-zA-Z0-9._]+$/.test(model))
    throw Error('Missing Gemini configuration');
  const choices = profile.choices.filter((k) => k !== 'finish');
  const field = { type: 'string', enum: choices };
  const response = await gemini(
    'https://generativelanguage.googleapis.com/v1beta/models/' +
      model +
      ':generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text:
                  'Edit a three-highlight cricket recap. The final score is already first. Pick two DIFFERENT additional highlight types in order of interest from the allowed choices for this innings profile. ' +
                  JSON.stringify(profile),
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            required: ['second', 'third'],
            properties: { second: field, third: field },
          },
        },
      }),
    },
    8000,
  );
  const c = (await response.json()).candidates?.[0];
  if (c?.finishReason !== 'STOP') throw Error('Incomplete selection');
  const result = JSON.parse(
    c.content.parts
      .filter((p: { thought?: boolean }) => !p.thought)
      .map((p: { text: string }) => p.text)
      .join(''),
  );
  return ['finish', result.second, result.third] as string[];
}
export function validate(profile: Profile, ids: string[]) {
  if (
    !Array.isArray(ids) ||
    ids.length !== 3 ||
    ids[0] !== 'finish' ||
    new Set(ids).size !== 3 ||
    ids.some((id) => !profile.choices.includes(id))
  )
    throw Error('Invalid highlight selection');
}
export async function summarizeNext(
  pool: Pool,
  id: string,
  select = selectHighlights,
) {
  const {
    rows: [job],
  } = await pool.query(
    `WITH due AS (
 SELECT seq FROM jobs WHERE kind='summary' AND match_id=$1 AND
 ((status='pending' AND available_at<=now()) OR (status='running' AND lease_until<=now()))
 ORDER BY available_at,seq LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE jobs j SET status='running',lease_until=now()+interval '25 seconds',attempts=j.attempts+1
 FROM due,balls b WHERE j.kind='summary' AND j.match_id=$1 AND j.seq=due.seq AND b.match_id=j.match_id AND b.seq=j.seq
 RETURNING j.seq,j.attempts,b.cycle,b.innings`,
    [id],
  );
  if (!job) return false;
  const owner = [id, job.seq, job.attempts];
  try {
    const { rows } = await pool.query(
      'SELECT bat_runs,extras,over_no,batter_id,score_after FROM balls WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND seq<=$4 ORDER BY seq',
      [id, job.cycle, job.innings, job.seq],
    );
    const { facts, profile } = report(rows, job.innings);
    const model = modelName(),
      key = 'summary:v1:' + JSON.stringify(profile);
    const {
      rows: [hit],
    } = await pool.query(
      'SELECT output FROM ai_cache WHERE model=$1 AND input_key=$2',
      [model, key],
    );
    const ids: string[] = hit ? hit.output : await select(profile);
    validate(profile, ids);
    if (!hit) await remember(pool, model, key, ids);
    await pool.query(
      `WITH owned AS (UPDATE jobs SET status='done',lease_until=NULL
   WHERE kind='summary' AND match_id=$1 AND seq=$2 AND attempts=$3 AND status='running' RETURNING match_id)
   INSERT INTO summaries(match_id,cycle,innings,highlights,model,cache_hit)
   SELECT match_id,$4,$5,$6,$7,$8 FROM owned ON CONFLICT DO NOTHING`,
      [
        ...owner,
        job.cycle,
        job.innings,
        JSON.stringify(ids.map((k) => facts[k])),
        model,
        !!hit,
      ],
    );
    return true;
  } catch (e) {
    const seconds = Math.max(
      e instanceof ProviderError && e.status === 429 ? 60 : 10,
      e instanceof ProviderError ? e.retryMs / 1000 : 0,
      Math.min(600, 5 * 2 ** Math.min(job.attempts, 7)),
    );
    await pool.query(
      `UPDATE jobs SET status='pending',lease_until=NULL,available_at=now()+$4*interval '1 second'
   WHERE kind='summary' AND match_id=$1 AND seq=$2 AND attempts=$3 AND status='running'`,
      [...owner, seconds],
    );
    throw e;
  }
}
export function startSummaries(app: FastifyInstance, pool: Pool) {
  if (
    process.env.ENABLE_AI_COMMENTARY !== 'true' ||
    !process.env.GEMINI_API_KEY?.trim()
  )
    return;
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void summarizeNext(pool, 'demo')
      .catch((e) =>
        app.log.warn(
          { status: e instanceof ProviderError ? e.status : undefined },
          'Innings recap delayed',
        ),
      )
      .finally(() => {
        busy = false;
      });
  }, 1000);
  app.addHook('onClose', async () => {
    clearInterval(timer);
  });
}
export function summaryRoute(app: FastifyInstance, pool: Pool) {
  app.get('/api/matches/demo/summaries', async () => {
    const { rows } = await pool.query(
      `SELECT cycle,innings,highlights,model,cache_hit AS "cacheHit" FROM summaries WHERE match_id='demo' ORDER BY cycle DESC,innings DESC LIMIT 2`,
    );
    return { summaries: rows };
  });
}
