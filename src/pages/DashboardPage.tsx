import {
  BookMarked,
  FileText,
  Layers,
  MessageSquare,
  MessageSquareText,
  Upload,
} from 'lucide-react';
import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../hooks/useTheme';
import type { ServerAnalyticsDashboard } from '../services/apiClient';
import type { ConversationRecord, DocumentRecord, NavSection, SavedSummaryRecord } from '../types';
import { formatBytes, formatDateShort } from '../utils/exportUtils';

interface DashboardPageProps {
  documents: DocumentRecord[];
  conversations: ConversationRecord[];
  summaries: SavedSummaryRecord[];
  serverAnalytics?: ServerAnalyticsDashboard | null;
  loading: boolean;
  onOpenUpload: () => void;
  onNavigate: (section: NavSection) => void;
  onSelectChatDocument: (documentId: string) => void;
}

export function DashboardPage({
  documents,
  conversations,
  summaries,
  serverAnalytics,
  loading,
  onOpenUpload,
  onNavigate,
  onSelectChatDocument,
}: DashboardPageProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const metrics = useMemo(() => {
    const totalPages = documents.reduce((sum, d) => sum + (d.pageCount || 0), 0);
    const convQuestions = conversations.reduce((sum, c) => sum + Math.ceil((c.messageCount || 0) / 2), 0);
    const totalQuestions = Math.max(convQuestions, serverAnalytics?.totalQuestions ?? 0);
    const totalConversations = Math.max(conversations.length, serverAnalytics?.totalConversations ?? 0);
    return {
      totalDocuments: Math.max(documents.length, serverAnalytics?.totalDocuments ?? 0),
      totalPages: Math.max(totalPages, serverAnalytics?.totalPages ?? 0),
      totalQuestions,
      totalConversations,
      totalSummaries: Math.max(summaries.length, serverAnalytics?.totalSummaries ?? 0),
    };
  }, [documents, conversations, summaries, serverAnalytics]);

  const uploadActivity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of documents) {
      const day = new Date(d.createdAt).toISOString().slice(0, 10);
      counts.set(day, (counts.get(day) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, uploads]) => ({ date: date.slice(5), uploads }));
  }, [documents]);

  const questionActivity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of conversations) {
      const q = Math.ceil((c.messageCount || 0) / 2);
      if (q <= 0) continue;
      const day = new Date(c.updatedAt).toISOString().slice(0, 10);
      counts.set(day, (counts.get(day) || 0) + q);
    }
    if (counts.size === 0 && serverAnalytics?.questionActivity?.length) {
      return serverAnalytics.questionActivity.map((item) => ({
        date: item.date.slice(5),
        questions: item.questions,
      }));
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, questions]) => ({ date: date.slice(5), questions }));
  }, [conversations, serverAnalytics]);

  const usageData = useMemo(() => {
    const docsSorted = [...documents]
      .sort((a, b) => b.usageCount - a.usageCount)
      .slice(0, 6)
      .map((d) => ({
        name: d.filename.length > 18 ? `${d.filename.slice(0, 15)}...` : d.filename,
        queries: d.usageCount,
        pages: d.pageCount,
      }));
    if (docsSorted.every((d) => d.queries === 0) && serverAnalytics?.documentUsage?.length) {
      return serverAnalytics.documentUsage.map((d) => ({
        name: d.name,
        queries: d.usageCount,
        pages: d.pages,
      }));
    }
    return docsSorted;
  }, [documents, serverAnalytics]);

  const recentDocuments = useMemo(() => documents.slice(0, 5), [documents]);
  const mostUsedDocuments = useMemo(
    () => [...documents].sort((a, b) => b.usageCount - a.usageCount).slice(0, 5),
    [documents]
  );

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTick = isDark ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '8px',
    fontSize: '12px',
    color: isDark ? '#f1f5f9' : '#0f172a',
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="grid lg:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Research Overview
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Real-time metrics across your uploaded documents, RAG queries, and saved analyses.
          </p>
        </div>
        {documents.length > 0 && (
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquareText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Ask AI About Documents
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          { label: 'Uploaded Documents', value: metrics.totalDocuments, icon: FileText },
          { label: 'Pages Processed', value: metrics.totalPages, icon: Layers },
          { label: 'Questions Asked', value: metrics.totalQuestions, icon: MessageSquare },
          { label: 'Conversations', value: metrics.totalConversations, icon: MessageSquareText },
          { label: 'Saved Summaries', value: metrics.totalSummaries, icon: BookMarked },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{kpi.label}</span>
                <Icon className="w-4 h-4" />
              </div>
              <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {documents.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center mx-auto text-blue-600 dark:text-blue-400">
            <Upload className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Your research workspace is empty
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Upload your first PDF, DOCX, or TXT document to index semantic chunks, ask grounded questions, and track real usage analytics.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
          >
            <Upload className="w-4 h-4" />
            Upload First Document
          </button>
        </div>
      ) : (
        <>
          {/* 3 Recharts Analytics Panels */}
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Document Upload Activity
                </h2>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {uploadActivity.length} active days
                </span>
              </div>
              <div className="h-52 w-full">
                {uploadActivity.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={uploadActivity}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                      <XAxis dataKey="date" tick={{ fill: axisTick, fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fill: axisTick, fontSize: 11 }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Area
                        type="monotone"
                        dataKey="uploads"
                        stroke="#2563eb"
                        fill="#3b82f6"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    No upload activity recorded yet.
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Questions Asked Over Time
                </h2>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {metrics.totalQuestions} total
                </span>
              </div>
              <div className="h-52 w-full">
                {questionActivity.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={questionActivity}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                      <XAxis dataKey="date" tick={{ fill: axisTick, fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fill: axisTick, fontSize: 11 }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="questions" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    Ask a question in AI Document Chat to populate this chart.
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Document Usage Analytics
                </h2>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  Top {usageData.length}
                </span>
              </div>
              <div className="h-52 w-full">
                {usageData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={usageData} layout="vertical" margin={{ left: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: axisTick, fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={100}
                        tick={{ fill: axisTick, fontSize: 11 }}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="queries" name="AI Queries" fill="#2563eb" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    No document query usage recorded yet.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tables: Recent & Most Used */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recently Uploaded Documents
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentDocuments.map((doc) => (
                  <div
                    key={doc.documentId}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {doc.filename}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {doc.fileType.toUpperCase()} · {doc.pageCount} pages · {formatBytes(doc.fileSize)} ·{' '}
                        {formatDateShort(doc.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectChatDocument(doc.documentId)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Chat
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Most Frequently Used Documents
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">By AI query count</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {mostUsedDocuments.map((doc) => (
                  <div
                    key={doc.documentId}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {doc.filename}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {doc.chunkCount} chunks · {doc.extractionMethod.toUpperCase()} extraction
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                      {doc.usageCount} queries
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
