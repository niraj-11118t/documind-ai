import { ArrowRight, Edit3, History, MessageSquarePlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import type { ConversationRecord, DocumentRecord } from '../types';
import { formatDateTime } from '../utils/exportUtils';

interface HistoryPageProps {
  conversations: ConversationRecord[];
  documents: DocumentRecord[];
  onOpenConversation: (conversationId: string, documentIds: string[]) => void;
  onCreateNewChat: () => void;
  onConversationChanged?: () => void;
}

export function HistoryPage({
  conversations,
  documents,
  onOpenConversation,
  onCreateNewChat,
  onConversationChanged,
}: HistoryPageProps) {
  const { firebaseUser } = useAuth();
  const { notify } = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');

  const handleRename = async (convId: string) => {
    const nextTitle = titleDraft.trim();
    if (!nextTitle) {
      setEditingId(null);
      return;
    }
    try {
      await Promise.all([
        apiClient.renameConversationOnServer(convId, nextTitle).catch(() => undefined),
        firestoreService.renameConversation(convId, nextTitle).catch(() => undefined),
      ]);
      setEditingId(null);
      notify('success', 'Conversation renamed');
      onConversationChanged?.();
    } catch (err) {
      notify('error', 'Rename failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (convId: string) => {
    if (!firebaseUser) return;
    try {
      await apiClient.deleteConversationOnServer(convId).catch(() => undefined);
      await firestoreService.deleteConversation(firebaseUser.uid, convId).catch(() => undefined);
      notify('success', 'Conversation deleted');
      onConversationChanged?.();
    } catch (err) {
      notify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const getDocNames = (docIds: string[]) => {
    return docIds
      .map((id) => documents.find((d) => d.documentId === id)?.filename)
      .filter(Boolean)
      .join(', ');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Chat History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Resume, rename, or remove saved document research conversations.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNewChat}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap shrink-0"
        >
          <MessageSquarePlus className="w-4 h-4" />
          New Conversation
        </button>
      </div>

      {conversations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <History className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No saved conversations yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Start asking questions in AI Document Chat to build your research history.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {conversations.map((conv) => {
            const docLabel = getDocNames(conv.documentIds);
            return (
              <div
                key={conv.conversationId}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  {editingId === conv.conversationId ? (
                    <div className="flex items-center gap-2 max-w-md">
                      <input
                        type="text"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleRename(conv.conversationId);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="flex-1 rounded border border-blue-500 bg-white dark:bg-slate-950 px-2.5 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRename(conv.conversationId)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {conv.title}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    {conv.messageCount} messages · Updated {formatDateTime(conv.updatedAt)}
                    {docLabel ? ` · Docs: ${docLabel}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenConversation(conv.conversationId, conv.documentIds)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Continue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Rename conversation"
                    onClick={() => {
                      setEditingId(conv.conversationId);
                      setTitleDraft(conv.title);
                    }}
                    className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Delete conversation"
                    onClick={() => void handleDelete(conv.conversationId)}
                    className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
