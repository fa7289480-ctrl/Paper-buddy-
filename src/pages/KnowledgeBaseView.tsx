import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Database,
  FileCode2,
  FileUp,
  Globe,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, getSessionToken } from '../lib/api.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import type { PaperGeneratorConfig } from '../types/paper.ts';

interface KbStats {
  booksDiscovered: number;
  booksDownloaded: number;
  booksProcessed: number;
  booksVerified: number;
  booksFailed: number;
  booksReadyForAi: number;
  chaptersExtracted: number;
  totalPagesProcessed: number;
  ocrPagesProcessed: number;
  failedPages: number;
  originalQuestions: number;
  aiGeneratedQuestions: number;
  totalQuestions: number;
  answersIndexed: number;
  verifiedTextbookAnswers: number;
  aiSuggestedAnswers: number;
  verifiedQuestions: number;
  needsReviewQuestions: number;
  byClass: Array<{ className: string; books: number; ready: number; questions: number }>;
  bySubject: Array<{ subject: string; books: number; ready: number; questions: number }>;
  sourceScans: Array<{
    provider: string;
    url: string;
    scannedAt: string;
    reachable: boolean;
    discoveredCount: number;
    note: string;
  }>;
  activeJob: {
    id: string;
    status: string;
    mode: string;
    bookIds: string[];
    currentBookId?: string;
    currentStep?: string;
    completedBookIds: string[];
    failedBookIds: string[];
    startedAt: string;
    updatedAt: string;
    logs: Array<{ at: string; level: string; message: string; bookId?: string }>;
  } | null;
}

interface KbBook {
  id: string;
  sourceProvider: string;
  className: string;
  board: string;
  subject: string;
  title: string;
  edition: string;
  medium: 'English' | 'Urdu' | 'Bilingual';
  session: string;
  sourceUrl: string;
  downloadUrl: string;
  fileSizeBytes?: number;
  status: 'discovered' | 'downloaded' | 'processing' | 'ready' | 'failed' | 'verified';
  totalPages: number;
  processedPages: number;
  ocrPages: number;
  failedPages: number;
  chaptersCount: number;
  originalQuestionsCount: number;
  aiQuestionsCount: number;
  answersCount: number;
  readyForAi: boolean;
  lastError?: string;
}

interface KbQuestion {
  id: string;
  className: string;
  board: string;
  subject: string;
  bookId: string;
  bookTitle: string;
  edition: string;
  medium: string;
  chapterId: string;
  chapterName: string;
  topic: string;
  type: string;
  text: string;
  options?: string[];
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  sourcePage: number;
  originalNumber?: string;
  origin: 'original' | 'ai_generated';
  verificationStatus: 'unverified' | 'needs_review' | 'verified' | 'rejected';
  answerId?: string;
}

interface KbAnswer {
  id: string;
  questionId: string;
  correctAnswer: string;
  explanation: string;
  solutionSteps?: string[];
  markingPoints?: string[];
  origin: 'textbook_verified' | 'ai_suggested';
  sourcePage?: number;
  verificationStatus: string;
}

interface KbPage {
  pageNumber: number;
  extractedText: string;
  correctedText?: string;
  method: string;
  confidence: number;
  needsReview: boolean;
  failed?: boolean;
  error?: string;
  charCount: number;
}

interface KnowledgeBaseViewProps {
  onGenerateFromBook: (cfg: Partial<PaperGeneratorConfig>) => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

type TabKey = 'overview' | 'books' | 'questions' | 'ocr';

const STATUS_BADGE: Record<KbBook['status'], string> = {
  discovered: 'bg-[#080925]/8 text-[#282828] dark:bg-white/10 dark:text-white/80',
  downloaded: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  processing: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  ready: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  verified: 'bg-emerald-700 text-white dark:bg-emerald-600',
  failed: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

const btnSecondary =
  'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 bg-white px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/5 dark:border-white/15 dark:bg-[#10132C] dark:text-white dark:hover:bg-white/10 transition-colors disabled:opacity-50 whitespace-nowrap';
const btnPrimary =
  'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#6426F5] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#551CE0] transition-colors disabled:opacity-50 whitespace-nowrap';
const inputCls =
  'min-h-[36px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-1.5 text-xs text-[#080925] focus:border-[#6426F5] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white';

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  onGenerateFromBook,
  onNotify,
}) => {
  const [tab, setTab] = useState<TabKey>('overview');
  const [stats, setStats] = useState<KbStats | null>(null);
  const [books, setBooks] = useState<KbBook[]>([]);
  const [questions, setQuestions] = useState<KbQuestion[]>([]);
  const [answersMap, setAnswersMap] = useState<Record<string, KbAnswer>>({});
  const [totalQuestionsCount, setTotalQuestionsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Filters
  const [bookSearch, setBookSearch] = useState('');
  const [bookClassFilter, setBookClassFilter] = useState('');
  const [bookStatusFilter, setBookStatusFilter] = useState('');
  const [qSearch, setQSearch] = useState('');
  const [qBookFilter, setQBookFilter] = useState('');
  const [qOriginFilter, setQOriginFilter] = useState('all');
  const [qTypeFilter, setQTypeFilter] = useState('all');
  const [qStatusFilter, setQStatusFilter] = useState('all');

  // Modals
  const [showHtmlModal, setShowHtmlModal] = useState(false);
  const [htmlInput, setHtmlInput] = useState('');
  const [htmlBaseUrl, setHtmlBaseUrl] = useState('https://literaria.edu.pk/pctb-e-books/');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadMeta, setUploadMeta] = useState({
    title: '',
    className: 'Class 9',
    subject: 'Physics',
    board: 'Punjab',
    medium: 'English' as 'English' | 'Urdu' | 'Bilingual',
    edition: 'PCTB Uploaded PDF',
  });
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Question edit inline state
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editQText, setEditQText] = useState('');
  const [editAnswerText, setEditAnswerText] = useState('');
  const [editExplanation, setEditExplanation] = useState('');

  // OCR Review state
  const [ocrBookId, setOcrBookId] = useState('');
  const [ocrPages, setOcrPages] = useState<KbPage[]>([]);
  const [ocrOnlyReview, setOcrOnlyReview] = useState(false);
  const [editingPageNum, setEditingPageNum] = useState<number | null>(null);
  const [editPageText, setEditPageText] = useState('');

  const loadStatsAndBooks = useCallback(async () => {
    try {
      const [sRes, bRes] = await Promise.all([
        apiFetch<KbStats>('/api/kb/stats'),
        apiFetch<{ books: KbBook[] }>('/api/kb/books'),
      ]);
      setStats(sRes);
      setBooks(bRes.books);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load knowledge base.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const loadQuestions = useCallback(async () => {
    const params = new URLSearchParams();
    if (qSearch.trim()) params.set('q', qSearch.trim());
    if (qBookFilter) params.set('bookId', qBookFilter);
    if (qOriginFilter !== 'all') params.set('origin', qOriginFilter);
    if (qTypeFilter !== 'all') params.set('type', qTypeFilter);
    if (qStatusFilter !== 'all') params.set('verificationStatus', qStatusFilter);
    params.set('limit', '60');
    try {
      const res = await apiFetch<{
        questions: KbQuestion[];
        total: number;
        answersByQuestionId: Record<string, KbAnswer>;
      }>(`/api/kb/questions?${params.toString()}`);
      setQuestions(res.questions);
      setTotalQuestionsCount(res.total);
      setAnswersMap(res.answersByQuestionId);
    } catch {
      // silent
    }
  }, [qSearch, qBookFilter, qOriginFilter, qTypeFilter, qStatusFilter]);

  const loadOcrPages = useCallback(async () => {
    if (!ocrBookId) {
      setOcrPages([]);
      return;
    }
    try {
      const res = await apiFetch<{ pages: KbPage[] }>(
        `/api/kb/books/${ocrBookId}/pages${ocrOnlyReview ? '?needsReview=true' : ''}`,
      );
      setOcrPages(res.pages);
    } catch {
      setOcrPages([]);
    }
  }, [ocrBookId, ocrOnlyReview]);

  useEffect(() => {
    void loadStatsAndBooks();
  }, [loadStatsAndBooks]);

  useEffect(() => {
    if (tab === 'questions') void loadQuestions();
  }, [tab, loadQuestions]);

  useEffect(() => {
    if (tab === 'ocr') void loadOcrPages();
  }, [tab, loadOcrPages]);

  // Auto-poll while an import job is running
  useEffect(() => {
    if (stats?.activeJob?.status !== 'running') return;
    const timer = setInterval(() => {
      void loadStatsAndBooks();
    }, 3500);
    return () => clearInterval(timer);
  }, [stats?.activeJob?.status, loadStatsAndBooks]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
      await loadStatsAndBooks();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanArchive = () =>
    runAction('scan_archive', async () => {
      const res = await apiFetch<{ note: string; discovered: number }>('/api/kb/catalog/scan', {
        method: 'POST',
        body: JSON.stringify({ provider: 'archive_org' }),
      });
      onNotify(res.note, res.discovered > 0 ? 'success' : 'info');
    });

  const handleScanLiteraria = () =>
    runAction('scan_literaria', async () => {
      const res = await apiFetch<{ note: string; reachable: boolean }>('/api/kb/catalog/scan', {
        method: 'POST',
        body: JSON.stringify({ provider: 'literaria', url: 'https://literaria.edu.pk/pctb-e-books/' }),
      });
      onNotify(res.note, res.reachable ? 'success' : 'info');
    });

  const handleImportHtml = () =>
    runAction('import_html', async () => {
      const res = await apiFetch<{ discovered: number; added: number; updated: number }>(
        '/api/kb/catalog/import-html',
        {
          method: 'POST',
          body: JSON.stringify({ html: htmlInput, baseUrl: htmlBaseUrl }),
        },
      );
      onNotify(`Parsed ${res.discovered} book links (${res.added} new, ${res.updated} updated).`, 'success');
      setShowHtmlModal(false);
      setHtmlInput('');
    });

  const handleUploadPdf = () =>
    runAction('upload_pdf', async () => {
      if (!uploadFile) throw new Error('Please select a PDF file.');
      if (!uploadMeta.title.trim()) throw new Error('Please enter the textbook title.');
      const fd = new FormData();
      fd.append('file', uploadFile);
      Object.entries(uploadMeta).forEach(([k, v]) => fd.append(k, v));
      const token = getSessionToken();
      const res = await fetch('/api/kb/books/upload-pdf', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const json = (await res.json()) as { error?: string; book?: KbBook };
      if (!res.ok) throw new Error(json.error || 'PDF upload failed.');
      onNotify(`Uploaded "${json.book?.title}". Click Process to extract chapters & questions.`, 'success');
      setShowUploadModal(false);
      setUploadFile(null);
      setUploadMeta((m) => ({ ...m, title: '' }));
    });

  const filteredBooks = books.filter((b) => {
    if (bookClassFilter && b.className !== bookClassFilter) return false;
    if (bookStatusFilter && b.status !== bookStatusFilter) return false;
    if (bookSearch.trim()) {
      const q = bookSearch.toLowerCase();
      if (!`${b.title} ${b.subject} ${b.className} ${b.medium} ${b.edition}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const uniqueClasses = Array.from(new Set(books.map((b) => b.className))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

  const readyBooks = books.filter((b) => b.processedPages > 0 || b.chaptersCount > 0);

  if (loading && !stats) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#6426F5]" />
      </div>
    );
  }

  const jobRunning = stats?.activeJob?.status === 'running';

  const metrics = [
    { label: 'Books Discovered', value: stats?.booksDiscovered ?? 0, tone: 'text-[#080925] dark:text-white' },
    { label: 'Downloaded', value: stats?.booksDownloaded ?? 0, tone: 'text-sky-700 dark:text-sky-300' },
    { label: 'Processed', value: stats?.booksProcessed ?? 0, tone: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'Verified', value: stats?.booksVerified ?? 0, tone: 'text-emerald-800 dark:text-emerald-200' },
    { label: 'Ready for AI', value: stats?.booksReadyForAi ?? 0, tone: 'text-[#6426F5] dark:text-violet-300' },
    { label: 'Chapters', value: stats?.chaptersExtracted ?? 0, tone: 'text-[#080925] dark:text-white' },
    { label: 'Original Qs', value: stats?.originalQuestions ?? 0, tone: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'AI Practice Qs', value: stats?.aiGeneratedQuestions ?? 0, tone: 'text-[#6426F5] dark:text-violet-300' },
    { label: 'Answers Indexed', value: stats?.answersIndexed ?? 0, tone: 'text-[#080925] dark:text-white' },
    { label: 'Failed Books', value: stats?.booksFailed ?? 0, tone: (stats?.booksFailed ?? 0) > 0 ? 'text-red-600' : 'text-[#282828]/60 dark:text-white/60' },
    { label: 'Failed Pages', value: stats?.failedPages ?? 0, tone: (stats?.failedPages ?? 0) > 0 ? 'text-amber-600' : 'text-[#282828]/60 dark:text-white/60' },
    { label: 'OCR Pages', value: stats?.ocrPagesProcessed ?? 0, tone: 'text-[#282828] dark:text-white/80' },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Header & Primary Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-[#080925] dark:text-white">
              PCTB Textbook Knowledge Base
            </h1>
            <p className="text-xs text-[#282828]/70 dark:text-white/65 mt-0.5">
              Preloaded curriculum ingestion, OCR tracking, original textbook questions vs AI-generated practice items, and verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleScanArchive()} disabled={!!busyAction} className={btnPrimary}>
              {busyAction === 'scan_archive' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
              Scan Archive.org PCTB
            </button>
            <button type="button" onClick={() => void handleScanLiteraria()} disabled={!!busyAction} className={btnSecondary}>
              {busyAction === 'scan_literaria' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Scan literaria.edu.pk
            </button>
            <button type="button" onClick={() => setShowHtmlModal(true)} className={btnSecondary}>
              <FileCode2 className="h-3.5 w-3.5" /> Import HTML
            </button>
            <button type="button" onClick={() => setShowUploadModal(true)} className={btnSecondary}>
              <FileUp className="h-3.5 w-3.5" /> Upload PDF
            </button>
            <button type="button" onClick={() => void loadStatsAndBooks()} className={btnSecondary} title="Refresh counts">
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Real DB Metrics Grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {metrics.map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-[#080925]/10 bg-white px-3.5 py-3 dark:border-white/10 dark:bg-[#0C0F2A]"
            >
              <p className="text-[11px] font-medium text-[#282828]/65 dark:text-white/55 truncate">{m.label}</p>
              <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${m.tone}`}>{m.value.toLocaleString()}</p>
            </div>
          ))}
        </div>

        {/* Batch Job Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#080925]/10 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#0C0F2A]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={jobRunning || !!busyAction}
              onClick={() =>
                void runAction('import_all', async () => {
                  const res = await apiFetch<{ job?: unknown; message?: string }>('/api/kb/import/start', {
                    method: 'POST',
                    body: JSON.stringify({ maxPages: 40, maxChaptersPerBook: 4, generateAiQuestions: true }),
                  });
                  onNotify(res.message || 'Batch import started in background.', 'info');
                })
              }
              className={btnPrimary}
            >
              <Play className="h-3.5 w-3.5" /> Import All Pending
            </button>
            <button
              type="button"
              disabled={jobRunning || !!busyAction}
              onClick={() =>
                void runAction('resume', async () => {
                  const res = await apiFetch<{ message?: string }>('/api/kb/import/resume', { method: 'POST' });
                  onNotify(res.message || 'Resumed import queue.', 'info');
                })
              }
              className={btnSecondary}
            >
              <Play className="h-3.5 w-3.5" /> Resume Import
            </button>
            {jobRunning && (
              <button
                type="button"
                onClick={() =>
                  void runAction('pause', async () => {
                    await apiFetch('/api/kb/import/pause', { method: 'POST' });
                    onNotify('Pause requested after current book.', 'info');
                  })
                }
                className={btnSecondary}
              >
                <Pause className="h-3.5 w-3.5" /> Pause
              </button>
            )}
            <button
              type="button"
              disabled={jobRunning || (stats?.booksFailed ?? 0) === 0 || !!busyAction}
              onClick={() =>
                void runAction('retry', async () => {
                  const res = await apiFetch<{ message?: string }>('/api/kb/import/retry-failed', { method: 'POST' });
                  onNotify(res.message || 'Retrying failed books.', 'info');
                })
              }
              className={btnSecondary}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Retry Failed ({stats?.booksFailed ?? 0})
            </button>
          </div>
          {stats?.activeJob && (
            <div className="flex items-center gap-2 text-xs text-[#282828]/80 dark:text-white/75">
              {stats.activeJob.status === 'running' && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#6426F5]" />}
              <span className="font-semibold uppercase text-[10.5px] tracking-wide px-2 py-0.5 rounded bg-[#080925]/8 dark:bg-white/10">
                {stats.activeJob.status}
              </span>
              <span className="truncate max-w-[300px]">{stats.activeJob.currentStep || 'Idle'}</span>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 border-b border-[#080925]/10 dark:border-white/10 overflow-x-auto">
          {([
            { id: 'overview', label: 'Overview & Sources', icon: Layers },
            { id: 'books', label: `Textbooks (${books.length})`, icon: BookOpen },
            { id: 'questions', label: `Review Q&A (${stats?.totalQuestions ?? 0})`, icon: Database },
            { id: 'ocr', label: 'Page OCR Review', icon: ShieldCheck },
          ] as const).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[#6426F5] text-[#6426F5] dark:text-violet-300'
                    : 'border-transparent text-[#282828]/65 hover:text-[#080925] dark:text-white/60 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW & SOURCE REACHABILITY */}
        {tab === 'overview' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#0C0F2A]">
              <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white">
                Catalog Source Reachability
              </h2>
              <div className="mt-3 space-y-2.5">
                {(stats?.sourceScans ?? []).length === 0 ? (
                  <p className="text-xs text-[#282828]/60 dark:text-white/55">
                    No scans recorded yet. Click &quot;Scan Archive.org PCTB&quot; or &quot;Scan literaria.edu.pk&quot; above.
                  </p>
                ) : (
                  stats?.sourceScans.map((s) => (
                    <div
                      key={`${s.provider}-${s.url}`}
                      className="rounded-lg border border-[#080925]/10 bg-[#F8F8FA] p-3 text-xs dark:border-white/10 dark:bg-[#080925]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#080925] dark:text-white">{s.provider}</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium ${
                            s.reachable
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                          }`}
                        >
                          {s.reachable ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                          {s.reachable ? 'Reachable' : 'Unreachable'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#282828]/70 dark:text-white/60 break-all">{s.url}</p>
                      <p className="mt-1.5 text-[11.5px] text-[#282828]/85 dark:text-white/80">{s.note}</p>
                    </div>
                  ))
                )}
              </div>

              <h3 className="mt-5 font-display text-sm font-semibold text-[#080925] dark:text-white">
                Answer Repository Separation
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/40 dark:bg-emerald-950/30">
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-200">Textbook Verified Answers</p>
                  <p className="mt-0.5 font-display text-lg font-bold text-emerald-900 dark:text-emerald-100">
                    {stats?.verifiedTextbookAnswers ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 dark:border-violet-900/40 dark:bg-violet-950/30">
                  <p className="text-[11px] text-violet-800 dark:text-violet-200">AI-Suggested Answers</p>
                  <p className="mt-0.5 font-display text-lg font-bold text-violet-900 dark:text-violet-100">
                    {stats?.aiSuggestedAnswers ?? 0}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#0C0F2A]">
              <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white">
                Coverage by Class
              </h2>
              <div className="mt-3 space-y-2 max-h-56 overflow-y-auto pr-1">
                {(stats?.byClass ?? []).map((c) => {
                  const pct = c.books > 0 ? Math.round((c.ready / c.books) * 100) : 0;
                  return (
                    <div key={c.className} className="text-xs">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-[#080925] dark:text-white">{c.className}</span>
                        <span className="text-[#282828]/65 dark:text-white/60 tabular-nums">
                          {c.ready}/{c.books} ready · {c.questions} Qs
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#080925]/10 dark:bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-[#6426F5]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
                {(stats?.byClass ?? []).length === 0 && (
                  <p className="text-xs text-[#282828]/60 dark:text-white/55">No textbooks discovered yet.</p>
                )}
              </div>

              <h3 className="mt-5 font-display text-sm font-semibold text-[#080925] dark:text-white">
                Recent Import Job Logs
              </h3>
              <div className="mt-2 max-h-44 overflow-y-auto rounded-lg bg-[#0B0B27] p-3 font-mono text-[11px] text-[#E5E7EB] space-y-1">
                {(stats?.activeJob?.logs ?? []).slice(-12).reverse().map((l, i) => (
                  <div
                    key={`${l.at}-${i}`}
                    className={
                      l.level === 'error'
                        ? 'text-red-300'
                        : l.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-emerald-200'
                    }
                  >
                    <span className="opacity-60">{new Date(l.at).toLocaleTimeString()}</span> {l.message}
                  </div>
                ))}
                {(!stats?.activeJob?.logs || stats.activeJob.logs.length === 0) && (
                  <p className="text-white/50">No job activity yet.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: TEXTBOOKS CATALOG */}
        {tab === 'books' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#282828]/45 dark:text-white/40" />
                <input
                  value={bookSearch}
                  onChange={(e) => setBookSearch(e.target.value)}
                  placeholder="Search title, subject, medium..."
                  className={`${inputCls} w-full pl-8`}
                />
              </div>
              <select value={bookClassFilter} onChange={(e) => setBookClassFilter(e.target.value)} className={inputCls}>
                <option value="">All Classes</option>
                {uniqueClasses.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select value={bookStatusFilter} onChange={(e) => setBookStatusFilter(e.target.value)} className={inputCls}>
                <option value="">All Statuses</option>
                <option value="discovered">Discovered</option>
                <option value="downloaded">Downloaded</option>
                <option value="processing">Processing</option>
                <option value="ready">Ready</option>
                <option value="verified">Verified</option>
                <option value="failed">Failed</option>
              </select>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#080925]/10 bg-white dark:border-white/10 dark:bg-[#0C0F2A]">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-[#080925]/10 bg-[#F8F8FA] text-[11px] uppercase tracking-wide text-[#282828]/65 dark:border-white/10 dark:bg-[#080925] dark:text-white/55">
                  <tr>
                    <th className="px-3.5 py-2.5">Textbook</th>
                    <th className="px-3 py-2.5">Class / Medium</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Pages / OCR</th>
                    <th className="px-3 py-2.5">Ch / Orig / AI</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#080925]/8 dark:divide-white/8">
                  {filteredBooks.slice(0, 120).map((b) => (
                    <tr key={b.id} className="hover:bg-[#080925]/[0.02] dark:hover:bg-white/[0.02]">
                      <td className="px-3.5 py-2.5">
                        <p className="font-medium text-[#080925] dark:text-white">{b.title}</p>
                        <p className="text-[11px] text-[#282828]/60 dark:text-white/50">
                          {b.subject} · {b.sourceProvider}
                          {b.fileSizeBytes ? ` · ${(b.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}
                        </p>
                        {b.lastError && <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">{b.lastError}</p>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#282828]/80 dark:text-white/75">
                        {b.className} · {b.medium}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`inline-flex rounded px-2 py-0.5 text-[10.5px] font-medium capitalize ${STATUS_BADGE[b.status]}`}>
                          {b.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-[#282828]/75 dark:text-white/70">
                        {b.processedPages}/{b.totalPages || '?'}
                        {b.ocrPages > 0 && <span className="ml-1 text-[10.5px] text-amber-700 dark:text-amber-300">({b.ocrPages} OCR)</span>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-[#282828]/80 dark:text-white/75">
                        {b.chaptersCount} ch · <span className="text-emerald-700 dark:text-emerald-300">{b.originalQuestionsCount}</span> /{' '}
                        <span className="text-[#6426F5] dark:text-violet-300">{b.aiQuestionsCount}</span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={!!busyAction}
                            onClick={() =>
                              void runAction(`proc_${b.id}`, async () => {
                                await apiFetch(`/api/kb/books/${b.id}/reprocess`, {
                                  method: 'POST',
                                  body: JSON.stringify({ maxPages: 40, maxChaptersPerBook: 4, generateAiQuestions: true }),
                                });
                                onNotify(`Queued "${b.title}" for extraction.`, 'info');
                              })
                            }
                            className="rounded border border-[#080925]/15 px-2 py-1 text-[11px] font-medium hover:bg-[#080925]/5 dark:border-white/15 dark:hover:bg-white/10"
                          >
                            {b.processedPages > 0 ? 'Reprocess' : 'Process'}
                          </button>
                          {b.chaptersCount > 0 && (
                            <>
                              <button
                                type="button"
                                disabled={!!busyAction}
                                onClick={() =>
                                  void runAction(`ai_${b.id}`, async () => {
                                    const res = await apiFetch<{ addedQuestions: number }>(
                                      `/api/kb/books/${b.id}/generate-ai-questions`,
                                      { method: 'POST' },
                                    );
                                    onNotify(`Added ${res.addedQuestions} AI practice questions.`, 'success');
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-[#6426F5]/30 px-2 py-1 text-[11px] font-medium text-[#6426F5] hover:bg-[#6426F5]/10 dark:text-violet-300"
                              >
                                <Sparkles className="h-3 w-3" /> +AI Qs
                              </button>
                              <button
                                type="button"
                                disabled={!!busyAction || b.status === 'verified'}
                                onClick={() =>
                                  void runAction(`app_${b.id}`, async () => {
                                    await apiFetch(`/api/kb/books/${b.id}/approve`, { method: 'POST' });
                                    onNotify(`Verified "${b.title}".`, 'success');
                                  })
                                }
                                className="rounded border border-emerald-600/30 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300"
                              >
                                {b.status === 'verified' ? 'Verified' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQBookFilter(b.id);
                                  setTab('questions');
                                }}
                                className="rounded border border-[#080925]/15 px-2 py-1 text-[11px] font-medium hover:bg-[#080925]/5 dark:border-white/15"
                              >
                                Review
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onGenerateFromBook({
                                    className: b.className,
                                    subject: b.subject,
                                    board: 'Punjab',
                                    medium: b.medium === 'Urdu' ? 'Urdu' : 'English',
                                    bookId: b.id,
                                    bookTitle: b.title,
                                  })
                                }
                                className="rounded bg-[#080925] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                              >
                                Make Paper
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredBooks.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#282828]/55 dark:text-white/50">
                        No textbooks match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: REVIEW QUESTIONS & SEPARATE ANSWERS */}
        {tab === 'questions' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#282828]/45" />
                <input
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  placeholder="Search question text, chapter, topic..."
                  className={`${inputCls} w-full pl-8`}
                />
              </div>
              <select value={qBookFilter} onChange={(e) => setQBookFilter(e.target.value)} className={inputCls}>
                <option value="">All Books</option>
                {readyBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.className} — {b.title}
                  </option>
                ))}
              </select>
              <select value={qOriginFilter} onChange={(e) => setQOriginFilter(e.target.value)} className={inputCls}>
                <option value="all">All Origins</option>
                <option value="original">Original Textbook Only</option>
                <option value="ai_generated">AI-Generated Only</option>
              </select>
              <select value={qTypeFilter} onChange={(e) => setQTypeFilter(e.target.value)} className={inputCls}>
                <option value="all">All Types</option>
                <option value="mcq">MCQ</option>
                <option value="short">Short</option>
                <option value="long">Long</option>
                <option value="fill_blank">Fill Blank</option>
                <option value="true_false">True/False</option>
                <option value="numerical">Numerical</option>
                <option value="definition">Definition</option>
                <option value="exercise">Exercise</option>
                <option value="solved_example">Solved Example</option>
              </select>
              <select value={qStatusFilter} onChange={(e) => setQStatusFilter(e.target.value)} className={inputCls}>
                <option value="all">All Statuses</option>
                <option value="verified">Verified</option>
                <option value="needs_review">Needs Review</option>
                <option value="rejected">Rejected</option>
              </select>
              <button type="button" onClick={() => void loadQuestions()} className={btnSecondary}>
                Apply
              </button>
            </div>

            <p className="text-[11px] text-[#282828]/65 dark:text-white/55">
              Showing {questions.length} of {totalQuestionsCount} matching question(s). Original textbook questions and AI-generated practice questions are strictly separated.
            </p>

            <div className="space-y-2.5">
              {questions.map((q) => {
                const ans = answersMap[q.id];
                const isEditing = editingQId === q.id;
                const rtl = containsUrdu(q.text);
                return (
                  <div
                    key={q.id}
                    className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#0C0F2A]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-medium">
                        <span
                          className={`rounded px-2 py-0.5 ${
                            q.origin === 'original'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                              : 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200'
                          }`}
                        >
                          {q.origin === 'original' ? 'Original Textbook' : 'AI-Generated'}
                        </span>
                        <span className="rounded bg-[#080925]/8 px-2 py-0.5 uppercase dark:bg-white/10">{q.type}</span>
                        <span className="rounded bg-[#080925]/8 px-2 py-0.5 dark:bg-white/10">{q.difficulty}</span>
                        <span className="rounded bg-[#080925]/8 px-2 py-0.5 dark:bg-white/10">{q.marks} mk</span>
                        <span className="text-[#282828]/60 dark:text-white/55">
                          {q.className} · {q.subject} · {q.chapterName} · p.{q.sourcePage}
                          {q.originalNumber ? ` (#${q.originalNumber})` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingQId(null);
                            } else {
                              setEditingQId(q.id);
                              setEditQText(q.text);
                              setEditAnswerText(ans?.correctAnswer ?? '');
                              setEditExplanation(ans?.explanation ?? '');
                            }
                          }}
                          className="rounded border border-[#080925]/15 px-2 py-0.5 text-[11px] hover:bg-[#080925]/5 dark:border-white/15"
                        >
                          {isEditing ? 'Cancel' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(`ver_${q.id}`, async () => {
                              await apiFetch(`/api/kb/questions/${q.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ verificationStatus: 'verified' }),
                              });
                              await loadQuestions();
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-emerald-600/30 px-2 py-0.5 text-[11px] text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                        >
                          <Check className="h-3 w-3" /> {q.verificationStatus === 'verified' ? 'Verified' : 'Verify'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(`rej_${q.id}`, async () => {
                              await apiFetch(`/api/kb/questions/${q.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ verificationStatus: 'rejected' }),
                              });
                              await loadQuestions();
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-red-300 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-300"
                        >
                          <XCircle className="h-3 w-3" /> Reject
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 mt-2">
                        <textarea
                          value={editQText}
                          onChange={(e) => setEditQText(e.target.value)}
                          rows={2}
                          className={`${inputCls} w-full`}
                        />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            value={editAnswerText}
                            onChange={(e) => setEditAnswerText(e.target.value)}
                            placeholder="Correct answer"
                            className={`${inputCls} w-full`}
                          />
                          <input
                            value={editExplanation}
                            onChange={(e) => setEditExplanation(e.target.value)}
                            placeholder="Explanation / solution notes"
                            className={`${inputCls} w-full`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(`save_${q.id}`, async () => {
                              await apiFetch(`/api/kb/questions/${q.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  text: editQText,
                                  verificationStatus: 'verified',
                                  answer: {
                                    correctAnswer: editAnswerText,
                                    explanation: editExplanation,
                                    verificationStatus: 'verified',
                                  },
                                }),
                              });
                              setEditingQId(null);
                              await loadQuestions();
                              onNotify('Question and answer saved.', 'success');
                            })
                          }
                          className={btnPrimary}
                        >
                          Save & Verify
                        </button>
                      </div>
                    ) : (
                      <>
                        <p dir={rtl ? 'rtl' : 'ltr'} className={`text-sm text-[#080925] dark:text-white leading-relaxed ${rtl ? 'font-urdu' : ''}`}>
                          {q.text}
                        </p>
                        {q.options && q.options.length > 0 && (
                          <div className="mt-2 grid gap-1 sm:grid-cols-2 text-xs text-[#282828]/80 dark:text-white/75">
                            {q.options.map((opt, idx) => (
                              <div key={idx} dir={containsUrdu(opt) ? 'rtl' : 'ltr'} className="rounded bg-[#F8F8FA] px-2.5 py-1 dark:bg-[#080925]">
                                <span className="font-semibold mr-1">{String.fromCharCode(65 + idx)}.</span> {opt}
                              </div>
                            ))}
                          </div>
                        )}
                        {ans && (
                          <div className="mt-2.5 rounded-lg border border-[#080925]/10 bg-[#F8F8FA] px-3 py-2 text-xs dark:border-white/10 dark:bg-[#080925]">
                            <span
                              className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                ans.origin === 'textbook_verified'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                              }`}
                            >
                              {ans.origin === 'textbook_verified' ? 'Textbook Answer' : 'AI-Suggested Answer'}
                            </span>
                            {ans.correctAnswer && <span className="font-semibold text-[#080925] dark:text-white">{ans.correctAnswer}</span>}
                            {ans.explanation && <p className="mt-1 text-[#282828]/75 dark:text-white/70">{ans.explanation}</p>}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {questions.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#080925]/15 p-8 text-center text-xs text-[#282828]/60 dark:border-white/15 dark:text-white/55">
                  No questions found for the current filters.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: PAGE OCR REVIEW */}
        {tab === 'ocr' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select value={ocrBookId} onChange={(e) => setOcrBookId(e.target.value)} className={`${inputCls} min-w-[260px]`}>
                <option value="">Select an extracted textbook...</option>
                {readyBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.className} — {b.title} ({b.processedPages} pages, {b.ocrPages} OCR)
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#282828] dark:text-white/80">
                <input type="checkbox" checked={ocrOnlyReview} onChange={(e) => setOcrOnlyReview(e.target.checked)} />
                Show only pages needing review / failed
              </label>
            </div>

            <div className="space-y-2.5">
              {ocrPages.slice(0, 60).map((p) => {
                const text = p.correctedText ?? p.extractedText;
                const isEditing = editingPageNum === p.pageNumber;
                return (
                  <div key={p.pageNumber} className="rounded-xl border border-[#080925]/10 bg-white p-3.5 dark:border-white/10 dark:bg-[#0C0F2A]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#080925] dark:text-white">Page {p.pageNumber}</span>
                        <span className="rounded bg-[#080925]/8 px-2 py-0.5 dark:bg-white/10">{p.method}</span>
                        <span className="tabular-nums text-[#282828]/70 dark:text-white/65">
                          Confidence: {Math.round(p.confidence * 100)}%
                        </span>
                        {p.failed && <span className="rounded bg-red-100 px-2 py-0.5 text-red-700">Failed</span>}
                        {p.needsReview && !p.failed && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">Needs Review</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) setEditingPageNum(null);
                          else {
                            setEditingPageNum(p.pageNumber);
                            setEditPageText(text);
                          }
                        }}
                        className="rounded border border-[#080925]/15 px-2 py-0.5 text-[11px] hover:bg-[#080925]/5 dark:border-white/15"
                      >
                        {isEditing ? 'Cancel' : 'Correct Text'}
                      </button>
                    </div>
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          value={editPageText}
                          onChange={(e) => setEditPageText(e.target.value)}
                          rows={6}
                          className={`${inputCls} w-full font-mono`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(`ocr_${p.pageNumber}`, async () => {
                              await apiFetch(`/api/kb/pages/${ocrBookId}/${p.pageNumber}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ correctedText: editPageText, needsReview: false }),
                              });
                              setEditingPageNum(null);
                              await loadOcrPages();
                              onNotify(`Saved corrected text for page ${p.pageNumber}.`, 'success');
                            })
                          }
                          className={btnPrimary}
                        >
                          Save Correction
                        </button>
                      </div>
                    ) : (
                      <pre
                        dir={containsUrdu(text) ? 'rtl' : 'ltr'}
                        className={`max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-[#F8F8FA] p-2.5 text-[11.5px] text-[#282828] dark:bg-[#080925] dark:text-white/80 ${
                          containsUrdu(text) ? 'font-urdu' : 'font-sans'
                        }`}
                      >
                        {text || p.error || '(Empty page)'}
                      </pre>
                    )}
                  </div>
                );
              })}
              {ocrBookId && ocrPages.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#080925]/15 p-6 text-center text-xs text-[#282828]/60 dark:border-white/15">
                  No pages match this filter.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Import Catalog HTML Modal */}
      {showHtmlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080925]/65 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-[#080925]/15 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-[#0C0F2A]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#080925] dark:text-white">
                Import Saved Catalog HTML
              </h3>
              <button type="button" onClick={() => setShowHtmlModal(false)} className="p-1 text-[#282828]/60 hover:text-[#080925] dark:text-white/60">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#282828]/70 dark:text-white/65">
              Save the HTML source of <code>https://literaria.edu.pk/pctb-e-books/</code> from your browser and paste it below to extract all listed PDF/Google Drive textbook links.
            </p>
            <input
              value={htmlBaseUrl}
              onChange={(e) => setHtmlBaseUrl(e.target.value)}
              className={`${inputCls} mt-3 w-full`}
              placeholder="Base URL"
            />
            <textarea
              value={htmlInput}
              onChange={(e) => setHtmlInput(e.target.value)}
              rows={7}
              className={`${inputCls} mt-2 w-full font-mono`}
              placeholder="Paste catalog HTML source here..."
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowHtmlModal(false)} className={btnSecondary}>Cancel</button>
              <button type="button" onClick={() => void handleImportHtml()} disabled={!!busyAction || htmlInput.trim().length < 20} className={btnPrimary}>
                Parse & Import Links
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload PDF Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080925]/65 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-[#080925]/15 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-[#0C0F2A]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#080925] dark:text-white">
                Upload Textbook PDF
              </h3>
              <button type="button" onClick={() => setShowUploadModal(false)} className="p-1 text-[#282828]/60 hover:text-[#080925] dark:text-white/60">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 text-xs">
              <input
                value={uploadMeta.title}
                onChange={(e) => setUploadMeta({ ...uploadMeta, title: e.target.value })}
                placeholder="Book title (e.g. Physics Class 9 EM)"
                className={`${inputCls} w-full`}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={uploadMeta.className}
                  onChange={(e) => setUploadMeta({ ...uploadMeta, className: e.target.value })}
                  placeholder="Class (e.g. Class 9)"
                  className={`${inputCls} w-full`}
                />
                <input
                  value={uploadMeta.subject}
                  onChange={(e) => setUploadMeta({ ...uploadMeta, subject: e.target.value })}
                  placeholder="Subject"
                  className={`${inputCls} w-full`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={uploadMeta.medium}
                  onChange={(e) => setUploadMeta({ ...uploadMeta, medium: e.target.value as 'English' | 'Urdu' | 'Bilingual' })}
                  className={`${inputCls} w-full`}
                >
                  <option value="English">English Medium</option>
                  <option value="Urdu">Urdu Medium</option>
                  <option value="Bilingual">Bilingual</option>
                </select>
                <input
                  value={uploadMeta.edition}
                  onChange={(e) => setUploadMeta({ ...uploadMeta, edition: e.target.value })}
                  placeholder="Edition"
                  className={`${inputCls} w-full`}
                />
              </div>
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-[#282828] dark:text-white/80"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowUploadModal(false)} className={btnSecondary}>Cancel</button>
              <button type="button" onClick={() => void handleUploadPdf()} disabled={!!busyAction || !uploadFile} className={btnPrimary}>
                {busyAction === 'upload_pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Upload PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
