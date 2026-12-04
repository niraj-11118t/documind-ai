import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthView } from './components/AuthView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UploadModal } from './components/UploadModal';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider } from './hooks/useTheme';
import { ToastProvider } from './hooks/useToast';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { ChatPage } from './pages/ChatPage';
import { ComparisonPage } from './pages/ComparisonPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { SummariesPage } from './pages/SummariesPage';
import { apiClient, type ServerAnalyticsDashboard } from './services/apiClient';
import { firestoreService } from './services/firestoreService';
import type {
  ConversationRecord,
  DocumentComparisonRecord,
  DocumentRecord,
  NavSection,
  SavedSummaryRecord,
} from './types';

function DocuMindWorkspace() {
  const { firebaseUser, isAuthReady, needsEmailVerification } = useAuth();

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [uploadOpen, setUploadOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [firestoreConversations, setFirestoreConversations] = useState<ConversationRecord[]>([]);
  const [serverConversations, setServerConversations] = useState<ConversationRecord[]>([]);
  const [serverAnalytics, setServerAnalytics] = useState<ServerAnalyticsDashboard | null>(null);
  const [firestoreSummaries, setFirestoreSummaries] = useState<SavedSummaryRecord[]>([]);
  const [serverSummaries, setServerSummaries] = useState<SavedSummaryRecord[]>([]);
  const [comparisons, setComparisons] = useState<DocumentComparisonRecord[]>([]);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [selectedChatDocIds, setSelectedChatDocIds] = useState<string[]>([]);

  const refreshServerWorkspace = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    try {
      const [convRes, analyticsRes, sumRes] = await Promise.all([
        apiClient.listConversations().catch(() => null),
        apiClient.getDashboardAnalytics().catch(() => null),
        apiClient.listSummaries().catch(() => null),
      ]);
      if (convRes && Array.isArray(convRes.conversations)) {
        setServerConversations(
          convRes.conversations.map((c) => ({
            conversationId: c.conversationId,
            ownerUid: c.ownerUid,
            title: c.title,
            documentIds: c.documentIds || [],
            messageCount: Number(c.messageCount || 0),
            createdAt: Date.parse(c.createdAt) || Date.now(),
            updatedAt: Date.parse(c.updatedAt) || Date.now(),
          }))
        );
      }
      if (sumRes && Array.isArray(sumRes.summaries)) {
        setServerSummaries(
          sumRes.summaries.map((s) => ({
            summaryId: s.summaryId,
            documentId: s.documentId,
            documentName: s.documentName,
            ownerUid: s.ownerUid,
            summaryType: s.summaryType,
            summaryContent: s.summaryContent,
            keyPoints: s.keyPoints || [],
            createdAt: Date.parse(s.createdAt) || Date.now(),
          }))
        );
      }
      if (analyticsRes) {
        setServerAnalytics(analyticsRes);
      }
    } catch {
      // Ignore transient background sync errors
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!isAuthReady || !firebaseUser || !firebaseUser.emailVerified) {
      setDocuments([]);
      setFirestoreConversations([]);
      setServerConversations([]);
      setServerAnalytics(null);
      setFirestoreSummaries([]);
      setServerSummaries([]);
      setComparisons([]);
      setDocsLoading(false);
      return;
    }

    setDocsLoading(true);
    const uid = firebaseUser.uid;
    const unsubDocs = firestoreService.subscribeDocuments(uid, (items) => {
      setDocuments(items);
      setDocsLoading(false);
      setSelectedChatDocIds((prev) => {
        const valid = prev.filter((id) => items.some((d) => d.documentId === id));
        if (valid.length > 0) return valid;
        return items.length > 0 ? [items[0].documentId] : [];
      });
    });
    const unsubConvs = firestoreService.subscribeConversations(uid, setFirestoreConversations);
    const unsubSums = firestoreService.subscribeSummaries(uid, setFirestoreSummaries);
    const unsubCmps = firestoreService.subscribeComparisons(uid, setComparisons);

    void refreshServerWorkspace();

    return () => {
      unsubDocs();
      unsubConvs();
      unsubSums();
      unsubCmps();
    };
  }, [isAuthReady, firebaseUser, refreshServerWorkspace]);

  const conversations = useMemo(() => {
    const merged = new Map<string, ConversationRecord>();
    for (const c of serverConversations) {
      merged.set(c.conversationId, c);
    }
    for (const c of firestoreConversations) {
      const existing = merged.get(c.conversationId);
      if (!existing) {
        merged.set(c.conversationId, c);
      } else {
        merged.set(c.conversationId, {
          ...existing,
          ...c,
          messageCount: Math.max(c.messageCount || 0, existing.messageCount || 0),
          updatedAt: Math.max(c.updatedAt || 0, existing.updatedAt || 0),
        });
      }
    }
    return Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [firestoreConversations, serverConversations]);

  const summaries = useMemo(() => {
    const merged = new Map<string, SavedSummaryRecord>();
    for (const s of serverSummaries) {
      merged.set(s.summaryId, s);
    }
    for (const s of firestoreSummaries) {
      merged.set(s.summaryId, s);
    }
    return Array.from(merged.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [firestoreSummaries, serverSummaries]);

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!firebaseUser || needsEmailVerification) {
    return <AuthView />;
  }

  const handleChatWithDocument = (documentId: string) => {
    setSelectedChatDocIds([documentId]);
    setActiveConversationId(null);
    setActiveSection('chat');
  };

  const handleOpenConversation = (conversationId: string, docIds: string[]) => {
    setActiveConversationId(conversationId);
    if (docIds.length > 0) {
      setSelectedChatDocIds(docIds);
    }
    setActiveSection('chat');
  };

  return (
    <WorkspaceLayout
      activeSection={activeSection}
      onNavigate={(section) => {
        setActiveSection(section);
        if (section === 'dashboard' || section === 'history' || section === 'summaries') {
          void refreshServerWorkspace();
        }
      }}
      onOpenUpload={() => setUploadOpen(true)}
    >
      {activeSection === 'dashboard' && (
        <DashboardPage
          documents={documents}
          conversations={conversations}
          summaries={summaries}
          serverAnalytics={serverAnalytics}
          loading={docsLoading}
          onOpenUpload={() => setUploadOpen(true)}
          onNavigate={setActiveSection}
          onSelectChatDocument={handleChatWithDocument}
        />
      )}

      {activeSection === 'documents' && (
        <DocumentsPage
          documents={documents}
          loading={docsLoading}
          onOpenUpload={() => setUploadOpen(true)}
          onChatWithDocument={handleChatWithDocument}
          onDocumentsChanged={() => void refreshServerWorkspace()}
        />
      )}

      {activeSection === 'chat' && (
        <ChatPage
          documents={documents}
          conversations={conversations}
          activeConversationId={activeConversationId}
          selectedDocumentIds={selectedChatDocIds}
          onSelectConversation={setActiveConversationId}
          onChangeSelectedDocuments={setSelectedChatDocIds}
          onOpenUpload={() => setUploadOpen(true)}
          onChatCompleted={() => void refreshServerWorkspace()}
        />
      )}

      {activeSection === 'compare' && (
        <ComparisonPage
          documents={documents}
          comparisons={comparisons}
          onOpenUpload={() => setUploadOpen(true)}
          onComparisonCompleted={() => void refreshServerWorkspace()}
        />
      )}

      {activeSection === 'summaries' && (
        <SummariesPage
          documents={documents}
          summaries={summaries}
          onOpenUpload={() => setUploadOpen(true)}
          onSummariesChanged={() => void refreshServerWorkspace()}
        />
      )}

      {activeSection === 'history' && (
        <HistoryPage
          conversations={conversations}
          documents={documents}
          onOpenConversation={handleOpenConversation}
          onCreateNewChat={() => {
            setActiveConversationId(null);
            setActiveSection('chat');
          }}
          onConversationChanged={() => void refreshServerWorkspace()}
        />
      )}

      {activeSection === 'settings' && <SettingsPage documents={documents} />}

      <UploadModal
        open={uploadOpen}
        onClose={() => {
          setUploadOpen(false);
          void refreshServerWorkspace();
        }}
      />
    </WorkspaceLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <DocuMindWorkspace />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
