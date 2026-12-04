import { z } from 'zod';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(ID_PATTERN, 'Identifier must contain only alphanumeric characters, underscores, or hyphens.');

export const renameDocumentSchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required').max(255, 'Filename must be 255 characters or fewer'),
});

export const chatRequestSchema = z.object({
  question: z.string().trim().min(1, 'Question cannot be empty').max(4000, 'Question is too long'),
  documentIds: z.array(idSchema).min(1, 'Select at least one document').max(20, 'Maximum 20 documents per chat'),
  conversationId: idSchema.optional(),
  model: z.enum(['gemini-4-hydrogen', 'gemini-4-neon']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      })
    )
    .max(20)
    .optional(),
});

export const summarizeRequestSchema = z.object({
  mode: z.enum(['short', 'detailed', 'executive']),
  model: z.enum(['gemini-4-hydrogen', 'gemini-4-neon']).optional(),
});

export const extractRequestSchema = z.object({
  model: z.enum(['gemini-4-hydrogen', 'gemini-4-neon']).optional(),
});

export const compareRequestSchema = z.object({
  documentIds: z.array(idSchema).min(2, 'Select at least 2 documents to compare').max(6, 'Maximum 6 documents'),
  query: z.string().trim().min(1).max(1000).default('Compare all major findings, differences, statistics, and recommendations across these documents.'),
  model: z.enum(['gemini-4-hydrogen', 'gemini-4-neon']).optional(),
});

export const authSyncSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
});

export const renameConversationSchema = z.object({
  title: z.string().trim().min(1, 'Conversation title is required').max(200, 'Title must be 200 characters or fewer'),
});

