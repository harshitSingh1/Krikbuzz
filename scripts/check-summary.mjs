import { selectHighlights, validate } from '../dist/summary.js';
import { ProviderError } from '../dist/gemini.js';
const profile = {
  phase: 'setting target',
  wickets: 'under five',
  boundaryHeavy: true,
  choices: ['finish', 'batting', 'over', 'boundaries', 'extras'],
};
try {
  const ids = await selectHighlights(profile);
  validate(profile, ids);
  console.log('PASS Gemini recap selection', ids);
} catch (e) {
  console.error(
    e instanceof ProviderError
      ? e.message
      : 'Check model configuration and highlight choices.',
  );
  process.exitCode = 1;
}
