import { AlertCircle, CheckCircle2, FileUp, Loader2, Upload, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { firestoreService } from '../services/firestoreService';
import { formatBytes } from '../utils/exportUtils';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
}

interface QueuedFile {
  id: string;
  file: File;
  status: 'queued' | 'uploading' | 'done' | 'duplicate' | 'error';
  message?: string;
}

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXT = ['.pdf', '.docx', '.txt'];

export function UploadModal({ open, onClose }: UploadModalProps) {
  const { firebaseUser, profile } = useAuth();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  if (!open) return null;

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    const additions: QueuedFile[] = list.map((file) => {
      const lower = file.name.toLowerCase();
      const validExt = ALLOWED_EXT.some((ext) => lower.endsWith(ext));
      if (!validExt) {
        return {
          id: `${file.name}_${Math.random()}`,
          file,
          status: 'error',
          message: 'Unsupported format. Upload PDF, DOCX, or TXT only.',
        };
      }
      if (file.size === 0) {
        return {
          id: `${file.name}_${Math.random()}`,
          file,
          status: 'error',
          message: 'File is empty (0 bytes).',
        };
      }
      if (file.size > MAX_BYTES) {
        return {
          id: `${file.name}_${Math.random()}`,
          file,
          status: 'error',
          message: 'Exceeds 20 MB maximum file size.',
        };
      }
      return {
        id: `${file.name}_${Date.now()}_${Math.random()}`,
        file,
        status: 'queued',
      };
    });

    setQueue((prev) => [...prev, ...additions]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleUploadAll = async () => {
    if (!firebaseUser) return;
    const validItems = queue.filter((q) => q.status === 'queued');
    if (validItems.length === 0) return;

    setUploading(true);
    setQueue((prev) =>
      prev.map((q) => (q.status === 'queued' ? { ...q, status: 'uploading', message: 'Extracting text & generating embeddings...' } : q))
    );

    let successCount = 0;
    let dupCount = 0;

    for (const item of validItems) {
      try {
        const res = await apiClient.uploadDocuments([item.file], {
          chunkSizeTokens: profile?.chunkSizeTokens || 800,
          chunkOverlapTokens: profile?.chunkOverlapTokens ?? 150,
        });
        const result = res.results[0];
        if (!result) throw new Error('Unexpected empty upload response.');

        if (result.status === 'duplicate') {
          dupCount += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: 'duplicate', message: `Duplicate of "${result.document.filename}"` }
                : q
            )
          );
        } else {
          await firestoreService.saveUploadedDocument(result.document, result.chunks || []);
          successCount += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'done',
                    message: `${result.document.pageCount} pages · ${result.document.chunkCount} chunks indexed`,
                  }
                : q
            )
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', message: msg } : q))
        );
      }
    }

    setUploading(false);
    if (successCount > 0) {
      notify('success', `${successCount} document${successCount > 1 ? 's' : ''} indexed`, 'Ready for RAG chat and analysis.');
    }
    if (dupCount > 0) {
      notify('info', `${dupCount} duplicate file${dupCount > 1 ? 's' : ''} skipped`);
    }
  };

  const queuedCount = queue.filter((q) => q.status === 'queued').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Upload Documents
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              PDF, DOCX, or TXT up to 20 MB per file. Scanned PDFs use OCR automatically.
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setQueue([]);
              onClose();
            }}
            aria-label="Close upload dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              dragging
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 bg-slate-50/60 dark:bg-slate-950/40'
            }`}
          >
            <FileUp className="w-8 h-8 mx-auto text-blue-600 dark:text-blue-400 mb-3" />
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Drop files here or click to browse
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Multiple files supported · Automatic duplicate detection · Token-aware chunking
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          {queue.length > 0 && (
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {queue.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {formatBytes(item.file.size)}
                      {item.message ? ` · ${item.message}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    {item.status === 'uploading' && (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                    )}
                    {item.status === 'done' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                    {(item.status === 'error' || item.status === 'duplicate') && (
                      <AlertCircle
                        className={`w-4 h-4 ${
                          item.status === 'duplicate' ? 'text-amber-500' : 'text-rose-500'
                        }`}
                      />
                    )}
                    {!uploading && item.status !== 'uploading' && (
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                        aria-label={`Remove ${item.file.name}`}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setQueue([]);
              onClose();
            }}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={uploading || queuedCount === 0}
            onClick={handleUploadAll}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{uploading ? 'Processing...' : `Process ${queuedCount || ''} File${queuedCount === 1 ? '' : 's'}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
