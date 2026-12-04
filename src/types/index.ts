export type NavSection =
  | 'dashboard'
  | 'documents'
  | 'chat'
  | 'compare'
  | 'summaries'
  | 'history'
  | 'settings';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  profileImage?: string;
  themePreference: ThemePreference;
  aiModelPreference: 'gemini-4-hydrogen' | 'gemini-4-neon';
  chunkSizeTokens: number;
  chunkOverlapTokens: number;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentRecord {
  documentId: string;
  ownerUid: string;
  filename: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  storagePath: string;
  sha256Hash: string;
  processingStatus: 'processing' | 'ready' | 'failed';
  extractionMethod: 'native' | 'ocr' | 'text';
  previewText: string;
  usageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentChunkRecord {
  chunkId: string;
  documentId: string;
  ownerUid: string;
  chunkIndex: number;
  pageNumber: number;
  chunkText: string;
  embeddingReference: string;
  createdAt: number;
}

export interface RagCitation {
  documentId: string;
  documentName: string;
  pageNumber: number;
  snippet: string;
}

export interface ConversationRecord {
  conversationId: string;
  ownerUid: string;
  title: string;
  documentIds: string[];
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessageRecord {
  messageId: string;
  conversationId: string;
  ownerUid: string;
  role: 'user' | 'assistant';
  content: string;
  sufficientEvidence: boolean;
  citations: RagCitation[];
  followUpQuestions?: string[];
  createdAt: number;
}

export type SummaryMode = 'short' | 'detailed' | 'executive';

export interface SavedSummaryRecord {
  summaryId: string;
  documentId: string;
  documentName: string;
  ownerUid: string;
  summaryType: SummaryMode;
  summaryContent: string;
  keyPoints: string[];
  createdAt: number;
}

export interface ExtractedItem {
  value: string;
  context: string;
  documentName: string;
  pageNumber: number;
}

export interface StructuredExtractionPayload {
  names: ExtractedItem[];
  organizations: ExtractedItem[];
  dates: ExtractedItem[];
  financialAmounts: ExtractedItem[];
  emailAddresses: ExtractedItem[];
  contactDetails: ExtractedItem[];
  statistics: ExtractedItem[];
  actionItems: ExtractedItem[];
  decisions: ExtractedItem[];
  keyStatements: ExtractedItem[];
}

export interface ExtractedEntitiesRecord {
  extractionId: string;
  documentId: string;
  documentName: string;
  ownerUid: string;
  payload: StructuredExtractionPayload;
  totalItems: number;
  createdAt: number;
}

export interface ComparisonEvidence {
  documentId: string;
  documentName: string;
  pageNumber: number;
  evidence: string;
}

export interface ComparisonPoint {
  title: string;
  detail: string;
  sources: ComparisonEvidence[];
}

export interface DocumentComparisonResult {
  overview: string;
  similarities: ComparisonPoint[];
  differences: ComparisonPoint[];
  contradictions: ComparisonPoint[];
  statisticChanges: ComparisonPoint[];
  conclusionDifferences: ComparisonPoint[];
  missingInformation: ComparisonPoint[];
  recommendationChanges: ComparisonPoint[];
}

export interface DocumentComparisonRecord {
  comparisonId: string;
  ownerUid: string;
  documentIds: string[];
  documentNames: string[];
  query: string;
  result: DocumentComparisonResult;
  createdAt: number;
}
