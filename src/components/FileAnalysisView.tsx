import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Upload,
  Trash2,
  MessageSquare,
  FileSearch,
  Loader2,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api.ts';
import { formatBytes, formatRelativeDate, type UploadedFileMeta } from '../types.ts';

interface FileAnalysisViewProps {
  onAnalyzeInChat: (file: UploadedFileMeta, starterPrompt: string) => void;
  onNotify: (message: string, tone: 'success' | 'error' | 'info') => void;
}

export const FileAnalysisView: React.FC<FileAnalysisViewProps> = ({ onAnalyzeInChat, onNotify }) => {
  const [files, setFiles] = useState<UploadedFileMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadFiles = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ files: UploadedFileMeta[] }>('/api/files');
      setFiles(res.files);
    } catch {
      onNotify('Failed to load uploaded files.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFiles();
  }, []);

  const handleFiles = async (fileList: FileList) => {
    const items = Array.from(fileList);
    if (!items.length) return;
    setUploading(true);
    for (const file of items) {
      setProgress(0);
      try {
        const res = await uploadFileWithProgress<{ file: UploadedFileMeta }>(file, (pct) => setProgress(pct));
        setFiles((prev) => [res.file, ...prev]);
        onNotify(`Uploaded ${res.file.originalName}`, 'success');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : `Failed to upload ${file.name}`, 'error');
      }
    }
    setUploading(false);
    setProgress(0);
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
      setFiles((prev) => prev.filter((f) => f.id !== id));
      onNotify('File removed.', 'success');
    } catch {
      onNotify('Could not delete file.', 'error');
    }
  };

  const renderIcon = (kind: UploadedFileMeta['kind']) => {
    if (kind === 'csv' || kind === 'xlsx') return <FileSpreadsheet className="h-5 w-5 text-[#080925] dark:text-white" />;
    if (kind === 'image') return <ImageIcon className="h-5 w-5 text-[#080925] dark:text-white" />;
    return <FileText className="h-5 w-5 text-[#080925] dark:text-white" />;
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
            File Analysis
          </h1>
          <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
            Upload syllabus PDFs, textbook chapters, DOCX, CSV, XLSX, or images (up to 10 MB) to summarize or draft questions from them.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            dragActive
              ? 'border-[#080925] bg-[#080925]/5 dark:border-white dark:bg-white/8'
              : 'border-[#080925]/18 bg-white hover:border-[#080925]/40 dark:border-white/18 dark:bg-[#10132C]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md,.json,.docx,.csv,.xlsx,.png,.jpg,.jpeg,.webp,.gif"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
            {uploading ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
          </div>
          <p className="text-sm font-semibold text-[#080925] dark:text-white">
            {uploading ? `Uploading and extracting text (${progress}%)...` : 'Drop files here or click to browse'}
          </p>
          <p className="mt-1 text-xs text-[#282828]/65 dark:text-white/55">
            Supported: PDF · TXT · MD · DOCX · CSV · XLSX · PNG · JPG · WEBP · GIF
          </p>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-sm font-semibold text-white hover:bg-[#171B45] disabled:opacity-50 dark:bg-white dark:text-[#080925] transition-colors"
          >
            <Upload className="h-4 w-4" />
            Choose Files
          </button>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
              Your documents
            </h2>
            <span className="text-xs text-[#282828]/65 dark:text-white/55 tabular-nums">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 rounded-xl bg-[#080925]/8 dark:bg-white/8 animate-pulse" />
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="rounded-xl border border-[#080925]/10 bg-white p-8 text-center dark:border-white/10 dark:bg-[#10132C]">
              <p className="text-sm text-[#282828]/70 dark:text-white/60">
                No uploaded files yet. Add a PDF, document, spreadsheet, or image above.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#080925]/10 overflow-hidden rounded-xl border border-[#080925]/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#10132C]">
              {files.map((file) => (
                <div key={file.id} className="flex flex-col sm:flex-row sm:items-center gap-4 p-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#080925]/8 dark:bg-white/10">
                      {renderIcon(file.kind)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#080925] dark:text-white">
                        {file.originalName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#282828]/65 dark:text-white/55 tabular-nums">
                        {file.kind.toUpperCase()} · {formatBytes(file.sizeBytes)} · {formatRelativeDate(file.createdAt)}
                      </p>
                      {file.summaryPreview && (
                        <p className="mt-1 line-clamp-1 text-xs text-[#282828]/70 dark:text-white/60">
                          {file.summaryPreview}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onAnalyzeInChat(
                          file,
                          `Please summarize "${file.originalName}" and suggest 5 exam questions based on its key concepts.`,
                        )
                      }
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#080925] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] transition-colors whitespace-nowrap"
                    >
                      <FileSearch className="h-3.5 w-3.5" />
                      Summarize
                    </button>
                    <button
                      type="button"
                      onClick={() => onAnalyzeInChat(file, '')}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white dark:hover:bg-white/10 whitespace-nowrap"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Ask Questions
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(file.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#282828]/65 hover:bg-[#991B1B]/10 hover:text-[#991B1B] dark:text-white/60 dark:hover:text-[#FCA5A5]"
                      aria-label={`Delete ${file.originalName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
