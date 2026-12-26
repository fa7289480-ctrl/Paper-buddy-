import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Pencil,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { QUESTION_TYPE_LABELS } from '../data/educationData.ts';
import { calculatePaperTotalMarks } from '../services/paperStorage.ts';
import { containsUrdu, normalizeForComparison, tokenSimilarity } from '../utils/textUtils.ts';
import type { ExamPaper, QuestionType } from '../types/paper.ts';

interface QualityCheckerViewProps {
  papers: ExamPaper[];
  activePaper: ExamPaper;
  onSelectPaper: (paper: ExamPaper) => void;
  onOpenEditor: () => void;
  onOpenAnswerKey: () => void;
}

interface QualityCheckResult {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  action?: 'editor' | 'key';
}

export const QualityCheckerView: React.FC<QualityCheckerViewProps> = ({
  papers,
  activePaper,
  onSelectPaper,
  onOpenEditor,
  onOpenAnswerKey,
}) => {
  const analysis = useMemo(() => {
    const totalMarks = calculatePaperTotalMarks(activePaper);
    const allQuestions = activePaper.sections.flatMap((sec) =>
      sec.questions.map((q, idx) => ({ sec, q, idx: idx + 1 })),
    );

    // 1. Unicode-aware exact duplicate check (works for English AND Urdu)
    const seen = new Map<string, { raw: string; locs: string[] }>();
    allQuestions.forEach(({ sec, q, idx }) => {
      const normalized = normalizeForComparison(q.text);
      if (!normalized) return;
      const existing = seen.get(normalized);
      const loc = `${sec.title} Q${idx}`;
      if (existing) existing.locs.push(loc);
      else seen.set(normalized, { raw: q.text, locs: [loc] });
    });
    const exactDuplicates = Array.from(seen.values())
      .filter((entry) => entry.locs.length > 1)
      .map((entry) => ({
        kind: 'Exact duplicate' as const,
        text: entry.raw.slice(0, 80),
        locs: entry.locs,
      }));

    // 1b. Near-duplicate check (Jaccard >= 0.72, distinct normalized texts)
    const nearDuplicates: Array<{ kind: 'Near duplicate'; text: string; locs: string[] }> = [];
    for (let i = 0; i < allQuestions.length; i++) {
      for (let j = i + 1; j < allQuestions.length; j++) {
        const a = allQuestions[i];
        const b = allQuestions[j];
        const na = normalizeForComparison(a.q.text);
        const nb = normalizeForComparison(b.q.text);
        if (!na || !nb || na === nb) continue;
        if (na.length < 15 || nb.length < 15) continue;
        const sim = tokenSimilarity(a.q.text, b.q.text);
        if (sim >= 0.72) {
          nearDuplicates.push({
            kind: 'Near duplicate',
            text: `${a.q.text.slice(0, 56)} ↔ ${b.q.text.slice(0, 56)} (${Math.round(sim * 100)}%)`,
            locs: [`${a.sec.title} Q${a.idx}`, `${b.sec.title} Q${b.idx}`],
          });
        }
      }
    }
    const duplicates = [...exactDuplicates, ...nearDuplicates.slice(0, 6)];

    // 2. Empty or very short statements
    const emptyOrShort = allQuestions.filter(({ q }) => q.text.trim().length < 6);

    // 3. MCQ options completeness
    const brokenMcqs = allQuestions.filter(
      ({ q }) => q.type === 'mcq' && (!q.options || q.options.filter((o) => o.trim()).length < 4),
    );

    // 4. Answer key completeness
    const missingKeys = allQuestions.filter(
      ({ q }) =>
        q.type === 'mcq' || q.type === 'fill_blank' || q.type === 'true_false'
          ? !q.correctAnswer?.trim()
          : !q.answerNotes?.trim() && (!q.markingPoints || q.markingPoints.length === 0),
    );

    // 5. Marks distribution by type
    const marksByType: Partial<Record<QuestionType, number>> = {};
    const diffCounts = { Easy: 0, Medium: 0, Hard: 0, Unset: 0 };
    allQuestions.forEach(({ q }) => {
      marksByType[q.type] = (marksByType[q.type] || 0) + (Number(q.marks) || 0);
      if (q.difficulty === 'Easy') diffCounts.Easy += 1;
      else if (q.difficulty === 'Medium') diffCounts.Medium += 1;
      else if (q.difficulty === 'Hard') diffCounts.Hard += 1;
      else diffCounts.Unset += 1;
    });

    // 6. Chapter coverage
    const selectedChapters = activePaper.chapters || [];
    const coveredSet = new Set(
      allQuestions.map(({ q }) => normalizeForComparison(q.chapter || '')).filter(Boolean),
    );
    const uncoveredChapters = selectedChapters.filter((ch) => {
      const nCh = normalizeForComparison(ch);
      if (!nCh) return false;
      if (coveredSet.has(nCh)) return false;
      return !allQuestions.some(({ q }) => normalizeForComparison(q.text).includes(nCh));
    });

    const zeroMarkQuestions = allQuestions.filter(({ q }) => !q.marks || q.marks <= 0);
    const emptySections = activePaper.sections.filter((s) => s.questions.length === 0);

    const checks: QualityCheckResult[] = [
      {
        id: 'total_marks',
        label: 'Marks Distribution & Total',
        status: totalMarks > 0 && zeroMarkQuestions.length === 0 ? 'pass' : 'fail',
        detail:
          totalMarks === 0
            ? 'Paper has 0 total marks. Add questions or assign marks.'
            : zeroMarkQuestions.length > 0
              ? `${zeroMarkQuestions.length} question(s) have 0 marks assigned.`
              : `All ${allQuestions.length} questions carry valid marks totaling ${totalMarks}.`,
        action: totalMarks === 0 || zeroMarkQuestions.length > 0 ? 'editor' : undefined,
      },
      {
        id: 'duplicates',
        label: 'Duplicate Question Detection (English & Urdu)',
        status: duplicates.length === 0 ? 'pass' : 'warn',
        detail:
          duplicates.length === 0
            ? 'No exact or near-duplicate question statements detected across sections.'
            : `Found ${exactDuplicates.length} exact and ${nearDuplicates.length} near-duplicate pair(s). Review below.`,
        action: duplicates.length > 0 ? 'editor' : undefined,
      },
      {
        id: 'numbering',
        label: 'Sections & Question Statements',
        status: emptySections.length === 0 && emptyOrShort.length === 0 ? 'pass' : 'warn',
        detail:
          emptySections.length > 0
            ? `${emptySections.length} empty section(s) found.`
            : emptyOrShort.length > 0
              ? `${emptyOrShort.length} question(s) appear blank or very short.`
              : `All ${activePaper.sections.length} section(s) are populated and numbered sequentially.`,
        action: emptySections.length > 0 || emptyOrShort.length > 0 ? 'editor' : undefined,
      },
      {
        id: 'mcq_options',
        label: 'MCQ Option Completeness',
        status: brokenMcqs.length === 0 ? 'pass' : 'warn',
        detail:
          brokenMcqs.length === 0
            ? 'Every MCQ has 4 filled answer choices.'
            : `${brokenMcqs.length} MCQ(s) are missing one or more options.`,
        action: brokenMcqs.length > 0 ? 'editor' : undefined,
      },
      {
        id: 'answer_keys',
        label: 'Answer Key & Marking Scheme',
        status:
          missingKeys.length === 0 ? 'pass' : missingKeys.length < allQuestions.length ? 'warn' : 'fail',
        detail:
          missingKeys.length === 0
            ? 'Every question includes an answer key or marking note.'
            : `${missingKeys.length} of ${allQuestions.length} question(s) still need answer key notes.`,
        action: missingKeys.length > 0 ? 'key' : undefined,
      },
      {
        id: 'syllabus',
        label: 'Selected Chapter Coverage',
        status:
          selectedChapters.length === 0
            ? 'warn'
            : uncoveredChapters.length === 0
              ? 'pass'
              : 'warn',
        detail:
          selectedChapters.length === 0
            ? 'No specific chapters attached to this paper metadata.'
            : uncoveredChapters.length === 0
              ? `All ${selectedChapters.length} selected chapter(s) appear covered.`
              : `Not yet tagged in questions: ${uncoveredChapters.join(', ')}.`,
        action: uncoveredChapters.length > 0 ? 'editor' : undefined,
      },
    ];

    const passed = checks.filter((c) => c.status === 'pass').length;
    const score = Math.round((passed / checks.length) * 100);

    return { totalMarks, allQuestions, duplicates, marksByType, diffCounts, checks, score };
  }, [activePaper]);

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              Paper Quality Checker
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Unicode-aware checks for English and Urdu papers: duplicates, marks balance, MCQ completeness, difficulty mix, and answer keys.
            </p>
          </div>
          <div>
            <label htmlFor="qc-paper-select" className="sr-only">
              Select paper to inspect
            </label>
            <select
              id="qc-paper-select"
              value={activePaper.id}
              onChange={(e) => {
                const found = papers.find((p) => p.id === e.target.value);
                if (found) onSelectPaper(found);
              }}
              className="max-w-xs min-h-[38px] rounded-lg border border-[#080925]/15 bg-white px-3 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:bg-[#10132C] dark:text-white"
            >
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary Banner */}
        <div className="rounded-xl border border-[#080925]/10 bg-white p-6 dark:border-white/10 dark:bg-[#10132C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#080925] text-white dark:bg-white dark:text-[#080925]">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#282828]/65 dark:text-white/55">Readiness Score</p>
              <p className="font-mono text-3xl font-bold tabular-nums text-[#080925] dark:text-white">
                {analysis.score}%
              </p>
              <p className="text-xs text-[#282828]/70 dark:text-white/60 tabular-nums">
                {analysis.allQuestions.length} questions · {analysis.totalMarks} total marks · {activePaper.medium} · {activePaper.duration}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenEditor}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
            >
              <Pencil className="h-3.5 w-3.5" /> Fix in Editor
            </button>
            <button
              type="button"
              onClick={onOpenAnswerKey}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white"
            >
              <KeyRound className="h-3.5 w-3.5" /> Open Answer Key
            </button>
          </div>
        </div>

        {/* Marks & Difficulty Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C] space-y-3">
            <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white">
              Marks by Question Type
            </h2>
            <div className="space-y-2.5">
              {(Object.keys(analysis.marksByType) as QuestionType[]).map((type) => {
                const marks = analysis.marksByType[type] || 0;
                const pct = analysis.totalMarks > 0 ? Math.round((marks / analysis.totalMarks) * 100) : 0;
                return (
                  <div key={type} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[#080925] dark:text-white">{QUESTION_TYPE_LABELS[type]}</span>
                      <span className="font-mono text-[#282828]/70 dark:text-white/60">
                        {marks} marks ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#080925]/10 dark:bg-white/12 overflow-hidden">
                      <div className="h-full rounded-full bg-[#080925] dark:bg-white" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C] space-y-3">
            <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white">
              Difficulty Balance
            </h2>
            <div className="space-y-2.5">
              {([
                { label: 'Easy', count: analysis.diffCounts.Easy },
                { label: 'Medium', count: analysis.diffCounts.Medium },
                { label: 'Hard', count: analysis.diffCounts.Hard },
                ...(analysis.diffCounts.Unset > 0 ? [{ label: 'Unspecified', count: analysis.diffCounts.Unset }] : []),
              ]).map((d) => {
                const pct = analysis.allQuestions.length > 0 ? Math.round((d.count / analysis.allQuestions.length) * 100) : 0;
                return (
                  <div key={d.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[#080925] dark:text-white">{d.label}</span>
                      <span className="font-mono text-[#282828]/70 dark:text-white/60">
                        {d.count} Qs ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#080925]/10 dark:bg-white/12 overflow-hidden">
                      <div className="h-full rounded-full bg-[#282828] dark:bg-white/80" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Checklist */}
        <section className="rounded-xl border border-[#080925]/10 bg-white dark:border-white/10 dark:bg-[#10132C] divide-y divide-[#080925]/10 dark:divide-white/10">
          {analysis.checks.map((check) => (
            <div key={check.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                {check.status === 'pass' ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[#080925] dark:text-white mt-0.5" />
                ) : check.status === 'warn' ? (
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#92400E] dark:text-[#FCD34D] mt-0.5" />
                ) : (
                  <XCircle className="h-5 w-5 shrink-0 text-[#991B1B] dark:text-[#FCA5A5] mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#080925] dark:text-white">{check.label}</h3>
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wide text-[#282828]/70 dark:text-white/60">
                      {check.status === 'pass' ? 'PASS' : check.status === 'warn' ? 'WARNING' : 'ISSUE'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#282828]/75 dark:text-white/65">{check.detail}</p>
                </div>
              </div>
              {check.action && (
                <button
                  type="button"
                  onClick={check.action === 'key' ? onOpenAnswerKey : onOpenEditor}
                  className="shrink-0 self-start sm:self-center min-h-[34px] rounded-lg border border-[#080925]/15 px-3 py-1 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white whitespace-nowrap"
                >
                  {check.action === 'key' ? 'Edit Answer Key' : 'Fix in Editor'}
                </button>
              )}
            </div>
          ))}
        </section>

        {analysis.duplicates.length > 0 && (
          <section className="rounded-xl border border-[#92400E]/30 bg-[#FFFBEB] p-4 dark:border-[#FCD34D]/30 dark:bg-[#92400E]/15 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#92400E] dark:text-[#FCD34D]">
              Exact &amp; Near-Duplicate Statements Found
            </h3>
            <ul className="space-y-1.5 text-xs text-[#78350F] dark:text-[#FDE68A]">
              {analysis.duplicates.map((d, i) => {
                const isUrdu = containsUrdu(d.text);
                return (
                  <li key={i} className="leading-relaxed">
                    <strong>{d.kind}:</strong>{' '}
                    <span dir={isUrdu ? 'rtl' : 'ltr'} className={isUrdu ? 'font-urdu' : ''}>
                      &ldquo;{d.text}&rdquo;
                    </span>{' '}
                    — {d.locs.join(', ')}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
};
