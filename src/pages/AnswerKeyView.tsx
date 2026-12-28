import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Pencil,
  Printer,
  Save,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { QUESTION_TYPE_LABELS } from '../data/educationData.ts';
import { calculatePaperTotalMarks } from '../services/paperStorage.ts';
import { exportAnswerKeyToPdf } from '../utils/pdfExport.ts';
import { exportAnswerKeyToDocx } from '../utils/docxExport.ts';
import { apiFetch } from '../lib/api.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import type { ExamPaper, PaperQuestion } from '../types/paper.ts';

interface AnswerKeyViewProps {
  papers: ExamPaper[];
  activePaper: ExamPaper;
  onSelectPaper: (paper: ExamPaper) => void;
  onUpdatePaper: (paper: ExamPaper) => void;
  onSavePaper: (paper: ExamPaper) => void;
  onOpenEditor: () => void;
  onOpenQualityChecker: () => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

export const AnswerKeyView: React.FC<AnswerKeyViewProps> = ({
  papers,
  activePaper,
  onSelectPaper,
  onUpdatePaper,
  onSavePaper,
  onOpenEditor,
  onOpenQualityChecker,
  onNotify,
}) => {
  const [savedFlash, setSavedFlash] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [generatingKeyId, setGeneratingKeyId] = useState<string | null>(null);

  const totalMarks = calculatePaperTotalMarks(activePaper);
  const isRtl =
    activePaper.medium === 'Urdu' ||
    activePaper.sections.some((s) => s.questions.some((q) => containsUrdu(q.text)));

  const updateQuestionField = (
    secId: string,
    qId: string,
    patch: Partial<PaperQuestion>,
  ) => {
    const updated: ExamPaper = {
      ...activePaper,
      sections: activePaper.sections.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              questions: sec.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
            }
          : sec,
      ),
    };
    onUpdatePaper(updated);
    setSavedFlash(false);
  };

  const handleSave = () => {
    onSavePaper(activePaper);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    try {
      await exportAnswerKeyToPdf(activePaper);
      onNotify('Answer Key A4 PDF downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not export Answer Key PDF.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleExportDocx = async () => {
    setExporting('docx');
    try {
      await exportAnswerKeyToDocx(activePaper);
      onNotify('Answer Key DOCX downloaded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not export Answer Key DOCX.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleGenerateAiKey = async (secId: string, q: PaperQuestion) => {
    setGeneratingKeyId(q.id);
    try {
      const res = await apiFetch<{
        correctAnswer?: string;
        answerNotes?: string;
        markingPoints?: string[];
      }>('/api/papers/enhance-question', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'answer_key',
          className: activePaper.className,
          subject: activePaper.subject,
          board: activePaper.board,
          medium: activePaper.medium,
          chapter: q.chapter,
          type: q.type,
          marks: q.marks,
          currentText: q.text,
          options: q.options,
        }),
      });
      updateQuestionField(secId, q.id, {
        ...(res.correctAnswer ? { correctAnswer: res.correctAnswer } : {}),
        ...(res.answerNotes ? { answerNotes: res.answerNotes } : {}),
        ...(res.markingPoints?.length ? { markingPoints: res.markingPoints } : {}),
      });
      onNotify('Answer key drafted with AI. Please review before printing.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not draft answer key with AI.',
        'error',
      );
    } finally {
      setGeneratingKeyId(null);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="no-print shrink-0 border-b border-black/10 bg-white px-3 sm:px-5 py-2.5 dark:border-white/10 dark:bg-black flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <label htmlFor="ak-paper-select" className="sr-only">
            Select paper
          </label>
          <select
            id="ak-paper-select"
            value={activePaper.id}
            onChange={(e) => {
              const found = papers.find((p) => p.id === e.target.value);
              if (found) onSelectPaper(found);
            }}
            className="max-w-[200px] sm:max-w-[260px] min-h-[36px] truncate rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs font-medium text-black dark:border-white/15 dark:bg-black dark:text-white"
          >
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <span className="hidden md:inline font-mono text-xs font-semibold tabular-nums text-black dark:text-white">
            {totalMarks} marks
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenEditor}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white"
          >
            <Pencil className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Editor</span>
          </button>
          <button
            type="button"
            onClick={onOpenQualityChecker}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white"
          >
            <ShieldCheck className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Check</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white"
          >
            {savedFlash ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{savedFlash ? 'Saved' : 'Save'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print answer key"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white"
          >
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExportDocx()}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:text-white"
          >
            <FileText className="h-3.5 w-3.5" /> DOCX
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExportPdf()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/5 disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {exporting === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Key PDF
          </button>
        </div>
      </div>

      {/* Printable Teacher Answer Key Canvas */}
      <div className="print-reset flex-1 overflow-auto bg-white p-4 sm:p-8 dark:bg-black">
        <article
          id="printable-answer-key"
          dir={isRtl ? 'rtl' : 'ltr'}
          lang={isRtl ? 'ur' : 'en'}
          className={`a4-sheet-canvas mx-auto max-w-[210mm] rounded-lg border border-black/15 bg-white px-6 py-8 sm:px-10 sm:py-9 text-black shadow-md space-y-6 ${
            isRtl ? 'font-urdu text-right' : 'text-left'
          }`}
        >
          <header className="text-center border-b-2 border-black/15 pb-4">
            <h1 className="font-display text-2xl font-bold text-black">
              {activePaper.schoolName}
            </h1>
            <p className="mt-1 text-xs font-bold tracking-wider uppercase text-black">
              {isRtl ? 'جوابی کلید اور مارکنگ اسکیم — صرف اساتذہ کے لیے' : 'ANSWER KEY & MARKING SCHEME — TEACHER COPY'}
            </p>
            <p className="mt-1 text-xs text-black/80 tabular-nums">
              <bdi>{activePaper.examTitle}</bdi> · <bdi>{activePaper.className}</bdi> <bdi>{activePaper.subject}</bdi> · <bdi>{activePaper.board}</bdi> ·{' '}
              {isRtl ? `کل نمبر: ${totalMarks}` : `Total Marks: ${totalMarks}`}
            </p>
          </header>

          {/* Marks Allocation Summary Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border border-black/20">
              <thead className="bg-white">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold text-black">
                    {isRtl ? 'حصہ' : 'Section'}
                  </th>
                  <th className="px-3 py-2 text-start font-semibold text-black">
                    {isRtl ? 'قسم' : 'Type'}
                  </th>
                  <th className="px-3 py-2 text-end font-semibold text-black">
                    {isRtl ? 'سوالات' : 'Questions'}
                  </th>
                  <th className="px-3 py-2 text-end font-semibold text-black">
                    {isRtl ? 'نمبر' : 'Marks'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/15 tabular-nums">
                {activePaper.sections.map((sec) => {
                  const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
                  return (
                    <tr key={sec.id}>
                      <td className="px-3 py-1.5 font-medium">{sec.title}</td>
                      <td className="px-3 py-1.5 text-black/80">{QUESTION_TYPE_LABELS[sec.type]}</td>
                      <td className="px-3 py-1.5 text-end font-mono">{sec.questions.length}</td>
                      <td className="px-3 py-1.5 text-end font-mono font-semibold">{secMarks}</td>
                    </tr>
                  );
                })}
                <tr className="bg-white font-bold">
                  <td className="px-3 py-1.5" colSpan={3}>
                    {isRtl ? 'کل نمبر' : 'Total Marks'}
                  </td>
                  <td className="px-3 py-1.5 text-end font-mono text-black">{totalMarks}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Section-wise Editable Answers */}
          <div className="space-y-6">
            {activePaper.sections.map((sec) => (
              <section key={sec.id} className="space-y-3">
                <div className="border-y border-black/25 bg-white px-3.5 py-2 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-black">{sec.title}</h2>
                  <span className="font-mono text-xs font-semibold tabular-nums text-black">
                    {sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0)} {isRtl ? 'نمبر' : 'Marks'}
                  </span>
                </div>

                <div className="space-y-3">
                  {sec.questions.map((q, idx) => {
                    const qUrdu = containsUrdu(q.text) || isRtl;
                    return (
                      <div
                        key={q.id}
                        dir={qUrdu ? 'rtl' : 'ltr'}
                        className={`print-avoid-break rounded-lg border border-black/15 p-3 space-y-2 ${
                          qUrdu ? 'font-urdu text-right' : 'text-left'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-black leading-relaxed">
                            {qUrdu ? `سوال ${idx + 1}:` : `Q${idx + 1}.`} {q.text}
                          </p>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={generatingKeyId === q.id}
                              onClick={() => void handleGenerateAiKey(sec.id, q)}
                              className="no-print inline-flex min-h-[30px] items-center gap-1 rounded border border-black/20 px-2 py-0.5 text-[11px] font-medium text-black hover:bg-black/5 hover:text-white disabled:opacity-50"
                              title="Draft answer key with AI"
                            >
                              {generatingKeyId === q.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Wand2 className="h-3 w-3" />
                              )}
                              <span>AI Key</span>
                            </button>
                            <span className="font-mono text-xs font-bold tabular-nums text-black">
                              [{q.marks}m]
                            </span>
                          </div>
                        </div>

                        {(q.type === 'mcq' || q.type === 'fill_blank' || q.type === 'true_false') && (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 text-xs">
                            <span className="font-semibold text-black shrink-0">
                              {qUrdu ? 'درست جواب:' : 'Correct Answer:'}
                            </span>
                            {q.options && q.options.length > 0 ? (
                              <select
                                aria-label={`Correct answer for question ${idx + 1}`}
                                value={q.correctAnswer || ''}
                                onChange={(e) => updateQuestionField(sec.id, q.id, { correctAnswer: e.target.value })}
                                className="rounded-lg border border-black/20 bg-white px-2.5 py-1.5 text-xs font-medium text-black"
                              >
                                <option value="">{qUrdu ? 'درست آپشن منتخب کریں' : 'Select correct option'}</option>
                                {q.options.map((opt, oi) => (
                                  <option key={oi} value={opt}>
                                    {qUrdu ? ['(الف)', '(ب)', '(ج)', '(د)'][oi] || '' : ['(a)', '(b)', '(c)', '(d)'][oi] || ''} {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                aria-label={`Correct answer for question ${idx + 1}`}
                                value={q.correctAnswer || ''}
                                onChange={(e) => updateQuestionField(sec.id, q.id, { correctAnswer: e.target.value })}
                                placeholder={qUrdu ? 'درست جواب لکھیں...' : 'Enter correct answer...'}
                                className="flex-1 rounded-lg border border-black/20 bg-white px-2.5 py-1.5 text-xs text-black"
                              />
                            )}
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-black/80">
                            {qUrdu
                              ? 'مجوزہ جواب / وضاحت'
                              : q.type === 'numerical'
                                ? 'Numerical solution steps'
                                : q.type === 'short'
                                  ? 'Suggested short answer'
                                  : q.type === 'long'
                                    ? 'Suggested outline / key points'
                                    : 'Explanation / teacher note'}
                          </label>
                          <textarea
                            rows={q.type === 'long' || q.type === 'numerical' ? 2 : 1}
                            value={q.answerNotes || ''}
                            onChange={(e) => updateQuestionField(sec.id, q.id, { answerNotes: e.target.value })}
                            placeholder={qUrdu ? 'مارکنگ نوٹس یا حل لکھیں...' : 'Add marking notes or solution steps...'}
                            className="w-full rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs text-black focus:border-black/15 focus:bg-white focus:outline-none"
                          />
                        </div>

                        {(q.type === 'short' || q.type === 'long' || q.type === 'numerical') && (
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-black/80">
                              {qUrdu ? 'نمبروں کی تقسیم (ہر نکتہ نئی سطر پر)' : 'Marking scheme breakdown (one point per line)'}
                            </label>
                            <textarea
                              rows={Math.max(1, (q.markingPoints || []).length)}
                              value={(q.markingPoints || []).join('\n')}
                              onChange={(e) =>
                                updateQuestionField(sec.id, q.id, {
                                  markingPoints: e.target.value
                                    .split('\n')
                                    .map((l) => l.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder={
                                qUrdu
                                  ? 'تعریف / فارمولا (1 نمبر)\nدرست طریقہ حل (1 نمبر)'
                                  : 'Definition / Formula (1 mark)\nCorrect step-by-step working (1 mark)'
                              }
                              className="w-full rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs text-black focus:border-black/15 focus:bg-white focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          <footer className="border-t border-black/15 pt-3 flex items-center justify-between text-[10px] text-black/70">
            <span>{isRtl ? 'صرف اساتذہ کے لیے — طلبہ کو تقسیم نہ کریں' : 'Teacher Copy — Do not distribute with student paper'}</span>
            <span className="font-semibold">Paper Buddy</span>
          </footer>
        </article>
      </div>
    </div>
  );
};
