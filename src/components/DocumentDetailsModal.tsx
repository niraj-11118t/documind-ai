import { Download, FileText, Hash, Layers, Loader2, Shield, X } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import type { DocumentRecord } from '../types';
import { formatBytes, formatDateTime } from '../utils/exportUtils';

interface DocumentDetailsModalProps {
  document: DocumentRecord | null;
  onClose: () => void;
  onOpenPreview: (doc: DocumentRecord) => void;
}

export function DocumentDetailsModal({
  document,
  onClose,
  onOpenPreview,
}: DocumentDetailsModalProps) {
  const { notify } = useToast();
  const [downloading, setDownloading] = useState(false);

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

  const rows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Document ID', value: document.documentId, mono: true },
    { label: 'Filename', value: document.filename },
    { label: 'Format', value: document.fileType.toUpperCase(), mono: true },
    { label: 'File Size', value: formatBytes(document.fileSize), mono: true },
    { label: 'Page Count', value: `${document.pageCount} pages`, mono: true },
    { label: 'Indexed Chunks', value: `${document.chunkCount} chunks`, mono: true },
    { label: 'Extraction Method', value: document.extractionMethod.toUpperCase(), mono: true },
    { label: 'Processing Status', value: document.processingStatus.toUpperCase(), mono: true },
    { label: 'AI Query Count', value: String(document.usageCount), mono: true },
    { label: 'SHA-256 Hash', value: document.sha256Hash, mono: true },
    { label: 'Storage Path', value: document.storagePath, mono: true },
    { label: 'Uploaded', value: formatDateTime(document.createdAt), mono: true },
    { label: 'Last Updated', value: formatDateTime(document.updatedAt), mono: true },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              Document Details
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((row) => (
              <div key={row.label} className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</span>
                <span
                  className={`text-right text-slate-900 dark:text-slate-100 break-all ${
                    row.mono ? 'font-mono tabular-nums' : 'font-medium'
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          {document.previewText && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Extracted Text Excerpt</span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap max-h-48 overflow-y-auto">
                {document.previewText}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Stored privately under your user ID with SHA-256 deduplication and vector index isolation.
            </span>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Close
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Download Original
          </button>
          <button
            type="button"
            onClick={() => {
              const target = document;
              onClose();
              onOpenPreview(target);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
          >
            <Hash className="w-3.5 h-3.5" />
            Open Full Page Reader
          </button>
        </div>
      </div>
    </div>
  );
}
