import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  Pencil,
  Plus,
  Printer,
  Save,
  Trash2,
  ZoomIn,
  ZoomOut,
  Upload,
  CheckCircle2,
  ArrowLeft,
  FileText,
  KeyRound,
  ShieldCheck,
  RefreshCw,
  Undo2,
  Redo2,
  GripVertical,
  Loader2,
} from 'lucide-react';
import { QUESTION_TYPE_LABELS } from '../data/educationData.ts';
import { calculatePaperTotalMarks, makeReplacementQuestion } from '../services/paperStorage.ts';
import { exportPaperToPdf } from '../utils/pdfExport.ts';
import { exportPaperToDocx } from '../utils/docxExport.ts';
import { apiFetch } from '../lib/api.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import type { ExamPaper, PaperQuestion, PaperSection, QuestionType } from '../types/paper.ts';

interface PaperEditorViewProps {
  paper: ExamPaper;
  onChangePaper: (paper: ExamPaper) => void;
  onSavePaper: (paper: ExamPaper) => boolean;
  onBackToMyPapers: () => void;
  onOpenAnswerKey: () => void;
  onOpenQualityChecker: () => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
  onDirtyChange: (
    dirty: boolean,
    savedPaper?: ExamPaper,
    autosaveControls?: { pause: () => void; resume: () => void },
  ) => void;
}

export const PaperEditorView: React.FC<PaperEditorViewProps> = ({
  paper,
  onChangePaper,
  onSavePaper,
  onBackToMyPapers,
  onOpenAnswerKey,
  onOpenQualityChecker,
  onNotify,
  onDirtyChange,
}) => {
  const [previewMode, setPreviewMode] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [includeAnswerKey, setIncludeAnswerKey] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [regenLoadingId, setRegenLoadingId] = useState<string | null>(null);
  const [regenCounter, setRegenCounter] = useState(0);

  // Undo / Redo history
  const [past, setPast] = useState<ExamPaper[]>([]);
  const [future, setFuture] = useState<ExamPaper[]>([]);
  const paperIdRef = useRef(paper.id);
  const dirtyRef = useRef(false);
  const pendingPaperRef = useRef<ExamPaper | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drag-and-drop state
  const [dragItem, setDragItem] = useState<{ secId: string; idx: number } | null>(null);

  useEffect(() => {
    if (paperIdRef.current !== paper.id) {
      paperIdRef.current = paper.id;
      setPast([]);
      setFuture([]);
      setSaveState('idle');
    }
  }, [paper.id]);

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, []);

  const totalMarks = calculatePaperTotalMarks(paper);
  const isRtl =
    paper.medium === 'Urdu' ||
    paper.sections.some((s) => s.questions.some((q) => containsUrdu(q.text)));

  const pauseAutosave = useCallback(() => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    setSaveState('idle');
  }, []);

  const scheduleAutosave = useCallback(
    (nextPaper: ExamPaper) => {
      pendingPaperRef.current = nextPaper;
      dirtyRef.current = true;
      onDirtyChange(true);
      setSaveState('saving');
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = setTimeout(() => {
        if (!onSavePaper(nextPaper)) {
          setSaveState('idle');
          return;
        }
        dirtyRef.current = false;
        pendingPaperRef.current = null;
        onDirtyChange(false, nextPaper);
        setSaveState('saved');
      }, 900);
    },
    [onDirtyChange, onSavePaper],
  );

  const resumeAutosave = useCallback(() => {
    if (dirtyRef.current && pendingPaperRef.current) {
      scheduleAutosave(pendingPaperRef.current);
    }
  }, [scheduleAutosave]);

  useEffect(() => {
    pendingPaperRef.current = null;
    dirtyRef.current = false;
    onDirtyChange(false, paper, { pause: pauseAutosave, resume: resumeAutosave });
    // The latest editor paper is the baseline whenever a different paper is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper.id, pauseAutosave, resumeAutosave]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  const commitChange = useCallback(
    (nextPaper: ExamPaper) => {
      setPast((prev) => [...prev.slice(-24), paper]);
      setFuture([]);
      onChangePaper(nextPaper);
      scheduleAutosave(nextPaper);
    },
    [onChangePaper, paper, scheduleAutosave],
  );

  const patchPaper = (patch: Partial<ExamPaper>) => {
    commitChange({ ...paper, ...patch });
  };

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [paper, ...f.slice(0, 24)]);
    onChangePaper(previous);
    scheduleAutosave(previous);
  }, [onChangePaper, paper, past, scheduleAutosave]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-24), paper]);
    onChangePaper(next);
    scheduleAutosave(next);
  }, [future, onChangePaper, paper, scheduleAutosave]);

  // Keyboard shortcuts for Undo / Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextField =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
      if (isTextField) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleLogoUpload = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onNotify('Logo must be PNG, JPEG, or WEBP.', 'error');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      onNotify('Logo must be smaller than 1.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchPaper({ schoolLogoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const addSection = (type: QuestionType) => {
    const newSec: PaperSection = {
      id: `sec_${Date.now()}`,
      title: isRtl ? `نیا حصہ (${QUESTION_TYPE_LABELS[type]})` : `New Section (${QUESTION_TYPE_LABELS[type]})`,
      instructions: isRtl ? 'تمام سوالات حل کریں۔' : 'Attempt all questions carefully.',
      type,
      questions: [
        makeReplacementQuestion(
          type,
          paper.className,
          paper.subject,
          paper.board,
          paper.medium,
          paper.chapters[0] || paper.subject,
          paper.difficulty === 'Mixed' ? 'Medium' : paper.difficulty,
          type === 'mcq' || type === 'fill_blank' || type === 'true_false' ? 1 : type === 'short' ? 2 : 5,
          regenCounter,
        ),
      ],
    };
    setRegenCounter((c) => c + 1);
    patchPaper({ sections: [...paper.sections, newSec] });
  };

  const updateSection = (secId: string, patch: Partial<PaperSection>) => {
    patchPaper({
      sections: paper.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s)),
    });
  };

  const deleteSection = (secId: string) => {
    patchPaper({ sections: paper.sections.filter((s) => s.id !== secId) });
  };

  const addQuestion = (secId: string, type: QuestionType) => {
    const q = makeReplacementQuestion(
      type,
      paper.className,
      paper.subject,
      paper.board,
      paper.medium,
      paper.chapters[0] || paper.subject,
      paper.difficulty === 'Mixed' ? 'Medium' : paper.difficulty,
      type === 'mcq' || type === 'fill_blank' || type === 'true_false' ? 1 : type === 'short' ? 2 : 5,
      regenCounter,
    );
    setRegenCounter((c) => c + 1);
    patchPaper({
      sections: paper.sections.map((s) =>
        s.id === secId ? { ...s, questions: [...s.questions, q] } : s,
      ),
    });
  };

  const regenerateQuestion = async (secId: string, q: PaperQuestion) => {
    setRegenLoadingId(q.id);
    try {
      const res = await apiFetch<{
        text?: string;
        options?: string[];
        correctAnswer?: string;
        answerNotes?: string;
        markingPoints?: string[];
        difficulty?: 'Easy' | 'Medium' | 'Hard';
      }>('/api/papers/enhance-question', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'regenerate',
          className: paper.className,
          subject: paper.subject,
          board: paper.board,
          medium: paper.medium,
          chapter: q.chapter,
          type: q.type,
          marks: q.marks,
          currentText: q.text,
          options: q.options,
        }),
      });
      if (!res.text) throw new Error('Empty response from AI.');
      patchPaper({
        sections: paper.sections.map((s) =>
          s.id === secId
            ? {
                ...s,
                questions: s.questions.map((item) =>
                  item.id === q.id
                    ? {
                        ...item,
                        text: res.text!,
                        options: res.options?.length ? res.options : item.options,
                        correctAnswer: res.correctAnswer ?? item.correctAnswer,
                        answerNotes: res.answerNotes ?? item.answerNotes,
                        markingPoints: res.markingPoints ?? item.markingPoints,
                        difficulty: res.difficulty ?? item.difficulty,
                      }
                    : item,
                ),
              }
            : s,
        ),
      });
      onNotify('Question regenerated with AI.', 'success');
    } catch (err) {
      // Fall back honestly only with clear notification
      onNotify(
        err instanceof Error
          ? `${err.message} (You can edit the question directly or try again.)`
          : 'Could not regenerate question with AI.',
        'error',
      );
    } finally {
      setRegenLoadingId(null);
    }
  };

  const updateQuestion = (secId: string, qId: string, patch: Partial<PaperQuestion>) => {
    patchPaper({
      sections: paper.sections.map((s) =>
        s.id === secId
          ? { ...s, questions: s.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)) }
          : s,
      ),
    });
  };

  const deleteQuestion = (secId: string, qId: string) => {
    patchPaper({
      sections: paper.sections.map((s) =>
        s.id === secId ? { ...s, questions: s.questions.filter((q) => q.id !== qId) } : s,
      ),
    });
  };

  const reorderQuestion = (secId: string, fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    patchPaper({
      sections: paper.sections.map((s) => {
        if (s.id !== secId) return s;
        if (toIdx < 0 || toIdx >= s.questions.length) return s;
        const arr = [...s.questions];
        const [item] = arr.splice(fromIdx, 1);
        arr.splice(toIdx, 0, item);
        return { ...s, questions: arr };
      }),
    });
  };

  const handleSave = () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    if (!onSavePaper(paper)) {
      setSaveState('idle');
      return;
    }
    dirtyRef.current = false;
    pendingPaperRef.current = null;
    onDirtyChange(false, paper);
    setSaveState('saved');
    onNotify('Paper saved.', 'success');
  };

  const handleDownloadPdf = async () => {
    setExporting('pdf');
    try {
      await exportPaperToPdf(paper, includeAnswerKey);
      onNotify('A4 PDF examination paper downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not export PDF.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadDocx = async () => {
    setExporting('docx');
    try {
      await exportPaperToDocx(paper);
      onNotify('Word DOCX examination paper downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not export DOCX.', 'error');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact Editor Toolbar */}
      <div className="no-print shrink-0 border-b border-[#080925]/10 bg-white px-3 sm:px-5 py-2 dark:border-white/10 dark:bg-[#0C0F2A] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToMyPapers}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#282828] hover:bg-[#080925]/6 dark:text-white/80 dark:hover:bg-white/10 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">My Papers</span>
          </button>
          <input
            type="text"
            value={paper.title}
            onChange={(e) => patchPaper({ title: e.target.value })}
            aria-label="Paper title"
            className="min-w-[110px] max-w-[190px] sm:max-w-[240px] rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[#080925] hover:border-[#080925]/15 focus:border-[#080925] focus:bg-[#F8F8FA] focus:outline-none dark:text-white dark:focus:bg-[#080925]"
          />
          <span className="hidden xl:inline font-mono text-xs font-semibold tabular-nums text-[#080925] dark:text-white">
            {totalMarks}m
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {/* Undo / Redo */}
          <button
            type="button"
            onClick={handleUndo}
            disabled={past.length === 0}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#080925] hover:bg-[#080925]/6 disabled:opacity-30 dark:text-white dark:hover:bg-white/10"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={future.length === 0}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#080925] hover:bg-[#080925]/6 disabled:opacity-30 dark:text-white dark:hover:bg-white/10"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          {/* Edit / Preview toggle */}
          <div className="flex rounded-lg border border-[#080925]/12 bg-[#F8F8FA] p-0.5 dark:border-white/12 dark:bg-[#080925]">
            <button
              type="button"
              onClick={() => setPreviewMode(false)}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                !previewMode ? 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]' : 'text-[#282828]/75 dark:text-white/65'
              }`}
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode(true)}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                previewMode ? 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]' : 'text-[#282828]/75 dark:text-white/65'
              }`}
            >
              <Eye className="h-3 w-3" /> Preview
            </button>
          </div>

          {/* Zoom */}
          <div className="hidden xl:flex items-center gap-1 rounded-lg border border-[#080925]/12 px-1.5 py-1 dark:border-white/12">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 10))}
              className="p-0.5 text-[#282828] hover:text-[#080925] dark:text-white/75"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-10 text-center font-mono text-[11px] tabular-nums text-[#080925] dark:text-white">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(130, z + 10))}
              className="p-0.5 text-[#282828] hover:text-[#080925] dark:text-white/75"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenAnswerKey}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#080925]/15 px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white whitespace-nowrap"
            title="Open separate Answer Key"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Key</span>
          </button>

          <button
            type="button"
            onClick={onOpenQualityChecker}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#080925]/15 px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white whitespace-nowrap"
            title="Inspect paper quality"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Check</span>
          </button>

          <label className="hidden lg:flex items-center gap-1.5 px-1.5 text-xs text-[#282828] dark:text-white/75 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeAnswerKey}
              onChange={(e) => setIncludeAnswerKey(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#080925]"
            />
            Key
          </label>

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white whitespace-nowrap"
          >
            {saveState === 'saving' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : saveState === 'saved' ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {saveState === 'saving' ? 'Saving' : saveState === 'saved' ? 'Saved' : 'Save'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print paper"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#080925]/15 text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white"
            title="Print Paper"
          >
            <Printer className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleDownloadDocx()}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#080925]/15 px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 disabled:opacity-50 dark:border-white/15 dark:text-white whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            DOCX
          </button>

          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#080925] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#171B45] disabled:opacity-50 dark:bg-white dark:text-[#080925] transition-colors whitespace-nowrap"
          >
            {exporting === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            PDF
          </button>
        </div>
      </div>

      {/* Scrollable A4 Paper Canvas */}
      <div className="print-reset flex-1 overflow-auto bg-[#E9EBF0] p-4 sm:p-8 dark:bg-[#060718]">
        <div
          className="mx-auto transition-transform origin-top print:!scale-100"
          style={{
            width: '210mm',
            maxWidth: '100%',
            transform: `scale(${zoom / 100})`,
            marginBottom: zoom > 100 ? `${(zoom - 100) * 6}px` : undefined,
          }}
        >
          <article
            id="printable-exam-paper"
            dir={isRtl ? 'rtl' : 'ltr'}
            lang={isRtl ? 'ur' : 'en'}
            className={`a4-sheet-canvas rounded-lg bg-white text-[#080925] shadow-md border border-[#080925]/15 px-6 py-8 sm:px-12 sm:py-10 space-y-6 ${
              isRtl ? 'font-urdu text-right' : 'text-left'
            }`}
          >
            {/* Paper Header — Always renders semantic <h1> in both Edit & Preview */}
            <header className="relative flex flex-col items-center text-center border-b-2 border-[#080925] pb-4">
              <div className="w-full border-b border-[#080925]/35 pb-4 flex items-center justify-center gap-4">
                <label
                  className={`shrink-0 flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-dashed border-[#080925]/30 bg-[#F8F8FA] text-[#282828]/65 ${
                    !previewMode ? 'cursor-pointer hover:border-[#080925]' : ''
                  }`}
                  title={previewMode ? 'School logo' : 'Click to upload school logo'}
                >
                  {paper.schoolLogoDataUrl ? (
                    <img
                      src={paper.schoolLogoDataUrl}
                      alt="School logo"
                      className="h-full w-full object-contain p-0.5"
                    />
                  ) : (
                    <div className="flex flex-col items-center text-[9px] font-medium">
                      <Upload className="h-4 w-4 mb-0.5" />
                      <span>Logo</span>
                    </div>
                  )}
                  {!previewMode && (
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleLogoUpload(f);
                      }}
                    />
                  )}
                </label>

                <div className="flex-1 min-w-0">
                  {previewMode ? (
                    <>
                      <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925]">
                        {paper.schoolName}
                      </h1>
                      <p className="text-xs text-[#282828]/80">{paper.schoolTagline}</p>
                      <p className="mt-1.5 text-base font-bold text-[#080925]">
                        {paper.examTitle}
                      </p>
                    </>
                  ) : (
                    <div className="space-y-1">
                      <h1 className="sr-only">{paper.schoolName} — {paper.examTitle}</h1>
                      <input
                        type="text"
                        aria-label="School name"
                        value={paper.schoolName}
                        onChange={(e) => patchPaper({ schoolName: e.target.value })}
                        className="w-full text-center font-display text-xl sm:text-2xl font-bold text-[#080925] focus:outline-none focus:bg-[#F8F8FA] rounded px-2"
                      />
                      <input
                        type="text"
                        aria-label="School tagline"
                        value={paper.schoolTagline}
                        onChange={(e) => patchPaper({ schoolTagline: e.target.value })}
                        className="w-full text-center text-xs text-[#282828]/80 focus:outline-none focus:bg-[#F8F8FA] rounded px-2"
                      />
                      <input
                        type="text"
                        aria-label="Exam title"
                        value={paper.examTitle}
                        onChange={(e) => patchPaper({ examTitle: e.target.value })}
                        className="w-full text-center text-base font-bold text-[#080925] focus:outline-none focus:bg-[#F8F8FA] rounded px-2"
                      />
                    </div>
                  )}
                </div>
                <div className="hidden sm:block w-16 shrink-0" />
              </div>
            </header>

            {/* Metadata strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs text-[#282828] border-b border-[#080925]/20 pb-3.5 tabular-nums">
              <div>
                <strong>{isRtl ? 'جماعت:' : 'Class:'}</strong>{' '}
                {previewMode ? paper.className : (
                  <input
                    aria-label="Class"
                    value={paper.className}
                    onChange={(e) => patchPaper({ className: e.target.value })}
                    className="w-24 border-b border-transparent focus:border-[#080925] focus:outline-none"
                  />
                )}
              </div>
              <div>
                <strong>{isRtl ? 'مضمون:' : 'Subject:'}</strong>{' '}
                {previewMode ? paper.subject : (
                  <input
                    aria-label="Subject"
                    value={paper.subject}
                    onChange={(e) => patchPaper({ subject: e.target.value })}
                    className="w-28 border-b border-transparent focus:border-[#080925] focus:outline-none"
                  />
                )}
              </div>
              <div>
                <strong>{isRtl ? 'بورڈ:' : 'Board:'}</strong> {paper.board}
              </div>
              <div>
                <strong>{isRtl ? 'وقت:' : 'Time Allowed:'}</strong>{' '}
                {previewMode ? paper.duration : (
                  <input
                    aria-label="Time allowed"
                    value={paper.duration}
                    onChange={(e) => patchPaper({ duration: e.target.value })}
                    className="w-24 border-b border-transparent focus:border-[#080925] focus:outline-none"
                  />
                )}
              </div>
              <div>
                <strong>{isRtl ? 'تاریخ:' : 'Date:'}</strong>{' '}
                {previewMode ? paper.date : (
                  <input
                    type="date"
                    aria-label="Exam date"
                    value={paper.date}
                    onChange={(e) => patchPaper({ date: e.target.value })}
                    className="border-b border-transparent focus:border-[#080925] focus:outline-none"
                  />
                )}
              </div>
              <div className="font-bold text-[#080925]">
                {isRtl ? `کل نمبر: ${totalMarks}` : `Total Marks: ${totalMarks}`}
              </div>
            </div>

            {paper.includeStudentInfo && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#282828] border-b border-[#080925]/15 pb-3.5">
                <div className="border-b border-dotted border-[#080925]/45 pb-1">
                  <strong>{isRtl ? 'طالب علم کا نام:' : 'Student Name:'}</strong>
                </div>
                <div className="border-b border-dotted border-[#080925]/45 pb-1">
                  <strong>{isRtl ? 'رول نمبر:' : 'Roll No:'}</strong>
                </div>
                <div className="border-b border-dotted border-[#080925]/45 pb-1">
                  <strong>{isRtl ? 'سیکشن:' : 'Section:'}</strong>
                </div>
              </div>
            )}

            {/* Sections */}
            <div className="space-y-6">
              {paper.sections.map((sec) => {
                const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
                return (
                  <section key={sec.id} className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-y border-[#080925]/25 bg-[#F8F8FA] px-3.5 py-2 print:bg-[#F2F2F2]">
                      {previewMode ? (
                        <h2 className="text-sm font-bold text-[#080925]">{sec.title}</h2>
                      ) : (
                        <input
                          aria-label="Section title"
                          value={sec.title}
                          onChange={(e) => updateSection(sec.id, { title: e.target.value })}
                          className="flex-1 bg-transparent text-sm font-bold text-[#080925] focus:outline-none"
                        />
                      )}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#080925]">
                          ({secMarks} {isRtl ? 'نمبر' : 'Marks'})
                        </span>
                        {!previewMode && (
                          <button
                            type="button"
                            onClick={() => deleteSection(sec.id)}
                            aria-label="Delete section"
                            className="no-print rounded p-1 text-[#991B1B] hover:bg-[#FEF2F2]"
                            title="Delete section"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {previewMode ? (
                      sec.instructions && (
                        <p className="text-xs italic text-[#282828]/80 px-1">{sec.instructions}</p>
                      )
                    ) : (
                      <input
                        aria-label="Section instructions"
                        value={sec.instructions}
                        onChange={(e) => updateSection(sec.id, { instructions: e.target.value })}
                        placeholder={isRtl ? 'حصہ کی ہدایات...' : 'Section instructions...'}
                        className="w-full px-1 text-xs italic text-[#282828]/80 focus:outline-none focus:bg-[#F8F8FA] rounded"
                      />
                    )}

                    {/* Questions (with drag-and-drop reordering) */}
                    <div className="space-y-3">
                      {sec.questions.map((q, idx) => {
                        const qUrdu = containsUrdu(q.text) || isRtl;
                        return (
                          <div
                            key={q.id}
                            draggable={!previewMode}
                            onDragStart={() => setDragItem({ secId: sec.id, idx })}
                            onDragOver={(e) => {
                              if (dragItem && dragItem.secId === sec.id) e.preventDefault();
                            }}
                            onDrop={() => {
                              if (dragItem && dragItem.secId === sec.id) {
                                reorderQuestion(sec.id, dragItem.idx, idx);
                              }
                              setDragItem(null);
                            }}
                            onDragEnd={() => setDragItem(null)}
                            className={`group rounded-lg px-2 py-1.5 print-avoid-break ${
                              !previewMode
                                ? 'hover:bg-[#F8F8FA] border border-transparent hover:border-[#080925]/15'
                                : ''
                            } ${dragItem?.secId === sec.id && dragItem.idx === idx ? 'opacity-50' : ''}`}
                          >
                            <div className="flex items-start gap-2">
                              {!previewMode && (
                                <span
                                  className="no-print mt-1 shrink-0 cursor-grab text-[#282828]/40 hover:text-[#080925]"
                                  title="Drag to reorder"
                                  aria-hidden="true"
                                >
                                  <GripVertical className="h-3.5 w-3.5" />
                                </span>
                              )}
                              <span className="font-bold text-sm text-[#080925] shrink-0 tabular-nums pt-0.5">
                                {qUrdu ? `سوال ${idx + 1}:` : `Q${idx + 1}.`}
                              </span>
                              <div className="flex-1 min-w-0 space-y-2">
                                {previewMode ? (
                                  <p className="text-sm text-[#080925] leading-relaxed">{q.text}</p>
                                ) : (
                                  <textarea
                                    aria-label={`Question ${idx + 1} text`}
                                    rows={q.text.length > 90 ? 2 : 1}
                                    value={q.text}
                                    onChange={(e) => updateQuestion(sec.id, q.id, { text: e.target.value })}
                                    className="w-full resize-none rounded bg-transparent text-sm text-[#080925] leading-relaxed focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#080925]/40 px-1"
                                  />
                                )}

                                {q.options && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-[#282828]">
                                    {q.options.map((opt, oi) => {
                                      const letter = qUrdu
                                        ? ['(الف)', '(ب)', '(ج)', '(د)'][oi] || `(${oi + 1})`
                                        : ['(a)', '(b)', '(c)', '(d)'][oi] || `(${oi + 1})`;
                                      return (
                                        <div key={oi} className="flex items-center gap-1.5">
                                          <span className="font-semibold shrink-0">{letter}</span>
                                          {previewMode ? (
                                            <span>{opt}</span>
                                          ) : (
                                            <input
                                              aria-label={`Option ${letter}`}
                                              value={opt}
                                              onChange={(e) => {
                                                const nextOpts = [...(q.options || [])];
                                                nextOpts[oi] = e.target.value;
                                                updateQuestion(sec.id, q.id, { options: nextOpts });
                                              }}
                                              className="w-full rounded px-1 py-0.5 text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#080925]/40"
                                            />
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                                {previewMode ? (
                                  <span className="font-mono text-xs font-semibold tabular-nums text-[#080925]">
                                    [{q.marks}]
                                  </span>
                                ) : (
                                  <>
                                    <input
                                      type="number"
                                      min={1}
                                      max={25}
                                      value={q.marks}
                                      onChange={(e) =>
                                        updateQuestion(sec.id, q.id, { marks: Math.max(1, Number(e.target.value) || 1) })
                                      }
                                      aria-label="Question marks"
                                      className="w-11 rounded border border-[#080925]/20 bg-white px-1 py-0.5 text-center font-mono text-xs tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      disabled={regenLoadingId === q.id}
                                      onClick={() => void regenerateQuestion(sec.id, q)}
                                      className="no-print flex h-7 w-7 items-center justify-center text-[#080925] hover:bg-[#080925]/10 rounded disabled:opacity-40"
                                      title="Regenerate question with AI"
                                      aria-label="Regenerate question with AI"
                                    >
                                      {regenLoadingId === q.id ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <RefreshCw className="h-3 w-3" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => reorderQuestion(sec.id, idx, idx - 1)}
                                      disabled={idx === 0}
                                      className="no-print flex h-7 w-7 items-center justify-center text-[#282828]/70 hover:text-[#080925] disabled:opacity-25"
                                      title="Move up"
                                      aria-label="Move question up"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => reorderQuestion(sec.id, idx, idx + 1)}
                                      disabled={idx === sec.questions.length - 1}
                                      className="no-print flex h-7 w-7 items-center justify-center text-[#282828]/70 hover:text-[#080925] disabled:opacity-25"
                                      title="Move down"
                                      aria-label="Move question down"
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteQuestion(sec.id, q.id)}
                                      className="no-print flex h-7 w-7 items-center justify-center text-[#991B1B] hover:bg-[#FEF2F2] rounded"
                                      title="Delete question"
                                      aria-label="Delete question"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {!previewMode && (
                      <button
                        type="button"
                        onClick={() => addQuestion(sec.id, sec.type)}
                        className="no-print inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-dashed border-[#080925]/35 px-3 py-1 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add {QUESTION_TYPE_LABELS[sec.type]} Question
                      </button>
                    )}
                  </section>
                );
              })}
            </div>

            {!previewMode && (
              <div className="no-print border-t border-dashed border-[#080925]/20 pt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#282828]/75 mr-1">Add section:</span>
                {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addSection(t)}
                    className="min-h-[34px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-2.5 py-1 text-xs font-medium text-[#080925] hover:border-[#080925] transition-colors"
                  >
                    + {QUESTION_TYPE_LABELS[t]}
                  </button>
                ))}
              </div>
            )}

            {/* Inline answer key preview when toggled */}
            {includeAnswerKey && (
              <section className="border-t-2 border-[#080925]/25 pt-4 space-y-2">
                <h3 className="text-sm font-bold text-[#080925]">
                  {isRtl ? 'جوابی کلید (مختصر)' : 'Answer Key (Quick Preview)'}
                </h3>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[#282828]">
                  {paper.sections.flatMap((sec) =>
                    sec.questions
                      .map((q, idx) =>
                        q.correctAnswer ? (
                          <li key={q.id}>
                            <strong>{sec.title} · Q{idx + 1}:</strong> {q.correctAnswer}
                          </li>
                        ) : null,
                      )
                      .filter(Boolean),
                  )}
                </ul>
              </section>
            )}

            <footer className="border-t border-[#080925]/15 pt-3 flex items-center justify-between text-[10px] text-[#282828]/70">
              <span>{paper.sourceLabel || 'Prepared with Paper Buddy'}</span>
              <span className="font-semibold">Paper Buddy</span>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
};
