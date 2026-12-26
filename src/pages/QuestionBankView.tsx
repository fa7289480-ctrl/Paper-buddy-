import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  FilePlus2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  CheckSquare,
  Square,
} from 'lucide-react';
import {
  BOARDS,
  BOOK_CATALOG,
  CLASSES,
  QUESTION_TYPE_LABELS,
  SUBJECTS,
} from '../data/educationData.ts';
import { containsUrdu, normalizeForComparison } from '../utils/textUtils.ts';
import type {
  ExamBoard,
  PaperDifficulty,
  QuestionBankItem,
  QuestionType,
} from '../types/paper.ts';

interface QuestionBankViewProps {
  questions: QuestionBankItem[];
  activePaperTitle?: string;
  onSaveQuestion: (item: QuestionBankItem) => void;
  onDeleteQuestion: (id: string) => void;
  onAddSelectedToPaper: (items: QuestionBankItem[]) => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

const EMPTY_FORM = (): QuestionBankItem => ({
  id: '',
  type: 'mcq',
  text: '',
  options: ['', '', '', ''],
  correctAnswer: '',
  answerNotes: '',
  markingPoints: [],
  className: 'Class 9',
  subject: 'Mathematics',
  board: 'Punjab',
  book: 'Mathematics 9',
  chapter: '',
  difficulty: 'Medium',
  marks: 1,
  sourceNote: 'Teacher added',
  createdAt: new Date().toISOString(),
});

const fieldCls =
  'w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-3 py-2 text-xs text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white dark:focus:border-white';

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  questions,
  activePaperTitle,
  onSaveQuestion,
  onDeleteQuestion,
  onAddSelectedToPaper,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [boardFilter, setBoardFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState<'All' | QuestionType>('All');
  const [diffFilter, setDiffFilter] = useState<'All' | Exclude<PaperDifficulty, 'Mixed'>>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [editing, setEditing] = useState<QuestionBankItem | null>(null);
  const [markingPointsText, setMarkingPointsText] = useState('');

  // Unicode-aware duplicate check (English + Urdu)
  const duplicateGroups = useMemo(() => {
    const map = new Map<string, number>();
    questions.forEach((item) => {
      const key = normalizeForComparison(item.text);
      if (!key) return;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries()).filter(([, c]) => c > 1).length;
  }, [questions]);

  const filtered = useMemo(() => {
    const q = normalizeForComparison(search);
    return questions.filter((item) => {
      if (classFilter !== 'All' && item.className !== classFilter) return false;
      if (subjectFilter !== 'All' && item.subject !== subjectFilter) return false;
      if (boardFilter !== 'All' && item.board !== boardFilter) return false;
      if (typeFilter !== 'All' && item.type !== typeFilter) return false;
      if (diffFilter !== 'All' && item.difficulty !== diffFilter) return false;
      if (q) {
        const hay = normalizeForComparison(
          `${item.text} ${item.chapter} ${item.subject} ${item.className} ${item.correctAnswer || ''} ${item.sourceNote || ''}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [questions, search, classFilter, subjectFilter, boardFilter, typeFilter, diffFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    const allIds = filtered.map((q) => q.id);
    const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.includes(id));
    setSelectedIds(
      allSelected
        ? selectedIds.filter((id) => !allIds.includes(id))
        : Array.from(new Set([...selectedIds, ...allIds])),
    );
  };

  const openNew = () => {
    setEditing(EMPTY_FORM());
    setMarkingPointsText('');
  };

  const openEdit = (item: QuestionBankItem) => {
    setEditing({
      ...item,
      options: item.options ? [...item.options] : item.type === 'mcq' ? ['', '', '', ''] : undefined,
    });
    setMarkingPointsText((item.markingPoints || []).join('\n'));
  };

  const handleDuplicate = (item: QuestionBankItem) => {
    const copy: QuestionBankItem = {
      ...structuredClone(item),
      id: `qb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: `${item.text} (Copy)`,
      sourceNote: 'Duplicated item',
      createdAt: new Date().toISOString(),
    };
    onSaveQuestion(copy);
    onNotify('Question duplicated.', 'success');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.text.trim()) {
      onNotify('Question statement is required.', 'error');
      return;
    }
    const cleanOptions =
      editing.type === 'mcq' ? (editing.options || []).map((o) => o.trim()).filter(Boolean) : undefined;
    if (editing.type === 'mcq' && (!cleanOptions || cleanOptions.length < 2)) {
      onNotify('Provide at least two options for an MCQ.', 'error');
      return;
    }

    const saved: QuestionBankItem = {
      ...editing,
      id: editing.id || `qb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: editing.text.trim(),
      chapter: editing.chapter.trim() || `${editing.subject} General`,
      options: cleanOptions,
      correctAnswer: editing.correctAnswer?.trim() || undefined,
      answerNotes: editing.answerNotes?.trim() || undefined,
      markingPoints: markingPointsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      marks: Math.max(1, Number(editing.marks) || 1),
      createdAt: editing.id ? editing.createdAt : new Date().toISOString(),
    };
    onSaveQuestion(saved);
    setEditing(null);
    onNotify(editing.id ? 'Question updated.' : 'Question added to bank.', 'success');
  };

  const handleAddSelected = () => {
    const picked = questions.filter((q) => selectedIds.includes(q.id));
    if (picked.length === 0) return;
    onAddSelectedToPaper(picked);
    setSelectedIds([]);
  };

  const handleBulkDeleteConfirmed = () => {
    selectedIds.forEach((id) => onDeleteQuestion(id));
    const count = selectedIds.length;
    setSelectedIds([]);
    setConfirmBulkDelete(false);
    onNotify(`Deleted ${count} question(s).`, 'info');
  };

  const editIsUrdu = editing ? containsUrdu(editing.text) || editing.subject.toLowerCase() === 'urdu' : false;

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5 pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              Question Bank
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Store reusable MCQs, short, long, fill-in-the-blank, true/false, and numerical items in English and Urdu.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#991B1B]/35 px-3 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] dark:border-[#FCA5A5]/35 dark:text-[#FCA5A5] dark:hover:bg-[#991B1B]/20 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={handleAddSelected}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#080925] bg-white px-4 py-2 text-xs font-semibold text-[#080925] hover:bg-[#080925]/6 dark:border-white dark:bg-transparent dark:text-white whitespace-nowrap"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Add {selectedIds.length} to {activePaperTitle ? 'Paper' : 'New Paper'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={openNew}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Add Question
            </button>
          </div>
        </div>

        {/* Duplicate Warning Banner */}
        {duplicateGroups > 0 && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#92400E]/30 bg-[#FFFBEB] px-4 py-3 text-xs text-[#78350F] dark:border-[#FCD34D]/30 dark:bg-[#92400E]/15 dark:text-[#FDE68A]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Detected <strong>{duplicateGroups}</strong> duplicate question statement group(s) across English and Urdu items.
            </span>
          </div>
        )}

        {/* Filters */}
        <div className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#10132C] space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4 relative">
              <label htmlFor="qb-search" className="sr-only">Search questions</label>
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#282828]/55 dark:text-white/50" />
              <input
                id="qb-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search text, chapter, or source..."
                className="w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] py-2 pl-9 pr-3 text-sm text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white"
              />
            </div>

            <select
              aria-label="Filter by question type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'All' | QuestionType)}
              className={`md:col-span-2 ${fieldCls}`}
            >
              <option value="All">All Types</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
              ))}
            </select>

            <select
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className={`md:col-span-2 ${fieldCls}`}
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
              className={`md:col-span-2 ${fieldCls}`}
            >
              <option value="All">All Subjects</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              aria-label="Filter by difficulty"
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value as 'All' | Exclude<PaperDifficulty, 'Mixed'>)}
              className={`md:col-span-2 ${fieldCls}`}
            >
              <option value="All">All Difficulty</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#282828]/70 dark:text-white/60">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="inline-flex min-h-[32px] items-center gap-1.5 font-medium text-[#080925] dark:text-white"
              >
                {filtered.length > 0 && filtered.every((q) => selectedIds.includes(q.id)) ? (
                  <CheckSquare className="h-4 w-4 text-[#080925] dark:text-white" />
                ) : (
                  <Square className="h-4 w-4" />
                )}
                Select visible ({filtered.length})
              </button>
              <select
                aria-label="Filter by board"
                value={boardFilter}
                onChange={(e) => setBoardFilter(e.target.value)}
                className="min-h-[32px] rounded-lg border border-[#080925]/15 bg-transparent px-2 py-1 text-xs dark:border-white/15"
              >
                <option value="All">All Boards</option>
                {BOARDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <span className="font-mono tabular-nums">{questions.length} total saved</span>
          </div>
        </div>

        {/* Question List */}
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-[#080925]/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#10132C]">
              <p className="text-sm text-[#282828]/70 dark:text-white/60">
                No questions match the selected filters.
              </p>
            </div>
          ) : (
            filtered.map((q) => {
              const checked = selectedIds.includes(q.id);
              const isUrdu = containsUrdu(q.text);
              return (
                <div
                  key={q.id}
                  className={`rounded-xl border bg-white p-4 dark:bg-[#10132C] transition-colors ${
                    checked
                      ? 'border-[#080925] bg-[#F8F8FA] dark:border-white dark:bg-[#161A3D]'
                      : 'border-[#080925]/10 dark:border-white/10'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSelect(q.id)}
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#282828]/65 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/60 dark:hover:text-white"
                      aria-label={checked ? 'Deselect question' : 'Select question'}
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 text-[#080925] dark:text-white" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-[#282828]/70 dark:text-white/60">
                          <span className="font-semibold text-[#080925] dark:text-white">
                            {QUESTION_TYPE_LABELS[q.type]}
                          </span>{' '}
                          · {q.className} · {q.subject} · {q.chapter} · {q.difficulty} ·{' '}
                          <span className="font-mono tabular-nums">{q.marks}m</span>
                        </p>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAddSelectedToPaper([q])}
                            className="min-h-[34px] rounded-lg border border-[#080925]/15 px-2.5 py-1 text-xs font-medium text-[#080925] hover:bg-[#080925] hover:text-white dark:border-white/15 dark:text-white dark:hover:bg-white dark:hover:text-[#080925]"
                            title="Add to active paper"
                          >
                            + Paper
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(q)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#282828]/70 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/65 dark:hover:bg-white/10"
                            title="Edit question"
                            aria-label="Edit question"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(q)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#282828]/70 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/65 dark:hover:bg-white/10"
                            title="Duplicate question"
                            aria-label="Duplicate question"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteQuestion(q.id);
                              onNotify('Question removed.', 'info');
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#991B1B] hover:bg-[#FEF2F2] dark:text-[#FCA5A5] dark:hover:bg-[#991B1B]/20"
                            title="Delete question"
                            aria-label="Delete question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        lang={isUrdu ? 'ur' : 'en'}
                        className={`text-sm font-medium text-[#080925] dark:text-white leading-relaxed ${
                          isUrdu ? 'font-urdu text-right' : ''
                        }`}
                      >
                        {q.text}
                      </p>

                      {q.options && q.options.length > 0 && (
                        <div
                          dir={isUrdu ? 'rtl' : 'ltr'}
                          className={`grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-[#282828] dark:text-white/80 ${
                            isUrdu ? 'font-urdu text-right' : ''
                          }`}
                        >
                          {q.options.map((opt, idx) => (
                            <span
                              key={idx}
                              className={opt === q.correctAnswer ? 'font-bold text-[#080925] underline underline-offset-2 dark:text-white' : ''}
                            >
                              {isUrdu ? ['(الف)', '(ب)', '(ج)', '(د)'][idx] || `(${idx + 1})` : ['(a)', '(b)', '(c)', '(d)'][idx] || `(${idx + 1})`} {opt}
                            </span>
                          ))}
                        </div>
                      )}

                      {(q.correctAnswer || q.answerNotes) && (
                        <p className="text-[11px] text-[#282828]/65 dark:text-white/55">
                          {q.correctAnswer && (
                            <span>
                              <strong>Key:</strong> {q.correctAnswer}
                              {q.answerNotes ? ' · ' : ''}
                            </span>
                          )}
                          {q.answerNotes && <span>{q.answerNotes}</span>}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080925]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-del-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#080925]/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-[#10132C] space-y-4">
            <h2 id="bulk-del-title" className="font-display text-lg font-bold text-[#080925] dark:text-white">
              Delete {selectedIds.length} selected question(s)?
            </h2>
            <p className="text-sm text-[#282828]/80 dark:text-white/75">
              This removes the selected items from your Question Bank.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                className="min-h-[38px] rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBulkDeleteConfirmed}
                className="min-h-[38px] rounded-lg bg-[#991B1B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7F1D1D]"
              >
                Delete Selected
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Question Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080925]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qb-modal-title"
        >
          <form
            onSubmit={handleFormSubmit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#080925]/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-[#10132C] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id="qb-modal-title" className="font-display text-lg font-bold text-[#080925] dark:text-white">
                {editing.id ? 'Edit Question' : 'Add Question to Bank'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#282828]/70 hover:bg-[#080925]/6 dark:text-white/65"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="qb-m-type" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Type</label>
                <select
                  id="qb-m-type"
                  value={editing.type}
                  onChange={(e) => {
                    const nextType = e.target.value as QuestionType;
                    setEditing({
                      ...editing,
                      type: nextType,
                      options: nextType === 'mcq' ? editing.options || ['', '', '', ''] : undefined,
                      marks: nextType === 'mcq' || nextType === 'fill_blank' || nextType === 'true_false' ? 1 : nextType === 'short' ? 2 : 5,
                    });
                  }}
                  className={fieldCls}
                >
                  {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                    <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="qb-m-class" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Class</label>
                <select
                  id="qb-m-class"
                  value={editing.className}
                  onChange={(e) => setEditing({ ...editing, className: e.target.value })}
                  className={fieldCls}
                >
                  {CLASSES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="qb-m-subj" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Subject</label>
                <select
                  id="qb-m-subj"
                  value={editing.subject}
                  onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                  className={fieldCls}
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="qb-m-board" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Board</label>
                <select
                  id="qb-m-board"
                  value={editing.board}
                  onChange={(e) => setEditing({ ...editing, board: e.target.value as ExamBoard })}
                  className={fieldCls}
                >
                  {BOARDS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="qb-m-ch" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Chapter / Topic</label>
                <input
                  id="qb-m-ch"
                  type="text"
                  list="qb-chapters"
                  value={editing.chapter}
                  onChange={(e) => setEditing({ ...editing, chapter: e.target.value })}
                  placeholder="e.g. Kinematics"
                  className={fieldCls}
                />
                <datalist id="qb-chapters">
                  {BOOK_CATALOG.flatMap((b) => b.chapters.map((c) => c.title)).map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="qb-m-diff" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Difficulty</label>
                <select
                  id="qb-m-diff"
                  value={editing.difficulty}
                  onChange={(e) =>
                    setEditing({ ...editing, difficulty: e.target.value as Exclude<PaperDifficulty, 'Mixed'> })
                  }
                  className={fieldCls}
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
              <div>
                <label htmlFor="qb-m-marks" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">Marks</label>
                <input
                  id="qb-m-marks"
                  type="number"
                  min={1}
                  max={25}
                  value={editing.marks}
                  onChange={(e) => setEditing({ ...editing, marks: Math.max(1, Number(e.target.value) || 1) })}
                  className={`${fieldCls} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="qb-m-text" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">
                Question statement (English or Urdu)
              </label>
              <textarea
                id="qb-m-text"
                rows={3}
                required
                dir={editIsUrdu ? 'rtl' : 'ltr'}
                value={editing.text}
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                placeholder="Write the full question text..."
                className={`w-full rounded-lg border border-[#080925]/15 bg-[#F8F8FA] p-3 text-sm text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white ${
                  editIsUrdu ? 'font-urdu text-right' : ''
                }`}
              />
            </div>

            {editing.type === 'mcq' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {['A', 'B', 'C', 'D'].map((label, idx) => (
                  <div key={label}>
                    <label htmlFor={`qb-opt-${idx}`} className="block text-[11px] text-[#282828]/70 dark:text-white/60 mb-1">
                      Option {label}
                    </label>
                    <input
                      id={`qb-opt-${idx}`}
                      type="text"
                      dir={editIsUrdu ? 'rtl' : 'ltr'}
                      value={editing.options?.[idx] || ''}
                      onChange={(e) => {
                        const opts = [...(editing.options || ['', '', '', ''])];
                        opts[idx] = e.target.value;
                        setEditing({ ...editing, options: opts });
                      }}
                      className={`${fieldCls} ${editIsUrdu ? 'font-urdu text-right' : ''}`}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qb-m-key" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">
                  Correct answer (MCQ / Blank / T-F)
                </label>
                <input
                  id="qb-m-key"
                  type="text"
                  dir={editIsUrdu ? 'rtl' : 'ltr'}
                  value={editing.correctAnswer || ''}
                  onChange={(e) => setEditing({ ...editing, correctAnswer: e.target.value })}
                  className={`${fieldCls} ${editIsUrdu ? 'font-urdu text-right' : ''}`}
                />
              </div>
              <div>
                <label htmlFor="qb-m-notes" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">
                  Answer notes / solution
                </label>
                <input
                  id="qb-m-notes"
                  type="text"
                  dir={editIsUrdu ? 'rtl' : 'ltr'}
                  value={editing.answerNotes || ''}
                  onChange={(e) => setEditing({ ...editing, answerNotes: e.target.value })}
                  className={`${fieldCls} ${editIsUrdu ? 'font-urdu text-right' : ''}`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="qb-m-mp" className="block text-[11px] font-semibold text-[#080925] dark:text-white/85 mb-1">
                Marking scheme points (one per line, optional)
              </label>
              <textarea
                id="qb-m-mp"
                rows={2}
                dir={editIsUrdu ? 'rtl' : 'ltr'}
                value={markingPointsText}
                onChange={(e) => setMarkingPointsText(e.target.value)}
                placeholder={'Correct definition (1 mark)\nRelevant example (1 mark)'}
                className={`w-full rounded-lg border border-[#080925]/15 bg-[#F8F8FA] p-2.5 text-xs dark:border-white/15 dark:bg-[#080925] dark:text-white ${
                  editIsUrdu ? 'font-urdu text-right' : ''
                }`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[38px] rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] rounded-lg bg-[#080925] px-5 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
              >
                Save Question
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
