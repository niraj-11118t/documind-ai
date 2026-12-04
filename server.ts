import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { apiRateLimiter } from './server/middleware/rateLimit.ts';
import analyticsRouter from './server/routes/analytics.ts';
import authRouter from './server/routes/auth.ts';
import chatRouter from './server/routes/chat.ts';
import documentsRouter from './server/routes/documents.ts';
import { errorHandler } from './server/utils/errors.ts';

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'documind-ai' });
  });

  app.use('/api', apiRateLimiter);
  app.use('/api/auth', authRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api', chatRouter);
  app.use('/api/analytics', analyticsRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found', message: 'API route not found', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  const port = Number(process.env.PORT || 3000);
  createApp()
    .then((app) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`DocuMind AI server running at http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start DocuMind AI server:', err);
      process.exit(1);
    });
}
