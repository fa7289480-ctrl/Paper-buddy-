import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Loader2,
  Search,
  Upload,
} from 'lucide-react';
import { BOARDS, BOOK_CATALOG, CLASSES, SUBJECTS } from '../data/educationData.ts';
import { uploadFileWithProgress } from '../lib/api.ts';
import type { UploadedFileMeta } from '../types.ts';
import type { BookEntry, PaperGeneratorConfig } from '../types/paper.ts';

interface BookLibraryViewProps {
  onGenerateFromBook: (config: Partial<PaperGeneratorConfig>) => void;
  onNotify?: (msg: string, tone: 'success' | 'error' | 'info') => void;
}

export const BookLibraryView: React.FC<BookLibraryViewProps> = ({ onGenerateFromBook, onNotify }) => {
  const [search, setSearch] = useState('');
  const [chapterSearch, setChapterSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [boardFilter, setBoardFilter] = useState('All');
  const [expandedId, setExpandedId] = useState<string | null>(BOOK_CATALOG[0]?.id ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadedBooks, setUploadedBooks] = useState<UploadedFileMeta[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cq = chapterSearch.trim().toLowerCase();
    return BOOK_CATALOG.filter((book) => {
      if (classFilter !== 'All' && book.className !== classFilter) return false;
      if (subjectFilter !== 'All' && book.subject !== subjectFilter) return false;
      if (boardFilter !== 'All' && book.board !== boardFilter) return false;
      if (q) {
        const hay = `${book.title} ${book.className} ${book.subject} ${book.board}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (cq) {
        const matchCh = book.chapters.some(
          (ch) => ch.title.toLowerCase().includes(cq) || ch.pages.toLowerCase().includes(cq),
        );
        if (!matchCh) return false;
      }
      return true;
    });
  }, [search, chapterSearch, classFilter, subjectFilter, boardFilter]);

  const launchFromBook = (book: BookEntry, singleChapter?: { title: string; pages: string }) => {
    onGenerateFromBook({
      bookId: book.id,
      bookTitle: book.title,
      className: book.className,
      subject: book.subject,
      board: book.board,
      medium: book.medium,
      chapters: singleChapter ? [singleChapter.title] : book.chapters.map((c) => c.title),
      pagesRange: singleChapter ? singleChapter.pages : `1–${book.totalPages}`,
      examTitle: singleChapter ? `Chapter Test — ${singleChapter.title}` : `${book.title} Assessment`,
    });
  };

  const handleUploadPdf = async (file: File) => {
    setUploading(true);
    try {
      const res = await uploadFileWithProgress<{ file: UploadedFileMeta }>(file, () => {});
      setUploadedBooks((prev) => [res.file, ...prev]);
      onNotify?.(`Uploaded "${res.file.originalName}" to your document store.`, 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
              Book Library
            </h1>
            <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
              Sample chapter outlines for paper planning. No copyrighted textbook PDFs are bundled — upload your own authorized PDFs below.
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void handleUploadPdf(f);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] disabled:opacity-50 dark:bg-white dark:text-[#080925] whitespace-nowrap"
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload Syllabus PDF
            </button>
          </div>
        </div>

        {uploadedBooks.length > 0 && (
          <section className="rounded-xl border border-[#080925]/12 bg-white p-4 dark:border-white/12 dark:bg-[#10132C] space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[#282828]/70 dark:text-white/60">
              Uploaded This Session
            </h2>
            <ul className="divide-y divide-[#080925]/10 dark:divide-white/10 text-xs">
              {uploadedBooks.map((f) => (
                <li key={f.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#080925] dark:text-white">{f.originalName}</span>
                  <span className="font-mono text-[11px] text-[#282828]/60 dark:text-white/55">
                    {f.kind.toUpperCase()}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Search & Filters */}
        <div className="rounded-xl border border-[#080925]/10 bg-white p-4 dark:border-white/10 dark:bg-[#10132C] grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <label htmlFor="lib-search" className="sr-only">Search books</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#282828]/55 dark:text-white/50" />
            <input
              id="lib-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search books by title or subject..."
              className="w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] py-2 pl-9 pr-3 text-sm text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white"
            />
          </div>
          <div className="md:col-span-3 relative">
            <label htmlFor="lib-ch-search" className="sr-only">Search chapters</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#282828]/55 dark:text-white/50" />
            <input
              id="lib-ch-search"
              type="search"
              value={chapterSearch}
              onChange={(e) => setChapterSearch(e.target.value)}
              placeholder="Search chapter or page..."
              className="w-full min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] py-2 pl-8 pr-3 text-xs text-[#080925] focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white"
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
            className="md:col-span-1 min-h-[38px] rounded-lg border border-[#080925]/15 bg-[#F8F8FA] px-2 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#080925] dark:text-white"
          >
            <option value="All">Board</option>
            {BOARDS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </div>

        {/* Book Grid */}
        {filteredBooks.length === 0 ? (
          <div className="rounded-xl border border-[#080925]/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#10132C]">
            <p className="text-sm text-[#282828]/70 dark:text-white/60">
              No book outlines match your filters.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
            {filteredBooks.map((book) => {
              const expanded = expandedId === book.id || chapterSearch.trim().length > 0;
              const visibleChapters = chapterSearch.trim()
                ? book.chapters.filter((ch) =>
                    `${ch.title} ${ch.pages}`.toLowerCase().includes(chapterSearch.trim().toLowerCase()),
                  )
                : book.chapters;

              return (
                <article
                  key={book.id}
                  className="rounded-xl border border-[#080925]/10 bg-white overflow-hidden dark:border-white/10 dark:bg-[#10132C] flex flex-col"
                >
                  <div className={`bg-gradient-to-br ${book.coverGradient} p-5 text-white`}>
                    <div className="flex items-start justify-between gap-2">
                      <BookOpen className="h-5 w-5 opacity-90" />
                      <span className="text-[11px] font-mono tabular-nums opacity-85">
                        {book.totalPages} pp (outline)
                      </span>
                    </div>
                    <h2 className="mt-4 font-display text-lg font-bold leading-snug">
                      {book.title}
                    </h2>
                    <p className="mt-1 text-xs opacity-85">
                      {book.className} · {book.board} · {book.medium}
                    </p>
                  </div>

                  <div className="p-4 space-y-3 flex-1 flex flex-col">
                    <p className="text-[11px] text-[#282828]/65 dark:text-white/55">
                      {book.publisherNote}
                    </p>

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : book.id)}
                      className="flex min-h-[36px] w-full items-center justify-between rounded-lg border border-[#080925]/12 bg-[#F8F8FA] px-3 py-2 text-xs font-medium text-[#080925] hover:border-[#080925]/35 dark:border-white/12 dark:bg-[#080925] dark:text-white"
                    >
                      <span>{book.chapters.length} Chapters</span>
                      {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>

                    {expanded && (
                      <ul className="divide-y divide-[#080925]/10 dark:divide-white/10 text-xs">
                        {visibleChapters.map((ch) => (
                          <li key={ch.number} className="py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[#080925] dark:text-white">
                                Ch {ch.number}. {ch.title}
                              </p>
                              <p className="font-mono text-[10px] tabular-nums text-[#282828]/60 dark:text-white/50">
                                Est. pages {ch.pages}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => launchFromBook(book, ch)}
                              className="shrink-0 min-h-[30px] rounded-md border border-[#080925]/15 px-2.5 py-1 text-[11px] font-semibold text-[#080925] hover:bg-[#080925] hover:text-white dark:border-white/15 dark:text-white dark:hover:bg-white dark:hover:text-[#080925]"
                            >
                              Test
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="pt-1 mt-auto">
                      <button
                        type="button"
                        onClick={() => launchFromBook(book)}
                        className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] transition-colors"
                      >
                        <FilePlus2 className="h-3.5 w-3.5" />
                        Generate Paper from Book
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
