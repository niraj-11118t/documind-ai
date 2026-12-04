import type { ExtractedPage } from './extractor.ts';

export interface ChunkingOptions {
  chunkSizeTokens?: number;
  chunkOverlapTokens?: number;
}

export interface DocumentChunkRecord {
  chunkId: string;
  documentId: string;
  ownerUid: string;
  chunkIndex: number;
  pageNumber: number;
  chunkText: string;
  createdAt: string;
}

// ~4 characters per token for English prose; configurable via options or env
const CHARS_PER_TOKEN = 4;

export function getDefaultChunkConfig(): Required<ChunkingOptions> {
  const envSize = Number(process.env.DOCUMIND_CHUNK_SIZE);
  const envOverlap = Number(process.env.DOCUMIND_CHUNK_OVERLAP);
  const chunkSizeTokens = Number.isFinite(envSize) && envSize >= 200 && envSize <= 2000 ? envSize : 800;
  const chunkOverlapTokens = Number.isFinite(envOverlap) && envOverlap >= 0 && envOverlap <= 500 ? envOverlap : 150;
  return { chunkSizeTokens, chunkOverlapTokens };
}

function splitSegmentIntoChunks(text: string, maxChars: number, overlapChars: number): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + maxChars, normalized.length);

    // Prefer splitting at paragraph or sentence boundaries when not at EOF
    if (end < normalized.length) {
      const slice = normalized.slice(start, end);
      const lastParagraph = slice.lastIndexOf('\n\n');
      const lastSentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '));
      const lastSpace = slice.lastIndexOf(' ');

      if (lastParagraph > maxChars * 0.5) {
        end = start + lastParagraph + 2;
      } else if (lastSentence > maxChars * 0.5) {
        end = start + lastSentence + 2;
      } else if (lastSpace > maxChars * 0.5) {
        end = start + lastSpace + 1;
      }
    }

    const piece = normalized.slice(start, end).trim();
    if (piece) {
      chunks.push(piece);
    }

    if (end >= normalized.length) break;
    const nextStart = Math.max(start + 1, end - overlapChars);
    start = nextStart;
  }

  return chunks;
}

export function chunkExtractedPages(
  documentId: string,
  ownerUid: string,
  pages: ExtractedPage[],
  options?: ChunkingOptions
): DocumentChunkRecord[] {
  const defaults = getDefaultChunkConfig();
  const chunkSizeTokens = Math.min(2000, Math.max(200, options?.chunkSizeTokens ?? defaults.chunkSizeTokens));
  const chunkOverlapTokens = Math.min(
    Math.floor(chunkSizeTokens * 0.5),
    Math.max(0, options?.chunkOverlapTokens ?? defaults.chunkOverlapTokens)
  );

  const maxChars = chunkSizeTokens * CHARS_PER_TOKEN;
  const overlapChars = chunkOverlapTokens * CHARS_PER_TOKEN;
  const createdAt = new Date().toISOString();
  const chunks: DocumentChunkRecord[] = [];
  let chunkIndex = 0;

  for (const page of pages) {
    const pageChunks = splitSegmentIntoChunks(page.text, maxChars, overlapChars);
    for (const chunkText of pageChunks) {
      chunks.push({
        chunkId: `${documentId}_c${chunkIndex}`,
        documentId,
        ownerUid,
        chunkIndex,
        pageNumber: page.pageNumber,
        chunkText,
        createdAt,
      });
      chunkIndex += 1;
    }
  }

  return chunks;
}
