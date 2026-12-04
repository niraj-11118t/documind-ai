import { describe, expect, it, vi } from 'vitest';
import { SqliteVectorStore } from '../server/database/vectorStore.ts';

// Mock Gemini client & embeddings so automated tests run deterministically without burning quota
const generateContentMock = vi.fn();
const embedContentMock = vi.fn();

vi.mock('../server/ai/client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/ai/client.ts')>();
  return {
    ...actual,
    CHAT_MODEL: 'gemini-4-hydrogen',
    EMBEDDING_MODEL: 'gemini-embedding-2',
    generateContentWithRetry: (params: unknown) => generateContentMock(params),
    getGeminiClient: () => ({
      models: {
        generateContent: generateContentMock,
        embedContent: embedContentMock,
      },
    }),
  };
});

import { compareDocumentsWithAi } from '../server/ai/compare.ts';
import { generateEmbeddingsBatch } from '../server/ai/embeddings.ts';
import { extractStructuredInformation } from '../server/ai/extract.ts';
import { INSUFFICIENT_EVIDENCE_MESSAGE, answerQuestionWithRag } from '../server/ai/rag.ts';
import { generateDocumentSummary } from '../server/ai/summarize.ts';

function seedStore() {
  const store = new SqliteVectorStore(':memory:');
  const now = new Date().toISOString();

  store.saveDocument({
    documentId: 'doc_1',
    ownerUid: 'u1',
    filename: '2026_budget.pdf',
    fileType: 'pdf',
    fileSize: 4000,
    pageCount: 4,
    chunkCount: 1,
    storagePath: 'uploads/u1/doc_1/2026_budget.pdf',
    sha256Hash: 'hash_doc_1_12345678',
    processingStatus: 'ready',
    extractionMethod: 'native',
    previewText: 'Allocated $2.4M to R&D.',
    usageCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  store.saveDocument({
    documentId: 'doc_2',
    ownerUid: 'u1',
    filename: '2027_budget.pdf',
    fileType: 'pdf',
    fileSize: 4200,
    pageCount: 5,
    chunkCount: 1,
    storagePath: 'uploads/u1/doc_2/2027_budget.pdf',
    sha256Hash: 'hash_doc_2_12345678',
    processingStatus: 'ready',
    extractionMethod: 'native',
    previewText: 'Allocated $3.1M to R&D.',
    usageCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  store.upsertDocumentChunks(
    [
      {
        chunkId: 'doc_1_c0',
        documentId: 'doc_1',
        ownerUid: 'u1',
        chunkIndex: 0,
        pageNumber: 2,
        chunkText: 'In 2026, Acme Corp allocated $2.4M to R&D led by Elena Vance (elena@acme.example).',
        createdAt: now,
      },
    ],
    [[1, 0, 0]]
  );

  store.upsertDocumentChunks(
    [
      {
        chunkId: 'doc_2_c0',
        documentId: 'doc_2',
        ownerUid: 'u1',
        chunkIndex: 0,
        pageNumber: 4,
        chunkText: 'In 2027, Acme Corp increased R&D allocation to $3.1M.',
        createdAt: now,
      },
    ],
    [[0.9, 0.1, 0]]
  );

  return store;
}

describe('RAG, Summarization, Extraction & Comparison (Mocked Gemini)', () => {
  it('returns grounded answer and strips hallucinated document citations', async () => {
    const store = seedStore();
    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0] }] });
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        answer: 'Acme Corp allocated $2.4M to R&D in 2026.',
        sufficientEvidence: true,
        citations: [
          { documentId: 'doc_1', documentName: '2026_budget.pdf', pageNumber: 2, snippet: 'allocated $2.4M to R&D' },
          { documentId: 'fake_doc', documentName: 'invented.pdf', pageNumber: 99, snippet: 'hallucinated' },
        ],
        followUpQuestions: ['Who leads R&D?'],
      }),
    });

    const res = await answerQuestionWithRag({
      ownerUid: 'u1',
      question: 'How much was allocated to R&D in 2026?',
      documentIds: ['doc_1'],
      vectorStore: store,
    });

    expect(res.sufficientEvidence).toBe(true);
    expect(res.citations).toHaveLength(1);
    expect(res.citations[0].documentId).toBe('doc_1');
    expect(res.citations[0].pageNumber).toBe(2);
  });

  it('returns exact insufficient-evidence message when evidence is unavailable', async () => {
    const store = seedStore();
    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [0, 0, 1] }] });

    const res = await answerQuestionWithRag({
      ownerUid: 'u1',
      question: 'What is the weather in Tokyo?',
      documentIds: ['doc_1'],
      vectorStore: store,
    });

    expect(res.sufficientEvidence).toBe(false);
    expect(res.answer).toBe(INSUFFICIENT_EVIDENCE_MESSAGE);
    expect(res.citations).toHaveLength(0);
  });

  it('generates executive summary and structured entity extraction', async () => {
    const store = seedStore();
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        summaryContent: 'Executive overview of the 2026 budget.',
        keyPoints: ['R&D budget is $2.4M (Page 2)'],
        sections: [{ heading: 'Budget', content: 'R&D allocation', pageReferences: [2] }],
        conclusions: ['Maintain R&D focus'],
      }),
    });

    const summary = await generateDocumentSummary({
      ownerUid: 'u1',
      documentId: 'doc_1',
      mode: 'executive',
      vectorStore: store,
    });
    expect(summary.summaryType).toBe('executive');
    expect(summary.keyPoints[0]).toContain('$2.4M');

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        names: [{ value: 'Elena Vance', context: 'R&D Lead', pageNumber: 2 }],
        organizations: [{ value: 'Acme Corp', context: 'Parent company', pageNumber: 2 }],
        dates: [{ value: '2026', context: 'Fiscal year', pageNumber: 2 }],
        financialAmounts: [{ value: '$2.4M', context: 'R&D allocation', pageNumber: 2 }],
        emailAddresses: [{ value: 'elena@acme.example', context: 'Lead contact', pageNumber: 2 }],
        contactDetails: [],
        statistics: [],
        actionItems: [],
        decisions: [],
        keyStatements: [],
      }),
    });

    const extracted = await extractStructuredInformation({
      ownerUid: 'u1',
      documentId: 'doc_1',
      vectorStore: store,
    });
    expect(extracted.totalItems).toBe(5);
    expect(extracted.payload.financialAmounts[0].pageNumber).toBe(2);
  });

  it('compares multiple documents independently with verified source references', async () => {
    const store = seedStore();
    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0] }] });
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        overview: 'R&D allocation grew from $2.4M to $3.1M.',
        similarities: [],
        differences: [
          {
            title: 'R&D Budget Increase',
            detail: 'Increased by $0.7M between 2026 and 2027.',
            sources: [
              { documentId: 'doc_1', documentName: '2026_budget.pdf', pageNumber: 2, evidence: '$2.4M to R&D' },
              { documentId: 'doc_2', documentName: '2027_budget.pdf', pageNumber: 4, evidence: '$3.1M' },
            ],
          },
        ],
        contradictions: [],
        statisticChanges: [],
        conclusionDifferences: [],
        missingInformation: [],
        recommendationChanges: [],
      }),
    });

    const cmp = await compareDocumentsWithAi({
      ownerUid: 'u1',
      documentIds: ['doc_1', 'doc_2'],
      query: 'Compare R&D budgets',
      vectorStore: store,
    });

    expect(cmp.result.differences).toHaveLength(1);
    expect(cmp.result.differences[0].sources).toHaveLength(2);
  });

  it('rejects empty or invalid Gemini JSON output instead of fabricating answers', async () => {
    const store = seedStore();
    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0] }] });
    generateContentMock.mockResolvedValueOnce({ text: '' });

    await expect(
      answerQuestionWithRag({
        ownerUid: 'u1',
        question: 'How much was allocated to R&D?',
        documentIds: ['doc_1'],
        vectorStore: store,
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'GEMINI_EMPTY_RESPONSE' });

    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0] }] });
    generateContentMock.mockResolvedValueOnce({ text: 'not valid json {' });

    await expect(
      answerQuestionWithRag({
        ownerUid: 'u1',
        question: 'How much was allocated to R&D?',
        documentIds: ['doc_1'],
        vectorStore: store,
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'GEMINI_INVALID_JSON' });
  });

  it('parses markdown-fenced JSON from Gemini cleanly', async () => {
    const store = seedStore();
    embedContentMock.mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0] }] });
    generateContentMock.mockResolvedValueOnce({
      text: '```json\n{"answer":"$2.4M was allocated.","sufficientEvidence":true,"citations":[{"documentId":"doc_1","documentName":"2026_budget.pdf","pageNumber":2,"snippet":"$2.4M to R&D"}],"followUpQuestions":[]}\n```',
    });

    const res = await answerQuestionWithRag({
      ownerUid: 'u1',
      question: 'How much was allocated to R&D?',
      documentIds: ['doc_1'],
      vectorStore: store,
    });

    expect(res.sufficientEvidence).toBe(true);
    expect(res.answer).toBe('$2.4M was allocated.');
    expect(res.citations).toHaveLength(1);
  });

  it('sends separate Content objects per chunk in generateEmbeddingsBatch for multi-chunk documents', async () => {
    embedContentMock.mockResolvedValueOnce({
      embeddings: [
        { values: [0.1, 0.2] },
        { values: [0.3, 0.4] },
        { values: [0.5, 0.6] },
      ],
    });

    const vectors = await generateEmbeddingsBatch(['chunk one', 'chunk two', 'chunk three']);
    expect(vectors).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
      [0.5, 0.6],
    ]);

    const lastCall = embedContentMock.mock.calls.at(-1)?.[0];
    expect(Array.isArray(lastCall?.contents)).toBe(true);
    expect(lastCall?.contents).toEqual([
      { role: 'user', parts: [{ text: 'chunk one' }] },
      { role: 'user', parts: [{ text: 'chunk two' }] },
      { role: 'user', parts: [{ text: 'chunk three' }] },
    ]);
  });
});


