import {
  BookOpen,
  Download,
  Edit3,
  Eye,
  FileText,
  Info,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { DocumentDetailsModal } from '../components/DocumentDetailsModal';
import { DocumentPreviewModal } from '../components/DocumentPreviewModal';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import type {
  DocumentRecord,
  StructuredExtractionPayload,
  SummaryMode,
} from '../types';
import {
  exportExtractionAsCsv,
  exportExtractionAsJson,
  formatBytes,
  formatDateShort,
} from '../utils/exportUtils';

interface DocumentsPageProps {
  documents: DocumentRecord[];
  loading: boolean;
  onOpenUpload: () => void;
  onChatWithDocument: (documentId: string) => void;
  onDocumentsChanged?: () => void;
}

const EXTRACTION_LABELS: Array<{ key: keyof StructuredExtractionPayload; label: string }> = [
  { key: 'names', label: 'People & Names' },
  { key: 'organizations', label: 'Organizations' },
  { key: 'dates', label: 'Dates & Deadlines' },
  { key: 'financialAmounts', label: 'Financial Amounts' },
  { key: 'emailAddresses', label: 'Email Addresses' },
  { key: 'contactDetails', label: 'Contact Details' },
  { key: 'statistics', label: 'Statistics & Metrics' },
  { key: 'actionItems', label: 'Action Items' },
  { key: 'decisions', label: 'Decisions' },
  { key: 'keyStatements', label: 'Key Statements' },
];

export function DocumentsPage({
  documents,
  loading,
  onOpenUpload,
  onChatWithDocument,
  onDocumentsChanged,
}: DocumentsPageProps) {
  const { firebaseUser } = useAuth();
  const { notify } = useToast();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'pdf' | 'docx' | 'txt'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'usage'>('newest');

  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [detailsDoc, setDetailsDoc] = useState<DocumentRecord | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Summary generation modal state
  const [summaryTarget, setSummaryTarget] = useState<DocumentRecord | null>(null);
  const [summaryMode, setSummaryMode] = useState<SummaryMode>('short');
  const [summarizing, setSummarizing] = useState(false);

  // Structured extraction drawer/modal state
  const [extractTarget, setExtractTarget] = useState<DocumentRecord | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractedData, setExtractedData] = useState<StructuredExtractionPayload | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (typeFilter !== 'all' && d.fileType !== typeFilter) return false;
      if (q && !d.filename.toLowerCase().includes(q)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'newest') return b.createdAt - a.createdAt;
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      if (sortBy === 'name') return a.filename.localeCompare(b.filename);
      return b.usageCount - a.usageCount;
    });
    return list;
  }, [documents, search, typeFilter, sortBy]);

  const handleRenameSubmit = async (doc: DocumentRecord) => {
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === doc.filename) {
      setRenamingId(null);
      return;
    }
    try {
      const updated = await apiClient.renameDocumentOnServer(doc.documentId, trimmed);
      const nextName = updated.document?.filename || trimmed;
      await firestoreService.renameDocument(doc.documentId, nextName);
      notify('success', 'Document renamed');
      setRenamingId(null);
      onDocumentsChanged?.();
    } catch (err) {
      notify('error', 'Rename failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (doc: DocumentRecord) => {
    if (!firebaseUser) return;
    setDeletingId(doc.documentId);
    try {
      await apiClient.deleteDocumentOnServer(doc.documentId);
      await firestoreService.deleteDocumentCascade(firebaseUser.uid, doc.documentId);
      notify('success', 'Document deleted', `"${doc.filename}" and all its vectors and summaries were removed.`);
      onDocumentsChanged?.();
    } catch (err) {
      notify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    setDownloadingId(doc.documentId);
    try {
      const { filename } = await apiClient.downloadDocument(doc.documentId, doc.filename);
      notify('success', 'Document downloaded', filename);
    } catch (err) {
      notify('error', 'Download failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleGenerateSummary = async () => {
    if (!summaryTarget || !firebaseUser) return;
    setSummarizing(true);
    try {
      const res = await apiClient.generateSummary(summaryTarget.documentId, summaryMode);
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
        await firestoreService.incrementDocumentUsage([summaryTarget.documentId], documents);
      } catch (fsErr) {
        console.warn('Firestore summary sync warning:', fsErr);
      }
      notify('success', 'Summary saved', 'View and export it anytime under Saved Summaries.');
      setSummaryTarget(null);
      onDocumentsChanged?.();
    } catch (err) {
      notify('error', 'Summarization failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSummarizing(false);
    }
  };

  const handleExtract = async (doc: DocumentRecord) => {
    if (!firebaseUser) return;
    setExtractTarget(doc);
    setExtractedData(null);
    setExtracting(true);
    try {
      const res = await apiClient.extractInformation(doc.documentId);
      setExtractedData(res.payload);
      try {
        await firestoreService.saveExtraction({
          documentId: res.documentId,
          documentName: res.documentName,
          ownerUid: firebaseUser.uid,
          payload: res.payload,
          totalItems: res.totalItems,
        });
        await firestoreService.incrementDocumentUsage([doc.documentId], documents);
      } catch (fsErr) {
        console.warn('Firestore extraction sync warning:', fsErr);
      }
      notify('success', 'Structured extraction complete', `Extracted ${res.totalItems} grounded entities.`);
      onDocumentsChanged?.();
    } catch (err) {
      notify('error', 'Extraction failed', err instanceof Error ? err.message : undefined);
      setExtractTarget(null);
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            My Documents
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Manage uploaded files, inspect extracted text, summarize content, or extract structured data.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenUpload}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-4 h-4" />
          Upload Files
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents by name..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            {(['all', 'pdf', 'docx', 'txt'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1 rounded-md font-medium uppercase transition-colors ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort documents"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none"
          >
            <option value="newest">Sort: Newest first</option>
            <option value="oldest">Sort: Oldest first</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="usage">Sort: Most queried</option>
          </select>
        </div>
      </div>

      {/* Document Table */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-blue-600" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <FileText className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            {documents.length === 0 ? 'No documents uploaded yet' : 'No matching documents found'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {documents.length === 0
              ? 'Upload PDF, DOCX, or TXT files to start building your knowledge base.'
              : 'Try clearing your search term or switching the file type filter.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Format</th>
                <th className="py-3 px-4 text-right">Pages</th>
                <th className="py-3 px-4 text-right">Size</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Uploaded</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {filtered.map((doc) => (
                <tr key={doc.documentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 max-w-xs">
                    {renamingId === doc.documentId ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleRenameSubmit(doc);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          autoFocus
                          className="w-full rounded border border-blue-500 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameSubmit(doc)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {doc.filename}
                      </p>
                    )}
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {doc.chunkCount} chunks · {doc.extractionMethod.toUpperCase()}
                    </p>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs uppercase text-slate-600 dark:text-slate-300">
                    {doc.fileType}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {doc.pageCount}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {formatBytes(doc.fileSize)}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span
                      className={
                        doc.processingStatus === 'ready'
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : doc.processingStatus === 'failed'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                      }
                    >
                      {doc.processingStatus === 'ready'
                        ? 'Indexed'
                        : doc.processingStatus === 'failed'
                          ? 'Failed'
                          : 'Processing'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {formatDateShort(doc.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        title="Chat with document"
                        onClick={() => onChatWithDocument(doc.documentId)}
                        className="p-1.5 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                      >
                        <MessageSquareText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Preview pages"
                        onClick={() => setPreviewDoc(doc)}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Document details"
                        onClick={() => setDetailsDoc(doc)}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Info className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Download original file"
                        aria-label={`Download ${doc.filename}`}
                        disabled={downloadingId === doc.documentId}
                        onClick={() => void handleDownload(doc)}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        {downloadingId === doc.documentId ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        title="Generate summary"
                        onClick={() => {
                          setSummaryTarget(doc);
                          setSummaryMode('short');
                        }}
                        className="p-1.5 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                      >
                        <BookOpen className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Extract structured entities"
                        onClick={() => void handleExtract(doc)}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Table2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Rename document"
                        onClick={() => {
                          setRenamingId(doc.documentId);
                          setRenameValue(doc.filename);
                        }}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete document"
                        disabled={deletingId === doc.documentId}
                        onClick={() => void handleDelete(doc)}
                        className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                      >
                        {deletingId === doc.documentId ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Preview & Details Modals */}
      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
      <DocumentDetailsModal
        document={detailsDoc}
        onClose={() => setDetailsDoc(null)}
        onOpenPreview={(doc) => setPreviewDoc(doc)}
      />

      {/* Summarize Modal */}
      {summaryTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Generate Summary
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-xs">
                  {summaryTarget.filename}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSummaryTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {(
                [
                  {
                    id: 'short',
                    title: 'Short Summary',
                    desc: 'Main idea, 5–7 key points, and essential conclusions.',
                  },
                  {
                    id: 'detailed',
                    title: 'Detailed Summary',
                    desc: 'Section-by-section breakdown, arguments, and supporting details.',
                  },
                  {
                    id: 'executive',
                    title: 'Executive Summary',
                    desc: 'Purpose, key statistics, recommendations, and strategic takeaway.',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSummaryMode(opt.id)}
                  className={`w-full text-left rounded-lg border p-3.5 transition-colors ${
                    summaryMode === opt.id
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{opt.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</p>
                </button>
              ))}
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSummaryTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={summarizing}
                onClick={handleGenerateSummary}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              >
                {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {summarizing ? 'Summarizing...' : 'Generate & Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Structured Extraction Results Modal */}
      {extractTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Structured Information Extraction
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {extractTarget.filename}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {extractedData && (
                  <>
                    <button
                      type="button"
                      onClick={() => exportExtractionAsCsv(extractTarget.filename, extractedData)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportExtractionAsJson(extractTarget.filename, extractedData)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3.5 h-3.5" />
                      JSON
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setExtractTarget(null);
                    setExtractedData(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {extracting ? (
                <div className="py-16 flex flex-col items-center gap-3 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                  <p className="text-sm">Extracting grounded names, dates, financials, and action items...</p>
                </div>
              ) : extractedData ? (
                EXTRACTION_LABELS.map(({ key, label }) => {
                  const rows = extractedData[key] || [];
                  if (rows.length === 0) return null;
                  return (
                    <div key={key} className="space-y-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {label} <span className="font-mono text-xs text-slate-400">({rows.length})</span>
                      </h3>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                              <th className="py-2 px-3">Extracted Value</th>
                              <th className="py-2 px-3">Supporting Context</th>
                              <th className="py-2 px-3 text-right">Page</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {rows.map((item, idx) => (
                              <tr key={idx}>
                                <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                  {item.value}
                                </td>
                                <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                                  {item.context}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                                  p.{item.pageNumber}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
