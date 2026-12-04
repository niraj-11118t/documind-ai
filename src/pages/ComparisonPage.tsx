import { Check, GitCompareArrows, Loader2, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import type {
  ComparisonPoint,
  DocumentComparisonRecord,
  DocumentComparisonResult,
  DocumentRecord,
} from '../types';
import { formatDateShort } from '../utils/exportUtils';

interface ComparisonPageProps {
  documents: DocumentRecord[];
  comparisons: DocumentComparisonRecord[];
  onOpenUpload: () => void;
  onComparisonCompleted?: () => void;
}

const COMPARISON_SECTIONS: Array<{ key: keyof Omit<DocumentComparisonResult, 'overview'>; title: string }> = [
  { key: 'similarities', title: 'Similarities' },
  { key: 'differences', title: 'Key Differences' },
  { key: 'contradictions', title: 'Contradictory Statements' },
  { key: 'statisticChanges', title: 'Changes in Statistics' },
  { key: 'conclusionDifferences', title: 'Different Conclusions' },
  { key: 'missingInformation', title: 'Missing Information' },
  { key: 'recommendationChanges', title: 'Changes in Recommendations' },
];

export function ComparisonPage({
  documents,
  comparisons,
  onOpenUpload,
  onComparisonCompleted,
}: ComparisonPageProps) {
  const { firebaseUser } = useAuth();
  const { notify } = useToast();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState(
    'What are the major differences, contradictions, statistic changes, and recommendations across these documents?'
  );
  const [running, setRunning] = useState(false);
  const [activeResult, setActiveResult] = useState<{
    documentNames: string[];
    query: string;
    result: DocumentComparisonResult;
  } | null>(null);

  const toggleDoc = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCompare = async () => {
    if (!firebaseUser) return;
    if (selectedIds.length < 2) {
      notify('info', 'Select at least 2 documents', 'Document comparison requires two or more uploaded files.');
      return;
    }

    setRunning(true);
    try {
      const res = await apiClient.compareDocuments(selectedIds, query.trim() || 'Compare these documents.');
      setActiveResult({
        documentNames: res.documentNames,
        query: res.query,
        result: res.result,
      });

      try {
        await firestoreService.saveComparison({
          ownerUid: firebaseUser.uid,
          documentIds: res.documentIds,
          documentNames: res.documentNames,
          query: res.query,
          result: res.result,
        });
        await firestoreService.incrementDocumentUsage(res.documentIds, documents);
      } catch (fsErr) {
        console.warn('Firestore comparison sync warning:', fsErr);
      }
      onComparisonCompleted?.();
      notify('success', 'Comparison complete', 'Report saved to your workspace history.');
    } catch (err) {
      notify('error', 'Comparison failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRunning(false);
    }
  };

  const renderPoints = (points: ComparisonPoint[]) => {
    if (!points || points.length === 0) {
      return <p className="text-xs text-slate-500 dark:text-slate-400">No grounded items detected in this category.</p>;
    }
    return (
      <div className="space-y-3">
        {points.map((point, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-2.5"
          >
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{point.title}</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{point.detail}</p>
            {point.sources.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                {point.sources.map((src, sIdx) => (
                  <div key={sIdx} className="text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                      {src.documentName}
                    </span>{' '}
                    <span className="font-mono text-slate-500 tabular-nums">(p.{src.pageNumber})</span>
                    {src.evidence ? ` — "${src.evidence}"` : ''}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Document Comparison
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Select two or more documents to retrieve independent evidence from each and compare findings side by side.
        </p>
      </div>

      {documents.length < 2 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
          <GitCompareArrows className="w-8 h-8 mx-auto text-slate-400" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Upload at least two documents to compare
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              You currently have {documents.length} uploaded document{documents.length === 1 ? '' : 's'}.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            <Upload className="w-4 h-4" />
            Upload Documents
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Configuration panel */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Select Documents ({selectedIds.length} chosen)
                </h2>
              </div>

              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {documents.map((doc) => {
                  const checked = selectedIds.includes(doc.documentId);
                  return (
                    <button
                      key={doc.documentId}
                      type="button"
                      onClick={() => toggleDoc(doc.documentId)}
                      className={`w-full text-left flex items-center gap-2.5 p-2.5 rounded-lg border transition-colors ${
                        checked
                          ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          checked
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {doc.filename}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {doc.fileType.toUpperCase()} · {doc.pageCount} pages
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="compare-query" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Comparison Focus
                </label>
                <textarea
                  id="compare-query"
                  rows={3}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <button
                type="button"
                disabled={running || selectedIds.length < 2}
                onClick={handleCompare}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompareArrows className="w-4 h-4" />}
                <span>{running ? 'Comparing Documents...' : 'Run Comparison'}</span>
              </button>
            </div>

            {comparisons.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Saved Comparisons
                  </h3>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                  {comparisons.map((cmp) => (
                    <div
                      key={cmp.comparisonId}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setActiveResult({
                            documentNames: cmp.documentNames,
                            query: cmp.query,
                            result: cmp.result,
                          })
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {cmp.documentNames.join(' vs ')}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {formatDateShort(cmp.createdAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void firestoreService.deleteComparison(cmp.comparisonId)}
                        aria-label="Delete comparison"
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Comparison Output */}
          <div className="lg:col-span-8">
            {running ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-16 text-center space-y-3">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-blue-600" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Retrieving evidence from each selected document independently and analyzing differences...
                </p>
              </div>
            ) : activeResult ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
                <div className="border-b border-slate-200 dark:border-slate-800 pb-4 space-y-1.5">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {activeResult.documentNames.join(' · ')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{activeResult.query}</p>
                </div>

                <div className="space-y-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Executive Overview
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeResult.result.overview}
                  </p>
                </div>

                {COMPARISON_SECTIONS.map(({ key, title }) => (
                  <div key={key} className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {title}
                    </h3>
                    {renderPoints(activeResult.result[key])}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-16 text-center space-y-2">
                <GitCompareArrows className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  No comparison selected
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Choose at least 2 documents on the left and click Run Comparison, or open a saved comparison report.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
