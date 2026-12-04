import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  computeSha256,
  deleteStoredDocumentFiles,
  detectAndValidateFileType,
  readStoredFile,
  saveUploadedFile,
} from '../server/storage/fileStorage.ts';

describe('File Storage & Validation', () => {
  const tmpOwner = 'test_user_storage';
  const tmpDoc = 'doc_storage_01';

  afterAll(async () => {
    await deleteStoredDocumentFiles(tmpOwner, tmpDoc).catch(() => undefined);
    await fs.rm(path.resolve(process.cwd(), 'data/uploads', tmpOwner), { recursive: true, force: true }).catch(() => undefined);
  });

  it('rejects empty 0-byte uploads', () => {
    expect(() => detectAndValidateFileType(Buffer.alloc(0), 'empty.txt')).toThrow(/empty/i);
  });

  it('detects valid PDF magic bytes and rejects mismatched extensions', () => {
    const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
    expect(detectAndValidateFileType(pdfBuf, 'report.pdf')).toBe('pdf');
    expect(() => detectAndValidateFileType(pdfBuf, 'disguised.txt')).toThrow(/does not match/i);
  });

  it('rejects binary or invalid UTF-8 content disguised as .txt and unsupported extensions', () => {
    const binaryBuf = Buffer.from([0x48, 0x65, 0x00, 0x6c, 0x6f]);
    expect(() => detectAndValidateFileType(binaryBuf, 'payload.txt')).toThrow(/Binary data/i);

    const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd, 0x80]);
    expect(() => detectAndValidateFileType(invalidUtf8, 'bad_utf8.txt')).toThrow(/UTF-8/i);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() => detectAndValidateFileType(pngHeader, 'image.png')).toThrow(/Unsupported file format/i);
  });

  it('accepts valid UTF-8 .txt files and computes deterministic SHA-256 hash', () => {
    const buf = Buffer.from('Quarterly revenue increased by 18% in Q4.');
    expect(detectAndValidateFileType(buf, 'notes.txt')).toBe('txt');
    expect(computeSha256(buf)).toBe(computeSha256(buf));
  });

  it('saves, reads, and deletes files while blocking path traversal', async () => {
    const buf = Buffer.from('Persistent storage test content');
    const saved = await saveUploadedFile(tmpOwner, tmpDoc, '../evil/../../notes.txt', buf);
    expect(saved.storagePath).toContain(tmpDoc);
    const readBack = await readStoredFile(tmpOwner, tmpDoc, saved.storagePath);
    expect(readBack.toString('utf-8')).toBe('Persistent storage test content');

    await expect(readStoredFile(tmpOwner, tmpDoc, '../../package.json')).rejects.toThrow(/denied/i);
    await deleteStoredDocumentFiles(tmpOwner, tmpDoc);
  });
});
