import React, { useState } from 'react';
import { ArrowRight, Clock, Eye, LayoutTemplate, X } from 'lucide-react';
import { PAPER_TEMPLATES, QUESTION_TYPE_LABELS } from '../data/educationData.ts';
import type { PaperGeneratorConfig, PaperTemplate, QuestionType } from '../types/paper.ts';

interface TemplatesViewProps {
  onUseTemplate: (config: Partial<PaperGeneratorConfig>) => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({ onUseTemplate }) => {
  const [preview, setPreview] = useState<PaperTemplate | null>(null);

  const applyTemplate = (tpl: PaperTemplate) => {
    onUseTemplate({
      examTitle: tpl.name,
      paperType: tpl.category,
      duration: tpl.duration,
      difficulty: tpl.difficulty,
      questionTypes: structuredClone(tpl.questionTypes),
    });
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
            Paper Templates
          </h1>
          <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
            Starting blueprints from weekly quizzes to 100-mark annual exams. Verify exact marks against your current school or board scheme before printing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {PAPER_TEMPLATES.map((tpl) => (
            <article
              key={tpl.id}
              className="flex flex-col justify-between rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
                    <LayoutTemplate className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-[#080925] dark:text-white">
                    {tpl.defaultMarks} Marks
                  </span>
                </div>

                <h2 className="mt-4 font-display text-lg font-bold text-[#080925] dark:text-white">
                  {tpl.name}
                </h2>
                <p className="mt-1.5 text-sm text-[#282828]/75 dark:text-white/65 leading-relaxed">
                  {tpl.description}
                </p>

                <div className="mt-3 flex items-center gap-3 text-xs text-[#282828]/65 dark:text-white/55">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> {tpl.duration}
                  </span>
                  <span>·</span>
                  <span>{tpl.difficulty} difficulty</span>
                </div>

                <ul className="mt-4 space-y-1 border-t border-[#080925]/10 pt-3 text-xs text-[#282828]/80 dark:border-white/10 dark:text-white/75">
                  {tpl.summaryLines.map((line) => (
                    <li key={line}>• {line}</li>
                  ))}
                </ul>
              </div>

              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreview(tpl)}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-[#080925]/15 px-3 py-2 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                >
                  <Eye className="h-3.5 w-3.5" /> Preview
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] transition-colors"
                >
                  Use Template <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Template Preview Modal */}
      {preview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080925]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tpl-preview-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#080925]/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-[#10132C] space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="tpl-preview-title" className="font-display text-xl font-bold text-[#080925] dark:text-white">
                  {preview.name}
                </h2>
                <p className="mt-1 text-xs text-[#282828]/70 dark:text-white/60">
                  {preview.defaultMarks} Marks · {preview.duration} · {preview.difficulty} difficulty
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                aria-label="Close preview"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#282828]/70 hover:bg-[#080925]/6 dark:text-white/65"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm text-[#282828]/80 dark:text-white/75">{preview.description}</p>

            <div className="rounded-lg border border-[#080925]/12 overflow-hidden dark:border-white/12">
              <table className="w-full text-xs">
                <thead className="bg-[#F8F8FA] dark:bg-[#080925] text-left">
                  <tr>
                    <th className="px-3 py-2 font-semibold text-[#080925] dark:text-white">Section Type</th>
                    <th className="px-3 py-2 font-semibold text-[#080925] dark:text-white text-right">Questions</th>
                    <th className="px-3 py-2 font-semibold text-[#080925] dark:text-white text-right">Each</th>
                    <th className="px-3 py-2 font-semibold text-[#080925] dark:text-white text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#080925]/10 dark:divide-white/10 tabular-nums">
                  {(Object.keys(preview.questionTypes) as QuestionType[]).map((type) => {
                    const cfg = preview.questionTypes[type];
                    if (!cfg.enabled) return null;
                    return (
                      <tr key={type}>
                        <td className="px-3 py-2 font-medium text-[#080925] dark:text-white">
                          {QUESTION_TYPE_LABELS[type]}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{cfg.count}</td>
                        <td className="px-3 py-2 text-right font-mono">{cfg.marksEach}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-[#080925] dark:text-white">
                          {cfg.count * cfg.marksEach}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-[#282828]/65 dark:text-white/55">
              Configurable starter pattern — verify marks and choices against your school or board notification.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="min-h-[38px] rounded-lg border border-[#080925]/15 px-4 py-2 text-xs font-medium text-[#080925] dark:border-white/15 dark:text-white"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = preview;
                  setPreview(null);
                  applyTemplate(chosen);
                }}
                className="min-h-[38px] rounded-lg bg-[#080925] px-5 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
              >
                Use This Template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
