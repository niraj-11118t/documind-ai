import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { type DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

// Initialize Firebase Admin once using static config projectId (verifyIdToken needs no IAM)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    const msg = 'Authentication required. Missing Bearer token.';
    res.status(401).json({
      error: msg,
      message: msg,
      code: 'UNAUTHORIZED',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    const msg = 'Authentication required. Empty token.';
    res.status(401).json({
      error: msg,
      message: msg,
      code: 'UNAUTHORIZED',
    });
    return;
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    if (decodedToken.email && decodedToken.email_verified === false) {
      const msg = 'Please verify your email address before accessing DocuMind AI APIs.';
      res.status(403).json({
        error: msg,
        message: msg,
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }
    req.user = decodedToken;
    next();
  } catch (err) {
    console.error('Firebase ID token verification failed:', err instanceof Error ? err.message : err);
    const msg = 'Invalid or expired authentication session. Please sign in again.';
    res.status(401).json({
      error: msg,
      message: msg,
      code: 'INVALID_TOKEN',
    });
  }
}
