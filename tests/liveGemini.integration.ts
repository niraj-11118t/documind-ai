import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { generateEmbedding } from '../server/ai/embeddings.ts';
import { answerQuestionWithRag } from '../server/ai/rag.ts';
import { SqliteVectorStore } from '../server/database/vectorStore.ts';

const hasLiveKey = Boolean(
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
);

describe.skipIf(!hasLiveKey)('Live Gemini API Integration Tests', () => {
  it('generates real embeddings via gemini-embedding-2 and answers grounded RAG questions via gemini-4-hydrogen', async () => {
    const text = 'DocuMind AI achieved 99.4% citation accuracy across 1,200 enterprise PDFs in Q3 2026.';
    const vec = await generateEmbedding(text);
    expect(vec.length).toBeGreaterThan(100);

    const store = new SqliteVectorStore(':memory:');
    const now = new Date().toISOString();
    store.saveDocument({
      documentId: 'doc_live_1',
      ownerUid: 'live_tester',
      filename: 'q3_benchmark.txt',
      fileType: 'txt',
      fileSize: text.length,
      pageCount: 1,
      chunkCount: 1,
      storagePath: 'uploads/live_tester/doc_live_1/q3_benchmark.txt',
      sha256Hash: 'live_hash_1234567890',
      processingStatus: 'ready',
      extractionMethod: 'text',
      previewText: text,
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    store.upsertDocumentChunks(
      [
        {
          chunkId: 'doc_live_1_c0',
          documentId: 'doc_live_1',
          ownerUid: 'live_tester',
          chunkIndex: 0,
          pageNumber: 1,
          chunkText: text,
          createdAt: now,
        },
      ],
      [vec]
    );

    const rag = await answerQuestionWithRag({
      ownerUid: 'live_tester',
      question: 'What citation accuracy did DocuMind AI achieve in Q3 2026?',
      documentIds: ['doc_live_1'],
      vectorStore: store,
    });

    expect(rag.sufficientEvidence).toBe(true);
    expect(rag.answer).toContain('99.4%');
    expect(rag.citations.length).toBeGreaterThan(0);
    expect(rag.citations[0].pageNumber).toBe(1);
  }, 30000);
});
