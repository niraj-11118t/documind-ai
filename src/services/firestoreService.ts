import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  ChatMessageRecord,
  ConversationRecord,
  DocumentComparisonRecord,
  DocumentRecord,
  ExtractedEntitiesRecord,
  SavedSummaryRecord,
  UserProfile,
} from '../types';
import { OperationType, db, handleFirestoreError } from './firebase';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

function makeId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}_${random}`.slice(0, 64);
}

export const firestoreService = {
  async ensureUserProfile(params: {
    uid: string;
    name: string;
    email: string;
    profileImage?: string;
  }): Promise<UserProfile> {
    const path = `users/${params.uid}`;
    const ref = doc(db, 'users', params.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const d = snap.data();
        return {
          uid: String(d.uid),
          name: String(d.name),
          email: String(d.email),
          profileImage: d.profileImage ? String(d.profileImage) : '',
          themePreference: (d.themePreference as UserProfile['themePreference']) || 'system',
          aiModelPreference: (d.aiModelPreference as UserProfile['aiModelPreference']) || 'gemini-4-hydrogen',
          chunkSizeTokens: Number(d.chunkSizeTokens || 800),
          chunkOverlapTokens: Number(d.chunkOverlapTokens ?? 150),
          createdAt: toMillis(d.createdAt),
          updatedAt: toMillis(d.updatedAt),
        };
      }

      const payload: Record<string, unknown> = {
        uid: params.uid,
        name: params.name.slice(0, 120) || 'Researcher',
        email: params.email.slice(0, 254),
        themePreference: 'system',
        aiModelPreference: 'gemini-4-hydrogen',
        chunkSizeTokens: 800,
        chunkOverlapTokens: 150,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.profileImage) {
        payload.profileImage = params.profileImage.slice(0, 1000);
      }

      await setDoc(ref, payload);
      return {
        uid: params.uid,
        name: String(payload.name),
        email: String(payload.email),
        profileImage: params.profileImage || '',
        themePreference: 'system',
        aiModelPreference: 'gemini-4-hydrogen',
        chunkSizeTokens: 800,
        chunkOverlapTokens: 150,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async updateUserPreferences(
    uid: string,
    updates: Partial<
      Pick<
        UserProfile,
        'name' | 'profileImage' | 'themePreference' | 'aiModelPreference' | 'chunkSizeTokens' | 'chunkOverlapTokens'
      >
    >
  ): Promise<void> {
    const path = `users/${uid}`;
    try {
      const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (updates.name !== undefined) sanitized.name = updates.name.trim().slice(0, 120);
      if (updates.profileImage !== undefined) sanitized.profileImage = updates.profileImage.slice(0, 1000);
      if (updates.themePreference !== undefined) sanitized.themePreference = updates.themePreference;
      if (updates.aiModelPreference !== undefined) sanitized.aiModelPreference = updates.aiModelPreference;
      if (updates.chunkSizeTokens !== undefined && Number.isFinite(updates.chunkSizeTokens)) {
        sanitized.chunkSizeTokens = Math.min(2000, Math.max(200, Math.round(updates.chunkSizeTokens)));
      }
      if (updates.chunkOverlapTokens !== undefined && Number.isFinite(updates.chunkOverlapTokens)) {
        const sizeBound = typeof sanitized.chunkSizeTokens === 'number' ? Math.floor(sanitized.chunkSizeTokens * 0.5) : 500;
        sanitized.chunkOverlapTokens = Math.min(500, sizeBound, Math.max(0, Math.round(updates.chunkOverlapTokens)));
      }
      await updateDoc(doc(db, 'users', uid), sanitized);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async saveUploadedDocument(
    docMeta: Omit<DocumentRecord, 'createdAt' | 'updatedAt'>,
    chunks: Array<{
      chunkId: string;
      documentId: string;
      ownerUid: string;
      chunkIndex: number;
      pageNumber: number;
      chunkText: string;
    }>
  ): Promise<void> {
    const docPath = `documents/${docMeta.documentId}`;
    try {
      await setDoc(doc(db, 'documents', docMeta.documentId), {
        documentId: docMeta.documentId,
        ownerUid: docMeta.ownerUid,
        filename: docMeta.filename.slice(0, 255),
        fileType: docMeta.fileType,
        fileSize: docMeta.fileSize,
        pageCount: docMeta.pageCount,
        chunkCount: docMeta.chunkCount,
        storagePath: docMeta.storagePath.slice(0, 500),
        sha256Hash: docMeta.sha256Hash.slice(0, 128),
        processingStatus: docMeta.processingStatus,
        extractionMethod: docMeta.extractionMethod,
        previewText: docMeta.previewText.slice(0, 4000),
        usageCount: docMeta.usageCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Persist chunk metadata in batches (max 400 per batch)
      for (let i = 0; i < chunks.length; i += 400) {
        const batch = writeBatch(db);
        const slice = chunks.slice(i, i + 400);
        for (const chunk of slice) {
          batch.set(doc(db, 'documentChunks', chunk.chunkId), {
            chunkId: chunk.chunkId.slice(0, 160),
            documentId: chunk.documentId,
            ownerUid: chunk.ownerUid,
            chunkIndex: chunk.chunkIndex,
            pageNumber: chunk.pageNumber,
            chunkText: chunk.chunkText.slice(0, 9500),
            embeddingReference: `sqlite://documind_vectors/${chunk.chunkId}`,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  },

  async renameDocument(documentId: string, filename: string): Promise<void> {
    const path = `documents/${documentId}`;
    try {
      await updateDoc(doc(db, 'documents', documentId), {
        filename: filename.trim().slice(0, 255),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async incrementDocumentUsage(documentIds: string[], currentDocs: DocumentRecord[]): Promise<void> {
    for (const id of documentIds) {
      const target = currentDocs.find((d) => d.documentId === id);
      if (!target) continue;
      const path = `documents/${id}`;
      try {
        await updateDoc(doc(db, 'documents', id), {
          usageCount: (target.usageCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }
  },

  async deleteDocumentCascade(ownerUid: string, documentId: string): Promise<void> {
    const path = `documents/${documentId}`;
    try {
      // Delete associated chunks
      const chunksSnap = await getDocs(
        query(
          collection(db, 'documentChunks'),
          where('ownerUid', '==', ownerUid),
          where('documentId', '==', documentId)
        )
      );
      const chunkDocs = chunksSnap.docs;
      for (let i = 0; i < chunkDocs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of chunkDocs.slice(i, i + 400)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }

      // Delete associated summaries
      const sumSnap = await getDocs(
        query(
          collection(db, 'summaries'),
          where('ownerUid', '==', ownerUid),
          where('documentId', '==', documentId)
        )
      );
      for (const d of sumSnap.docs) {
        await deleteDoc(d.ref);
      }

      // Delete associated extractions
      const extSnap = await getDocs(
        query(
          collection(db, 'extractions'),
          where('ownerUid', '==', ownerUid),
          where('documentId', '==', documentId)
        )
      );
      for (const d of extSnap.docs) {
        await deleteDoc(d.ref);
      }

      // Delete document metadata itself
      await deleteDoc(doc(db, 'documents', documentId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  subscribeDocuments(ownerUid: string, onData: (docs: DocumentRecord[]) => void) {
    const q = query(collection(db, 'documents'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: DocumentRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            documentId: String(d.documentId),
            ownerUid: String(d.ownerUid),
            filename: String(d.filename),
            fileType: d.fileType as DocumentRecord['fileType'],
            fileSize: Number(d.fileSize || 0),
            pageCount: Number(d.pageCount || 1),
            chunkCount: Number(d.chunkCount || 0),
            storagePath: String(d.storagePath || ''),
            sha256Hash: String(d.sha256Hash || ''),
            processingStatus: (d.processingStatus as DocumentRecord['processingStatus']) || 'ready',
            extractionMethod: (d.extractionMethod as DocumentRecord['extractionMethod']) || 'native',
            previewText: String(d.previewText || ''),
            usageCount: Number(d.usageCount || 0),
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
        });
        items.sort((a, b) => b.createdAt - a.createdAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'documents')
    );
  },

  async ensureConversation(params: {
    conversationId: string;
    ownerUid: string;
    title: string;
    documentIds: string[];
    isNewConversation?: boolean;
  }): Promise<void> {
    if (!params.conversationId || typeof params.conversationId !== 'string') {
      throw new Error('Missing valid conversation ID.');
    }
    const path = `conversations/${params.conversationId}`;
    try {
      const ref = doc(db, 'conversations', params.conversationId);
      let shouldCreate = Boolean(params.isNewConversation);
      if (!shouldCreate) {
        const snap = await getDoc(ref);
        shouldCreate = !snap.exists();
      }
      if (shouldCreate) {
        await setDoc(ref, {
          conversationId: params.conversationId,
          ownerUid: params.ownerUid,
          title: params.title.trim().slice(0, 200) || 'New Research Chat',
          documentIds: params.documentIds.slice(0, 20),
          messageCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async saveConversationExchange(params: {
    conversationId: string;
    ownerUid: string;
    title: string;
    documentIds: string[];
    userMessageId: string;
    assistantMessageId: string;
    question: string;
    answer: string;
    sufficientEvidence: boolean;
    citations: ChatMessageRecord['citations'];
    currentMessageCount: number;
    isNewConversation?: boolean;
  }): Promise<void> {
    if (
      !params.conversationId ||
      !params.userMessageId ||
      !params.assistantMessageId
    ) {
      throw new Error('Missing conversation or message identifier.');
    }
    const convPath = `conversations/${params.conversationId}`;
    try {
      await this.ensureConversation({
        conversationId: params.conversationId,
        ownerUid: params.ownerUid,
        title: params.title,
        documentIds: params.documentIds,
        isNewConversation: params.isNewConversation,
      });

      const userMsgRef = doc(db, 'conversations', params.conversationId, 'messages', params.userMessageId);
      await setDoc(userMsgRef, {
        messageId: params.userMessageId,
        conversationId: params.conversationId,
        ownerUid: params.ownerUid,
        role: 'user',
        content: params.question.trim().slice(0, 32000) || 'Question',
        sufficientEvidence: true,
        citations: [],
        createdAt: serverTimestamp(),
      });

      const assistantMsgRef = doc(db, 'conversations', params.conversationId, 'messages', params.assistantMessageId);
      await setDoc(assistantMsgRef, {
        messageId: params.assistantMessageId,
        conversationId: params.conversationId,
        ownerUid: params.ownerUid,
        role: 'assistant',
        content: params.answer.trim().slice(0, 32000) || 'No response generated.',
        sufficientEvidence: params.sufficientEvidence,
        citations: params.citations.slice(0, 25),
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'conversations', params.conversationId), {
        messageCount: Math.max(0, Math.round(params.currentMessageCount)) + 2,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, convPath);
    }
  },

  async renameConversation(conversationId: string, title: string): Promise<void> {
    const path = `conversations/${conversationId}`;
    try {
      await updateDoc(doc(db, 'conversations', conversationId), {
        title: title.trim().slice(0, 200) || 'Untitled Chat',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async updateConversationDocuments(conversationId: string, documentIds: string[]): Promise<void> {
    const path = `conversations/${conversationId}`;
    try {
      await updateDoc(doc(db, 'conversations', conversationId), {
        documentIds: documentIds.slice(0, 20),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteConversation(ownerUid: string, conversationId: string): Promise<void> {
    const path = `conversations/${conversationId}`;
    try {
      const msgSnap = await getDocs(
        query(collection(db, 'conversations', conversationId, 'messages'), where('ownerUid', '==', ownerUid))
      );
      for (const m of msgSnap.docs) {
        await deleteDoc(m.ref);
      }
      await deleteDoc(doc(db, 'conversations', conversationId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  subscribeConversations(ownerUid: string, onData: (items: ConversationRecord[]) => void) {
    const q = query(collection(db, 'conversations'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: ConversationRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            conversationId: String(d.conversationId),
            ownerUid: String(d.ownerUid),
            title: String(d.title),
            documentIds: Array.isArray(d.documentIds) ? d.documentIds.map(String) : [],
            messageCount: Number(d.messageCount || 0),
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
        });
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'conversations')
    );
  },

  subscribeMessages(ownerUid: string, conversationId: string, onData: (items: ChatMessageRecord[]) => void) {
    const path = `conversations/${conversationId}/messages`;
    const q = query(collection(db, 'conversations', conversationId, 'messages'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: ChatMessageRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            messageId: String(d.messageId),
            conversationId: String(d.conversationId),
            ownerUid: String(d.ownerUid),
            role: d.role as 'user' | 'assistant',
            content: String(d.content),
            sufficientEvidence: Boolean(d.sufficientEvidence),
            citations: Array.isArray(d.citations) ? d.citations : [],
            createdAt: toMillis(d.createdAt),
          };
        });
        items.sort((a, b) => a.createdAt - b.createdAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );
  },

  async saveSummary(summary: Omit<SavedSummaryRecord, 'createdAt'>): Promise<void> {
    const path = `summaries/${summary.summaryId}`;
    try {
      await setDoc(doc(db, 'summaries', summary.summaryId), {
        summaryId: summary.summaryId,
        documentId: summary.documentId,
        documentName: summary.documentName.slice(0, 255),
        ownerUid: summary.ownerUid,
        summaryType: summary.summaryType,
        summaryContent: summary.summaryContent.slice(0, 50000),
        keyPoints: summary.keyPoints.slice(0, 30),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async deleteSummary(summaryId: string): Promise<void> {
    const path = `summaries/${summaryId}`;
    try {
      await deleteDoc(doc(db, 'summaries', summaryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  subscribeSummaries(ownerUid: string, onData: (items: SavedSummaryRecord[]) => void) {
    const q = query(collection(db, 'summaries'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: SavedSummaryRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            summaryId: String(d.summaryId),
            documentId: String(d.documentId),
            documentName: String(d.documentName),
            ownerUid: String(d.ownerUid),
            summaryType: d.summaryType as SavedSummaryRecord['summaryType'],
            summaryContent: String(d.summaryContent),
            keyPoints: Array.isArray(d.keyPoints) ? d.keyPoints.map(String) : [],
            createdAt: toMillis(d.createdAt),
          };
        });
        items.sort((a, b) => b.createdAt - a.createdAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'summaries')
    );
  },

  async saveExtraction(params: Omit<ExtractedEntitiesRecord, 'extractionId' | 'createdAt'>): Promise<string> {
    const extractionId = makeId('ext');
    const path = `extractions/${extractionId}`;
    try {
      await setDoc(doc(db, 'extractions', extractionId), {
        extractionId,
        documentId: params.documentId,
        documentName: params.documentName.slice(0, 255),
        ownerUid: params.ownerUid,
        payload: params.payload,
        totalItems: params.totalItems,
        createdAt: serverTimestamp(),
      });
      return extractionId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  subscribeExtractions(ownerUid: string, onData: (items: ExtractedEntitiesRecord[]) => void) {
    const q = query(collection(db, 'extractions'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: ExtractedEntitiesRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            extractionId: String(d.extractionId),
            documentId: String(d.documentId),
            documentName: String(d.documentName),
            ownerUid: String(d.ownerUid),
            payload: d.payload,
            totalItems: Number(d.totalItems || 0),
            createdAt: toMillis(d.createdAt),
          };
        });
        items.sort((a, b) => b.createdAt - a.createdAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'extractions')
    );
  },

  async saveComparison(params: Omit<DocumentComparisonRecord, 'comparisonId' | 'createdAt'>): Promise<string> {
    const comparisonId = makeId('cmp');
    const path = `comparisons/${comparisonId}`;
    try {
      await setDoc(doc(db, 'comparisons', comparisonId), {
        comparisonId,
        ownerUid: params.ownerUid,
        documentIds: params.documentIds.slice(0, 10),
        documentNames: params.documentNames.slice(0, 10),
        query: params.query.slice(0, 1000),
        result: params.result,
        createdAt: serverTimestamp(),
      });
      return comparisonId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async deleteComparison(comparisonId: string): Promise<void> {
    const path = `comparisons/${comparisonId}`;
    try {
      await deleteDoc(doc(db, 'comparisons', comparisonId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  subscribeComparisons(ownerUid: string, onData: (items: DocumentComparisonRecord[]) => void) {
    const q = query(collection(db, 'comparisons'), where('ownerUid', '==', ownerUid));
    return onSnapshot(
      q,
      (snapshot) => {
        const items: DocumentComparisonRecord[] = snapshot.docs.map((snap) => {
          const d = snap.data();
          return {
            comparisonId: String(d.comparisonId),
            ownerUid: String(d.ownerUid),
            documentIds: Array.isArray(d.documentIds) ? d.documentIds.map(String) : [],
            documentNames: Array.isArray(d.documentNames) ? d.documentNames.map(String) : [],
            query: String(d.query),
            result: d.result,
            createdAt: toMillis(d.createdAt),
          };
        });
        items.sort((a, b) => b.createdAt - a.createdAt);
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'comparisons')
    );
  },
};
