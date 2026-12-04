# DocuMind AI — Demonstration Script

## 1. Authentication & Security Gate (1 min)
1. Open the app and highlight the clean SaaS workspace login screen with Light/Dark theme support.
2. Sign in with **Google Sign-In** (or Email/Password after enabling the provider in Firebase Console).
3. Explain how Firebase issues a signed JWT ID token verified on every `/api/*` request via `firebase-admin`, while Cloud Firestore enforces per-user `firestore.rules`.

## 2. Document Upload & Extraction Pipeline (1.5 min)
1. Click **Upload Documents** in the top bar and drag-and-drop two PDFs or DOCX/TXT reports (e.g., `2026_Q3_Report.pdf` and `2026_Q4_Report.pdf`).
2. Explain what happens behind the scenes:
   - Magic-byte inspection + SHA-256 duplicate check.
   - Page-by-page text extraction (`pdfjs-dist` / `mammoth` / Gemini OCR fallback for scanned PDFs).
   - Overlapping token chunking (800 tokens / 150 overlap) preserving page numbers.
   - Vector embeddings via `gemini-embedding-2` persisted in SQLite.

## 3. Grounded RAG Chat & Citation Verification (2 min)
1. Open **AI Document Chat**, select one or both documents, and ask: *"What were the key financial figures and conclusions?"*
2. Click any returned **Verified Source** citation card (e.g., `p.3`) to jump directly to that exact page inside the Document Preview reader.
3. Demonstrate hallucination prevention by asking an unrelated question (e.g., *"What is the weather in Paris?"*) and showing the explicit response: *"I could not find sufficient information in the selected documents to answer this question."*

## 4. Summarization, Structured Extraction & Comparison (2 min)
1. In **My Documents**, open **Details** to show the SHA-256 hash, chunk count, and extraction method, then run **Extract Structured Entities** and export as **CSV/JSON**.
2. Open **Saved Summaries**, generate an **Executive Summary**, and export it as a formatted **PDF**.
3. Open **Document Comparison**, select both uploaded documents, and run a comparison showing Similarities, Differences, Contradictions, and Statistic Changes with page-level citations.

## 5. Analytics Dashboard & Chat History (1 min)
1. Return to **Dashboard** to show live KPI counters and Recharts visualizations computed directly from real database records.
2. Open **Chat History** to rename or resume a prior conversation, and **Settings** to adjust chunking parameters or theme preference.
