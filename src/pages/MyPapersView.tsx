import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FilePlus2,
  FileText,
  KeyRound,
  Loader2,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { BOARDS, CLASSES, PAPER_TYPES, SUBJECTS } from '../data/educationData.ts';
import { calculatePaperTotalMarks } from '../services/paperStorage.ts';
import { exportPaperToPdf } from '../utils/pdfExport.ts';
import { exportPaperToDocx } from '../utils/docxExport.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import type { ExamPaper } from '../types/paper.ts';

interface MyPapersViewProps {
  papers: ExamPaper[];
  onCreateNew: () => void;
  onEditPaper: (paper: ExamPaper) => void;
  onOpenAnswerKey: (paper: ExamPaper) => void;
  onOpenQualityChecker: (paper: ExamPaper) => void;
  onDuplicatePaper: (id: string) => void;
  onDeletePaper: (id: string) => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

export const MyPapersView: React.FC<MyPapersViewProps> = ({
  papers,
  onCreateNew,
  onEditPaper,
  onOpenAnswerKey,
  onOpenQualityChecker,
  onDuplicatePaper,
  onDeletePaper,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [boardFilter, setBoardFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamPaper | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return papers.filter((p) => {
      if (classFilter !== 'All' && p.className !== classFilter) return false;
      if (subjectFilter !== 'All' && p.subject !== subjectFilter) return false;
      if (boardFilter !== 'All' && p.board !== boardFilter) return false;
      if (typeFilter !== 'All' && (p.paperType || '') !== typeFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.examTitle} ${p.subject} ${p.className} ${p.board}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [papers, search, classFilter, subjectFilter, boardFilter, typeFilter]);

  const handleDocx = async (paper: ExamPaper) => {
    setExportingId(paper.id);
    try {
      await exportPaperToDocx(paper);
      onNotify('Word DOCX paper downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate DOCX file.', 'error');
    } finally {
      setExportingId(null);
    }
  };

  const handlePdf = async (paper: ExamPaper) => {
    setExportingId(paper.id);
    try {
      await exportPaperToPdf(paper, false);
      onNotify('A4 PDF paper downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate PDF file.', 'error');
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              My Papers
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Edit, duplicate, check quality, or export your saved examination papers as vector A4 PDF and Word DOCX documents.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" />
            Create New Paper
          </button>
        </div>

        {/* Search & Filters */}
        <div className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#10132C] grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <label htmlFor="mp-search" className="sr-only">Search saved papers</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#282828]/55 dark:text-white/50" />
            <input
              id="mp-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search saved papers..."
              className="w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] py-2 pl-9 pr-3 text-sm text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white"
            />
          </div>
          <select
            aria-label="Filter by class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="md:col-span-2 min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#080925] dark:text-white"
          >
            <option value="All">All Classes</option>
            {CLASSES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Filter by subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="md:col-span-2 min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#080925] dark:text-white"
          >
            <option value="All">All Subjects</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Filter by board"
            value={boardFilter}
            onChange={(e) => setBoardFilter(e.target.value)}
            className="md:col-span-2 min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#080925] dark:text-white"
          >
            <option value="All">All Boards</option>
            {BOARDS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <select
            aria-label="Filter by paper type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="md:col-span-2 min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#080925] dark:text-white"
          >
            <option value="All">All Paper Types</option>
            {PAPER_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        {/* Papers List */}
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[#080925]/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#10132C]">
            <p className="text-sm text-[#282828]/70 dark:text-white/60">
              No saved papers found matching your filters.
            </p>
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> Create New Paper
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {filtered.map((p) => {
              const marks = calculatePaperTotalMarks(p);
              const qCount = p.sections.reduce((acc, s) => acc + s.questions.length, 0);
              const isUrduTitle = containsUrdu(p.title);
              const busy = exportingId === p.id;
              return (
                <article
                  key={p.id}
                  className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <h2
                      dir={isUrduTitle ? 'rtl' : 'ltr'}
                      className={`font-display text-base font-bold text-[#080925] dark:text-white truncate ${
                        isUrduTitle ? 'font-urdu text-right' : ''
                      }`}
                    >
                      {p.title}
                    </h2>
                    <p className="text-xs text-[#282828]/75 dark:text-white/65 tabular-nums">
                      {p.className} · {p.subject} · {p.board} · {p.medium} · {p.date}
                    </p>
                    <p className="text-xs text-[#282828]/60 dark:text-white/55 font-mono tabular-nums">
                      {p.sections.length} sections · {qCount} questions · {marks} total marks · {p.duration}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditPaper(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#080925] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAnswerKey(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                      title="Teacher Answer Key"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Key
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenQualityChecker(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                      title="Quality Checker"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Check
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePdf(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 disabled:opacity-50 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                      title="Download A4 PDF"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      PDF
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDocx(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 disabled:opacity-50 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                      title="Download Word DOCX"
                    >
                      <FileText className="h-3.5 w-3.5" /> DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicatePaper(p.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#080925]/15 text-[#282828] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white/80 dark:hover:bg-white/10"
                      title="Duplicate paper"
                      aria-label={`Duplicate ${p.title}`}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#991B1B]/25 text-[#991B1B] hover:bg-[#FEF2F2] dark:border-[#FCA5A5]/30 dark:text-[#FCA5A5] dark:hover:bg-[#991B1B]/20"
                      title="Delete paper"
                      aria-label={`Delete ${p.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080925]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="del-paper-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#080925]/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-[#10132C] space-y-4">
            <h2 id="del-paper-title" className="font-display text-lg font-bold text-[#080925] dark:text-white">
              Delete this paper?
            </h2>
            <p className="text-sm text-[#282828]/80 dark:text-white/75">
              &ldquo;{deleteTarget.title}&rdquo; will be permanently removed from My Papers.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[38px] rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePaper(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="min-h-[38px] rounded-lg bg-[#991B1B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7F1D1D]"
              >
                Delete Paper
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
