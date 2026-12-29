import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  KbAnswerRecord,
  KbBookRecord,
  KbBookStatus,
  KbCatalogFile,
  KbChapterRecord,
  KbImportJob,
  KbPageRecord,
  KbQuestionFilter,
  KbQuestionRecord,
  KbSourceProvider,
  KbSourceScanInfo,
  KbStats,
} from './kbTypes.ts';
import { DATA_DIR } from './db.ts';

export const KB_DIR = path.resolve(DATA_DIR, 'kb');
export const KB_PDFS_DIR = path.resolve(KB_DIR, 'pdfs');
export const KB_PAGES_DIR = path.resolve(KB_DIR, 'pages');

const CATALOG_FILE = path.resolve(KB_DIR, 'catalog.json');
const CHAPTERS_FILE = path.resolve(KB_DIR, 'chapters.json');
const QUESTIONS_FILE = path.resolve(KB_DIR, 'questions.json');
const ANSWERS_FILE = path.resolve(KB_DIR, 'answers.json');
const JOBS_FILE = path.resolve(KB_DIR, 'jobs.json');

function ensureKbDirs(): void {
  fs.mkdirSync(KB_DIR, { recursive: true });
  fs.mkdirSync(KB_PDFS_DIR, { recursive: true });
  fs.mkdirSync(KB_PAGES_DIR, { recursive: true });
}

export function resolveSafeKbPath(baseDir: string, filename: string): string {
  const safe = path.basename(filename);
  const resolved = path.resolve(baseDir, safe);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid knowledge base file path');
  }
  return resolved;
}

export function kbId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function slugBookId(provider: KbSourceProvider, key: string): string {
  const hash = crypto.createHash('sha1').update(`${provider}:${key}`).digest('hex').slice(0, 12);
  return `book_${hash}`;
}

let catalogCache: KbCatalogFile | null = null;
let chaptersCache: KbChapterRecord[] | null = null;
let questionsCache: KbQuestionRecord[] | null = null;
let answersCache: KbAnswerRecord[] | null = null;
let jobsCache: KbImportJob[] | null = null;
const pagesCache = new Map<string, KbPageRecord[]>();

const writeQueues = new Map<string, Promise<void>>();

function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  ensureKbDirs();
  const snapshot = JSON.stringify(data, null, 2);
  const prev = writeQueues.get(filePath) ?? Promise.resolve();
  const next = prev.then(async () => {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    await fs.promises.writeFile(tmp, snapshot, 'utf-8');
    await fs.promises.rename(tmp, filePath);
  });
  writeQueues.set(filePath, next);
  return next;
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  ensureKbDirs();
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch (err) {
    console.error(`[KB Store] Failed to parse ${path.basename(filePath)}:`, err);
    return fallback;
  }
}

function getCatalog(): KbCatalogFile {
  if (!catalogCache) {
    const loaded = readJsonFile<Partial<KbCatalogFile>>(CATALOG_FILE, {});
    catalogCache = {
      books: Array.isArray(loaded.books) ? loaded.books : [],
      sourceScans: Array.isArray(loaded.sourceScans) ? loaded.sourceScans : [],
    };
  }
  return catalogCache;
}

function getChapters(): KbChapterRecord[] {
  if (!chaptersCache) {
    const loaded = readJsonFile<KbChapterRecord[]>(CHAPTERS_FILE, []);
    chaptersCache = Array.isArray(loaded) ? loaded : [];
  }
  return chaptersCache;
}

function getQuestions(): KbQuestionRecord[] {
  if (!questionsCache) {
    const loaded = readJsonFile<KbQuestionRecord[]>(QUESTIONS_FILE, []);
    questionsCache = Array.isArray(loaded) ? loaded : [];
  }
  return questionsCache;
}

function getAnswers(): KbAnswerRecord[] {
  if (!answersCache) {
    const loaded = readJsonFile<KbAnswerRecord[]>(ANSWERS_FILE, []);
    answersCache = Array.isArray(loaded) ? loaded : [];
  }
  return answersCache;
}

function getJobs(): KbImportJob[] {
  if (!jobsCache) {
    const loaded = readJsonFile<KbImportJob[]>(JOBS_FILE, []);
    jobsCache = Array.isArray(loaded) ? loaded : [];
  }
  return jobsCache;
}

function normalizeStr(s?: string): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
}

function recalcBookCounters(book: KbBookRecord): void {
  const chs = getChapters().filter((c) => c.bookId === book.id);
  const qs = getQuestions().filter((q) => q.bookId === book.id && q.verificationStatus !== 'rejected');
  const ansIds = new Set(qs.map((q) => q.answerId).filter(Boolean));
  const ansCount = getAnswers().filter((a) => a.bookId === book.id && (ansIds.size === 0 || ansIds.has(a.id))).length;
  book.chaptersCount = chs.length;
  book.originalQuestionsCount = qs.filter((q) => q.origin === 'original').length;
  book.aiQuestionsCount = qs.filter((q) => q.origin === 'ai_generated').length;
  book.answersCount = ansCount;
  book.readyForAi = chs.length > 0 && qs.length > 0 && (book.status === 'ready' || book.status === 'verified');
}

export const kbStore = {
  // --- Books / Catalog ---
  listBooks(filter?: {
    className?: string;
    subject?: string;
    board?: string;
    medium?: string;
    status?: KbBookStatus;
    provider?: KbSourceProvider;
    search?: string;
  }): KbBookRecord[] {
    let books = [...getCatalog().books];
    if (filter?.className) {
      const target = normalizeStr(filter.className);
      books = books.filter((b) => normalizeStr(b.className) === target || normalizeStr(b.className).includes(target));
    }
    if (filter?.subject) {
      const target = normalizeStr(filter.subject);
      books = books.filter((b) => normalizeStr(b.subject) === target || normalizeStr(b.subject).includes(target));
    }
    if (filter?.board) {
      const target = normalizeStr(filter.board);
      books = books.filter((b) => normalizeStr(b.board) === target);
    }
    if (filter?.medium) {
      const target = normalizeStr(filter.medium);
      books = books.filter((b) => normalizeStr(b.medium) === target);
    }
    if (filter?.status) {
      books = books.filter((b) => b.status === filter.status);
    }
    if (filter?.provider) {
      books = books.filter((b) => b.sourceProvider === filter.provider);
    }
    if (filter?.search?.trim()) {
      const q = normalizeStr(filter.search);
      books = books.filter((b) =>
        normalizeStr(`${b.title} ${b.className} ${b.subject} ${b.medium} ${b.edition} ${b.sourceProvider}`).includes(q),
      );
    }
    return books.sort((a, b) => {
      const classCmp = a.className.localeCompare(b.className, undefined, { numeric: true });
      if (classCmp !== 0) return classCmp;
      return a.title.localeCompare(b.title);
    });
  },

  getBook(bookId: string): KbBookRecord | undefined {
    return getCatalog().books.find((b) => b.id === bookId);
  },

  async upsertBook(book: KbBookRecord): Promise<KbBookRecord> {
    const cat = getCatalog();
    const idx = cat.books.findIndex(
      (b) => b.id === book.id || (b.downloadUrl && b.downloadUrl === book.downloadUrl),
    );
    if (idx >= 0) {
      const existing = cat.books[idx];
      const merged: KbBookRecord = {
        ...existing,
        ...book,
        id: existing.id,
        // Preserve processed state if re-scanning catalog
        status: existing.status === 'ready' || existing.status === 'verified' ? existing.status : book.status,
        pdfStoredName: book.pdfStoredName ?? existing.pdfStoredName,
        updatedAt: new Date().toISOString(),
      };
      recalcBookCounters(merged);
      cat.books[idx] = merged;
      await atomicWriteJson(CATALOG_FILE, cat);
      return merged;
    }
    recalcBookCounters(book);
    cat.books.push(book);
    await atomicWriteJson(CATALOG_FILE, cat);
    return book;
  },

  async upsertBooksBatch(books: KbBookRecord[]): Promise<{ added: number; updated: number }> {
    const cat = getCatalog();
    let added = 0;
    let updated = 0;
    const byId = new Map(cat.books.map((b, i) => [b.id, i]));
    const byUrl = new Map(cat.books.map((b, i) => [b.downloadUrl, i]));
    const now = new Date().toISOString();

    for (const incoming of books) {
      const existingIdx = byId.get(incoming.id) ?? byUrl.get(incoming.downloadUrl);
      if (existingIdx !== undefined) {
        const existing = cat.books[existingIdx];
        cat.books[existingIdx] = {
          ...existing,
          title: incoming.title || existing.title,
          className: incoming.className || existing.className,
          subject: incoming.subject || existing.subject,
          medium: incoming.medium || existing.medium,
          edition: incoming.edition || existing.edition,
          session: incoming.session || existing.session,
          sourceUrl: incoming.sourceUrl || existing.sourceUrl,
          alternateTextUrl: incoming.alternateTextUrl ?? existing.alternateTextUrl,
          fileSizeBytes: incoming.fileSizeBytes ?? existing.fileSizeBytes,
          updatedAt: now,
        };
        updated++;
      } else {
        cat.books.push(incoming);
        byId.set(incoming.id, cat.books.length - 1);
        byUrl.set(incoming.downloadUrl, cat.books.length - 1);
        added++;
      }
    }
    await atomicWriteJson(CATALOG_FILE, cat);
    return { added, updated };
  },

  async updateBook(bookId: string, patch: Partial<KbBookRecord>): Promise<KbBookRecord | undefined> {
    const cat = getCatalog();
    const book = cat.books.find((b) => b.id === bookId);
    if (!book) return undefined;
    Object.assign(book, patch, { updatedAt: new Date().toISOString() });
    recalcBookCounters(book);
    await atomicWriteJson(CATALOG_FILE, cat);
    return book;
  },

  async recordSourceScan(scan: KbSourceScanInfo): Promise<void> {
    const cat = getCatalog();
    const idx = cat.sourceScans.findIndex((s) => s.provider === scan.provider && s.url === scan.url);
    if (idx >= 0) cat.sourceScans[idx] = scan;
    else cat.sourceScans.push(scan);
    await atomicWriteJson(CATALOG_FILE, cat);
  },

  getSourceScans(): KbSourceScanInfo[] {
    return [...getCatalog().sourceScans];
  },

  // --- Pages (per-book JSON files so catalog stays small & fast) ---
  getBookPages(bookId: string): KbPageRecord[] {
    if (pagesCache.has(bookId)) return pagesCache.get(bookId)!;
    const filePath = resolveSafeKbPath(KB_PAGES_DIR, `${bookId}.json`);
    const pages = readJsonFile<KbPageRecord[]>(filePath, []);
    pagesCache.set(bookId, pages);
    return pages;
  },

  async saveBookPages(bookId: string, pages: KbPageRecord[]): Promise<void> {
    const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
    pagesCache.set(bookId, sorted);
    const filePath = resolveSafeKbPath(KB_PAGES_DIR, `${bookId}.json`);
    await atomicWriteJson(filePath, sorted);
  },

  async updateBookPage(
    bookId: string,
    pageNumber: number,
    patch: Partial<KbPageRecord>,
  ): Promise<KbPageRecord | undefined> {
    const pages = [...kbStore.getBookPages(bookId)];
    const idx = pages.findIndex((p) => p.pageNumber === pageNumber);
    if (idx === -1) return undefined;
    pages[idx] = { ...pages[idx], ...patch, processedAt: new Date().toISOString() };
    await kbStore.saveBookPages(bookId, pages);
    return pages[idx];
  },

  // --- Chapters ---
  listChapters(bookId?: string): KbChapterRecord[] {
    const all = getChapters();
    const filtered = bookId ? all.filter((c) => c.bookId === bookId) : all;
    return [...filtered].sort((a, b) => a.number - b.number);
  },

  getChapter(chapterId: string): KbChapterRecord | undefined {
    return getChapters().find((c) => c.id === chapterId);
  },

  async replaceBookChapters(bookId: string, chapters: KbChapterRecord[]): Promise<void> {
    chaptersCache = getChapters().filter((c) => c.bookId !== bookId).concat(chapters);
    await atomicWriteJson(CHAPTERS_FILE, chaptersCache);
    await kbStore.syncBookCounters(bookId);
  },

  async updateChapter(chapterId: string, patch: Partial<KbChapterRecord>): Promise<KbChapterRecord | undefined> {
    const ch = getChapters().find((c) => c.id === chapterId);
    if (!ch) return undefined;
    Object.assign(ch, patch, { updatedAt: new Date().toISOString() });
    await atomicWriteJson(CHAPTERS_FILE, chaptersCache);
    await kbStore.syncBookCounters(ch.bookId);
    return ch;
  },

  // --- Questions & Separate Answer Repository ---
  listQuestions(filter: KbQuestionFilter = {}): {
    questions: KbQuestionRecord[];
    total: number;
    answersByQuestionId: Record<string, KbAnswerRecord>;
  } {
    let qs = getQuestions();

    if (!filter.includeRejected && (!filter.verificationStatus || filter.verificationStatus === 'all')) {
      qs = qs.filter((q) => q.verificationStatus !== 'rejected');
    }
    if (filter.className) {
      const target = normalizeStr(filter.className);
      qs = qs.filter((q) => normalizeStr(q.className) === target || normalizeStr(q.className).includes(target));
    }
    if (filter.board) {
      const target = normalizeStr(filter.board);
      qs = qs.filter((q) => normalizeStr(q.board) === target);
    }
    if (filter.subject) {
      const target = normalizeStr(filter.subject);
      qs = qs.filter((q) => normalizeStr(q.subject) === target || normalizeStr(q.subject).includes(target));
    }
    if (filter.bookId) {
      qs = qs.filter((q) => q.bookId === filter.bookId);
    }
    if (filter.chapterId) {
      qs = qs.filter((q) => q.chapterId === filter.chapterId);
    }
    if (filter.chapterNames && filter.chapterNames.length > 0) {
      const norms = filter.chapterNames.map((n) => normalizeStr(n)).filter(Boolean);
      if (norms.length > 0) {
        qs = qs.filter((q) => {
          const chNorm = normalizeStr(q.chapterName);
          const topicNorm = normalizeStr(q.topic);
          return norms.some((n) => chNorm.includes(n) || n.includes(chNorm) || topicNorm.includes(n));
        });
      }
    }
    if (filter.type && filter.type !== 'all') {
      qs = qs.filter((q) => q.type === filter.type);
    }
    if (filter.types && filter.types.length > 0) {
      const set = new Set(filter.types);
      qs = qs.filter((q) => set.has(q.type));
    }
    if (filter.difficulty && filter.difficulty !== 'Mixed' && filter.difficulty !== 'all') {
      qs = qs.filter((q) => q.difficulty === filter.difficulty);
    }
    if (filter.origin && filter.origin !== 'all') {
      qs = qs.filter((q) => q.origin === filter.origin);
    } else if (filter.includeAiGenerated === false) {
      qs = qs.filter((q) => q.origin === 'original');
    }
    if (filter.verificationStatus && filter.verificationStatus !== 'all') {
      qs = qs.filter((q) => q.verificationStatus === filter.verificationStatus);
    }
    if (filter.search?.trim()) {
      const terms = normalizeStr(filter.search).split(' ').filter(Boolean);
      qs = qs.filter((q) => {
        const hay = normalizeStr(`${q.text} ${q.chapterName} ${q.topic} ${q.subject} ${q.bookTitle} ${(q.options || []).join(' ')}`);
        return terms.every((t) => hay.includes(t));
      });
    }

    const total = qs.length;
    const offset = Math.max(0, filter.offset ?? 0);
    const limit = Math.min(500, Math.max(1, filter.limit ?? 100));
    const slice = qs.slice(offset, offset + limit);

    const ansByQ = new Map(getAnswers().map((a) => [a.questionId, a]));
    const answersByQuestionId: Record<string, KbAnswerRecord> = {};
    for (const q of slice) {
      const a = ansByQ.get(q.id);
      if (a) answersByQuestionId[q.id] = a;
    }

    return { questions: slice, total, answersByQuestionId };
  },

  getQuestion(id: string): KbQuestionRecord | undefined {
    return getQuestions().find((q) => q.id === id);
  },

  getAnswerByQuestionId(questionId: string): KbAnswerRecord | undefined {
    return getAnswers().find((a) => a.questionId === questionId);
  },

  async addQuestionsWithAnswers(
    items: Array<{ question: KbQuestionRecord; answer?: KbAnswerRecord }>,
    options?: { replaceOriginForChapter?: { bookId: string; chapterId: string; origin: 'original' | 'ai_generated' } },
  ): Promise<{ addedQuestions: number; addedAnswers: number }> {
    let qs = getQuestions();
    let ans = getAnswers();

    if (options?.replaceOriginForChapter) {
      const { bookId, chapterId, origin } = options.replaceOriginForChapter;
      const removedIds = new Set(
        qs.filter((q) => q.bookId === bookId && q.chapterId === chapterId && q.origin === origin).map((q) => q.id),
      );
      if (removedIds.size > 0) {
        qs = qs.filter((q) => !removedIds.has(q.id));
        ans = ans.filter((a) => !removedIds.has(a.questionId));
      }
    }

    const existingTextKeys = new Set(
      qs.map((q) => `${q.bookId}|${q.chapterId}|${q.type}|${normalizeStr(q.text).slice(0, 120)}`),
    );

    let addedQuestions = 0;
    let addedAnswers = 0;
    const touchedBooks = new Set<string>();

    for (const { question, answer } of items) {
      const dedupeKey = `${question.bookId}|${question.chapterId}|${question.type}|${normalizeStr(question.text).slice(0, 120)}`;
      if (existingTextKeys.has(dedupeKey)) continue;
      existingTextKeys.add(dedupeKey);
      qs.push(question);
      addedQuestions++;
      touchedBooks.add(question.bookId);
      if (answer) {
        ans.push(answer);
        addedAnswers++;
      }
    }

    questionsCache = qs;
    answersCache = ans;
    await atomicWriteJson(QUESTIONS_FILE, qs);
    await atomicWriteJson(ANSWERS_FILE, ans);

    for (const bid of touchedBooks) {
      await kbStore.syncBookCounters(bid);
    }
    return { addedQuestions, addedAnswers };
  },

  async removeBookQuestions(bookId: string, origin?: 'original' | 'ai_generated'): Promise<void> {
    const qs = getQuestions();
    const removedIds = new Set(
      qs.filter((q) => q.bookId === bookId && (!origin || q.origin === origin)).map((q) => q.id),
    );
    if (removedIds.size === 0) return;
    questionsCache = qs.filter((q) => !removedIds.has(q.id));
    answersCache = getAnswers().filter((a) => !removedIds.has(a.questionId));
    await atomicWriteJson(QUESTIONS_FILE, questionsCache);
    await atomicWriteJson(ANSWERS_FILE, answersCache);
    await kbStore.syncBookCounters(bookId);
  },

  async updateQuestion(
    id: string,
    patch: Partial<Pick<KbQuestionRecord, 'text' | 'options' | 'marks' | 'difficulty' | 'type' | 'topic' | 'chapterName' | 'sourcePage' | 'verificationStatus'>>,
    answerPatch?: Partial<Pick<KbAnswerRecord, 'correctAnswer' | 'explanation' | 'solutionSteps' | 'markingPoints' | 'verificationStatus' | 'origin'>>,
  ): Promise<{ question: KbQuestionRecord; answer?: KbAnswerRecord } | undefined> {
    const qs = getQuestions();
    const q = qs.find((item) => item.id === id);
    if (!q) return undefined;
    Object.assign(q, patch, { updatedAt: new Date().toISOString() });
    await atomicWriteJson(QUESTIONS_FILE, qs);

    let ans = getAnswers().find((a) => a.questionId === id);
    if (answerPatch) {
      if (ans) {
        Object.assign(ans, answerPatch, { updatedAt: new Date().toISOString() });
      } else {
        ans = {
          id: kbId('ans'),
          questionId: id,
          bookId: q.bookId,
          correctAnswer: answerPatch.correctAnswer ?? '',
          explanation: answerPatch.explanation ?? '',
          solutionSteps: answerPatch.solutionSteps,
          markingPoints: answerPatch.markingPoints,
          origin: answerPatch.origin ?? 'ai_suggested',
          sourcePage: q.sourcePage,
          verificationStatus: answerPatch.verificationStatus ?? 'verified',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        getAnswers().push(ans);
        q.answerId = ans.id;
        await atomicWriteJson(QUESTIONS_FILE, qs);
      }
      await atomicWriteJson(ANSWERS_FILE, getAnswers());
    }

    await kbStore.syncBookCounters(q.bookId);
    return { question: q, answer: ans };
  },

  async approveBookContent(bookId: string, adminEmail: string): Promise<KbBookRecord | undefined> {
    const now = new Date().toISOString();
    const qs = getQuestions();
    for (const q of qs) {
      if (q.bookId === bookId && q.verificationStatus !== 'rejected') {
        q.verificationStatus = 'verified';
        q.updatedAt = now;
      }
    }
    const ans = getAnswers();
    for (const a of ans) {
      if (a.bookId === bookId && a.verificationStatus !== 'rejected') {
        a.verificationStatus = 'verified';
        a.updatedAt = now;
      }
    }
    const chs = getChapters();
    for (const c of chs) {
      if (c.bookId === bookId) {
        c.status = 'verified';
        c.updatedAt = now;
      }
    }
    await atomicWriteJson(QUESTIONS_FILE, qs);
    await atomicWriteJson(ANSWERS_FILE, ans);
    await atomicWriteJson(CHAPTERS_FILE, chs);
    return kbStore.updateBook(bookId, {
      status: 'verified',
      verifiedAt: now,
      verifiedBy: adminEmail,
      readyForAi: true,
    });
  },

  async syncBookCounters(bookId: string): Promise<void> {
    const cat = getCatalog();
    const book = cat.books.find((b) => b.id === bookId);
    if (!book) return;
    recalcBookCounters(book);
    await atomicWriteJson(CATALOG_FILE, cat);
  },

  // --- Jobs ---
  listJobs(): KbImportJob[] {
    return [...getJobs()].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  },

  getActiveJob(): KbImportJob | null {
    const jobs = getJobs();
    const running = jobs.find((j) => j.status === 'running' || j.status === 'paused');
    return running ?? jobs[jobs.length - 1] ?? null;
  },

  async saveJob(job: KbImportJob): Promise<void> {
    const jobs = getJobs();
    const idx = jobs.findIndex((j) => j.id === job.id);
    // Cap logs to last 250 entries
    if (job.logs.length > 250) {
      job.logs = job.logs.slice(-250);
    }
    job.updatedAt = new Date().toISOString();
    if (idx >= 0) jobs[idx] = job;
    else jobs.push(job);
    // Keep last 25 jobs
    if (jobs.length > 25) jobsCache = jobs.slice(-25);
    await atomicWriteJson(JOBS_FILE, jobsCache ?? jobs);
  },

  // --- Real computed stats ---
  getStats(): KbStats {
    const cat = getCatalog();
    const books = cat.books;
    const chapters = getChapters();
    const questions = getQuestions().filter((q) => q.verificationStatus !== 'rejected');
    const answers = getAnswers().filter((a) => a.verificationStatus !== 'rejected');

    const byStatus: Record<KbBookStatus, number> = {
      discovered: 0,
      downloaded: 0,
      processing: 0,
      ready: 0,
      failed: 0,
      verified: 0,
    };
    const byProvider: Record<KbSourceProvider, number> = {
      literaria: 0,
      archive_org: 0,
      manual_url: 0,
      upload: 0,
    };

    const classMap = new Map<string, { className: string; books: number; ready: number; questions: number }>();
    const subjectMap = new Map<string, { subject: string; books: number; ready: number; questions: number }>();

    let booksDownloaded = 0;
    let booksProcessed = 0;
    let booksVerified = 0;
    let booksFailed = 0;
    let booksReadyForAi = 0;
    let totalPagesProcessed = 0;
    let ocrPagesProcessed = 0;
    let failedPages = 0;

    for (const b of books) {
      byStatus[b.status] = (byStatus[b.status] ?? 0) + 1;
      byProvider[b.sourceProvider] = (byProvider[b.sourceProvider] ?? 0) + 1;
      if (b.pdfStoredName || b.status !== 'discovered') booksDownloaded++;
      if (b.status === 'ready' || b.status === 'verified') booksProcessed++;
      if (b.status === 'verified') booksVerified++;
      if (b.status === 'failed') booksFailed++;
      if (b.readyForAi) booksReadyForAi++;
      totalPagesProcessed += b.processedPages || 0;
      ocrPagesProcessed += b.ocrPages || 0;
      failedPages += b.failedPages || 0;

      const cEntry = classMap.get(b.className) ?? { className: b.className, books: 0, ready: 0, questions: 0 };
      cEntry.books++;
      if (b.readyForAi) cEntry.ready++;
      classMap.set(b.className, cEntry);

      const sEntry = subjectMap.get(b.subject) ?? { subject: b.subject, books: 0, ready: 0, questions: 0 };
      sEntry.books++;
      if (b.readyForAi) sEntry.ready++;
      subjectMap.set(b.subject, sEntry);
    }

    for (const q of questions) {
      const cEntry = classMap.get(q.className);
      if (cEntry) cEntry.questions++;
      const sEntry = subjectMap.get(q.subject);
      if (sEntry) sEntry.questions++;
    }

    const originalQuestions = questions.filter((q) => q.origin === 'original').length;
    const aiGeneratedQuestions = questions.filter((q) => q.origin === 'ai_generated').length;
    const verifiedTextbookAnswers = answers.filter((a) => a.origin === 'textbook_verified').length;
    const aiSuggestedAnswers = answers.filter((a) => a.origin === 'ai_suggested').length;
    const verifiedQuestions = questions.filter((q) => q.verificationStatus === 'verified').length;
    const needsReviewQuestions = questions.filter((q) => q.verificationStatus === 'needs_review').length;

    return {
      booksDiscovered: books.length,
      booksDownloaded,
      booksProcessed,
      booksVerified,
      booksFailed,
      booksReadyForAi,
      chaptersExtracted: chapters.length,
      totalPagesProcessed,
      ocrPagesProcessed,
      failedPages,
      originalQuestions,
      aiGeneratedQuestions,
      totalQuestions: questions.length,
      answersIndexed: answers.length,
      verifiedTextbookAnswers,
      aiSuggestedAnswers,
      verifiedQuestions,
      needsReviewQuestions,
      byClass: [...classMap.values()].sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true })),
      bySubject: [...subjectMap.values()].sort((a, b) => b.questions - a.questions || a.subject.localeCompare(b.subject)),
      byStatus,
      byProvider,
      sourceScans: [...cat.sourceScans],
      activeJob: kbStore.getActiveJob(),
    };
  },

  // --- Retrieval helper for AI Chat & Paper Generation ---
  getMatchingContextForPrompt(query: {
    className?: string;
    subject?: string;
    chapters?: string[];
    includeAiGenerated?: boolean;
    limit?: number;
  }): {
    matchedBook?: KbBookRecord;
    chapters: KbChapterRecord[];
    questions: KbQuestionRecord[];
    answersByQuestionId: Record<string, KbAnswerRecord>;
  } {
    const books = kbStore
      .listBooks({ className: query.className, subject: query.subject })
      .filter((b) => b.readyForAi || b.originalQuestionsCount > 0 || b.aiQuestionsCount > 0);
    const matchedBook = books[0];
    const chapters = matchedBook ? kbStore.listChapters(matchedBook.id) : [];
    const { questions, answersByQuestionId } = kbStore.listQuestions({
      className: query.className,
      subject: query.subject,
      chapterNames: query.chapters,
      includeAiGenerated: query.includeAiGenerated !== false,
      limit: query.limit ?? 30,
    });
    return { matchedBook, chapters, questions, answersByQuestionId };
  },
};
