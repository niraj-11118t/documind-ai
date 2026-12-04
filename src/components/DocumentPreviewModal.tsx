import { ChevronLeft, ChevronRight, Download, FileText, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import type { DocumentRecord } from '../types';
import { formatBytes, formatDateShort } from '../utils/exportUtils';

interface DocumentPreviewModalProps {
  document: DocumentRecord | null;
  initialPage?: number;
  onClose: () => void;
}

export function DocumentPreviewModal({
  document,
  initialPage = 1,
  onClose,
}: DocumentPreviewModalProps) {
  const { notify } = useToast();
  const [pages, setPages] = useState<Array<{ pageNumber: number; text: string }>>([]);
  const [activePage, setActivePage] = useState(initialPage);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!document) return;
    setActivePage(initialPage);
    setLoading(true);
    setError(null);

    apiClient
      .getDocumentPreview(document.documentId)
      .then((res) => {
        setPages(res.pages);
        if (res.pages.length > 0 && !res.pages.some((p) => p.pageNumber === initialPage)) {
          setActivePage(res.pages[0].pageNumber);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load document preview.');
      })
      .finally(() => setLoading(false));
  }, [document, initialPage]);

  if (!document) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { filename } = await apiClient.downloadDocument(document.documentId, document.filename);
      notify('success', 'Document downloaded', filename);
    } catch (err) {
      notify('error', 'Download failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDownloading(false);
    }
  };

  const currentIdx = pages.findIndex((p) => p.pageNumber === activePage);
  const currentPage = currentIdx >= 0 ? pages[currentIdx] : pages[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {document.filename}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {document.fileType.toUpperCase()} · {document.pageCount} pages · {formatBytes(document.fileSize)} · Uploaded {formatDateShort(document.createdAt)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              title="Download original file"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950/50">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <p className="text-sm">Loading extracted pages...</p>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : currentPage ? (
            <div className="max-w-3xl mx-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-3">
                <span className="font-mono font-medium">Page {currentPage.pageNumber}</span>
                <span>Method: {document.extractionMethod.toUpperCase()}</span>
              </div>
              <div className="text-sm leading-7 text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                {currentPage.text}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 text-center py-12">
              No extracted text pages found for this document.
            </p>
          )}
        </div>

        {pages.length > 0 && (
          <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
            <button
              type="button"
              disabled={currentIdx <= 0}
              onClick={() => currentIdx > 0 && setActivePage(pages[currentIdx - 1].pageNumber)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-md py-1">
              {pages.map((p) => (
                <button
                  key={p.pageNumber}
                  type="button"
                  onClick={() => setActivePage(p.pageNumber)}
                  className={`px-2.5 py-1 rounded text-xs font-mono tabular-nums transition-colors ${
                    p.pageNumber === currentPage?.pageNumber
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {p.pageNumber}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={currentIdx < 0 || currentIdx >= pages.length - 1}
              onClick={() =>
                currentIdx >= 0 &&
                currentIdx < pages.length - 1 &&
                setActivePage(pages[currentIdx + 1].pageNumber)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
