import crypto from 'node:crypto';
import { Router } from 'express';
import { answerQuestionWithRag } from '../ai/rag.ts';
import { getVectorStore } from '../database/vectorStore.ts';
import { type AuthRequest, requireAuth } from '../middleware/auth.ts';
import { aiRateLimiter } from '../middleware/rateLimit.ts';
import { AppError } from '../utils/errors.ts';
import { chatRequestSchema, idSchema, renameConversationSchema } from '../utils/validation.ts';

const router = Router();

router.post('/chat', requireAuth, aiRateLimiter, async (req: AuthRequest, res, next) => {
  try {
    const parsed = chatRequestSchema.parse(req.body);
    const ownerUid = req.user!.uid;
    const vectorStore = getVectorStore();

    const ownedDocs = parsed.documentIds
      .map((id) => vectorStore.getDocument(ownerUid, id))
      .filter((d): d is NonNullable<typeof d> => d !== null);

    if (ownedDocs.length === 0) {
      throw new AppError(
        'Selected documents were not found in your workspace. Please re-upload or select another document.',
        404,
        'DOCUMENTS_NOT_FOUND'
      );
    }

    const hasVectors = ownedDocs.some((d) => vectorStore.hasDocumentVectors(ownerUid, d.documentId));
    if (!hasVectors) {
      throw new AppError(
        'Selected documents have no indexed text chunks yet. Please re-upload the document.',
        422,
        'EMPTY_DOCUMENT_CONTEXT'
      );
    }

    const rag = await answerQuestionWithRag({
      ownerUid,
      question: parsed.question,
      documentIds: parsed.documentIds,
      history: parsed.history,
      vectorStore,
      model: parsed.model,
    });

    const now = new Date().toISOString();
    const conversationId = parsed.conversationId || `conv_${crypto.randomBytes(8).toString('hex')}`;
    const existingConv = vectorStore.getConversation(ownerUid, conversationId);

    vectorStore.upsertConversation({
      conversationId,
      ownerUid,
      title: existingConv?.conversation.title || parsed.question.slice(0, 80),
      documentIds: parsed.documentIds,
      createdAt: existingConv?.conversation.createdAt || now,
      updatedAt: now,
    });

    const userMsgId = `msg_${crypto.randomBytes(8).toString('hex')}`;
    const assistantMsgId = `msg_${crypto.randomBytes(8).toString('hex')}`;

    vectorStore.saveMessage({
      messageId: userMsgId,
      conversationId,
      ownerUid,
      role: 'user',
      content: parsed.question,
      sufficientEvidence: true,
      citations: [],
      createdAt: now,
    });

    vectorStore.saveMessage({
      messageId: assistantMsgId,
      conversationId,
      ownerUid,
      role: 'assistant',
      content: rag.answer,
      sufficientEvidence: rag.sufficientEvidence,
      citations: rag.citations,
      createdAt: new Date(Date.now() + 1).toISOString(),
    });

    res.json({
      conversationId,
      userMessageId: userMsgId,
      assistantMessageId: assistantMsgId,
      ...rag,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/conversations', requireAuth, (req: AuthRequest, res) => {
  const vectorStore = getVectorStore();
  const conversations = vectorStore.listConversations(req.user!.uid);
  res.json({ conversations });
});

router.get('/conversations/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const conversationId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const data = vectorStore.getConversation(req.user!.uid, conversationId);
    if (!data) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.patch('/conversations/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const conversationId = idSchema.parse(req.params.id);
    const parsed = renameConversationSchema.parse(req.body);
    const vectorStore = getVectorStore();
    const updated = vectorStore.renameConversation(req.user!.uid, conversationId, parsed.title);
    if (!updated) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    res.json({ ok: true, conversationId, title: parsed.title });
  } catch (err) {
    next(err);
  }
});

router.delete('/conversations/:id', requireAuth, (req: AuthRequest, res, next) => {
  try {
    const conversationId = idSchema.parse(req.params.id);
    const vectorStore = getVectorStore();
    const deleted = vectorStore.deleteConversation(req.user!.uid, conversationId);
    if (!deleted) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    res.json({ ok: true, deletedConversationId: conversationId });
  } catch (err) {
    next(err);
  }
});

export default router;
