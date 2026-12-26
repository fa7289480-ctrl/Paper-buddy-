import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Wand2,
  X,
} from 'lucide-react';
import {
  BOARDS,
  BOOK_CATALOG,
  CLASSES,
  PAPER_TYPES,
  QUESTION_TYPE_LABELS,
  SUBJECTS,
} from '../data/educationData.ts';
import { calculatePaperTotalMarks, generateSamplePaper } from '../services/paperStorage.ts';
import { apiFetch } from '../lib/api.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import type {
  ExamBoard,
  ExamPaper,
  PaperDifficulty,
  PaperGeneratorConfig,
  PaperMedium,
  PaperSection,
  PaperType,
  QuestionType,
  SchoolSettings,
} from '../types/paper.ts';

interface PaperGeneratorViewProps {
  schoolSettings: SchoolSettings;
  initialConfig?: Partial<PaperGeneratorConfig> | null;
  onPaperGenerated: (paper: ExamPaper, openEditor?: boolean) => void;
  onOpenAnswerKey: (paper: ExamPaper) => void;
  onOpenQualityChecker: (paper: ExamPaper) => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

const DEFAULT_QUESTION_TYPES: PaperGeneratorConfig['questionTypes'] = {
  mcq: { enabled: true, count: 10, marksEach: 1, compulsoryCount: 10, optionalCount: 0 },
  short: { enabled: true, count: 6, marksEach: 2, compulsoryCount: 6, optionalCount: 0 },
  long: { enabled: true, count: 2, marksEach: 8, compulsoryCount: 2, optionalCount: 0 },
  fill_blank: { enabled: false, count: 5, marksEach: 1, compulsoryCount: 5, optionalCount: 0 },
  true_false: { enabled: false, count: 5, marksEach: 1, compulsoryCount: 5, optionalCount: 0 },
  numerical: { enabled: false, count: 2, marksEach: 5, compulsoryCount: 2, optionalCount: 0 },
};

const STEPS = [
  { id: 1, label: 'Basic Info' },
  { id: 2, label: 'Book & Chapters' },
  { id: 3, label: 'Configuration' },
  { id: 4, label: 'Generate & Preview' },
];

const inputCls =
  'w-full min-h-[40px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-sm text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white dark:focus:border-white';

export const PaperGeneratorView: React.FC<PaperGeneratorViewProps> = ({
  schoolSettings,
  initialConfig,
  onPaperGenerated,
  onOpenAnswerKey,
  onOpenQualityChecker,
  onNotify,
}) => {
  const [step, setStep] = useState(1);

  // Step 1
  const [title, setTitle] = useState(initialConfig?.title ?? '');
  const [examTitle, setExamTitle] = useState(initialConfig?.examTitle ?? 'Midterm Examination 2026');
  const [paperType, setPaperType] = useState<PaperType>(initialConfig?.paperType ?? 'Midterm Examination');
  const [session, setSession] = useState(initialConfig?.session ?? '2026–27');
  const [className, setClassName] = useState(initialConfig?.className ?? schoolSettings.defaultClass ?? 'Class 9');
  const [subject, setSubject] = useState(initialConfig?.subject ?? schoolSettings.defaultSubject ?? 'Mathematics');
  const [board, setBoard] = useState<ExamBoard>(initialConfig?.board ?? schoolSettings.defaultBoard);
  const [medium, setMedium] = useState<PaperMedium>(initialConfig?.medium ?? schoolSettings.defaultMedium);

  // Step 2
  const [selectedBookId, setSelectedBookId] = useState<string>(initialConfig?.bookId ?? '');
  const [chapterSearch, setChapterSearch] = useState('');
  const [chapters, setChapters] = useState<string[]>(initialConfig?.chapters ?? []);
  const [pagesRange, setPagesRange] = useState(initialConfig?.pagesRange ?? '');
  const [customChapter, setCustomChapter] = useState('');

  // Step 3
  const [duration, setDuration] = useState(initialConfig?.duration ?? schoolSettings.defaultDuration);
  const [difficulty, setDifficulty] = useState<PaperDifficulty>(initialConfig?.difficulty ?? 'Mixed');
  const [chapterDistribution, setChapterDistribution] = useState<'even' | 'weighted'>(
    initialConfig?.chapterDistribution ?? 'even',
  );
  const [questionTypes, setQuestionTypes] = useState<PaperGeneratorConfig['questionTypes']>(
    initialConfig?.questionTypes ?? DEFAULT_QUESTION_TYPES,
  );

  // Step 4
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationMode, setGenerationMode] = useState<'ai' | 'local'>('ai');
  const [generatedPaper, setGeneratedPaper] = useState<ExamPaper | null>(null);
  const [generatedSourceLabel, setGeneratedSourceLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Preloaded PCTB Knowledge Base integration
  const [useKnowledgeBase, setUseKnowledgeBase] = useState(true);
  const [includeAiKbQuestions, setIncludeAiKbQuestions] = useState(true);
  const [kbAvailability, setKbAvailability] = useState<{
    totalQuestions: number;
    originalCount: number;
    aiCount: number;
    readyBooks: Array<{ id: string; title: string; className: string; subject: string; medium: string }>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ className, subject, board });
    if (selectedBookId && selectedBookId.startsWith('book_')) params.set('bookId', selectedBookId);
    apiFetch<{
      totalQuestions: number;
      originalCount: number;
      aiCount: number;
      readyBooks: Array<{ id: string; title: string; className: string; subject: string; medium: string }>;
    }>(`/api/kb/availability?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setKbAvailability(res);
      })
      .catch(() => {
        if (!cancelled) setKbAvailability(null);
      });
    return () => {
      cancelled = true;
    };
  }, [className, subject, board, selectedBookId]);

  const matchingBooks = useMemo(() => {
    const exact = BOOK_CATALOG.filter((b) => b.className === className && b.subject === subject);
    return exact.length > 0 ? exact : BOOK_CATALOG.filter((b) => b.subject === subject || b.className === className);
  }, [className, subject]);

  const activeBook = useMemo(() => {
    if (selectedBookId) {
      return BOOK_CATALOG.find((b) => b.id === selectedBookId) || null;
    }
    return BOOK_CATALOG.find((b) => b.className === className && b.subject === subject) || null;
  }, [selectedBookId, className, subject]);

  const visibleChapters = useMemo(() => {
    if (!activeBook) return [];
    const q = chapterSearch.trim().toLowerCase();
    return q
      ? activeBook.chapters.filter((ch) => `${ch.number} ${ch.title} ${ch.pages}`.toLowerCase().includes(q))
      : activeBook.chapters;
  }, [activeBook, chapterSearch]);

  const totalMarks = useMemo(() => {
    return (Object.keys(questionTypes) as QuestionType[]).reduce((sum, key) => {
      const cfg = questionTypes[key];
      return cfg.enabled ? sum + Math.max(0, cfg.count) * Math.max(0, cfg.marksEach) : sum;
    }, 0);
  }, [questionTypes]);

  const totalQuestions = useMemo(() => {
    return (Object.keys(questionTypes) as QuestionType[]).reduce((sum, key) => {
      const cfg = questionTypes[key];
      return cfg.enabled ? sum + Math.max(0, cfg.count) : sum;
    }, 0);
  }, [questionTypes]);

  const toggleChapter = (name: string) => {
    setChapters((prev) => (prev.includes(name) ? prev.filter((c) => c !== name) : [...prev, name]));
  };

  const selectFullBook = () => {
    if (!activeBook) return;
    setChapters(activeBook.chapters.map((c) => c.title));
    setPagesRange(`1–${activeBook.totalPages}`);
  };

  const clearChapters = () => setChapters([]);

  const addCustomChapter = () => {
    const trimmed = customChapter.trim();
    if (!trimmed) return;
    if (!chapters.includes(trimmed)) setChapters((prev) => [...prev, trimmed]);
    setCustomChapter('');
  };

  const updateQuestionType = (
    type: QuestionType,
    patch: Partial<PaperGeneratorConfig['questionTypes'][QuestionType]>,
  ) => {
    setQuestionTypes((prev) => {
      const current = prev[type];
      const next = { ...current, ...patch };
      if (next.optionalCount && next.optionalCount >= next.count) {
        next.optionalCount = Math.max(0, next.count - 1);
      }
      next.compulsoryCount = Math.max(0, next.count - (next.optionalCount || 0));
      return { ...prev, [type]: next };
    });
  };

  const validateStep = (targetStep: number): boolean => {
    setErrorMsg('');
    if (targetStep === 1 && !examTitle.trim()) {
      setErrorMsg('Please enter an examination title.');
      return false;
    }
    if (targetStep === 3 && (totalQuestions === 0 || totalMarks === 0)) {
      setErrorMsg('Enable at least one question type with valid counts and marks.');
      return false;
    }
    return true;
  };

  const buildConfig = (): PaperGeneratorConfig => ({
    title,
    examTitle,
    paperType,
    session,
    className,
    subject,
    board,
    medium,
    bookId: activeBook?.id,
    bookTitle: activeBook?.title,
    chapters: chapters.length > 0 ? chapters : [`${subject} Core Syllabus`],
    pagesRange,
    duration,
    difficulty,
    chapterDistribution,
    questionTypes,
  });

  const runAiGeneration = async () => {
    if (!validateStep(3)) {
      setStep(3);
      return;
    }
    setGenerationMode('ai');
    setStep(4);
    setIsGenerating(true);
    setGeneratedPaper(null);
    setErrorMsg('');

    const cfg = buildConfig();
    const enabledSpecs = (Object.keys(questionTypes) as QuestionType[])
      .filter((t) => questionTypes[t].enabled && questionTypes[t].count > 0)
      .map((t) => ({
        type: t,
        count: questionTypes[t].count,
        marksEach: questionTypes[t].marksEach,
        optionalCount: questionTypes[t].optionalCount || 0,
      }));

    try {
      const res = await apiFetch<{
        sections: Array<{
          title: string;
          instructions?: string;
          type: QuestionType;
          questions: Array<{
            text: string;
            options?: string[];
            correctAnswer?: string;
            answerNotes?: string;
            markingPoints?: string[];
            chapter?: string;
            difficulty?: 'Easy' | 'Medium' | 'Hard';
            marks: number;
            sourceOrigin?: 'original' | 'ai_kb' | 'ai_gap';
            sourcePage?: number;
            bookTitle?: string;
            originalNumber?: string;
            verificationStatus?: string;
            answerOrigin?: 'textbook_verified' | 'ai_suggested';
          }>;
        }>;
        model: string;
        kbMetadata?: {
          usedKnowledgeBase: boolean;
          matchedBookTitle?: string;
          kbMatchedCount: number;
          originalTextbookCount: number;
          aiKbCount: number;
          aiGapFilledCount: number;
        };
      }>('/api/papers/generate', {
        method: 'POST',
        body: JSON.stringify({
          className: cfg.className,
          subject: cfg.subject,
          board: cfg.board,
          medium: cfg.medium,
          examTitle: cfg.examTitle,
          bookId: selectedBookId && selectedBookId.startsWith('book_') ? selectedBookId : undefined,
          bookTitle: cfg.bookTitle || undefined,
          chapters: cfg.chapters,
          pagesRange: cfg.pagesRange || undefined,
          duration: cfg.duration,
          difficulty: cfg.difficulty,
          useKnowledgeBase,
          includeAiGenerated: includeAiKbQuestions,
          questionTypes: enabledSpecs,
        }),
      });

      const now = new Date().toISOString();
      const sections: PaperSection[] = res.sections.map((sec, si) => ({
        id: `sec_${Date.now()}_${si}`,
        title: sec.title,
        instructions: sec.instructions || '',
        type: sec.type,
        questions: sec.questions.map((q, qi) => ({
          id: `q_${Date.now()}_${si}_${qi}`,
          type: sec.type,
          text: q.text,
          options: q.options?.length ? q.options : undefined,
          correctAnswer: q.correctAnswer,
          answerNotes: q.answerNotes,
          markingPoints: q.markingPoints,
          chapter: q.chapter || cfg.chapters[0],
          difficulty: q.difficulty || (cfg.difficulty === 'Mixed' ? 'Medium' : cfg.difficulty),
          marks: q.marks,
          sourceOrigin: q.sourceOrigin,
          sourcePage: q.sourcePage,
          bookTitle: q.bookTitle,
          originalNumber: q.originalNumber,
          verificationStatus: q.verificationStatus,
          answerOrigin: q.answerOrigin,
        })),
      }));

      const kbMeta = res.kbMetadata;
      const sourceSummary = kbMeta?.usedKnowledgeBase
        ? `PCTB KB (${kbMeta.originalTextbookCount} textbook, ${kbMeta.aiKbCount} AI-KB${kbMeta.aiGapFilledCount ? `, ${kbMeta.aiGapFilledCount} AI-filled` : ''}) · ${res.model}`
        : `Drafted with AI (${res.model}) — Review before printing`;

      const paper: ExamPaper = {
        id: `paper_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: cfg.title.trim() || `${cfg.className} ${cfg.subject} — ${cfg.examTitle}`,
        schoolName: schoolSettings.schoolName,
        schoolTagline: schoolSettings.schoolTagline,
        schoolLogoDataUrl: schoolSettings.schoolLogoDataUrl,
        examTitle: cfg.examTitle,
        paperType: cfg.paperType,
        session: cfg.session,
        className: cfg.className,
        subject: cfg.subject,
        board: cfg.board,
        medium: cfg.medium,
        chapters: cfg.chapters,
        pagesRange: cfg.pagesRange,
        duration: cfg.duration,
        difficulty: cfg.difficulty,
        date: new Date().toISOString().slice(0, 10),
        includeStudentInfo: schoolSettings.includeStudentInfo,
        sourceLabel: sourceSummary,
        sections,
        createdAt: now,
        updatedAt: now,
      };

      setGeneratedPaper(paper);
      setGeneratedSourceLabel(sourceSummary);
      onPaperGenerated(paper, false);
      onNotify(
        kbMeta?.usedKnowledgeBase
          ? `Paper generated using ${kbMeta.kbMatchedCount} preloaded KB question(s).`
          : 'Paper drafted with AI and saved to My Papers.',
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI paper generation failed.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const runLocalBankDraft = () => {
    if (!validateStep(3)) {
      setStep(3);
      return;
    }
    setGenerationMode('local');
    setStep(4);
    setErrorMsg('');
    try {
      const paper = generateSamplePaper(buildConfig(), schoolSettings);
      setGeneratedPaper(paper);
      setGeneratedSourceLabel('Drafted from Question Bank & editable templates');
      onPaperGenerated(paper, false);
      onNotify('Local draft created and saved to My Papers.', 'success');
    } catch {
      setErrorMsg('Could not build draft from local bank. Check your configuration.');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              Create New Paper
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Build English or Urdu examination papers using Gemini AI generation or your saved Question Bank.
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[#080925] dark:text-white">
            <span>{totalQuestions} Qs</span>
            <span className="opacity-35">|</span>
            <span className="font-bold">{totalMarks} Marks</span>
          </div>
        </div>

        {/* Step Indicator */}
        <nav aria-label="Paper generator steps" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step || (s.id === 4 && generatedPaper)) setStep(s.id);
                  else if (s.id <= 3 && validateStep(step)) setStep(s.id);
                }}
                aria-current={active ? 'step' : undefined}
                className={`min-h-[42px] flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                    : done
                      ? 'border-[#080925]/30 bg-white text-[#080925] dark:border-white/30 dark:bg-[#10132C] dark:text-white'
                      : 'border-[#080925]/10 bg-white text-[#282828]/70 dark:border-white/10 dark:bg-[#10132C] dark:text-white/60'
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px] font-bold">
                  {done ? <Check className="h-3 w-3" /> : s.id}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </nav>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B] dark:border-[#FCA5A5]/30 dark:bg-[#991B1B]/20 dark:text-[#FECACA]"
          >
            {errorMsg}
          </div>
        )}

        {/* STEP 1: BASIC INFO */}
        {step === 1 && (
          <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
              Step 1 — Basic Information
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pg-title">
                  Saved paper title (optional)
                </label>
                <input
                  id="pg-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`${className} ${subject} — ${examTitle}`}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5" htmlFor="pg-exam">
                  Examination title
                </label>
                <input
                  id="pg-exam"
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pg-board" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Board Profile
                </label>
                <select
                  id="pg-board"
                  value={board}
                  onChange={(e) => setBoard(e.target.value as ExamBoard)}
                  className={inputCls}
                >
                  {BOARDS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pg-class" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Class (1–12)
                </label>
                <select
                  id="pg-class"
                  value={className}
                  onChange={(e) => {
                    setClassName(e.target.value);
                    setSelectedBookId('');
                  }}
                  className={inputCls}
                >
                  {CLASSES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pg-subject" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Subject
                </label>
                <select
                  id="pg-subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setSelectedBookId('');
                  }}
                  className={inputCls}
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pg-type" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Paper Type
                </label>
                <select
                  id="pg-type"
                  value={paperType}
                  onChange={(e) => {
                    const nextType = e.target.value as PaperType;
                    setPaperType(nextType);
                    setExamTitle(`${nextType} 2026`);
                  }}
                  className={inputCls}
                >
                  {PAPER_TYPES.map((pt) => (
                    <option key={pt} value={pt}>{pt}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pg-session" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Academic Session
                </label>
                <input
                  id="pg-session"
                  type="text"
                  value={session}
                  onChange={(e) => setSession(e.target.value)}
                  placeholder="e.g. 2026–27"
                  className={inputCls}
                />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">Language / Medium</p>
                <div className="flex rounded-lg border border-[#080925]/15 bg-[#F8F8FA] p-1 dark:border-white/15 dark:bg-[#080925]">
                  {(['English', 'Urdu'] as PaperMedium[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMedium(m)}
                      className={`flex-1 min-h-[30px] rounded-md py-1 text-xs font-semibold transition-colors ${
                        medium === m
                          ? 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]'
                          : 'text-[#282828]/80 dark:text-white/70'
                      }`}
                    >
                      {m === 'Urdu' ? 'Urdu (اردو)' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  if (validateStep(1)) setStep(2);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
              >
                Next: Book &amp; Chapters <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        )}

        {/* STEP 2: BOOK & CHAPTERS */}
        {step === 2 && (
          <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
                Step 2 — Book Outline &amp; Chapters
              </h2>
              {activeBook && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectFullBook}
                    className="min-h-[34px] rounded-lg border border-[#080925]/25 px-3 py-1 font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/25 dark:text-white"
                  >
                    Select Full Book
                  </button>
                  <button
                    type="button"
                    onClick={clearChapters}
                    className="min-h-[34px] rounded-lg border border-[#080925]/15 px-3 py-1 text-[#282828] dark:border-white/15 dark:text-white/75"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pg-book" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Book Outline (editable reference)
                </label>
                <select
                  id="pg-book"
                  value={activeBook?.id || ''}
                  onChange={(e) => setSelectedBookId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">No specific book outline</option>
                  {matchingBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.board})
                    </option>
                  ))}
                  {BOOK_CATALOG.filter((b) => !matchingBooks.some((mb) => mb.id === b.id)).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} — {b.className} ({b.board})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pg-pages" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Page Scope (optional)
                </label>
                <input
                  id="pg-pages"
                  type="text"
                  value={pagesRange}
                  onChange={(e) => setPagesRange(e.target.value)}
                  placeholder="e.g. 1–42"
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
            </div>

            {activeBook && (
              <div className="space-y-3">
                <div className="relative">
                  <label htmlFor="pg-ch-search" className="sr-only">Search chapters</label>
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#282828]/55 dark:text-white/50" />
                  <input
                    id="pg-ch-search"
                    type="search"
                    value={chapterSearch}
                    onChange={(e) => setChapterSearch(e.target.value)}
                    placeholder={`Search chapters in ${activeBook.title}...`}
                    className={`${inputCls} pl-9`}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {visibleChapters.map((ch) => {
                    const active = chapters.includes(ch.title);
                    return (
                      <button
                        key={ch.number}
                        type="button"
                        onClick={() => toggleChapter(ch.title)}
                        className={`min-h-[38px] flex items-center justify-between rounded-lg border px-3.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                            : 'border-[#080925]/12 text-[#282828] hover:border-[#080925]/40 dark:border-white/12 dark:text-white/80'
                        }`}
                      >
                        <span className="truncate font-medium">
                          Ch {ch.number}. {ch.title}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-[10px] opacity-75 tabular-nums">
                          p.{ch.pages}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <label htmlFor="pg-custom-ch" className="sr-only">Custom chapter or topic</label>
              <input
                id="pg-custom-ch"
                type="text"
                value={customChapter}
                onChange={(e) => setCustomChapter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomChapter();
                  }
                }}
                placeholder="Add custom chapter or topic..."
                className={inputCls}
              />
              <button
                type="button"
                onClick={addCustomChapter}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#080925]/18 px-4 py-2 text-xs font-semibold text-[#080925] hover:bg-[#080925]/6 dark:border-white/18 dark:text-white shrink-0"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>

            {chapters.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {chapters.map((ch) => (
                  <span
                    key={ch}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#080925]/20 bg-[#F8F8FA] px-2.5 py-1 text-xs font-medium text-[#080925] dark:border-white/20 dark:bg-white/10 dark:text-white"
                  >
                    {ch}
                    <button type="button" onClick={() => toggleChapter(ch)} aria-label={`Remove ${ch}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
              >
                Next: Configuration <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        )}

        {/* STEP 3: PAPER CONFIGURATION */}
        {step === 3 && (
          <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
              Step 3 — Blueprint &amp; Marks Configuration
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pg-duration" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Duration
                </label>
                <select
                  id="pg-duration"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className={inputCls}
                >
                  {['30 Mins', '45 Mins', '1 Hour', '1 Hour 15 Mins', '1 Hour 30 Mins', '2 Hours', '2 Hours 30 Mins', '3 Hours'].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">Difficulty</p>
                <div className="grid grid-cols-4 gap-1">
                  {(['Easy', 'Medium', 'Hard', 'Mixed'] as PaperDifficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`min-h-[40px] rounded-lg border py-1.5 text-[11px] font-semibold transition-colors ${
                        difficulty === d
                          ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                          : 'border-[#080925]/15 text-[#282828] dark:border-white/15 dark:text-white/80'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="pg-dist" className="block text-xs font-semibold text-[#080925] dark:text-white/90 mb-1.5">
                  Chapter Distribution
                </label>
                <select
                  id="pg-dist"
                  value={chapterDistribution}
                  onChange={(e) => setChapterDistribution(e.target.value as 'even' | 'weighted')}
                  className={inputCls}
                >
                  <option value="even">Balanced across chapters</option>
                  <option value="weighted">Weighted toward earlier chapters</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-[#080925]/10 dark:divide-white/10 border-t border-[#080925]/10 dark:border-white/10">
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((type) => {
                const cfg = questionTypes[type];
                const secMarks = cfg.enabled ? cfg.count * cfg.marksEach : 0;
                return (
                  <div key={type} className="py-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2.5 text-sm font-semibold text-[#080925] dark:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) => updateQuestionType(type, { enabled: e.target.checked })}
                          className="h-4 w-4 accent-[#080925]"
                        />
                        {QUESTION_TYPE_LABELS[type]}
                      </label>
                      <span className="font-mono text-xs font-bold tabular-nums text-[#080925] dark:text-white">
                        {secMarks} marks
                      </span>
                    </div>

                    {cfg.enabled && (
                      <div className="grid grid-cols-3 gap-3 pl-6">
                        <div>
                          <label htmlFor={`pg-cnt-${type}`} className="block text-[11px] text-[#282828]/70 dark:text-white/60 mb-1">
                            Total Qs
                          </label>
                          <input
                            id={`pg-cnt-${type}`}
                            type="number"
                            min={1}
                            max={50}
                            value={cfg.count}
                            onChange={(e) => updateQuestionType(type, { count: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-full min-h-[36px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-2.5 py-1 text-xs font-mono tabular-nums dark:border-white/15 dark:bg-[#080925] dark:text-white"
                          />
                        </div>
                        <div>
                          <label htmlFor={`pg-mk-${type}`} className="block text-[11px] text-[#282828]/70 dark:text-white/60 mb-1">
                            Marks each
                          </label>
                          <input
                            id={`pg-mk-${type}`}
                            type="number"
                            min={1}
                            max={25}
                            value={cfg.marksEach}
                            onChange={(e) => updateQuestionType(type, { marksEach: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-full min-h-[36px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-2.5 py-1 text-xs font-mono tabular-nums dark:border-white/15 dark:bg-[#080925] dark:text-white"
                          />
                        </div>
                        <div>
                          <label htmlFor={`pg-opt-${type}`} className="block text-[11px] text-[#282828]/70 dark:text-white/60 mb-1">
                            Optional choice
                          </label>
                          <input
                            id={`pg-opt-${type}`}
                            type="number"
                            min={0}
                            max={Math.max(0, cfg.count - 1)}
                            value={cfg.optionalCount || 0}
                            onChange={(e) => updateQuestionType(type, { optionalCount: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full min-h-[36px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-2.5 py-1 text-xs font-mono tabular-nums dark:border-white/15 dark:bg-[#080925] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Preloaded Knowledge Base Grounding Toggle */}
            <div className="rounded-lg border border-[#6426F5]/20 bg-[#6426F5]/[0.04] px-4 py-3 text-xs dark:border-violet-500/30 dark:bg-violet-950/20 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-semibold text-[#080925] dark:text-white">
                  <input
                    type="checkbox"
                    checked={useKnowledgeBase}
                    onChange={(e) => setUseKnowledgeBase(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#6426F5]"
                  />
                  Prioritize Preloaded PCTB Question Database
                </label>
                <span className="font-mono text-[11px] text-[#6426F5] dark:text-violet-300 tabular-nums">
                  {kbAvailability && kbAvailability.totalQuestions > 0
                    ? `${kbAvailability.totalQuestions} available (${kbAvailability.originalCount} textbook · ${kbAvailability.aiCount} AI practice)`
                    : 'No indexed questions yet for this class/subject (AI will generate)'}
                </span>
              </div>
              {useKnowledgeBase && (
                <label className="inline-flex items-center gap-2 pl-5 text-[11.5px] text-[#282828]/80 dark:text-white/75">
                  <input
                    type="checkbox"
                    checked={includeAiKbQuestions}
                    onChange={(e) => setIncludeAiKbQuestions(e.target.checked)}
                    className="h-3 w-3 accent-[#6426F5]"
                  />
                  Include AI-generated practice questions from textbook chapters (clearly labeled separately)
                </label>
              )}
            </div>

            {/* Summary Strip */}
            <div className="rounded-lg border border-[#080925]/12 bg-[#F8F8FA] px-4 py-3 text-xs text-[#282828] dark:border-white/12 dark:bg-[#080925] dark:text-white/85 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>
                <strong>{className} {subject}</strong> · {medium} · {board} · {duration} · {chapters.length || 1} chapter(s)
              </span>
              <span className="font-mono font-bold text-[#080925] dark:text-white">
                {totalQuestions} Questions · {totalMarks} Marks
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#080925]/10 pt-4 dark:border-white/10">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white self-start"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={runLocalBankDraft}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#080925]/25 px-4 py-2 text-xs font-semibold text-[#080925] hover:bg-[#080925]/6 dark:border-white/25 dark:text-white"
                >
                  <Database className="h-4 w-4" />
                  Draft from Question Bank
                </button>
                <button
                  type="button"
                  onClick={() => void runAiGeneration()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                >
                  <Wand2 className="h-4 w-4" />
                  Generate with AI
                </button>
              </div>
            </div>
          </section>
        )}

        {/* STEP 4: GENERATE & PREVIEW */}
        {step === 4 && (
          <section className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] space-y-5">
            {isGenerating ? (
              <div className="py-12 flex flex-col items-center text-center space-y-4">
                <Loader2 className="h-8 w-8 animate-spin text-[#080925] dark:text-white" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[#080925] dark:text-white">
                    Generating {medium} examination paper with Gemini...
                  </h2>
                  <p className="mt-1 text-xs text-[#282828]/70 dark:text-white/60">
                    Drafting unique {totalQuestions} questions totaling {totalMarks} marks along with answer keys.
                  </p>
                </div>
              </div>
            ) : generatedPaper ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#080925]/10 pb-4 dark:border-white/10">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#080925] dark:text-white">
                      <CheckCircle2 className="h-4 w-4" /> {generatedSourceLabel}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-[#080925] dark:text-white">
                      {generatedPaper.title}
                    </h2>
                    <p className="mt-1 text-xs text-[#282828]/70 dark:text-white/60 tabular-nums">
                      {generatedPaper.board} · {generatedPaper.className} {generatedPaper.subject} · {generatedPaper.medium} · {generatedPaper.duration} · {calculatePaperTotalMarks(generatedPaper)} Marks
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (generationMode === 'ai' ? void runAiGeneration() : runLocalBankDraft())}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Regenerate
                  </button>
                </div>

                {/* Section-wise Preview */}
                <div className="space-y-3">
                  {generatedPaper.sections.map((sec) => {
                    const secUrdu = generatedPaper.medium === 'Urdu' || sec.questions.some((q) => containsUrdu(q.text));
                    return (
                      <div
                        key={sec.id}
                        dir={secUrdu ? 'rtl' : 'ltr'}
                        className={`rounded-lg border border-[#080925]/12 bg-[#F8F8FA] p-4 dark:border-white/12 dark:bg-[#080925] space-y-2 ${
                          secUrdu ? 'font-urdu text-right' : 'text-left'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-[#080925] dark:text-white">
                          <span>{sec.title}</span>
                          <span className="font-mono tabular-nums">
                            {sec.questions.length} Qs · {sec.questions.reduce((s, q) => s + q.marks, 0)} marks
                          </span>
                        </div>
                        <ul className="space-y-1 text-xs text-[#282828] dark:text-white/80">
                          {sec.questions.slice(0, 3).map((q, idx) => (
                            <li key={q.id} className="flex items-center gap-1.5 min-w-0">
                              <strong className="shrink-0">Q{idx + 1}.</strong>
                              <span className="truncate">{q.text}</span>
                              {q.sourceOrigin && (
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium ${
                                    q.sourceOrigin === 'original'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                                      : q.sourceOrigin === 'ai_kb'
                                        ? 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                                  }`}
                                >
                                  {q.sourceOrigin === 'original'
                                    ? `Textbook${q.sourcePage ? ` p.${q.sourcePage}` : ''}`
                                    : q.sourceOrigin === 'ai_kb'
                                      ? 'AI-KB'
                                      : 'AI-Filled'}
                                </span>
                              )}
                            </li>
                          ))}
                          {sec.questions.length > 3 && (
                            <li className="text-[11px] opacity-70">
                              + {sec.questions.length - 3} more question(s) inside editor
                            </li>
                          )}
                        </ul>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Adjust Blueprint
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenQualityChecker(generatedPaper)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3.5 py-2 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Quality Check
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAnswerKey(generatedPaper)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3.5 py-2 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Answer Key
                    </button>
                    <button
                      type="button"
                      onClick={() => onPaperGenerated(generatedPaper, true)}
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-5 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                    >
                      Open in A4 Editor <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                <p className="text-sm text-[#282828]/75 dark:text-white/70">
                  Go back to adjust settings or draft directly from your local Question Bank.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="min-h-[38px] rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={runLocalBankDraft}
                    className="min-h-[38px] rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#080925]"
                  >
                    Draft from Bank
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
