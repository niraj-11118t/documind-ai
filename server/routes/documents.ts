import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { compareDocumentsWithAi } from '../ai/compare.ts';
import { generateEmbeddingsBatch } from '../ai/embeddings.ts';
import { extractStructuredInformation } from '../ai/extract.ts';
import { generateDocumentSummary } from '../ai/summarize.ts';
import { getVectorStore } from '../database/vectorStore.ts';
import { chunkExtractedPages } from '../documents/chunker.ts';
import { extractDocumentContent } from '../documents/extractor.ts';
import { type AuthRequest, requireAuth } from '../middleware/auth.ts';
import { aiRateLimiter } from '../middleware/rateLimit.ts';
import {
  MAX_FILE_SIZE_BYTES,
  type SupportedFileType,
  computeSha256,
  deleteStoredDocumentFiles,
  detectAndValidateFileType,
  readStoredFile,
  sanitizeFilename,
  saveUploadedFile,
} from '../storage/fileStorage.ts';
import { AppError } from '../utils/errors.ts';
import {
  compareRequestSchema,
  extractRequestSchema,
  idSchema,
  renameDocumentSchema,
  summarizeRequestSchema,
} from '../utils/validation.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 10,
  },
});

router.post(
  '/upload',
  requireAuth,
  upload.array('files', 10),
  async (req: AuthRequest, res, next) => {
    try {
      const ownerUid = req.user!.uid;
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        throw new AppError('No files were provided for upload.', 400, 'NO_FILES');
      }

      const chunkSizeTokens = req.body?.chunkSizeTokens ? Number(req.body.chunkSizeTokens) : undefined;
      const chunkOverlapTokens = req.body?.chunkOverlapTokens ? Number(req.body.chunkOverlapTokens) : undefined;

      const vectorStore = getVectorStore();
      const results: Array<{
        status: 'created' | 'duplicate';
        document: ReturnType<typeof vectorStore.getDocument>;
        chunks?: ReturnType<typeof chunkExtractedPages>;
        error?: string;
      }> = [];

      for (const file of files) {
        const cleanName = sanitizeFilename(file.originalname);
        const fileType = detectAndValidateFileType(file.buffer, cleanName);
        const sha256Hash = computeSha256(file.buffer);

        // Duplicate detection per user
        const duplicate = vectorStore.findDocumentByHash(ownerUid, sha256Hash);
        if (duplicate) {
          results.push({
            status: 'duplicate',
            document: duplicate,
          });
          continue;
        }

        const documentId = `doc_${crypto.randomBytes(10).toString('hex')}`;
        const now = new Date().toISOString();

        // Save binary file persistently first
        const { storagePath } = await saveUploadedFile(ownerUid, documentId, cleanName, file.buffer);

        try {
          // Extract real text and page numbers (including Gemini OCR for scanned PDFs)
          const extracted = await extractDocumentContent(file.buffer, fileType);

          // Split into overlapping token-bounded chunks preserving page numbers
          const chunks = chunkExtractedPages(documentId, ownerUid, extracted.pages, {
            chunkSizeTokens,
            chunkOverlapTokens,
          });

          if (chunks.length === 0) {
            throw new AppError('Document produced zero indexable text chunks.', 422, 'EMPTY_CHUNKS');
          }

          // Generate Gemini embeddings only if not already cached
          const embeddings = await generateEmbeddingsBatch(chunks.map((c) => c.chunkText));

          const docMeta = {
            documentId,
            ownerUid,
            filename: cleanName,
            fileType,
            fileSize: file.size,
            pageCount: extracted.pageCount,
            chunkCount: chunks.length,
            storagePath,
            sha256Hash,
            processingStatus: 'ready' as const,
            extractionMethod: extracted.extractionMethod,
            previewText: extracted.previewText,
            usageCount: 0,
            createdAt: now,
            updatedAt: now,
          };

          vectorStore.saveDocument(docMeta);
          vectorStore.upsertDocumentChunks(chunks, embeddings);

          results.push({
            status: 'created',
            document: docMeta,
            chunks,
          });
        } catch (processingErr) {
          // Clean up orphan file if extraction or embedding fails
          await deleteStoredDocumentFiles(ownerUid, documentId).catch(() => undefined);
          throw processingErr;
        }
      }

      res.status(201).json({ results });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/', requireAuth, (req: AuthRequest, res) => {
  const vectorStore = getVectorStore();
  const docs = vectorStore.listDocuments(req.user!.uid);
  res.json({ documents: docs });
});

router.post('/compare', requireAuth, aiRateLimiter, async (req: AuthRequest, res, next) => {
  try {
    const parsed = compareRequestSchema.parse(req.body);
    const vectorStore = getVectorStore();
    const comparison = await compareDocumentsWithAi({
      ownerUid: req.user!.uid,
      documentIds: parsed.documentIds,
      query: parsed.query,
      vectorStore,
    });
    res.json(comparison);
  } catch (err) {
    next(err);
  }
});

router.get('/summaries', requireAuth, (req: AuthRequest, res) => {
  const vectorStore = getVectorStore();
  const summaries = vectorStore.listSummaries(req.user!.uid);
  res.json({ summaries });
});

router.delete('/summaries/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const summaryId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const deleted = vectorStore.deleteSummary(req.user!.uid, summaryId);
    if (!deleted) {
      throw new AppError('Summary not found.', 404, 'SUMMARY_NOT_FOUND');
    }
    res.json({ ok: true, deletedSummaryId: summaryId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const doc = vectorStore.getDocument(req.user!.uid, documentId);
    if (!doc) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    const chunks = vectorStore.getDocumentChunks(req.user!.uid, documentId, 500);
    res.json({ document: doc, chunks });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/preview', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const doc = vectorStore.getDocument(req.user!.uid, documentId);
    if (!doc) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    const chunks = vectorStore.getDocumentChunks(req.user!.uid, documentId, 500);
    // Group chunks by page for crisp page-by-page preview
    const pageMap = new Map<number, string[]>();
    for (const c of chunks) {
      const list = pageMap.get(c.pageNumber) || [];
      list.push(c.chunkText);
      pageMap.set(c.pageNumber, list);
    }
    const pages = Array.from(pageMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([pageNumber, parts]) => ({
        pageNumber,
        text: parts.join('\n\n'),
      }));
    res.json({ document: doc, pages });
  } catch (err) {
    next(err);
  }
});

const DOWNLOAD_CONTENT_TYPES: Record<SupportedFileType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain; charset=utf-8',
};

router.get('/:id/download', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const ownerUid = req.user!.uid;
    const vectorStore = getVectorStore();

    const doc = vectorStore.getDocument(ownerUid, documentId);
    if (!doc) {
      const actualOwner = vectorStore.getDocumentOwner(documentId);
      if (actualOwner && actualOwner !== ownerUid) {
        throw new AppError('You do not have permission to download this document.', 403, 'FORBIDDEN');
      }
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }

    if (doc.ownerUid !== ownerUid) {
      throw new AppError('You do not have permission to download this document.', 403, 'FORBIDDEN');
    }

    const fileBuffer = await readStoredFile(ownerUid, documentId, doc.storagePath);
    const contentType = DOWNLOAD_CONTENT_TYPES[doc.fileType] || 'application/octet-stream';
    const downloadFilename = sanitizeFilename(doc.filename).replace(/["\\]/g, '_');

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${downloadFilename}"; filename*=UTF-8''${encodeURIComponent(downloadFilename)}`
    );
    res.setHeader('Content-Length', String(fileBuffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(fileBuffer);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/status', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const doc = vectorStore.getDocument(req.user!.uid, documentId);
    if (!doc) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    res.json({
      documentId: doc.documentId,
      processingStatus: doc.processingStatus,
      pageCount: doc.pageCount,
      chunkCount: doc.chunkCount,
      extractionMethod: doc.extractionMethod,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const parsed = renameDocumentSchema.parse(req.body);
    const safeName = sanitizeFilename(parsed.filename);
    const vectorStore = getVectorStore();
    const updated = vectorStore.renameDocument(req.user!.uid, documentId, safeName);
    if (!updated) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    res.json({ document: vectorStore.getDocument(req.user!.uid, documentId) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const ownerUid = req.user!.uid;
    const vectorStore = getVectorStore();
    const deleted = vectorStore.deleteDocument(ownerUid, documentId);
    if (!deleted) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    await deleteStoredDocumentFiles(ownerUid, documentId);
    res.json({ ok: true, deletedDocumentId: documentId });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/summarize', requireAuth, aiRateLimiter, async (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const parsed = summarizeRequestSchema.parse(req.body);
    const ownerUid = req.user!.uid;
    const vectorStore = getVectorStore();

    const summary = await generateDocumentSummary({
      ownerUid,
      documentId,
      mode: parsed.mode,
      vectorStore,
    });

    const summaryId = `sum_${crypto.randomBytes(8).toString('hex')}`;
    const saved = {
      summaryId,
      documentId: summary.documentId,
      documentName: summary.documentName,
      ownerUid,
      summaryType: summary.summaryType,
      summaryContent: summary.summaryContent,
      keyPoints: summary.keyPoints,
      createdAt: new Date().toISOString(),
    };
    vectorStore.saveSummary(saved);

    res.status(201).json({
      ...saved,
      sections: summary.sections,
      conclusions: summary.conclusions,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/summaries', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const doc = vectorStore.getDocument(req.user!.uid, documentId);
    if (!doc) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
    const summaries = vectorStore.listDocumentSummaries(req.user!.uid, documentId);
    res.json({ summaries });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/extract', requireAuth, aiRateLimiter, async (req: AuthRequest, res, next) => {
  try {
    const documentId = idSchema.parse(req.params.id);
    extractRequestSchema.parse(req.body || {});
    const vectorStore = getVectorStore();
    const extracted = await extractStructuredInformation({
      ownerUid: req.user!.uid,
      documentId,
      vectorStore,
    });
    res.json(extracted);
  } catch (err) {
    next(err);
  }
});

export default router;
