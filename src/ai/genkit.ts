import {genkit} from 'genkit';
import {googleAI} from '@genkit-ai/google-genai';

export const ai = genkit({
  plugins: [googleAI()],
  model: 'googleai/gemini-2.5-flash',
});

/**
 * Genkit throws a FAILED_PRECONDITION error at call time when no API key is
 * present. The flows check this flag first so a missing key degrades into a
 * friendly message instead of a 500 error in the logs.
 */
export const isAiConfigured = Boolean(
  process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
);

export const AI_NOT_CONFIGURED_MESSAGE =
  "L'assistant IA n'est pas encore activé sur ce serveur. Veuillez réessayer plus tard.";
