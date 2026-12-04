import { Router } from 'express';
import { getVectorStore } from '../database/vectorStore.ts';
import { type AuthRequest, requireAuth } from '../middleware/auth.ts';

const router = Router();

router.get('/dashboard', requireAuth, (req: AuthRequest, res) => {
  const vectorStore = getVectorStore();
  const stats = vectorStore.getAnalyticsDashboard(req.user!.uid);
  res.json(stats);
});

export default router;
