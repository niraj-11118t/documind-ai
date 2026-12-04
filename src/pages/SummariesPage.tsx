import { BookMarked, Download, FileText, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import type { DocumentRecord, SavedSummaryRecord, SummaryMode } from '../types';
import { exportSummaryAsPdf, exportSummaryAsTxt, formatDateShort } from '../utils/exportUtils';

interface SummariesPageProps {
  documents: DocumentRecord[];
  summaries: SavedSummaryRecord[];
  onOpenUpload: () => void;
  onSummariesChanged?: () => void;
}

export function SummariesPage({ documents, summaries, onOpenUpload, onSummariesChanged }: SummariesPageProps) {
  const { firebaseUser } = useAuth();
  const { notify } = useToast();

  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [mode, setMode] = useState<SummaryMode>('short');
  const [generating, setGenerating] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | SummaryMode>('all');
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(null);

  const filteredSummaries = useMemo(() => {
    return summaries.filter((s) => filterMode === 'all' || s.summaryType === filterMode);
  }, [summaries, filterMode]);

  const activeSummary = useMemo(
    () =>
      filteredSummaries.find((s) => s.summaryId === activeSummaryId) ||
      filteredSummaries[0] ||
      null,
    [filteredSummaries, activeSummaryId]
  );

  const handleGenerate = async () => {
    if (!firebaseUser) return;
    const docId = selectedDocId || documents[0]?.documentId;
    if (!docId) {
      notify('info', 'Upload a document first', 'You need at least one uploaded document to generate a summary.');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiClient.generateSummary(docId, mode);
      try {
        await firestoreService.saveSummary({
          summaryId: res.summaryId,
          documentId: res.documentId,
          documentName: res.documentName,
          ownerUid: firebaseUser.uid,
          summaryType: res.summaryType,
          summaryContent: res.summaryContent,
          keyPoints: res.keyPoints,
        });
        await firestoreService.incrementDocumentUsage([docId], documents);
      } catch (fsErr) {
        console.warn('Firestore summary sync warning:', fsErr);
      }
      setActiveSummaryId(res.summaryId);
      onSummariesChanged?.();
      notify('success', `${mode[0].toUpperCase() + mode.slice(1)} summary saved`);
    } catch (err) {
      notify('error', 'Failed to generate summary', err instanceof Error ? err.message : undefined);
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteSummary = async (summaryId: string) => {
    try {
      await Promise.all([
        apiClient.deleteSummaryOnServer(summaryId).catch(() => undefined),
        firestoreService.deleteSummary(summaryId).catch(() => undefined),
      ]);
      onSummariesChanged?.();
      notify('success', 'Summary deleted');
    } catch (err) {
      notify('error', 'Failed to delete summary', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Saved Summaries
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Generate Short, Detailed, or Executive summaries and export them as PDF or TXT.
        </p>
      </div>

      {/* Generator Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-end gap-4">
        <div className="flex-1 space-y-1.5">
          <label htmlFor="sum-doc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Target Document
          </label>
          <select
            id="sum-doc"
            value={selectedDocId || documents[0]?.documentId || ''}
            onChange={(e) => setSelectedDocId(e.target.value)}
            disabled={documents.length === 0}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          >
            {documents.length === 0 ? (
              <option value="">No documents available</option>
            ) : (
              documents.map((d) => (
                <option key={d.documentId} value={d.documentId}>
                  {d.filename} ({d.pageCount} pages)
                </option>
              ))
            )}
          </select>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Summary Mode
          </span>
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            {(['short', 'detailed', 'executive'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3.5 py-1.5 rounded-md font-medium capitalize transition-colors ${
                  mode === m
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={generating || documents.length === 0}
          onClick={handleGenerate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {generating ? 'Generating...' : 'Generate Summary'}
        </button>
      </div>

      {summaries.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <BookMarked className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No saved summaries yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {documents.length === 0
              ? 'Upload a document first, then generate a Short, Detailed, or Executive summary.'
              : 'Choose a document and mode above, then click Generate Summary.'}
          </p>
          {documents.length === 0 && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              Upload Document
            </button>
          )}
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* List */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="font-display text-xs font-semibold text-slate-700 dark:text-slate-300">
                Library ({filteredSummaries.length})
              </span>
              <select
                value={filterMode}
                onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
                aria-label="Filter summaries by mode"
                className="text-xs bg-transparent text-slate-600 dark:text-slate-400 focus:outline-none"
              >
                <option value="all">All modes</option>
                <option value="short">Short</option>
                <option value="detailed">Detailed</option>
                <option value="executive">Executive</option>
              </select>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {filteredSummaries.map((s) => {
                const selected = activeSummary?.summaryId === s.summaryId;
                return (
                  <div
                    key={s.summaryId}
                    className={`px-4 py-3.5 flex items-start justify-between gap-2 transition-colors ${
                      selected
                        ? 'bg-blue-50/70 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSummaryId(s.summaryId)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {s.documentName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 capitalize tabular-nums mt-0.5">
                        {s.summaryType} · {formatDateShort(s.createdAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSummary(s.summaryId)}
                      aria-label="Delete summary"
                      className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detail Viewer */}
          <div className="lg:col-span-8">
            {activeSummary && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400 font-medium capitalize">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{activeSummary.summaryType} Summary</span>
                    </div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 truncate mt-1">
                      {activeSummary.documentName}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => exportSummaryAsTxt(activeSummary)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export TXT
                    </button>
                    <button
                      type="button"
                      onClick={() => exportSummaryAsPdf(activeSummary)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-blue-500"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export PDF
                    </button>
                  </div>
                </div>

                {activeSummary.keyPoints.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Key Points
                    </h3>
                    <ul className="space-y-1.5 list-disc pl-5 text-sm text-slate-700 dark:text-slate-300">
                      {activeSummary.keyPoints.map((kp, i) => (
                        <li key={i}>{kp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Full Summary
                  </h3>
                  <div className="text-sm text-slate-700 dark:text-slate-300 leading-7 whitespace-pre-wrap break-words">
                    {activeSummary.summaryContent}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
