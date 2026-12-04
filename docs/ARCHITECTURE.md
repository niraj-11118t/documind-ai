# Architecture & Database Relationship Diagram

## 1. System Architecture

```
+-------------------------------------------------------------------------+
|                         Browser / React 19 SPA                          |
|  - AuthView (Google Sign-In & Email/Password + Verification Gate)       |
|  - Dashboard (Recharts Analytics)                                       |
|  - My Documents (Upload, Preview, Details, Summarize, Extract)          |
|  - AI Document Chat (Two-panel RAG + Clickable Page Citations)          |
|  - Document Comparison | Saved Summaries | Chat History | Settings      |
+-------------------+----------------------------------+------------------+
                    |                                  |
    Firebase SDK    |                                  | HTTPS + Bearer ID Token
    (TLS + Rules)   |                                  |
                    v                                  v
+----------------------------------+   +----------------------------------+
|     Firebase Auth & Firestore    |   |    Node.js / Express Server      |
|  - Email verification enforced   |   |  - firebase-admin verifyIdToken  |
|  - Eight-Pillar security rules   |   |  - express-rate-limit & Zod      |
|  - Real-time onSnapshot streams  |   |  - File validation (magic bytes) |
+----------------------------------+   |  - PDF (pdfjs) / DOCX (mammoth)  |
                                       |  - Token chunker (800 / 150)     |
                                       |  - SqliteVectorStore (node:sqlite|
                                       |  - Disk object store (./data)    |
                                       +----------------+-----------------+
                                                        |
                                                        | @google/genai SDK
                                                        v
                                       +----------------------------------+
                                       |        Google Gemini API         |
                                       |  - gemini-embedding-2            |
                                       |  - gemini-4-hydrogen             |
                                       |  - Multimodal PDF OCR fallback   |
                                       +----------------------------------+
```

---

## 2. Database Relationship Diagram (ERD)

```
users (uid PK)
  |
  +---< documents (documentId PK, ownerUid FK -> users.uid)
  |       |
  |       +---< documentChunks (chunkId PK, documentId FK -> documents.documentId, ownerUid)
  |       |       [linked to SQLite document_vectors(chunk_id, embedding_blob)]
  |       |
  |       +---< summaries (summaryId PK, documentId FK -> documents.documentId, ownerUid)
  |       |
  |       +---< extractions (extractionId PK, documentId FK -> documents.documentId, ownerUid)
  |
  +---< conversations (conversationId PK, ownerUid FK -> users.uid, documentIds[])
  |       |
  |       +---< messages (messageId PK, conversationId FK -> conversations.conversationId, ownerUid)
  |
  +---< comparisons (comparisonId PK, ownerUid FK -> users.uid, documentIds[])
```
