import {genkit} from 'genkit';
import {googleAI} from '@genkit-ai/google-genai';
import {openAICompatible} from '@genkit-ai/compat-oai';
import {xAI} from '@genkit-ai/compat-oai/xai';

/**
 * The app talks to several model providers so a quota error, an overloaded
 * model or a retired model on one provider does not take the assistant down.
 *
 * Free tiers used here (no credit card at the time of writing):
 * - Google AI Studio: GEMINI_API_KEY
 * - Groq: GROQ_API_KEY       (OpenAI-compatible, 30 req/min, 1000 req/day)
 * - OpenRouter: OPENROUTER_API_KEY (`:free` models, 20 req/min, 50 req/day)
 * - xAI / Grok: XAI_API_KEY (paid only, no free tier)
 *
 * A provider is only registered when its key is present, so the chain degrades
 * to whatever is configured instead of failing at startup.
 */
const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const groqKey = process.env.GROQ_API_KEY;
const openRouterKey = process.env.OPENROUTER_API_KEY;
const xaiKey = process.env.XAI_API_KEY;

export const AI_MODELS: string[] = [
  ...(geminiKey
    ? [
        'googleai/gemini-3.5-flash-lite',
        'googleai/gemini-3.1-flash-lite',
        'googleai/gemini-3.5-flash',
      ]
    : []),
  // Groq model ids already contain a slash, the provider prefix comes first.
  ...(groqKey ? ['groq/openai/gpt-oss-120b', 'groq/qwen/qwen3.8-27b'] : []),
  ...(openRouterKey
    ? [
        'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
        'openrouter/google/gemma-4-31b-it:free',
      ]
    : []),
  ...(xaiKey ? ['xai/grok-4.3'] : []),
];

export const ai = genkit({
  plugins: [
    ...(geminiKey ? [googleAI()] : []),
    ...(groqKey
      ? [
          openAICompatible({
            name: 'groq',
            baseURL: 'https://api.groq.com/openai/v1',
            apiKey: groqKey,
          }),
        ]
      : []),
    ...(openRouterKey
      ? [
          openAICompatible({
            name: 'openrouter',
            baseURL: 'https://openrouter.ai/api/v1',
            apiKey: openRouterKey,
          }),
        ]
      : []),
    ...(xaiKey ? [xAI({apiKey: xaiKey})] : []),
  ],
  model: AI_MODELS[0],
});

/**
 * Without any key, Genkit throws a FAILED_PRECONDITION error at call time. The
 * flows check this flag first so a missing key degrades into a friendly
 * message instead of a 500 error in the logs.
 */
export const isAiConfigured = AI_MODELS.length > 0;

export const AI_NOT_CONFIGURED_MESSAGE =
  "L'assistant IA n'est pas encore activé sur ce serveur. Veuillez réessayer plus tard.";

export const AI_BUSY_MESSAGE =
  "L'assistant IA est momentanément surchargé. Merci de réessayer dans quelques instants.";

/** Errors worth retrying on the same model or on another provider. */
const TRANSIENT_ERROR =
  /\b(429|500|502|503|504)\b|high demand|overload|UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|rate limit/i;

export function isAiTransient(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return TRANSIENT_ERROR.test(message);
}

const ATTEMPTS_PER_MODEL = 2;
const RETRY_DELAY_MS = 600;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Runs `run` with each model of the chain until one answers. Transient errors
 * (overload, rate limit) are retried once on the same model, then the chain
 * moves to the next provider. Every attempt is logged so a dead provider or a
 * wrong model id shows up in the server logs.
 */
export async function withModelFallback<T>(
  run: (model: string) => Promise<T>,
  models: string[] = AI_MODELS
): Promise<T> {
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
      try {
        return await run(model);
      } catch (error) {
        lastError = error;
        const message = (error as Error).message?.split('\n')[0] ?? String(error);
        console.warn(`AI model ${model} failed (attempt ${attempt}/${ATTEMPTS_PER_MODEL}):`, message);

        if (!isAiTransient(error)) break;
        if (attempt < ATTEMPTS_PER_MODEL) await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  throw lastError ?? new Error('No AI model is configured.');
}
