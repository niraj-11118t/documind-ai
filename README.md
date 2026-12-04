# DocuMind AI — Intelligent Document Research Assistant

**Tagline:** *Your Documents. Your Intelligence.*

DocuMind AI is a full-stack AI-powered document intelligence platform built with React, TypeScript, Tailwind CSS, Node.js/Express, Google Gemini API (`@google/genai`), Firebase Authentication, Cloud Firestore, and a persistent SQLite vector database.

---

## Resume-Ready Summary

> **DocuMind AI – Intelligent Document Research Assistant**
> Developed a full-stack AI-powered document intelligence platform using React, TypeScript, Node.js, Gemini API, Firebase and Retrieval-Augmented Generation. Implemented document processing, semantic search, AI-powered question answering, source-grounded citations, document summarization, structured information extraction and multi-document comparison.

---

## 1. Key Features

- **Firebase Authentication & User Isolation**: Google Sign-In and Email/Password registration & login with email verification, server-side Firebase ID token verification (`firebase-admin`), and strict Eight-Pillar `firestore.rules`.
- **Multi-Format Document Ingestion**: Upload PDF, DOCX, and TXT files (up to 20 MB per file) with magic-byte validation, SHA-256 duplicate detection, page-level PDF extraction (`pdfjs-dist`), Gemini Vision OCR fallback for scanned PDFs, and DOCX parsing (`mammoth`).
- **Token-Aware Chunking & Persistent Vector Search**: Splits documents into configurable overlapping chunks (~800 tokens, ~150 token overlap), embeds them with `gemini-embedding-2`, and stores normalized vectors persistently in a modular `VectorStore` (`node:sqlite`).
- **RAG-Powered AI Document Chat**: Two-panel chat workspace supporting single or multi-document selection, untrusted-document prompt-injection boundaries, verified page-level citations with click-to-preview, and explicit insufficient-evidence responses.
- **Document Summarization**: Short, Detailed, and Executive summary modes stored in Firestore with one-click PDF and TXT export.
- **Structured Information Extraction**: Extracts names, organizations, dates, financial amounts, emails, contact details, statistics, action items, decisions, and key statements into filterable tables with CSV and JSON export.
- **Multi-Document Comparison**: Retrieves evidence independently from 2+ selected documents to identify similarities, differences, contradictions, statistic changes, conclusion differences, missing info, and recommendation changes with page citations.
- **Analytics Dashboard & Settings**: Real database metrics, Recharts visualizations (upload activity, questions over time, document usage), light/dark theme switching, and configurable chunking settings.

---

## 2. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide React, Recharts, jsPDF |
| **Backend** | Node.js 22, Express, TypeScript (`tsx`), Multer, Zod, express-rate-limit |
| **AI & Embeddings** | Google Gen AI SDK (`@google/genai`), `gemini-4-hydrogen`, `gemini-embedding-2` |
| **Auth & Metadata DB** | Firebase Authentication, Cloud Firestore, Firestore Security Rules |
| **Vector & File Storage** | Modular `SqliteVectorStore` (`node:sqlite`), path-confined disk object store (`./data/uploads`) |
| **Testing & Linting** | Vitest, ESLint + `@firebase/eslint-plugin-security-rules` |

---

## 3. Architecture Diagram

```
+-------------------------------------------------------------------+
|                        React + Tailwind SPA                       |
|  AuthView | Dashboard | Documents | RAG Chat | Compare | Summaries|
+---------------------+-------------------------------+-------------+
                      | Firebase SDK                  | HTTPS + Bearer ID Token
                      v                               v
        +---------------------------+   +-----------------------------+
        | Cloud Firestore           |   | Express API (server.ts)     |
        | - users/{uid}             |   | - verifyIdToken middleware  |
        | - documents/{docId}       |   | - File storage (magic bytes)|
        | - documentChunks/{id}     |   | - Extractor (PDF/DOCX/OCR)  |
        | - conversations/{id}      |   | - Token chunker (800/150)   |
        | - summaries/{id}          |   | - SqliteVectorStore         |
        | - extractions/{id}        |   +--------------+--------------+
        | - comparisons/{id}        |                  |
        +---------------------------+                  v
                                        +-----------------------------+
                                        | Google Gemini API           |
                                        | - gemini-embedding-2        |
                                        | - gemini-4-hydrogen         |
                                        +-----------------------------+
```

---

## 4. RAG Workflow

```
Upload (PDF/DOCX/TXT)
  -> Magic-byte validation + SHA-256 duplicate check
  -> Text extraction (pdfjs-dist / mammoth / UTF-8 / Gemini OCR fallback)
  -> Token-aware chunking (800 tokens, 150 overlap, pageNumber preserved)
  -> Batch embeddings (gemini-embedding-2)
  -> Persistent vector storage (ownerUid-isolated SQLite BLOBs)

Question
  -> Embed question (gemini-embedding-2)
  -> Cosine similarity search scoped to ownerUid + selected documentIds
  -> Untrusted-data prompt framing + Gemini structured JSON responseSchema
  -> Server-side citation verification against retrieved chunks & pages
  -> Grounded answer + clickable page citations (or honest insufficient-evidence reply)
```

---

## 5. Backend API Documentation

All protected endpoints require `Authorization: Bearer <firebase-id-token>`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Public health check |
| `POST` | `/api/auth/register` | Verify token & normalize newly registered user |
| `POST` | `/api/auth/login` | Verify token & return user session info |
| `POST` | `/api/auth/logout` | Acknowledge session sign-out |
| `GET` | `/api/auth/me` | Return authenticated user claims |
| `POST` | `/api/documents/upload` | Upload up to 10 PDF/DOCX/TXT files, extract, chunk, embed |
| `GET` | `/api/documents` | List authenticated user's documents |
| `GET` | `/api/documents/:id` | Get document metadata and chunks |
| `GET` | `/api/documents/:id/preview` | Get page-by-page extracted document text |
| `GET` | `/api/documents/:id/status` | Get processing status and counts |
| `PATCH` | `/api/documents/:id` | Rename document |
| `DELETE` | `/api/documents/:id` | Delete file, vectors, chunks, and summaries |
| `POST` | `/api/documents/:id/summarize` | Generate `short`, `detailed`, or `executive` summary |
| `GET` | `/api/documents/:id/summaries` | List summaries for a document |
| `POST` | `/api/documents/:id/extract` | Extract structured entities as JSON |
| `POST` | `/api/documents/compare` | Independently retrieve & compare 2–6 documents |
| `POST` | `/api/chat` | Execute RAG query & persist exchange |
| `GET` | `/api/conversations` | List user conversations |
| `GET` | `/api/conversations/:id` | Fetch conversation and messages |
| `DELETE` | `/api/conversations/:id` | Delete conversation |
| `GET` | `/api/analytics/dashboard` | Retrieve real database analytics |

---

## 6. Local Setup & Verification

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:** Copy `.env.example` and set `GEMINI_API_KEY`. Ensure `firebase-applet-config.json` is present in the root directory.
3. **Run development server:**
   ```bash
   npm run dev
   ```
4. **Run automated tests & rule checks:**
   ```bash
   npm test
   npm run lint
   npm run lint:rules
   ```
5. **Production build & start (Cloud Run compatible):**
   ```bash
   npm run build
   npm start
   ```

---

## 7. Known Limitations

- **Email/Password Auth Provider**: Google Sign-In is provisioned automatically; if you want Email/Password sign-up to accept logins directly, enable the Email/Password provider inside Firebase Console (`Authentication > Sign-in method`).
- **Local File & Vector Persistence**: On ephemeral Cloud Run containers, `./data` persists for the lifetime of the container instance unless mounted to a persistent volume or replaced with Google Cloud Storage / Cloud SQL pgvector via the modular `VectorStore` and `fileStorage` interfaces.
