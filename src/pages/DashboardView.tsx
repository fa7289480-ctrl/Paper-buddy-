import React, { useMemo } from 'react';
import {
  BookOpen,
  Database,
  FilePlus2,
  Files,
  LayoutTemplate,
  MessageSquare,
  ArrowRight,
  Pencil,
  KeyRound,
  ShieldCheck,
  Clock,
  FileDown,
} from 'lucide-react';
import { BOOK_CATALOG } from '../data/educationData.ts';
import { calculatePaperTotalMarks } from '../services/paperStorage.ts';
import { containsUrdu } from '../utils/textUtils.ts';
import { formatRelativeDate, type AppView } from '../types.ts';
import type { ActivityItem, ExamPaper, QuestionBankItem, SchoolSettings } from '../types/paper.ts';

interface DashboardViewProps {
  schoolSettings: SchoolSettings;
  savedPapers: ExamPaper[];
  questionBank: QuestionBankItem[];
  activityLog: ActivityItem[];
  onNavigate: (view: AppView) => void;
  onCreatePaper: () => void;
  onOpenPaper: (paper: ExamPaper) => void;
  onOpenAnswerKey: (paper: ExamPaper) => void;
}

const ACTION_LABELS: Record<ActivityItem['action'], string> = {
  paper_created: 'Created paper',
  paper_updated: 'Updated paper',
  paper_duplicated: 'Duplicated paper',
  paper_deleted: 'Deleted paper',
  question_added: 'Added question',
  paper_exported: 'Exported document',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  schoolSettings,
  savedPapers,
  questionBank,
  activityLog,
  onNavigate,
  onCreatePaper,
  onOpenPaper,
  onOpenAnswerKey,
}) => {
  const recentPapers = savedPapers.slice(0, 5);

  const stats = useMemo(() => {
    const totalQuestions = savedPapers.reduce(
      (sum, p) => sum + p.sections.reduce((s, sec) => s + sec.questions.length, 0),
      0,
    );
    const subjectCounts = new Map<string, number>();
    const classCounts = new Map<string, number>();
    savedPapers.forEach((p) => {
      subjectCounts.set(p.subject, (subjectCounts.get(p.subject) || 0) + 1);
      classCounts.set(p.className, (classCounts.get(p.className) || 0) + 1);
    });
    const urduPapers = savedPapers.filter((p) => p.medium === 'Urdu').length;
    return {
      totalQuestions,
      urduPapers,
      topSubjects: Array.from(subjectCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4),
      topClasses: Array.from(classCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4),
    };
  }, [savedPapers]);

  const kpis = [
    {
      label: 'Saved Papers',
      value: savedPapers.length,
      hint: stats.urduPapers > 0 ? `${stats.urduPapers} Urdu · ${savedPapers.length - stats.urduPapers} English` : 'Ready to edit or print',
      icon: <Files className="h-4 w-4 text-[#080925] dark:text-white" />,
      onClick: () => onNavigate('my_papers'),
    },
    {
      label: 'Paper Questions',
      value: stats.totalQuestions,
      hint: 'Across all saved papers',
      icon: <FilePlus2 className="h-4 w-4 text-[#080925] dark:text-white" />,
      onClick: () => onNavigate('my_papers'),
    },
    {
      label: 'Question Bank',
      value: questionBank.length,
      hint: 'Reusable saved items',
      icon: <Database className="h-4 w-4 text-[#080925] dark:text-white" />,
      onClick: () => onNavigate('question_bank'),
    },
    {
      label: 'Book Outlines',
      value: BOOK_CATALOG.length,
      hint: 'Editable chapter structures',
      icon: <BookOpen className="h-4 w-4 text-[#080925] dark:text-white" />,
      onClick: () => onNavigate('library'),
    },
  ];

  const shortcuts: Array<{
    label: string;
    detail: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      label: 'Create New Paper',
      detail: 'AI or question-bank builder',
      icon: <FilePlus2 className="h-4 w-4" />,
      onClick: onCreatePaper,
    },
    {
      label: 'Paper Templates',
      detail: 'Weekly to Annual blueprints',
      icon: <LayoutTemplate className="h-4 w-4" />,
      onClick: () => onNavigate('templates'),
    },
    {
      label: 'Quality Checker',
      detail: 'Duplicates, marks & keys',
      icon: <ShieldCheck className="h-4 w-4" />,
      onClick: () => onNavigate('quality_checker'),
    },
    {
      label: 'AI Paper Chat',
      detail: 'Draft questions interactively',
      icon: <MessageSquare className="h-4 w-4" />,
      onClick: () => onNavigate('chat'),
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        {/* Welcome Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#282828]/70 dark:text-white/60">
              {schoolSettings.schoolName}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#080925] dark:text-white">
              Teacher Dashboard
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Welcome back, {schoolSettings.teacherName || 'Teacher'}. Create, review, and export English and Urdu examination papers.
            </p>
          </div>

          <button
            type="button"
            onClick={onCreatePaper}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#080925] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] dark:hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-4 w-4" />
            Create New Paper
          </button>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="group rounded-xl border border-[#080925]/10 bg-white p-5 text-left hover:border-[#080925]/35 dark:border-white/10 dark:bg-[#10132C] dark:hover:border-white/30 transition-all"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#282828]/75 dark:text-white/65">
                  {item.label}
                </span>
                {item.icon}
              </div>
              <p className="mt-3 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#080925] dark:text-white">
                {item.value}
              </p>
              <p className="mt-1 text-[11px] text-[#282828]/60 dark:text-white/55">{item.hint}</p>
            </button>
          ))}
        </div>

        {/* Quick Actions Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {shortcuts.map((sc) => (
            <button
              key={sc.label}
              type="button"
              onClick={sc.onClick}
              className="group flex items-center gap-3 rounded-xl border border-[#080925]/10 bg-white px-4 py-3 text-left hover:border-[#080925]/35 hover:bg-[#F8F8FA] dark:border-white/10 dark:bg-[#10132C] dark:hover:border-white/30 dark:hover:bg-[#161A3D] transition-all"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
                {sc.icon}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#080925] dark:text-white">{sc.label}</p>
                <p className="truncate text-[11px] text-[#282828]/65 dark:text-white/55">{sc.detail}</p>
              </div>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#282828]/40 group-hover:text-[#080925] dark:text-white/40 dark:group-hover:text-white transition-colors" />
            </button>
          ))}
        </div>

        {/* Two-column main content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-xl border border-[#080925]/10 bg-white dark:border-white/10 dark:bg-[#10132C] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#080925]/10 px-5 py-4 dark:border-white/10">
              <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
                Recent Papers
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('my_papers')}
                className="text-xs font-semibold text-[#080925] underline underline-offset-2 hover:text-[#282828] dark:text-white"
              >
                View all
              </button>
            </div>

            {recentPapers.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[#282828]/70 dark:text-white/60">
                  No papers saved yet. Create your first examination paper to get started.
                </p>
                <button
                  type="button"
                  onClick={onCreatePaper}
                  className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
                >
                  <FilePlus2 className="h-3.5 w-3.5" /> Create Paper
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#080925]/10 dark:divide-white/10">
                {recentPapers.map((p) => {
                  const marks = calculatePaperTotalMarks(p);
                  const isUrduTitle = containsUrdu(p.title);
                  return (
                    <div
                      key={p.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F8F8FA] dark:hover:bg-white/5 transition-colors"
                    >
                      <div className="min-w-0">
                        <p
                          dir={isUrduTitle ? 'rtl' : 'ltr'}
                          className={`truncate text-sm font-semibold text-[#080925] dark:text-white ${
                            isUrduTitle ? 'font-urdu text-right' : ''
                          }`}
                        >
                          {p.title}
                        </p>
                        <p className="mt-0.5 text-xs text-[#282828]/70 dark:text-white/60 tabular-nums">
                          {p.className} · {p.subject} · {p.medium} · {marks} marks · {p.date}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(p)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:border-[#080925] hover:bg-[#080925]/5 dark:border-white/15 dark:text-white dark:hover:border-white"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAnswerKey(p)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-1.5 text-xs font-medium text-[#080925] hover:border-[#080925] hover:bg-[#080925]/5 dark:border-white/15 dark:text-white dark:hover:border-white"
                          title="Open Answer Key"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Key
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 rounded-xl border border-[#080925]/10 bg-white dark:border-white/10 dark:bg-[#10132C] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-[#080925]/10 px-5 py-4 dark:border-white/10">
              <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
                Recent Activity
              </h2>
              <Clock className="h-4 w-4 text-[#282828]/50 dark:text-white/45" />
            </div>

            {activityLog.length === 0 ? (
              <p className="p-6 text-xs text-[#282828]/65 dark:text-white/55">
                Paper creation, editing, and export history will appear here.
              </p>
            ) : (
              <div className="divide-y divide-[#080925]/10 dark:divide-white/10 max-h-[300px] overflow-y-auto">
                {activityLog.slice(0, 8).map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-start gap-3">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
                      {item.action === 'paper_exported' ? (
                        <FileDown className="h-3.5 w-3.5" />
                      ) : item.action === 'question_added' ? (
                        <Database className="h-3.5 w-3.5" />
                      ) : (
                        <Files className="h-3.5 w-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#080925] dark:text-white">
                        {ACTION_LABELS[item.action]}: {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#282828]/65 dark:text-white/55">
                        {item.detail} · <span className="tabular-nums">{formatRelativeDate(item.timestamp)}</span>
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Subject & Class Summary */}
        {(stats.topSubjects.length > 0 || stats.topClasses.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
              <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white mb-3">
                Papers by Subject
              </h2>
              <div className="space-y-2">
                {stats.topSubjects.map(([subj, count]) => (
                  <div key={subj} className="flex items-center justify-between text-xs">
                    <span className="text-[#282828] dark:text-white/85">{subj}</span>
                    <span className="font-mono font-semibold tabular-nums text-[#080925] dark:text-white">
                      {count} {count === 1 ? 'paper' : 'papers'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
              <h2 className="font-display text-sm font-semibold text-[#080925] dark:text-white mb-3">
                Papers by Class
              </h2>
              <div className="space-y-2">
                {stats.topClasses.map(([cls, count]) => (
                  <div key={cls} className="flex items-center justify-between text-xs">
                    <span className="text-[#282828] dark:text-white/85">{cls}</span>
                    <span className="font-mono font-semibold tabular-nums text-[#080925] dark:text-white">
                      {count} {count === 1 ? 'paper' : 'papers'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
