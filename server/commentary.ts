import { gemini, ProviderError } from './gemini.js';
import type { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';

export type Delivery = {
  kind: string;
  bat_runs: number;
  extras: number;
  wicket: boolean;
  batter_id: string;
  bowler_id: string;
};
export type Line = { matchId: string; ballSeq: number; line: string };
type Generate = (ball: Delivery) => Promise<{ line: string; model: string }>;
export const enabled = () => process.env.ENABLE_AI_COMMENTARY === 'true';

// The model combines a call, subject and action. Only event-compatible
// fragments are accepted, and player labels are substituted from the DB.
export function vocabulary(b: Delivery) {
  if (b.wicket)
    return [
      ['Bowled!', 'Wicket!', 'Gone!'],
      ['{bowler}'],
      ['bowls {batter}.', 'gets the wicket of {batter}.'],
    ];
  if (b.kind === 'wide')
    return [
      ['Wide!', 'One extra.'],
      ['{bowler}'],
      ['sends down a wide.', 'concedes a wide.'],
    ];
  if (b.kind === 'no_ball')
    return [
      ['No-ball!', 'One extra.'],
      ['{bowler}'],
      ['delivers a no-ball.', 'concedes a no-ball.'],
    ];
  switch (b.bat_runs) {
    case 0:
      return [
        ['Dot ball.', 'No run.', 'Nothing there.'],
        ['{bowler}'],
        ['keeps {batter} scoreless this ball.', 'gives nothing away.'],
      ];
    case 1:
      return [
        ['One run.', 'Just a single.'],
        ['{batter}'],
        ['takes a single.', 'rotates the strike.', 'adds one to the total.'],
      ];
    case 2:
      return [
        ['Two runs!', 'A pair of runs.'],
        ['{batter}'],
        ['picks up two.', 'adds two to the total.'],
      ];
    case 3:
      return [
        ['Three runs!', 'A triple!'],
        ['{batter}'],
        ['collects three.', 'adds three to the total.'],
      ];
    case 4:
      return [
        ['Four!', 'Boundary!', 'What a hit!'],
        ['{batter}'],
        ['finds the boundary for four.', 'adds four to the total.'],
      ];
    case 6:
      return [
        ['Six!', 'Maximum!', 'What a hit!'],
        ['{batter}'],
        ['clears the rope for six.', 'adds six to the total.'],
      ];
    default:
      throw Error('Unsupported delivery');
  }
}

export const generateLine: Generate = async (b) => {
  const model = process.env.AI_MODEL || 'gemini-3.1-flash-lite';
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || !/^[-a-zA-Z0-9._]+$/.test(model))
    throw Error('Missing Gemini configuration');
  const [calls, subjects, actions] = vocabulary(b);
  const choices = { call: ['', ...calls], subject: subjects, action: actions };
  const fields = Object.entries(choices).map(([k, values]) => [
    k,
    { type: 'string', enum: values },
  ]);
  const response = await gemini(
    'https://generativelanguage.googleapis.com/v1beta/models/' +
      model +
      ':generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'Compose one concise cricket radio commentary line for this single delivery. Use the supplied vocabulary. Avoid repeating the same fact. Choose an empty call when appropriate. Preserve player placeholders.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: JSON.stringify({
                  kind: b.kind,
                  batRuns: b.bat_runs,
                  extras: b.extras,
                  wicket: b.wicket,
                }),
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            required: Object.keys(choices),
            properties: Object.fromEntries(fields),
          },
        },
      }),
    },
    8000,
  );
  const candidate = (await response.json()).candidates?.[0];
  if (candidate?.finishReason !== 'STOP') throw Error('Incomplete commentary');
  const value = JSON.parse(
    candidate.content.parts
      .filter((p: { thought?: boolean }) => !p.thought)
      .map((p: { text: string }) => p.text)
      .join(''),
  );
  const parts = Object.entries(choices).map(([k, allowed]) => {
    if (!allowed.includes(value[k])) throw Error('Unsupported commentary');
    return value[k] as string;
  });
  const line = parts
    .filter(Boolean)
    .join(' ')
    .replaceAll('{batter}', b.batter_id)
    .replaceAll('{bowler}', b.bowler_id);
  return { line, model };
};

export async function processOne(
  pool: Pool,
  id: string,
  generate: Generate,
  notify: (line: Line) => void,
) {
  // One atomic claim. Its attempt number fences off stale workers after lease expiry.
  const {
    rows: [job],
  } = await pool.query(
    `WITH due AS (
    SELECT seq FROM jobs WHERE kind='commentary' AND match_id=$1 AND
    ((status='pending' AND available_at<=now()) OR (status='running' AND lease_until<=now()))
    ORDER BY available_at,seq LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE jobs j SET status='running',lease_until=now()+interval '25 seconds',attempts=j.attempts+1
  FROM due,balls b WHERE j.kind='commentary' AND j.match_id=$1 AND j.seq=due.seq
  AND b.match_id=j.match_id AND b.seq=j.seq
  RETURNING j.seq,j.attempts,b.batter_id,b.bowler_id,b.bat_runs,b.extras,b.kind,b.wicket`,
    [id],
  );
  if (!job) return false;
  const key = [id, job.seq, job.attempts];
  let output;
  try {
    output = await generate(job);
  } catch (error) {
    const delay = Math.min(600, 5 * 2 ** Math.min(job.attempts - 1, 7));
    await pool.query(
      `UPDATE jobs SET status='pending',lease_until=NULL,available_at=now()+$4*interval '1 second'
      WHERE kind='commentary' AND match_id=$1 AND seq=$2 AND attempts=$3 AND status='running'`,
      [...key, delay],
    );
    throw error;
  }
  const saved = await pool.query(
    `WITH owned AS (
    UPDATE jobs SET status='done',lease_until=NULL WHERE kind='commentary' AND match_id=$1
    AND seq=$2 AND attempts=$3 AND status='running' RETURNING match_id,seq
  ) INSERT INTO commentary(match_id,seq,line,model) SELECT match_id,seq,$4,$5 FROM owned ON CONFLICT DO NOTHING`,
    [...key, output.line, output.model],
  );
  if (saved.rowCount)
    notify({ matchId: id, ballSeq: Number(job.seq), line: output.line });
  return true;
}

export function startCommentary(app: FastifyInstance, pool: Pool) {
  if (!enabled()) return;
  if (!process.env.GEMINI_API_KEY?.trim()) {
    app.log.warn('Commentary paused: missing Gemini key');
    return;
  }
  let stopped = false,
    active = 0,
    resume = 0;
  const timer = setInterval(() => {
    if (stopped || active >= 3 || Date.now() < resume) return;
    active++;
    void processOne(pool, 'demo', generateLine, (line) =>
      app.server.emit('krik:line', line),
    )
      .catch((error) => {
        const provider = error instanceof ProviderError ? error : undefined;
        const delay =
          provider?.status === 429
            ? 30000
            : provider?.status === 503
              ? 1000
              : 10000;
        resume = Math.max(
          resume,
          Date.now() + Math.max(delay, provider?.retryMs ?? 0),
        );
        app.log.warn(
          { status: provider?.status, retryInMs: resume - Date.now() },
          'Commentary delayed. Job retained.',
        );
      })
      .finally(() => {
        active--;
      });
  }, 500);
  app.addHook('onClose', async () => {
    stopped = true;
    clearInterval(timer);
  });
}

export function commentaryRoute(app: FastifyInstance, pool: Pool) {
  app.get('/api/matches/demo/commentary', async () => {
    const { rows } =
      await pool.query(`SELECT c.seq AS n,c.line FROM commentary c
      JOIN balls b USING(match_id,seq) JOIN matches m ON m.id=b.match_id AND m.cycle=b.cycle
      WHERE c.match_id='demo' ORDER BY c.seq DESC LIMIT 150`);
    return {
      enabled: enabled(),
      lines: rows.map((r) => ({ ballSeq: Number(r.n), line: r.line })),
    };
  });
}
