import { generateLine } from '../dist/commentary.js';
import { ProviderError } from '../dist/gemini.js';
try {
  const result = await generateLine({
    batter_id: 'Delhi Comets #1',
    bowler_id: 'Mumbai Tides #7',
    kind: 'legal',
    bat_runs: 4,
    extras: 0,
    wicket: false,
  });
  console.log('PASS', result.model, result.line);
} catch (error) {
  console.error(
    error instanceof ProviderError
      ? error.message
      : 'Check failed. Verify GEMINI_API_KEY, AI_MODEL and model response.',
  );
  process.exitCode = 1;
}
