import { generateBatch } from '../dist/commentary.js';
import { ProviderError } from '../dist/gemini.js';
try {
  const ball = {
    batter_id: 'Delhi Comets #1',
    bowler_id: 'Mumbai Tides #7',
    kind: 'legal',
    bat_runs: 4,
    extras: 0,
    wicket: false,
  };
  const results = await generateBatch([
    ball,
    { ...ball, bat_runs: 0, kind: 'wide', extras: 1 },
    { ...ball, bat_runs: 0, wicket: true },
    ...[0, 1, 2, 3, 6].map(bat_runs => ({ ...ball, bat_runs })),
  ]);
  for (const result of results) console.log('PASS', result.model, result.line);
} catch (error) {
  console.error(
    error instanceof ProviderError
      ? error.message
      : 'Check failed. Verify GEMINI_API_KEY, AI_MODEL and model response.',
  );
  process.exitCode = 1;
}
