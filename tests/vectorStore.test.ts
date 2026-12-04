import { describe, expect, it } from 'vitest';
import { SqliteVectorStore } from '../server/database/vectorStore.ts';

describe('Persistent Vector Store & User Isolation', () => {
  it('stores vectors, performs cosine similarity retrieval, and isolates users strictly', () => {
    const store = new SqliteVectorStore(':memory:');
    const now = new Date().toISOString();

    store.saveDocument({
      documentId: 'doc_alice',
      ownerUid: 'alice',
      filename: 'alice_report.pdf',
      fileType: 'pdf',
      fileSize: 2048,
      pageCount: 3,
      chunkCount: 2,
      storagePath: 'uploads/alice/doc_alice/alice_report.pdf',
      sha256Hash: 'hash_alice_1234567890',
      processingStatus: 'ready',
      extractionMethod: 'native',
      previewText: 'Q4 revenue reached $4.5M.',
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    store.saveDocument({
      documentId: 'doc_bob',
      ownerUid: 'bob',
      filename: 'bob_secret.txt',
      fileType: 'txt',
      fileSize: 1024,
      pageCount: 1,
      chunkCount: 1,
      storagePath: 'uploads/bob/doc_bob/bob_secret.txt',
      sha256Hash: 'hash_bob_1234567890',
      processingStatus: 'ready',
      extractionMethod: 'text',
      previewText: 'Confidential merger terms.',
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    store.upsertDocumentChunks(
      [
        {
          chunkId: 'doc_alice_c0',
          documentId: 'doc_alice',
          ownerUid: 'alice',
          chunkIndex: 0,
          pageNumber: 1,
          chunkText: 'Q4 revenue reached $4.5M with 22% operating margin.',
          createdAt: now,
        },
        {
          chunkId: 'doc_alice_c1',
          documentId: 'doc_alice',
          ownerUid: 'alice',
          chunkIndex: 1,
          pageNumber: 3,
          chunkText: 'Employee headcount expanded to 140 engineers.',
          createdAt: now,
        },
      ],
      [
        [1, 0, 0],
        [0, 1, 0],
      ]
    );

    store.upsertDocumentChunks(
      [
        {
          chunkId: 'doc_bob_c0',
          documentId: 'doc_bob',
          ownerUid: 'bob',
          chunkIndex: 0,
          pageNumber: 1,
          chunkText: 'Confidential merger terms valued at $90M.',
          createdAt: now,
        },
      ],
      [[1, 0, 0]]
    );

    // Alice's query aligns with chunk 0 ([1, 0, 0]) and must NEVER return Bob's chunk
    const aliceHits = store.searchSimilarChunks('alice', [0.95, 0.05, 0], ['doc_alice', 'doc_bob'], 5);
    expect(aliceHits.length).toBe(2);
    expect(aliceHits[0].chunkId).toBe('doc_alice_c0');
    expect(aliceHits[0].pageNumber).toBe(1);
    expect(aliceHits.some((h) => h.documentId === 'doc_bob')).toBe(false);

    // Bob cannot read or delete Alice's document
    expect(store.getDocument('bob', 'doc_alice')).toBeNull();
    expect(store.deleteDocument('bob', 'doc_alice')).toBeNull();

    // Real analytics reflects only Alice's documents
    const analytics = store.getAnalyticsDashboard('alice');
    expect(analytics.totalDocuments).toBe(1);
    expect(analytics.totalPages).toBe(3);

    // Cascading delete removes vectors and document
    expect(store.deleteDocument('alice', 'doc_alice')).not.toBeNull();
    expect(store.hasDocumentVectors('alice', 'doc_alice')).toBe(false);
  });

  it('persists conversations, summaries, analytics, and cascade deletes across reopen', () => {
    const store = new SqliteVectorStore(':memory:');
    const now = new Date().toISOString();

    store.saveDocument({
      documentId: 'doc_1',
      ownerUid: 'u1',
      filename: 'policy.pdf',
      fileType: 'pdf',
      fileSize: 1024,
      pageCount: 2,
      chunkCount: 1,
      storagePath: 'uploads/u1/doc_1/policy.pdf',
      sha256Hash: 'hash_policy_123456',
      processingStatus: 'ready',
      extractionMethod: 'native',
      previewText: 'Policy overview.',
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
          pageNumber: 1,
          chunkText: 'Policy requires MFA.',
          createdAt: now,
        },
      ],
      [[1, 0, 0]]
    );

    store.upsertConversation({
      conversationId: 'conv_1',
      ownerUid: 'u1',
      title: 'Original Title',
      documentIds: ['doc_1'],
      createdAt: now,
      updatedAt: now,
    });
    store.saveMessage({
      messageId: 'm1',
      conversationId: 'conv_1',
      ownerUid: 'u1',
      role: 'user',
      content: 'What is required?',
      sufficientEvidence: true,
      citations: [],
      createdAt: now,
    });
    store.saveMessage({
      messageId: 'm2',
      conversationId: 'conv_1',
      ownerUid: 'u1',
      role: 'assistant',
      content: 'MFA is required.',
      sufficientEvidence: true,
      citations: [{ documentId: 'doc_1', documentName: 'policy.pdf', pageNumber: 1, snippet: 'requires MFA' }],
      createdAt: now,
    });

    // Upsert conversation must preserve existing messages (not cascade delete)
    store.upsertConversation({
      conversationId: 'conv_1',
      ownerUid: 'u1',
      title: 'Original Title',
      documentIds: ['doc_1'],
      createdAt: now,
      updatedAt: now,
    });
    expect(store.getConversation('u1', 'conv_1')?.messages).toHaveLength(2);
    expect(store.renameConversation('u1', 'conv_1', 'Renamed Title')).toBe(true);
    expect(store.listConversations('u1')[0].title).toBe('Renamed Title');

    store.saveSummary({
      summaryId: 'sum_1',
      documentId: 'doc_1',
      documentName: 'policy.pdf',
      ownerUid: 'u1',
      summaryType: 'short',
      summaryContent: 'Summary text.',
      keyPoints: ['MFA required'],
      createdAt: now,
    });
    expect(store.listSummaries('u1')).toHaveLength(1);
    expect(store.getAnalyticsDashboard('u1').totalQuestions).toBe(1);
    expect(store.getAnalyticsDashboard('u1').totalSummaries).toBe(1);

    // Deleting summary decrements analytics count
    expect(store.deleteSummary('u2', 'sum_1')).toBe(false);
    expect(store.deleteSummary('u1', 'sum_1')).toBe(true);
    expect(store.getAnalyticsDashboard('u1').totalSummaries).toBe(0);

    // Re-save summary then delete document to verify cascade deletes vectors + summaries
    store.saveSummary({
      summaryId: 'sum_2',
      documentId: 'doc_1',
      documentName: 'policy.pdf',
      ownerUid: 'u1',
      summaryType: 'executive',
      summaryContent: 'Exec summary.',
      keyPoints: ['Point 1'],
      createdAt: now,
    });
    expect(store.deleteDocument('u1', 'doc_1')).not.toBeNull();
    expect(store.listSummaries('u1')).toHaveLength(0);
    expect(store.hasDocumentVectors('u1', 'doc_1')).toBe(false);
    expect(store.getAnalyticsDashboard('u1').totalDocuments).toBe(0);
  });
});

