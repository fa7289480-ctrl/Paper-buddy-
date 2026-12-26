import React from 'react';
import { BrandLogo } from './BrandLogo.tsx';

export const HelpView: React.FC = () => {
  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
            Help &amp; Support
          </h1>
          <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
            Practical guides for creating, checking, and printing examination papers with Paper Buddy.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Creating Examination Papers
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#282828]/80 dark:text-white/70">
              Use <strong>Create New Paper</strong> to draft structured English or Urdu papers with AI assistance or your saved Question Bank. Review marks, edit every question on an A4 canvas, reorder items, and undo or redo changes safely.
            </p>
          </div>
          <div className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Urdu Nastaliq &amp; Export Formatting
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#282828]/80 dark:text-white/70">
              Urdu papers use bundled offline Noto Nastaliq Urdu fonts with true right-to-left layout in the editor, answer key, A4 PDF export, and Word DOCX export.
            </p>
          </div>
          <div className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Document &amp; File Support
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#282828]/80 dark:text-white/70">
              Upload PDF, TXT, MD, JSON, DOCX, CSV, XLSX, PNG, JPG, WEBP, or GIF files up to 10 MB. File types are verified by content signature before extraction and analysis.
            </p>
          </div>
          <div className="rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C]">
            <h2 className="font-display text-base font-semibold text-[#080925] dark:text-white">
              Keyboard Shortcuts
            </h2>
            <ul className="mt-2 space-y-1.5 text-sm text-[#282828]/80 dark:text-white/70">
              <li><span className="font-mono text-xs bg-[#F8F8FA] border border-[#080925]/10 px-1.5 py-0.5 rounded dark:bg-white/10 dark:border-white/10">Enter</span> — Send chat message (configurable in Settings)</li>
              <li><span className="font-mono text-xs bg-[#F8F8FA] border border-[#080925]/10 px-1.5 py-0.5 rounded dark:bg-white/10 dark:border-white/10">Shift + Enter</span> — Insert a new line</li>
              <li><span className="font-mono text-xs bg-[#F8F8FA] border border-[#080925]/10 px-1.5 py-0.5 rounded dark:bg-white/10 dark:border-white/10">Ctrl / Cmd + Z</span> — Undo in Paper Editor</li>
              <li><span className="font-mono text-xs bg-[#F8F8FA] border border-[#080925]/10 px-1.5 py-0.5 rounded dark:bg-white/10 dark:border-white/10">Escape</span> — Cancel rename or close dialogs</li>
            </ul>
          </div>
        </div>

        <footer className="mt-8 rounded-xl border border-[#080925]/10 bg-white px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 dark:border-white/10 dark:bg-[#10132C]">
          <BrandLogo variant="wordmark" size={26} />
          <p className="text-xs text-[#282828]/65 dark:text-white/55 text-center sm:text-right">
            Paper Buddy · Examination Paper Creation Platform for Pakistani Schools
          </p>
        </footer>
      </div>
    </div>
  );
};
