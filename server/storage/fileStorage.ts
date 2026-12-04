import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../utils/errors.ts';
import { ID_PATTERN } from '../utils/validation.ts';

export type SupportedFileType = 'pdf' | 'docx' | 'txt';

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

function getDataRoot(): string {
  return path.resolve(process.cwd(), process.env.DOCUMIND_DATA_DIR || './data');
}

function getUploadsRoot(): string {
  return path.resolve(getDataRoot(), 'uploads');
}

function assertSafeId(id: string, label: string): void {
  if (!ID_PATTERN.test(id) || id.length > 128) {
    throw new AppError(`Invalid ${label} format.`, 400, 'INVALID_ID');
  }
}

export function sanitizeFilename(originalName: string): string {
  const base = path.basename(originalName).replace(/[^a-zA-Z0-9._\- ]/g, '_').trim();
  return (base || 'document').slice(0, 200);
}

/**
 * Inspects file magic bytes and structure rather than trusting MIME type or extension alone.
 */
export function detectAndValidateFileType(buffer: Buffer, originalFilename: string): SupportedFileType {
  if (!buffer || buffer.length === 0) {
    throw new AppError('The uploaded file is empty (0 bytes).', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new AppError('The uploaded file exceeds the 20 MB size limit.', 413, 'FILE_TOO_LARGE');
  }

  const ext = path.extname(originalFilename).toLowerCase();

  // Check PDF magic header (%PDF-)
  const headerAscii = buffer.subarray(0, 8).toString('ascii');
  if (headerAscii.startsWith('%PDF-')) {
    if (ext && ext !== '.pdf') {
      throw new AppError('File signature is PDF, which does not match its filename extension.', 400, 'MIME_MISMATCH');
    }
    return 'pdf';
  }

  // Check DOCX (ZIP magic header PK\x03\x04 + word/ entries)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    if (ext !== '.docx') {
      throw new AppError('Unsupported archive format. Only .docx Word documents are accepted.', 400, 'UNSUPPORTED_FORMAT');
    }
    // Verify ZIP contains word/document.xml marker bytes to distinguish DOCX from arbitrary ZIP
    if (!buffer.includes('word/') && !buffer.includes('[Content_Types].xml')) {
      throw new AppError('The uploaded .docx file appears corrupted or invalid.', 400, 'CORRUPTED_DOCX');
    }
    return 'docx';
  }

  // Check TXT (must be .txt and valid UTF-8 text without NUL bytes)
  if (ext === '.txt') {
    if (buffer.includes(0x00)) {
      throw new AppError('Binary data detected inside .txt file. Upload plain UTF-8 text only.', 400, 'INVALID_TEXT_FILE');
    }
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new AppError('Invalid UTF-8 encoding detected inside .txt file. Upload plain UTF-8 text only.', 400, 'INVALID_TEXT_FILE');
    }
    return 'txt';
  }

  throw new AppError(
    'Unsupported file format. Please upload valid PDF, DOCX, or TXT files.',
    400,
    'UNSUPPORTED_FORMAT'
  );
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function saveUploadedFile(
  ownerUid: string,
  documentId: string,
  originalFilename: string,
  buffer: Buffer
): Promise<{ storagePath: string; absolutePath: string }> {
  assertSafeId(ownerUid, 'user ID');
  assertSafeId(documentId, 'document ID');

  const dataRoot = getDataRoot();
  const uploadsRoot = getUploadsRoot();
  const safeName = sanitizeFilename(originalFilename);
  const docDir = path.resolve(uploadsRoot, ownerUid, documentId);
  if (!docDir.startsWith(uploadsRoot + path.sep)) {
    throw new AppError('Invalid storage path boundary.', 400, 'PATH_TRAVERSAL_BLOCKED');
  }

  await fs.mkdir(docDir, { recursive: true });
  const targetPath = path.resolve(docDir, safeName);
  if (!targetPath.startsWith(docDir + path.sep)) {
    throw new AppError('Invalid target file boundary.', 400, 'PATH_TRAVERSAL_BLOCKED');
  }

  await fs.writeFile(targetPath, buffer);
  const relativeStoragePath = path.relative(dataRoot, targetPath);
  return {
    storagePath: relativeStoragePath,
    absolutePath: targetPath,
  };
}

export async function readStoredFile(ownerUid: string, documentId: string, storagePath: string): Promise<Buffer> {
  assertSafeId(ownerUid, 'user ID');
  assertSafeId(documentId, 'document ID');

  if (!storagePath || !storagePath.trim()) {
    throw new AppError('Stored document file not found.', 404, 'FILE_NOT_FOUND');
  }

  const dataRoot = getDataRoot();
  const uploadsRoot = getUploadsRoot();
  const expectedPrefix = path.resolve(uploadsRoot, ownerUid, documentId) + path.sep;
  const resolved = path.resolve(dataRoot, storagePath);
  if (!resolved.startsWith(expectedPrefix)) {
    throw new AppError('Access to requested storage path is denied.', 403, 'FORBIDDEN_PATH');
  }

  try {
    return await fs.readFile(resolved);
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && ((err as { code?: string }).code === 'ENOENT' || (err as { code?: string }).code === 'ENOTDIR')) {
      throw new AppError('Stored document file not found.', 404, 'FILE_NOT_FOUND');
    }
    throw err;
  }
}

export async function deleteStoredDocumentFiles(ownerUid: string, documentId: string): Promise<void> {
  assertSafeId(ownerUid, 'user ID');
  assertSafeId(documentId, 'document ID');

  const uploadsRoot = getUploadsRoot();
  const docDir = path.resolve(uploadsRoot, ownerUid, documentId);
  if (!docDir.startsWith(uploadsRoot + path.sep)) {
    throw new AppError('Invalid storage deletion boundary.', 400, 'PATH_TRAVERSAL_BLOCKED');
  }

  await fs.rm(docDir, { recursive: true, force: true });
}
