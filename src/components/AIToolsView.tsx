import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Database,
  FileDown,
  FilePlus2,
  FileText,
  KeyRound,
  LayoutTemplate,
  ListChecks,
  Pencil,
  ShieldCheck,
  BookMarked,
} from 'lucide-react';
import { AI_TOOLS, type AIToolItem } from '../types.ts';

interface AIToolsViewProps {
  mode: 'tools' | 'explore';
  onLaunchTool: (tool: AIToolItem) => void;
}

const TOOL_ICONS: Record<string, React.ReactNode> = {
  ai_paper_generator: <FilePlus2 className="h-5 w-5" />,
  mcq_generator: <ListChecks className="h-5 w-5" />,
  short_q_generator: <ClipboardCheck className="h-5 w-5" />,
  long_q_generator: <FileText className="h-5 w-5" />,
  question_bank_tool: <Database className="h-5 w-5" />,
  book_explorer: <BookOpen className="h-5 w-5" />,
  paper_editor_tool: <Pencil className="h-5 w-5" />,
  answer_key_tool: <KeyRound className="h-5 w-5" />,
  paper_templates_tool: <LayoutTemplate className="h-5 w-5" />,
  pdf_docx_export: <FileDown className="h-5 w-5" />,
  chapter_test_tool: <BookMarked className="h-5 w-5" />,
  quality_checker_tool: <ShieldCheck className="h-5 w-5" />,
};

export const AIToolsView: React.FC<AIToolsViewProps> = ({ mode, onLaunchTool }) => {
  const categories: Array<'All' | AIToolItem['category']> = ['All', 'Generate', 'Manage', 'Review', 'Export'];
  const [filter, setFilter] = useState<'All' | AIToolItem['category']>('All');
  const filtered = filter === 'All' ? AI_TOOLS : AI_TOOLS.filter((t) => t.category === filter);

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              {mode === 'explore' ? 'All Paper Tools' : 'Paper Tools'}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[#282828]/75 dark:text-white/65">
              Focused examination-paper drafting, editing, quality review, and print export workflows built for Pakistani school teachers.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter tools by category"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-[#080925]/10 bg-white p-1 dark:border-white/10 dark:bg-[#10132C] self-start sm:self-auto"
          >
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={filter === cat}
                onClick={() => setFilter(cat)}
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === cat
                    ? 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]'
                    : 'text-[#282828]/80 hover:bg-[#080925]/6 dark:text-white/70 dark:hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => onLaunchTool(tool)}
              className="group flex flex-col justify-between rounded-xl border border-[#080925]/10 bg-white p-5 text-left hover:border-[#080925]/40 hover:bg-[#F8F8FA] dark:border-white/10 dark:bg-[#10132C] dark:hover:border-white/35 dark:hover:bg-[#161A3D] transition-all"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
                    {TOOL_ICONS[tool.id]}
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#282828]/45 group-hover:translate-x-0.5 group-hover:text-[#080925] dark:text-white/40 dark:group-hover:text-white transition-all" />
                </div>
                <h2 className="mt-4 font-display text-base font-semibold text-[#080925] dark:text-white">
                  {tool.name}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#282828]/75 dark:text-white/65">
                  {tool.description}
                </p>
              </div>
              <p className="mt-4 text-xs text-[#282828]/60 dark:text-white/50">
                {tool.category} · {tool.capability}
              </p>
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
          <h3 className="font-display text-sm font-semibold text-[#080925] dark:text-white">
            How Paper Tools work
          </h3>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed text-[#282828]/75 dark:text-white/65">
            <div>
              <p className="font-semibold text-[#080925] dark:text-white">AI &amp; Question Bank Drafting</p>
              <p className="mt-1">
                Generate fresh questions with Gemini on the server or assemble papers quickly from your reusable question bank and templates.
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#080925] dark:text-white">A4 Editing &amp; Urdu Nastaliq Export</p>
              <p className="mt-1">
                Export Student Question Papers and separate Teacher Answer Keys as vector A4 PDF or editable Word DOCX with true Urdu RTL shaping.
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#080925] dark:text-white">Quality Assurance</p>
              <p className="mt-1">
                Automatically detect exact and near-duplicate questions in English or Urdu, verify section marks, and check answer-key completeness.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
