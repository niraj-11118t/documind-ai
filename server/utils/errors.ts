import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      message: err.message,
      code: err.code,
    });
    return;
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0]?.message || 'Validation failed';
    res.status(400).json({
      error: firstIssue,
      message: firstIssue,
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    const msg = 'Invalid JSON request body.';
    res.status(400).json({
      error: msg,
      message: msg,
      code: 'INVALID_JSON',
    });
    return;
  }

  // Handle Multer upload errors cleanly without exposing internals
  if (
    typeof err === 'object' &&
    err !== null &&
    ('name' in err && (err as { name?: string }).name === 'MulterError' || 'code' in err && String((err as { code?: string }).code || '').startsWith('LIMIT_'))
  ) {
    const code = 'code' in err ? String((err as { code?: string }).code || 'UPLOAD_ERROR') : 'UPLOAD_ERROR';
    let statusCode = 400;
    let msg = 'File upload validation failed.';
    if (code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      msg = 'File exceeds the 20 MB maximum size limit.';
    } else if (code === 'LIMIT_FILE_COUNT') {
      msg = 'Too many files uploaded at once. Maximum 10 files per batch.';
    } else if (code === 'LIMIT_UNEXPECTED_FILE') {
      msg = 'Unexpected upload field name. Expected "files".';
    }
    res.status(statusCode).json({
      error: msg,
      message: msg,
      code,
    });
    return;
  }

  console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
  const msg = 'An unexpected server error occurred. Please try again.';
  res.status(500).json({
    error: msg,
    message: msg,
    code: 'INTERNAL_ERROR',
  });
}
