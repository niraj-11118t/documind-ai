import {
  BookOpen,
  Check,
  FileText,
  Loader2,
  MessageSquarePlus,
  Send,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import type {
  ChatMessageRecord,
  ConversationRecord,
  DocumentRecord,
  RagCitation,
} from '../types';
import { formatBytes } from '../utils/exportUtils';

interface ChatPageProps {
  documents: DocumentRecord[];
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  selectedDocumentIds: string[];
  onSelectConversation: (conversationId: string | null) => void;
  onChangeSelectedDocuments: (ids: string[]) => void;
  onOpenUpload: () => void;
  onChatCompleted?: () => void;
}

const SUGGESTED_QUESTIONS = [
  'What is this document about?',
  'Summarize the important findings.',
  'What are the main objectives and conclusions?',
  'Extract all important dates and deadlines.',
  'What are the financial details or key numbers?',
  'Explain the main problems discussed in simple English.',
];

export function ChatPage({
  documents,
  conversations,
  activeConversationId,
  selectedDocumentIds,
  onSelectConversation,
  onChangeSelectedDocuments,
  onOpenUpload,
  onChatCompleted,
}: ChatPageProps) {
  const { firebaseUser } = useAuth();
  const { notify } = useToast();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<{ doc: DocumentRecord; page: number } | null>(null);
  const [suggestedFollowUps, setSuggestedFollowUps] = useState<string[]>([]);

  useEffect(() => {
    if (!firebaseUser || !activeConversationId) {
      setMessages([]);
      return;
    }
    setMessages((prev) => (prev[0]?.conversationId === activeConversationId ? prev : []));
    let cancelled = false;
    const unsub = firestoreService.subscribeMessages(firebaseUser.uid, activeConversationId, (fsMsgs) => {
      if (cancelled) return;
      if (fsMsgs.length > 0) {
        setMessages(fsMsgs);
      } else {
        void apiClient
          .getConversation(activeConversationId)
          .then((serverData) => {
            if (cancelled || !serverData?.messages?.length) return;
            setMessages(
              serverData.messages.map((m) => ({
                messageId: m.messageId,
                conversationId: m.conversationId,
                ownerUid: m.ownerUid,
                role: m.role,
                content: m.content,
                sufficientEvidence: m.sufficientEvidence,
                citations: m.citations || [],
                createdAt: Date.parse(m.createdAt) || Date.now(),
              }))
            );
          })
          .catch(() => undefined);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [firebaseUser, activeConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const selectedDocs = useMemo(
    () => documents.filter((d) => selectedDocumentIds.includes(d.documentId)),
    [documents, selectedDocumentIds]
  );

  const toggleDocument = (docId: string) => {
    const next = selectedDocumentIds.includes(docId)
      ? selectedDocumentIds.filter((id) => id !== docId)
      : [...selectedDocumentIds, docId];
    onChangeSelectedDocuments(next);
    if (activeConversationId) {
      void firestoreService.updateConversationDocuments(activeConversationId, next).catch(() => undefined);
    }
  };

  const handleSend = async (promptText?: string) => {
    if (!firebaseUser) return;
    const text = (promptText ?? question).trim();
    if (!text) return;

    if (selectedDocumentIds.length === 0) {
      notify('info', 'Select at least one document', 'Choose one or more documents on the left panel before asking a question.');
      return;
    }

    setSending(true);
    if (!promptText) setQuestion('');

    try {
      const historyPayload = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await apiClient.askRagQuestion({
        question: text,
        documentIds: selectedDocumentIds,
        conversationId: activeConversationId || undefined,
        history: historyPayload,
      });

      const now = Date.now();
      const userRecord: ChatMessageRecord = {
        messageId: res.userMessageId,
        conversationId: res.conversationId,
        ownerUid: firebaseUser.uid,
        role: 'user',
        content: text,
        sufficientEvidence: true,
        citations: [],
        createdAt: now,
      };
      const assistantRecord: ChatMessageRecord = {
        messageId: res.assistantMessageId,
        conversationId: res.conversationId,
        ownerUid: firebaseUser.uid,
        role: 'assistant',
        content: res.answer,
        sufficientEvidence: res.sufficientEvidence,
        citations: res.citations,
        createdAt: now + 1,
      };

      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.messageId));
        const next = [...prev];
        if (!existingIds.has(userRecord.messageId)) next.push(userRecord);
        if (!existingIds.has(assistantRecord.messageId)) next.push(assistantRecord);
        return next;
      });

      const existingConv = conversations.find((c) => c.conversationId === res.conversationId);
      const title = existingConv?.title || text.slice(0, 80);

      try {
        await firestoreService.saveConversationExchange({
          conversationId: res.conversationId,
          ownerUid: firebaseUser.uid,
          title,
          documentIds: selectedDocumentIds,
          userMessageId: res.userMessageId,
          assistantMessageId: res.assistantMessageId,
          question: text,
          answer: res.answer,
          sufficientEvidence: res.sufficientEvidence,
          citations: res.citations,
          currentMessageCount: existingConv?.messageCount ?? messages.length,
          isNewConversation: !existingConv,
        });
        await firestoreService.incrementDocumentUsage(selectedDocumentIds, documents);
      } catch (fsErr) {
        console.warn('Firestore chat sync warning:', fsErr);
      }

      if (activeConversationId !== res.conversationId) {
        onSelectConversation(res.conversationId);
      }
      setSuggestedFollowUps(res.followUpQuestions || []);
      onChatCompleted?.();
    } catch (err) {
      notify('error', 'Failed to answer question', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleSend();
  };

  const handleCitationClick = (citation: RagCitation) => {
    const doc = documents.find((d) => d.documentId === citation.documentId);
    if (doc) {
      setPreviewTarget({ doc, page: citation.pageNumber });
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6 min-h-[560px] lg:h-[calc(100vh-8.5rem)]">
      {/* Left Panel: Document Selector + Info + Conversation Switcher */}
      <aside className="lg:col-span-4 xl:col-span-3 max-h-72 lg:max-h-none flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Source Documents
          </h2>
          <button
            type="button"
            onClick={() => {
              onSelectConversation(null);
              setMessages([]);
              setSuggestedFollowUps([]);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {documents.length === 0 ? (
            <div className="p-4 text-center space-y-3">
              <FileText className="w-6 h-6 mx-auto text-slate-400" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload documents to start asking grounded questions.
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {documents.map((doc) => {
                const selected = selectedDocumentIds.includes(doc.documentId);
                return (
                  <button
                    key={doc.documentId}
                    type="button"
                    onClick={() => toggleDocument(doc.documentId)}
                    className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-lg border transition-colors ${
                      selected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div
                      className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                        selected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {doc.filename}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {doc.fileType.toUpperCase()} · {doc.pageCount}p · {formatBytes(doc.fileSize)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {conversations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="px-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                Recent Conversations
              </p>
              {conversations.slice(0, 8).map((conv) => (
                <button
                  key={conv.conversationId}
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.conversationId);
                    if (conv.documentIds.length > 0) {
                      onChangeSelectedDocuments(conv.documentIds);
                    }
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors truncate ${
                    activeConversationId === conv.conversationId
                      ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  {conv.title}
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedDocs.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            {selectedDocs.length} selected · {selectedDocs.reduce((s, d) => s + d.pageCount, 0)} total pages
          </div>
        )}
      </aside>

      {/* Right Panel: Chat Stream & Grounded Citations */}
      <section className="lg:col-span-8 xl:col-span-9 min-h-[460px] lg:min-h-0 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeConversationId
                ? conversations.find((c) => c.conversationId === activeConversationId)?.title || 'Document Research Chat'
                : 'AI Document Chat'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {selectedDocs.length > 0
                ? `Searching across: ${selectedDocs.map((d) => d.filename).join(', ')}`
                : 'Select one or more documents on the left to ground AI responses.'}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 space-y-6">
              <div className="space-y-2 text-center">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Ask anything about your selected documents
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Answers are generated strictly from indexed document chunks with exact page citations.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending || selectedDocumentIds.length === 0}
                    onClick={() => void handleSend(q)}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.messageId}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-3xl rounded-xl px-4 py-3.5 text-sm leading-relaxed space-y-3 ${
                    msg.role === 'user'
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                  {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Verified Sources
                      </p>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {msg.citations.map((cit, idx) => (
                          <button
                            key={`${cit.documentId}_${cit.pageNumber}_${idx}`}
                            type="button"
                            onClick={() => handleCitationClick(cit)}
                            className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 p-2.5 transition-colors space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-600 dark:text-blue-400">
                              <span className="truncate flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                                {cit.documentName}
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                p.{cit.pageNumber}
                              </span>
                            </div>
                            {cit.snippet && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                "{cit.snippet}"
                              </p>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>Searching document embeddings and verifying evidence...</span>
              </div>
            </div>
          )}

          {!sending && suggestedFollowUps.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {suggestedFollowUps.map((fq) => (
                <button
                  key={fq}
                  type="button"
                  onClick={() => void handleSend(fq)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 transition-colors"
                >
                  {fq}
                </button>
              ))}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={sending}
            placeholder={
              selectedDocumentIds.length > 0
                ? 'Ask a question grounded in your selected documents...'
                : 'Select one or more documents on the left first...'
            }
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <button
            type="submit"
            disabled={sending || !question.trim() || selectedDocumentIds.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50 shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>

      <DocumentPreviewModal
        document={previewTarget?.doc || null}
        initialPage={previewTarget?.page || 1}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
