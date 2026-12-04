# DocuMind AI — Testing Report

## 1. Automated Test Suite (`npm test` / Vitest)

| Test Suite | Scope | Status |
| :--- | :--- | :--- |
| `tests/fileStorage.test.ts` | Empty-file rejection, PDF/TXT magic-byte validation, binary-in-TXT rejection, SHA-256 deduplication, path traversal blocking, save/read/delete | Passed (5/5) |
| `tests/extractorAndChunker.test.ts` | TXT virtual pagination, corrupted PDF/DOCX error handling, empty document rejection, overlapping token-aware chunking with page preservation | Passed (5/5) |
| `tests/vectorStore.test.ts` | SQLite vector upsert, cosine similarity ranking, strict multi-tenant user isolation, real dashboard analytics, cascading delete | Passed (1/1) |
| `tests/ragAndAi.test.ts` | Grounded RAG answers, stripping hallucinated citations, insufficient-evidence fallback, summarization, entity extraction, document comparison (mocked Gemini SDK) | Passed (4/4) |
| `tests/apiRoutes.test.ts` | Public `/api/health` check, `401` enforcement across all protected routes, invalid JWT token rejection | Passed (3/3) |
| `tests/firestore.rules.test.ts` | Static audit of `firestore.rules` against Eight Pillars & `firebase-blueprint.json` collection coverage | Passed (6/6) |

## 2. Security Rules Linting (`npm run lint:rules`)
- Command: `eslint firestore.rules` using `@firebase/eslint-plugin-security-rules`
- Result: **Passed (0 errors, 0 warnings)**
- Deployment: Deployed to Firebase project `turing-sphere-glcf1` via `DeployRules`.

## 3. Build & TypeScript Verification
- `npm run lint` (`tsc --noEmit`): **Passed (0 errors)**
- `npm run build` (`vite build`): **Passed**

## 4. Live Gemini API Integration Test Status
- File: `tests/liveGemini.integration.ts`
- Status: **Skipped in build sandbox** because `GEMINI_API_KEY` is not injected into the local build shell (`GEMINI_API_KEY set: false`). Once `GEMINI_API_KEY` is configured in AI Studio **Settings > Secrets**, run `npm test` in runtime to execute live `gemini-embedding-2` and `gemini-4-hydrogen` integration verification.
