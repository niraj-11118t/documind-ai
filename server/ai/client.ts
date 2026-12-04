import { GoogleGenAI } from '@google/genai';
import { AppError } from '../utils/errors.ts';

export const CHAT_MODEL = 'gemini-4-hydrogen';
export const CHAT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const EMBEDDING_MODEL = 'gemini-embedding-2';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AppError(
      'GEMINI_API_KEY is not configured on the server. Please add your Gemini API key in Settings > Secrets.',
      503,
      'MISSING_GEMINI_API_KEY'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function parseGeminiJson<T>(rawText: string | undefined, contextLabel: string): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new AppError(
      `AI model returned an empty response while ${contextLabel}. Please try again.`,
      502,
      'GEMINI_EMPTY_RESPONSE'
    );
  }

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    throw new AppError(
      `AI model returned an invalid response format while ${contextLabel}. Please try again.`,
      502,
      'GEMINI_INVALID_JSON'
    );
  }
}

async function callGenerateWithBackoff(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts: number
) {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isDailyQuota = msg.includes('PerDay') || msg.includes('GenerateRequestsPerDay');
      const isTransient =
        !isDailyQuota &&
        (msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('fetch failed') ||
          msg.includes('ETIMEDOUT'));
      if (!isTransient || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

export async function generateContentWithRetry(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 3
) {
  const ai = getGeminiClient();
  try {
    return await callGenerateWithBackoff(ai, params, maxAttempts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const shouldFallback =
      params.model === CHAT_MODEL &&
      (msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE'));
    if (!shouldFallback) {
      throw err;
    }
    return await callGenerateWithBackoff(
      ai,
      { ...params, model: CHAT_FALLBACK_MODEL },
      Math.min(2, maxAttempts)
    );
  }
}

export function mapGeminiError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const message = err instanceof Error ? err.message : String(err);

  if (message.includes('API_KEY_INVALID') || message.includes('403') || message.includes('PERMISSION_DENIED')) {
    return new AppError(
      'Gemini API authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.',
      502,
      'GEMINI_AUTH_ERROR'
    );
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    if (message.includes('PerDay') || message.includes('GenerateRequestsPerDay')) {
      return new AppError(
        'Free-tier daily Gemini API quota reached (20 requests/day per model). Please select a billing-enabled API key in Settings > Secrets to increase your quota, or try again after the daily reset.',
        429,
        'GEMINI_QUOTA_EXCEEDED'
      );
    }
    return new AppError(
      'Gemini API rate limit reached. Please wait briefly and try again.',
      429,
      'GEMINI_RATE_LIMIT'
    );
  }
  if (message.includes('503') || message.includes('UNAVAILABLE')) {
    return new AppError(
      'The Gemini AI service is temporarily busy. Please try again in a moment.',
      503,
      'GEMINI_UNAVAILABLE'
    );
  }
  if (message.includes('NOT_FOUND') || message.includes('404')) {
    return new AppError(
      'Requested Gemini model was not found or is unavailable.',
      502,
      'GEMINI_MODEL_NOT_FOUND'
    );
  }
  if (
    message.includes('fetch failed') ||
    message.includes('ECONNREFUSED') ||
    message.includes('ETIMEDOUT') ||
    message.includes('ENOTFOUND')
  ) {
    return new AppError(
      'Unable to reach the Gemini API due to a network error. Please try again.',
      503,
      'GEMINI_NETWORK_ERROR'
    );
  }
  return new AppError(
    `AI service error: ${message.slice(0, 200)}`,
    502,
    'GEMINI_UPSTREAM_ERROR'
  );
}

