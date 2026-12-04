import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const tempDataDir = path.join(
  os.tmpdir(),
  `documind-download-test-${Date.now()}-${Math.random().toString(16).slice(2)}`
);

import type { DecodedIdToken } from 'firebase-admin/auth';
import { getVectorStore } from '../server/database/vectorStore.ts';
import { adminAuth } from '../server/middleware/auth.ts';
import documentsRouter from '../server/routes/documents.ts';
import { computeSha256, sanitizeFilename, saveUploadedFile } from '../server/storage/fileStorage.ts';
import { errorHandler } from '../server/utils/errors.ts';

function fakeTokenPayload(uid: string, email: string): DecodedIdToken {
  return {
    aud: 'test-project',
    auth_time: Math.floor(Date.now() / 1000),
    email,
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 3600,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: Math.floor(Date.now() / 1000),
    iss: 'https://securetoken.google.com/test-project',
    sub: uid,
    uid,
  } as DecodedIdToken;
}

describe('GET /api/documents/:id/download', () => {
  let server: Server;
  let baseUrl: string;
  const originalDataDir = process.env.DOCUMIND_DATA_DIR;

  const ownerUid = 'user_owner_alpha';
  const otherUid = 'user_other_beta';

  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
  const docxBytes = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from('word/document.xml[Content_Types].xml_mock_binary_payload_\x00\xff\xfe', 'binary'),
  ]);
  const txtBytes = Buffer.from('Quarterly Report\nPage 1 revenue: $1.2M\nUTF-8 check: €500', 'utf8');

  const docFixtures = [
    {
      documentId: 'doc_pdf_valid_1',
      filename: 'Quarterly Report (2026).pdf',
      fileType: 'pdf' as const,
      bytes: pdfBytes,
      expectedContentType: 'application/pdf',
    },
    {
      documentId: 'doc_docx_valid_2',
      filename: 'Architecture Spec.docx',
      fileType: 'docx' as const,
      bytes: docxBytes,
      expectedContentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    {
      documentId: 'doc_txt_valid_3',
      filename: 'notes-final.txt',
      fileType: 'txt' as const,
      bytes: txtBytes,
      expectedContentType: 'text/plain; charset=utf-8',
    },
  ];

  const missingDiskDocId = 'doc_missing_disk_4';

  beforeAll(async () => {
    process.env.DOCUMIND_DATA_DIR = tempDataDir;
    await fs.mkdir(tempDataDir, { recursive: true });

    const vectorStore = getVectorStore();
    const now = new Date().toISOString();

    for (const fixture of docFixtures) {
      const { storagePath } = await saveUploadedFile(
        ownerUid,
        fixture.documentId,
        fixture.filename,
        fixture.bytes
      );

      vectorStore.saveDocument({
        documentId: fixture.documentId,
        ownerUid,
        filename: fixture.filename,
        fileType: fixture.fileType,
        fileSize: fixture.bytes.length,
        pageCount: 1,
        chunkCount: 1,
        storagePath,
        sha256Hash: computeSha256(fixture.bytes),
        processingStatus: 'ready',
        extractionMethod: fixture.fileType === 'txt' ? 'text' : 'native',
        previewText: 'Test preview',
        usageCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Create a DB record whose physical file is missing on disk
    vectorStore.saveDocument({
      documentId: missingDiskDocId,
      ownerUid,
      filename: 'vanished.pdf',
      fileType: 'pdf',
      fileSize: pdfBytes.length,
      pageCount: 1,
      chunkCount: 1,
      storagePath: path.join('uploads', ownerUid, missingDiskDocId, 'vanished.pdf'),
      sha256Hash: computeSha256(pdfBytes),
      processingStatus: 'ready',
      extractionMethod: 'native',
      previewText: 'Missing file record',
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    const app = express();
    app.use(express.json());
    app.use('/api/documents', documentsRouter);
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDataDir, { recursive: true, force: true });
    if (originalDataDir === undefined) {
      delete process.env.DOCUMIND_DATA_DIR;
    } else {
      process.env.DOCUMIND_DATA_DIR = originalDataDir;
    }
  });

  it('downloads original PDF, DOCX, and TXT files with exact bytes and headers', async () => {
    vi.spyOn(adminAuth, 'verifyIdToken').mockImplementation(async (token: string) => {
      if (token === 'token-owner') {
        return fakeTokenPayload(ownerUid, 'owner@example.com');
      }
      throw new Error('Unexpected token');
    });

    for (const fixture of docFixtures) {
      const res = await fetch(`${baseUrl}/api/documents/${fixture.documentId}/download`, {
        headers: { Authorization: 'Bearer token-owner' },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(fixture.expectedContentType);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('private, no-store');

      const expectedName = sanitizeFilename(fixture.filename);
      const disposition = res.headers.get('content-disposition') || '';
      expect(disposition).toContain('attachment;');
      expect(disposition).toContain(`filename="${expectedName}"`);
      expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(expectedName)}`);

      const downloaded = Buffer.from(await res.arrayBuffer());
      expect(downloaded.length).toBe(fixture.bytes.length);
      expect(downloaded.equals(fixture.bytes)).toBe(true);
      expect(
        crypto.createHash('sha256').update(downloaded).digest('hex')
      ).toBe(computeSha256(fixture.bytes));
    }
  });

  it('returns 401 when unauthenticated or using an invalid bearer token', async () => {
    const missingTokenRes = await fetch(`${baseUrl}/api/documents/doc_pdf_valid_1/download`);
    expect(missingTokenRes.status).toBe(401);
    const missingBody = await missingTokenRes.json();
    expect(missingBody.code).toBe('UNAUTHORIZED');

    vi.spyOn(adminAuth, 'verifyIdToken').mockRejectedValueOnce(new Error('Invalid JWT'));
    const invalidTokenRes = await fetch(`${baseUrl}/api/documents/doc_pdf_valid_1/download`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    expect(invalidTokenRes.status).toBe(401);
    const invalidBody = await invalidTokenRes.json();
    expect(invalidBody.code).toBe('INVALID_TOKEN');
  });

  it('returns 403 when an authenticated user attempts cross-user document download', async () => {
    vi.spyOn(adminAuth, 'verifyIdToken').mockResolvedValueOnce(
      fakeTokenPayload(otherUid, 'other@example.com')
    );

    const res = await fetch(`${baseUrl}/api/documents/doc_pdf_valid_1/download`, {
      headers: { Authorization: 'Bearer token-other' },
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe('FORBIDDEN');
    expect(body.error).toContain('permission');
  });

  it('returns 404 when the document record does not exist in SQLite', async () => {
    vi.spyOn(adminAuth, 'verifyIdToken').mockResolvedValueOnce(
      fakeTokenPayload(ownerUid, 'owner@example.com')
    );

    const res = await fetch(`${baseUrl}/api/documents/doc_nonexistent_999/download`, {
      headers: { Authorization: 'Bearer token-owner' },
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.code).toBe('DOCUMENT_NOT_FOUND');
  });

  it('returns 404 when the document record exists but the stored file is missing on disk', async () => {
    vi.spyOn(adminAuth, 'verifyIdToken').mockResolvedValueOnce(
      fakeTokenPayload(ownerUid, 'owner@example.com')
    );

    const res = await fetch(`${baseUrl}/api/documents/${missingDiskDocId}/download`, {
      headers: { Authorization: 'Bearer token-owner' },
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.code).toBe('FILE_NOT_FOUND');
  });

  it('returns 400 when document ID format is invalid', async () => {
    vi.spyOn(adminAuth, 'verifyIdToken').mockResolvedValueOnce(
      fakeTokenPayload(ownerUid, 'owner@example.com')
    );

    const res = await fetch(`${baseUrl}/api/documents/${encodeURIComponent('bad!id$')}/download`, {
      headers: { Authorization: 'Bearer token-owner' },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});
