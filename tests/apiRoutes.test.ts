import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { MulterError } from 'multer';
import { mapGeminiError } from '../server/ai/client.ts';
import analyticsRouter from '../server/routes/analytics.ts';
import authRouter from '../server/routes/auth.ts';
import chatRouter from '../server/routes/chat.ts';
import documentsRouter from '../server/routes/documents.ts';
import { errorHandler } from '../server/utils/errors.ts';

describe('API Authorization & Security Gates', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.get('/api/health', (_req, res) => res.json({ ok: true }));
    app.use('/api/auth', authRouter);
    app.use('/api/documents', documentsRouter);
    app.use('/api', chatRouter);
    app.use('/api/analytics', analyticsRouter);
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

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('exposes public health endpoint', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  it('rejects unauthenticated requests across all protected routes with 401', async () => {
    const endpoints = [
      { method: 'GET', path: '/api/auth/me' },
      { method: 'GET', path: '/api/documents' },
      { method: 'GET', path: '/api/documents/doc_1/download' },
      { method: 'GET', path: '/api/documents/summaries' },
      { method: 'DELETE', path: '/api/documents/summaries/sum_1' },
      { method: 'POST', path: '/api/documents/upload' },
      { method: 'POST', path: '/api/chat' },
      { method: 'GET', path: '/api/conversations' },
      { method: 'PATCH', path: '/api/conversations/conv_1' },
      { method: 'GET', path: '/api/analytics/dashboard' },
      { method: 'POST', path: '/api/documents/compare' },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, { method: ep.method });
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(typeof body.error).toBe('string');
      expect(typeof body.message).toBe('string');
    }
  });

  it('rejects invalid bearer tokens with 401 and consistent JSON', async () => {
    const res = await fetch(`${baseUrl}/api/documents`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('INVALID_TOKEN');
    expect(body.message).toBe(body.error);
  });

  it('returns 400 JSON on malformed JSON request bodies', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('INVALID_JSON');
    expect(body.message).toBe('Invalid JSON request body.');
  });

  it('maps Multer upload errors to 400/413 JSON and Gemini errors to safe status codes', () => {
    const makeRes = () => {
      const state: { statusCode: number; body: Record<string, unknown> | null } = {
        statusCode: 200,
        body: null,
      };
      const res = {
        status(code: number) {
          state.statusCode = code;
          return res;
        },
        json(payload: Record<string, unknown>) {
          state.body = payload;
          return res;
        },
      };
      return { res, state };
    };

    const countErr = new MulterError('LIMIT_FILE_COUNT');
    const r1 = makeRes();
    errorHandler(countErr, {} as express.Request, r1.res as unknown as express.Response, (() => undefined) as express.NextFunction);
    expect(r1.state.statusCode).toBe(400);
    expect(r1.state.body?.code).toBe('LIMIT_FILE_COUNT');

    const sizeErr = new MulterError('LIMIT_FILE_SIZE');
    const r2 = makeRes();
    errorHandler(sizeErr, {} as express.Request, r2.res as unknown as express.Response, (() => undefined) as express.NextFunction);
    expect(r2.state.statusCode).toBe(413);
    expect(r2.state.body?.code).toBe('LIMIT_FILE_SIZE');

    const busyErr = mapGeminiError(new Error('503 UNAVAILABLE'));
    expect(busyErr.statusCode).toBe(503);
    expect(busyErr.code).toBe('GEMINI_UNAVAILABLE');

    const quotaErr = mapGeminiError(new Error('429 RESOURCE_EXHAUSTED'));
    expect(quotaErr.statusCode).toBe(429);
    expect(quotaErr.code).toBe('GEMINI_RATE_LIMIT');

    const dailyQuotaErr = mapGeminiError(
      new Error('429 RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel-FreeTier')
    );
    expect(dailyQuotaErr.statusCode).toBe(429);
    expect(dailyQuotaErr.code).toBe('GEMINI_QUOTA_EXCEEDED');
  });
});


