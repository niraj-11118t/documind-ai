import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DocumentChunkRecord } from '../documents/chunker.ts';

export interface StoredDocumentMeta {
  documentId: string;
  ownerUid: string;
  filename: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  storagePath: string;
  sha256Hash: string;
  processingStatus: 'processing' | 'ready' | 'failed';
  extractionMethod: 'native' | 'ocr' | 'text';
  previewText: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface VectorSearchHit {
  chunkId: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  chunkText: string;
  score: number;
}

export interface StoredConversation {
  conversationId: string;
  ownerUid: string;
  title: string;
  documentIds: string[];
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredMessage {
  messageId: string;
  conversationId: string;
  ownerUid: string;
  role: 'user' | 'assistant';
  content: string;
  sufficientEvidence: boolean;
  citations: Array<{
    documentId: string;
    documentName: string;
    pageNumber: number;
    snippet: string;
  }>;
  createdAt: string;
}

export interface StoredSummary {
  summaryId: string;
  documentId: string;
  documentName: string;
  ownerUid: string;
  summaryType: 'short' | 'detailed' | 'executive';
  summaryContent: string;
  keyPoints: string[];
  createdAt: string;
}

export interface VectorStore {
  upsertDocumentChunks(chunks: DocumentChunkRecord[], embeddings: number[][]): void;
  searchSimilarChunks(
    ownerUid: string,
    queryEmbedding: number[],
    documentIds?: string[],
    topK?: number
  ): VectorSearchHit[];
  getDocumentChunks(ownerUid: string, documentId: string, limit?: number): DocumentChunkRecord[];
  hasDocumentVectors(ownerUid: string, documentId: string): boolean;
  saveDocument(doc: StoredDocumentMeta): void;
  listDocuments(ownerUid: string): StoredDocumentMeta[];
  getDocument(ownerUid: string, documentId: string): StoredDocumentMeta | null;
  getDocumentOwner(documentId: string): string | null;
  findDocumentByHash(ownerUid: string, sha256Hash: string): StoredDocumentMeta | null;
  renameDocument(ownerUid: string, documentId: string, filename: string): boolean;
  incrementDocumentUsage(ownerUid: string, documentIds: string[]): void;
  deleteDocument(ownerUid: string, documentId: string): StoredDocumentMeta | null;
  upsertConversation(conv: StoredConversation): void;
  saveMessage(msg: StoredMessage): void;
  listConversations(ownerUid: string): StoredConversation[];
  getConversation(ownerUid: string, conversationId: string): { conversation: StoredConversation; messages: StoredMessage[] } | null;
  renameConversation(ownerUid: string, conversationId: string, title: string): boolean;
  deleteConversation(ownerUid: string, conversationId: string): boolean;
  saveSummary(summary: StoredSummary): void;
  listSummaries(ownerUid: string): StoredSummary[];
  listDocumentSummaries(ownerUid: string, documentId: string): StoredSummary[];
  deleteSummary(ownerUid: string, summaryId: string): boolean;
  getAnalyticsDashboard(ownerUid: string): {
    totalDocuments: number;
    totalPages: number;
    totalQuestions: number;
    totalConversations: number;
    totalSummaries: number;
    recentDocuments: StoredDocumentMeta[];
    mostUsedDocuments: StoredDocumentMeta[];
    uploadActivity: Array<{ date: string; uploads: number }>;
    questionActivity: Array<{ date: string; questions: number }>;
    documentUsage: Array<{ name: string; usageCount: number; pages: number }>;
  };
}

function l2Normalize(vec: number[]): Float32Array {
  const arr = new Float32Array(vec.length);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq) || 1;
  for (let i = 0; i < vec.length; i++) {
    arr[i] = vec[i] / norm;
  }
  return arr;
}

function dotProduct(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

export class SqliteVectorStore implements VectorStore {
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolvedPath =
      dbPath ||
      path.resolve(process.cwd(), process.env.DOCUMIND_DATA_DIR || './data', 'documind.db');

    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    this.db = new DatabaseSync(resolvedPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS documents (
        document_id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        filename TEXT NOT NULL,
        file_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        page_count INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        storage_path TEXT NOT NULL,
        sha256_hash TEXT NOT NULL,
        processing_status TEXT NOT NULL,
        extraction_method TEXT NOT NULL,
        preview_text TEXT NOT NULL,
        usage_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_uid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(owner_uid, sha256_hash);

      CREATE TABLE IF NOT EXISTS document_vectors (
        chunk_id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        page_number INTEGER NOT NULL,
        chunk_text TEXT NOT NULL,
        embedding_blob BLOB NOT NULL,
        dimensions INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_vectors_owner_doc ON document_vectors(owner_uid, document_id, chunk_index);

      CREATE TABLE IF NOT EXISTS conversations (
        conversation_id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        title TEXT NOT NULL,
        document_ids_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_owner ON conversations(owner_uid, updated_at DESC);

      CREATE TABLE IF NOT EXISTS messages (
        message_id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        sufficient_evidence INTEGER NOT NULL DEFAULT 1,
        citations_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(conversation_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(owner_uid, conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS summaries (
        summary_id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        document_name TEXT NOT NULL,
        owner_uid TEXT NOT NULL,
        summary_type TEXT NOT NULL,
        summary_content TEXT NOT NULL,
        key_points_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_summaries_owner_doc ON summaries(owner_uid, document_id, created_at DESC);
    `);
  }

  upsertDocumentChunks(chunks: DocumentChunkRecord[], embeddings: number[][]): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO document_vectors (
        chunk_id, document_id, owner_uid, chunk_index, page_number,
        chunk_text, embedding_blob, dimensions, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const normalized = l2Normalize(embeddings[i]);
      const bytes = new Uint8Array(normalized.buffer, normalized.byteOffset, normalized.byteLength);
      stmt.run(
        chunk.chunkId,
        chunk.documentId,
        chunk.ownerUid,
        chunk.chunkIndex,
        chunk.pageNumber,
        chunk.chunkText,
        bytes,
        normalized.length,
        chunk.createdAt
      );
    }
  }

  searchSimilarChunks(
    ownerUid: string,
    queryEmbedding: number[],
    documentIds?: string[],
    topK = 8
  ): VectorSearchHit[] {
    const queryNorm = l2Normalize(queryEmbedding);
    let rows: Array<Record<string, unknown>>;

    if (documentIds && documentIds.length > 0) {
      const placeholders = documentIds.map(() => '?').join(',');
      const sql = `
        SELECT v.chunk_id, v.document_id, d.filename, v.chunk_index, v.page_number, v.chunk_text, v.embedding_blob
        FROM document_vectors v
        INNER JOIN documents d ON d.document_id = v.document_id AND d.owner_uid = v.owner_uid
        WHERE v.owner_uid = ? AND v.document_id IN (${placeholders})
      `;
      rows = this.db.prepare(sql).all(ownerUid, ...documentIds);
    } else {
      const sql = `
        SELECT v.chunk_id, v.document_id, d.filename, v.chunk_index, v.page_number, v.chunk_text, v.embedding_blob
        FROM document_vectors v
        INNER JOIN documents d ON d.document_id = v.document_id AND d.owner_uid = v.owner_uid
        WHERE v.owner_uid = ?
      `;
      rows = this.db.prepare(sql).all(ownerUid);
    }

    const scored: VectorSearchHit[] = [];
    for (const row of rows) {
      const blob = row.embedding_blob as Uint8Array;
      const vec = new Float32Array(blob.buffer, blob.byteOffset, Math.floor(blob.byteLength / 4));
      const score = dotProduct(queryNorm, vec);
      scored.push({
        chunkId: String(row.chunk_id),
        documentId: String(row.document_id),
        documentName: String(row.filename),
        chunkIndex: Number(row.chunk_index),
        pageNumber: Number(row.page_number),
        chunkText: String(row.chunk_text),
        score,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  getDocumentChunks(ownerUid: string, documentId: string, limit = 500): DocumentChunkRecord[] {
    const rows = this.db
      .prepare(
        `SELECT chunk_id, document_id, owner_uid, chunk_index, page_number, chunk_text, created_at
         FROM document_vectors
         WHERE owner_uid = ? AND document_id = ?
         ORDER BY chunk_index ASC
         LIMIT ?`
      )
      .all(ownerUid, documentId, limit);

    return rows.map((row) => ({
      chunkId: String(row.chunk_id),
      documentId: String(row.document_id),
      ownerUid: String(row.owner_uid),
      chunkIndex: Number(row.chunk_index),
      pageNumber: Number(row.page_number),
      chunkText: String(row.chunk_text),
      createdAt: String(row.created_at),
    }));
  }

  hasDocumentVectors(ownerUid: string, documentId: string): boolean {
    const row = this.db
      .prepare('SELECT COUNT(*) as cnt FROM document_vectors WHERE owner_uid = ? AND document_id = ?')
      .get(ownerUid, documentId);
    return Number(row?.cnt || 0) > 0;
  }

  saveDocument(doc: StoredDocumentMeta): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO documents (
          document_id, owner_uid, filename, file_type, file_size, page_count,
          chunk_count, storage_path, sha256_hash, processing_status, extraction_method,
          preview_text, usage_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        doc.documentId,
        doc.ownerUid,
        doc.filename,
        doc.fileType,
        doc.fileSize,
        doc.pageCount,
        doc.chunkCount,
        doc.storagePath,
        doc.sha256Hash,
        doc.processingStatus,
        doc.extractionMethod,
        doc.previewText,
        doc.usageCount,
        doc.createdAt,
        doc.updatedAt
      );
  }

  private mapDocRow(row: Record<string, unknown>): StoredDocumentMeta {
    return {
      documentId: String(row.document_id),
      ownerUid: String(row.owner_uid),
      filename: String(row.filename),
      fileType: String(row.file_type) as 'pdf' | 'docx' | 'txt',
      fileSize: Number(row.file_size),
      pageCount: Number(row.page_count),
      chunkCount: Number(row.chunk_count),
      storagePath: String(row.storage_path),
      sha256Hash: String(row.sha256_hash),
      processingStatus: String(row.processing_status) as 'processing' | 'ready' | 'failed',
      extractionMethod: String(row.extraction_method) as 'native' | 'ocr' | 'text',
      previewText: String(row.preview_text),
      usageCount: Number(row.usage_count),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listDocuments(ownerUid: string): StoredDocumentMeta[] {
    const rows = this.db
      .prepare('SELECT * FROM documents WHERE owner_uid = ? ORDER BY created_at DESC')
      .all(ownerUid);
    return rows.map((r) => this.mapDocRow(r));
  }

  getDocument(ownerUid: string, documentId: string): StoredDocumentMeta | null {
    const row = this.db
      .prepare('SELECT * FROM documents WHERE owner_uid = ? AND document_id = ?')
      .get(ownerUid, documentId);
    return row ? this.mapDocRow(row) : null;
  }

  getDocumentOwner(documentId: string): string | null {
    const row = this.db
      .prepare('SELECT owner_uid FROM documents WHERE document_id = ? LIMIT 1')
      .get(documentId);
    return row?.owner_uid ? String(row.owner_uid) : null;
  }

  findDocumentByHash(ownerUid: string, sha256Hash: string): StoredDocumentMeta | null {
    const row = this.db
      .prepare('SELECT * FROM documents WHERE owner_uid = ? AND sha256_hash = ? LIMIT 1')
      .get(ownerUid, sha256Hash);
    return row ? this.mapDocRow(row) : null;
  }

  renameDocument(ownerUid: string, documentId: string, filename: string): boolean {
    const res = this.db
      .prepare('UPDATE documents SET filename = ?, updated_at = ? WHERE owner_uid = ? AND document_id = ?')
      .run(filename, new Date().toISOString(), ownerUid, documentId);
    return Number(res.changes) > 0;
  }

  incrementDocumentUsage(ownerUid: string, documentIds: string[]): void {
    const stmt = this.db.prepare(
      'UPDATE documents SET usage_count = usage_count + 1, updated_at = ? WHERE owner_uid = ? AND document_id = ?'
    );
    const now = new Date().toISOString();
    for (const id of documentIds) {
      stmt.run(now, ownerUid, id);
    }
  }

  deleteDocument(ownerUid: string, documentId: string): StoredDocumentMeta | null {
    const existing = this.getDocument(ownerUid, documentId);
    if (!existing) return null;
    this.db.prepare('DELETE FROM document_vectors WHERE owner_uid = ? AND document_id = ?').run(ownerUid, documentId);
    this.db.prepare('DELETE FROM summaries WHERE owner_uid = ? AND document_id = ?').run(ownerUid, documentId);
    this.db.prepare('DELETE FROM documents WHERE owner_uid = ? AND document_id = ?').run(ownerUid, documentId);
    return existing;
  }

  upsertConversation(conv: StoredConversation): void {
    this.db
      .prepare(
        `INSERT INTO conversations (
          conversation_id, owner_uid, title, document_ids_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(conversation_id) DO UPDATE SET
          title = excluded.title,
          document_ids_json = excluded.document_ids_json,
          updated_at = excluded.updated_at`
      )
      .run(
        conv.conversationId,
        conv.ownerUid,
        conv.title,
        JSON.stringify(conv.documentIds),
        conv.createdAt,
        conv.updatedAt
      );
  }

  saveMessage(msg: StoredMessage): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO messages (
          message_id, conversation_id, owner_uid, role, content,
          sufficient_evidence, citations_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.messageId,
        msg.conversationId,
        msg.ownerUid,
        msg.role,
        msg.content,
        msg.sufficientEvidence ? 1 : 0,
        JSON.stringify(msg.citations),
        msg.createdAt
      );
  }

  listConversations(ownerUid: string): StoredConversation[] {
    const rows = this.db
      .prepare(
        `SELECT c.*, (
           SELECT COUNT(*) FROM messages m
           WHERE m.conversation_id = c.conversation_id AND m.owner_uid = c.owner_uid
         ) AS message_count
         FROM conversations c
         WHERE c.owner_uid = ?
         ORDER BY c.updated_at DESC`
      )
      .all(ownerUid);

    return rows.map((row) => ({
      conversationId: String(row.conversation_id),
      ownerUid: String(row.owner_uid),
      title: String(row.title),
      documentIds: JSON.parse(String(row.document_ids_json || '[]')) as string[],
      messageCount: Number(row.message_count || 0),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  getConversation(
    ownerUid: string,
    conversationId: string
  ): { conversation: StoredConversation; messages: StoredMessage[] } | null {
    const convRow = this.db
      .prepare('SELECT * FROM conversations WHERE owner_uid = ? AND conversation_id = ?')
      .get(ownerUid, conversationId);
    if (!convRow) return null;

    const msgRows = this.db
      .prepare('SELECT * FROM messages WHERE owner_uid = ? AND conversation_id = ? ORDER BY created_at ASC')
      .all(ownerUid, conversationId);

    return {
      conversation: {
        conversationId: String(convRow.conversation_id),
        ownerUid: String(convRow.owner_uid),
        title: String(convRow.title),
        documentIds: JSON.parse(String(convRow.document_ids_json || '[]')) as string[],
        createdAt: String(convRow.created_at),
        updatedAt: String(convRow.updated_at),
      },
      messages: msgRows.map((row) => ({
        messageId: String(row.message_id),
        conversationId: String(row.conversation_id),
        ownerUid: String(row.owner_uid),
        role: String(row.role) as 'user' | 'assistant',
        content: String(row.content),
        sufficientEvidence: Boolean(row.sufficient_evidence),
        citations: JSON.parse(String(row.citations_json || '[]')),
        createdAt: String(row.created_at),
      })),
    };
  }

  renameConversation(ownerUid: string, conversationId: string, title: string): boolean {
    const res = this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE owner_uid = ? AND conversation_id = ?')
      .run(title, new Date().toISOString(), ownerUid, conversationId);
    return Number(res.changes) > 0;
  }

  deleteConversation(ownerUid: string, conversationId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM conversations WHERE owner_uid = ? AND conversation_id = ?')
      .run(ownerUid, conversationId);
    return Number(res.changes) > 0;
  }

  saveSummary(summary: StoredSummary): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO summaries (
          summary_id, document_id, document_name, owner_uid, summary_type,
          summary_content, key_points_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        summary.summaryId,
        summary.documentId,
        summary.documentName,
        summary.ownerUid,
        summary.summaryType,
        summary.summaryContent,
        JSON.stringify(summary.keyPoints),
        summary.createdAt
      );
  }

  listSummaries(ownerUid: string): StoredSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM summaries WHERE owner_uid = ? ORDER BY created_at DESC')
      .all(ownerUid);

    return rows.map((row) => ({
      summaryId: String(row.summary_id),
      documentId: String(row.document_id),
      documentName: String(row.document_name),
      ownerUid: String(row.owner_uid),
      summaryType: String(row.summary_type) as 'short' | 'detailed' | 'executive',
      summaryContent: String(row.summary_content),
      keyPoints: JSON.parse(String(row.key_points_json || '[]')) as string[],
      createdAt: String(row.created_at),
    }));
  }

  listDocumentSummaries(ownerUid: string, documentId: string): StoredSummary[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM summaries WHERE owner_uid = ? AND document_id = ? ORDER BY created_at DESC'
      )
      .all(ownerUid, documentId);

    return rows.map((row) => ({
      summaryId: String(row.summary_id),
      documentId: String(row.document_id),
      documentName: String(row.document_name),
      ownerUid: String(row.owner_uid),
      summaryType: String(row.summary_type) as 'short' | 'detailed' | 'executive',
      summaryContent: String(row.summary_content),
      keyPoints: JSON.parse(String(row.key_points_json || '[]')) as string[],
      createdAt: String(row.created_at),
    }));
  }

  deleteSummary(ownerUid: string, summaryId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM summaries WHERE owner_uid = ? AND summary_id = ?')
      .run(ownerUid, summaryId);
    return Number(res.changes) > 0;
  }

  getAnalyticsDashboard(ownerUid: string) {
    const docs = this.listDocuments(ownerUid);
    const convs = this.listConversations(ownerUid);
    const totalPages = docs.reduce((sum, d) => sum + d.pageCount, 0);

    const qCountRow = this.db
      .prepare("SELECT COUNT(*) as cnt FROM messages WHERE owner_uid = ? AND role = 'user'")
      .get(ownerUid);
    const sCountRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM summaries WHERE owner_uid = ?')
      .get(ownerUid);

    const uploadByDay = new Map<string, number>();
    for (const d of docs) {
      const day = d.createdAt.slice(0, 10);
      uploadByDay.set(day, (uploadByDay.get(day) || 0) + 1);
    }

    const qRows = this.db
      .prepare("SELECT substr(created_at, 1, 10) as day, COUNT(*) as cnt FROM messages WHERE owner_uid = ? AND role = 'user' GROUP BY day ORDER BY day ASC")
      .all(ownerUid);

    const mostUsed = [...docs].sort((a, b) => b.usageCount - a.usageCount).slice(0, 5);

    return {
      totalDocuments: docs.length,
      totalPages,
      totalQuestions: Number(qCountRow?.cnt || 0),
      totalConversations: convs.length,
      totalSummaries: Number(sCountRow?.cnt || 0),
      recentDocuments: docs.slice(0, 5),
      mostUsedDocuments: mostUsed,
      uploadActivity: Array.from(uploadByDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, uploads]) => ({ date, uploads })),
      questionActivity: qRows.map((r) => ({ date: String(r.day), questions: Number(r.cnt) })),
      documentUsage: mostUsed.map((d) => ({
        name: d.filename.length > 22 ? `${d.filename.slice(0, 19)}...` : d.filename,
        usageCount: d.usageCount,
        pages: d.pageCount,
      })),
    };
  }
}

let singletonStore: VectorStore | null = null;

export function getVectorStore(): VectorStore {
  if (!singletonStore) {
    singletonStore = new SqliteVectorStore();
  }
  return singletonStore;
}
