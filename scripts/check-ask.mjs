import { classify } from '../dist/ask.js';
import { ProviderError } from '../dist/gemini.js';
try {
  const result = await classify('Who is the top scorer in this match?');
  if (result.intent !== 'top' || result.scope !== 'match') throw Error();
  console.log('PASS Gemini classification', result);
} catch (error) {
  console.error(
    error instanceof ProviderError
      ? error.message
      : 'Check Gemini key, model and classification response.',
  );
  process.exitCode = 1;
}
