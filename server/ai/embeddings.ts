import { AppError } from '../utils/errors.ts';
import { EMBEDDING_MODEL, getGeminiClient, mapGeminiError } from './client.ts';

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const results = await generateEmbeddingsBatch([text]);
  return results[0];
}

export async function generateEmbeddingsBatch(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();

  const BATCH_SIZE = 20;
  const allVectors: number[][] = [];

  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    let attempt = 0;
    let lastError: unknown;

    while (attempt < 3) {
      try {
        // Multimodal Gemini embedding models (such as gemini-embedding-2) merge bare string[]
        // into a single Content object inside the SDK unless each chunk is wrapped as a Content.
        const contentBatch = batch.map((text) => ({
          role: 'user',
          parts: [{ text }],
        }));

        const result = await ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: contentBatch,
        });

        const embeddings = result.embeddings;
        if (!embeddings || embeddings.length !== batch.length) {
          throw new AppError(
            'Embedding service returned an incomplete vector batch.',
            502,
            'EMBEDDING_INCOMPLETE'
          );
        }

        for (const emb of embeddings) {
          if (!emb.values || emb.values.length === 0) {
            throw new AppError('Embedding service returned an empty vector.', 502, 'EMPTY_EMBEDDING');
          }
          allVectors.push(emb.values);
        }
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        attempt += 1;
        if (attempt < 3) {
          await sleep(400 * Math.pow(2, attempt));
        }
      }
    }

    if (lastError) {
      throw mapGeminiError(lastError);
    }
  }

  return allVectors;
}
