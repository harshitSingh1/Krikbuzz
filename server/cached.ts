import type { Pool } from 'pg';

export const modelName = () => process.env.AI_MODEL || 'gemini-3.1-flash-lite';
export async function remember(
  pool: Pool,
  model: string,
  key: string,
  value: unknown,
) {
  await pool.query(
    'INSERT INTO ai_cache(model,input_key,output) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [model, key, JSON.stringify(value)],
  );
}
