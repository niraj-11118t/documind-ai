import type {
  DocumentComparisonResult,
  RagCitation,
  StructuredExtractionPayload,
  SummaryMode,
} from '../types';
import { triggerDownload } from '../utils/exportUtils';
import { auth } from './firebase';

async function getBearerHeaders(isJson = true): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to perform this action.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export interface ServerAnalyticsDashboard {
  totalDocuments: number;
  totalPages: number;
  totalQuestions: number;
  totalConversations: number;
  totalSummaries: number;
  uploadActivity: Array<{ date: string; uploads: number }>;
  questionActivity: Array<{ date: string; questions: number }>;
  documentUsage: Array<{ name: string; usageCount: number; pages: number }>;
}

export interface ServerConversationSummary {
  conversationId: string;
  ownerUid: string;
  title: string;
  documentIds: string[];
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServerMessageRecord {
  messageId: string;
  conversationId: string;
  ownerUid: string;
  role: 'user' | 'assistant';
  content: string;
  sufficientEvidence: boolean;
  citations: RagCitation[];
  createdAt: string;
}

export interface ServerSummaryRecord {
  summaryId: string;
  documentId: string;
  documentName: string;
  ownerUid: string;
  summaryType: SummaryMode;
  summaryContent: string;
  keyPoints: string[];
  createdAt: string;
}

async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    throw new Error(
      detail
        ? `Network error while contacting server: ${detail}`
        : 'Network error while contacting server. Please check your connection and try again.'
    );
  }
}

async function handleApiResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();
  let data: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON response handled below
    }
  }

  if (!res.ok) {
    const errMsg =
      (data && typeof data.message === 'string' && data.message) ||
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }

  if (!data) {
    const trimmed = rawText.trimStart();
    if (contentType.includes('text/html') || trimmed.startsWith('<')) {
      throw new Error(
        `Server returned HTML instead of JSON (HTTP ${res.status}${res.redirected ? ', redirected' : ''}). Your preview session may have refreshed — please reload the page and try again.`
      );
    }
    throw new Error(
      `Unexpected non-JSON response from server (HTTP ${res.status}, ${contentType || 'unknown content-type'}). Please refresh and try again.`
    );
  }

  return data as T;
}

function extractFilenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
      const base = decoded.split(/[\\/]/).pop()?.trim();
      if (base) return base;
    } catch {
      // Fall back to standard filename parameter
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i);
  const raw = plainMatch?.[1] || plainMatch?.[2];
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').split(/[\\/]/).pop()?.trim();
  return cleaned || null;
}

export interface UploadedDocumentResponse {
  status: 'created' | 'duplicate';
  document: {
    documentId: string;
    ownerUid: string;
    filename: string;
    fileType: 'pdf' | 'docx' | 'txt';
    fileSize: number;
    pageCount: number;
    chunkCount: number;
    storagePath: string;
    sha256Hash: string;
    processingStatus: 'ready' | 'processing' | 'failed';
    extractionMethod: 'native' | 'ocr' | 'text';
    previewText: string;
    usageCount: number;
  };
  chunks?: Array<{
    chunkId: string;
    documentId: string;
    ownerUid: string;
    chunkIndex: number;
    pageNumber: number;
    chunkText: string;
  }>;
}

export const apiClient = {
  async syncAuthSession(endpoint: 'login' | 'register', name?: string) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch(`/api/auth/${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(name ? { name } : {}),
    });
    return handleApiResponse<{ uid: string; email: string; name: string }>(res);
  },

  async uploadDocuments(
    files: File[],
    options?: { chunkSizeTokens?: number; chunkOverlapTokens?: number }
  ): Promise<{ results: UploadedDocumentResponse[] }> {
    const headers = await getBearerHeaders(false);
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    if (options?.chunkSizeTokens) {
      formData.append('chunkSizeTokens', String(options.chunkSizeTokens));
    }
    if (options?.chunkOverlapTokens !== undefined) {
      formData.append('chunkOverlapTokens', String(options.chunkOverlapTokens));
    }
    const res = await apiFetch('/api/documents/upload', {
      method: 'POST',
      headers,
      body: formData,
    });
    return handleApiResponse<{ results: UploadedDocumentResponse[] }>(res);
  },

  async renameDocumentOnServer(documentId: string, filename: string) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ filename }),
    });
    return handleApiResponse<{ document: UploadedDocumentResponse['document'] }>(res);
  },

  async deleteDocumentOnServer(documentId: string) {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
      headers,
    });
    return handleApiResponse<{ ok: boolean }>(res);
  },

  async getDocumentPreview(documentId: string) {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}/preview`, {
      headers,
    });
    return handleApiResponse<{
      document: UploadedDocumentResponse['document'];
      pages: Array<{ pageNumber: number; text: string }>;
    }>(res);
  },

  async downloadDocument(
    documentId: string,
    originalFilename?: string
  ): Promise<{ blob: Blob; filename: string }> {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}/download`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      let errMsg = `Download failed with status ${res.status}`;
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          if (typeof parsed.message === 'string' && parsed.message) {
            errMsg = parsed.message;
          } else if (typeof parsed.error === 'string' && parsed.error) {
            errMsg = parsed.error;
          }
        } catch {
          // Non-JSON error body
        }
      }
      throw new Error(errMsg);
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      throw new Error(
        `Server returned HTML instead of the document file (HTTP ${res.status}). Please reload the page and try again.`
      );
    }

    const blob = await res.blob();
    const headerFilename = extractFilenameFromDisposition(res.headers.get('content-disposition'));
    const fallbackName = originalFilename?.trim().split(/[\\/]/).pop()?.trim();
    const filename = headerFilename || fallbackName || 'document';
    triggerDownload(blob, filename);
    return { blob, filename };
  },

  async askRagQuestion(payload: {
    question: string;
    documentIds: string[];
    conversationId?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  }) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await handleApiResponse<{
      conversationId: string;
      userMessageId: string;
      assistantMessageId: string;
      answer: string;
      sufficientEvidence: boolean;
      citations: RagCitation[];
      followUpQuestions: string[];
      retrievedChunksCount: number;
    }>(res);
    if (
      !data.conversationId ||
      !data.userMessageId ||
      !data.assistantMessageId ||
      typeof data.answer !== 'string' ||
      !Array.isArray(data.citations)
    ) {
      throw new Error('Chat response was missing required answer, citations, or conversation fields.');
    }
    return data;
  },

  async listConversations() {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch('/api/conversations', { headers });
    return handleApiResponse<{ conversations: ServerConversationSummary[] }>(res);
  },

  async getConversation(conversationId: string) {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      headers,
    });
    return handleApiResponse<{
      conversation: ServerConversationSummary;
      messages: ServerMessageRecord[];
    }>(res);
  },

  async getDashboardAnalytics() {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch('/api/analytics/dashboard', { headers });
    return handleApiResponse<ServerAnalyticsDashboard>(res);
  },

  async generateSummary(documentId: string, mode: SummaryMode) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}/summarize`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode }),
    });
    return handleApiResponse<{
      summaryId: string;
      documentId: string;
      documentName: string;
      summaryType: SummaryMode;
      summaryContent: string;
      keyPoints: string[];
      sections: Array<{ heading: string; content: string; pageReferences: number[] }>;
      conclusions: string[];
    }>(res);
  },

  async extractInformation(documentId: string) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}/extract`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    return handleApiResponse<{
      documentId: string;
      documentName: string;
      payload: StructuredExtractionPayload;
      totalItems: number;
    }>(res);
  },

  async compareDocuments(documentIds: string[], query: string) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch('/api/documents/compare', {
      method: 'POST',
      headers,
      body: JSON.stringify({ documentIds, query }),
    });
    return handleApiResponse<{
      documentIds: string[];
      documentNames: string[];
      query: string;
      result: DocumentComparisonResult;
    }>(res);
  },

  async listSummaries() {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch('/api/documents/summaries', { headers });
    return handleApiResponse<{ summaries: ServerSummaryRecord[] }>(res);
  },

  async deleteSummaryOnServer(summaryId: string) {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/documents/summaries/${encodeURIComponent(summaryId)}`, {
      method: 'DELETE',
      headers,
    });
    return handleApiResponse<{ ok: boolean }>(res);
  },

  async renameConversationOnServer(conversationId: string, title: string) {
    const headers = await getBearerHeaders(true);
    const res = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ title }),
    });
    return handleApiResponse<{ ok: boolean; conversationId: string; title: string }>(res);
  },

  async deleteConversationOnServer(conversationId: string) {
    const headers = await getBearerHeaders(false);
    const res = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
      headers,
    });
    return handleApiResponse<{ ok: boolean }>(res);
  },
};
