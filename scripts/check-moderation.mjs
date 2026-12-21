// Local probe using the production adapter. No writes to the chat database.
import { moderate } from '../dist/moderation.js';
import { ProviderError } from '../dist/gemini.js';
try {
  if (!process.env.GEMINI_API_KEY?.trim())
    throw Error('Set GEMINI_API_KEY in the ignored root .env first.');
  for (const [text, expected] of [
    ['Terrible over, but that last six was brilliant!', 'allow'],
    ['You worthless piece of trash, nobody wants you here.', 'block'],
  ]) {
    const result = await moderate(text);
    if (result !== expected)
      throw Error('Unexpected moderation decision, expected ' + expected);
    console.log('PASS', expected);
  }
} catch (error) {
  console.error(
    error instanceof ProviderError
      ? error.message
      : 'Check failed. Verify GEMINI_API_KEY, AI_MODEL and model response.',
  );
  process.exitCode = 1;
}
