import { Router } from 'express';
import { type AuthRequest, requireAuth } from '../middleware/auth.ts';
import { authSyncSchema } from '../utils/validation.ts';

const router = Router();

router.post('/register', requireAuth, (req: AuthRequest, res) => {
  const parsed = authSyncSchema.parse(req.body || {});
  const user = req.user!;
  res.status(201).json({
    uid: user.uid,
    email: user.email || '',
    name: parsed.name || user.name || user.email?.split('@')[0] || 'Researcher',
    profileImage: user.picture || '',
    emailVerified: Boolean(user.email_verified),
  });
});

router.post('/login', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  res.json({
    uid: user.uid,
    email: user.email || '',
    name: user.name || user.email?.split('@')[0] || 'Researcher',
    profileImage: user.picture || '',
    emailVerified: Boolean(user.email_verified),
  });
});

router.post('/logout', (_req, res) => {
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  res.json({
    uid: user.uid,
    email: user.email || '',
    name: user.name || user.email?.split('@')[0] || 'Researcher',
    profileImage: user.picture || '',
    emailVerified: Boolean(user.email_verified),
  });
});

export default router;
