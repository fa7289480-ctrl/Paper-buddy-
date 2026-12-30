import type { D1Database, Env } from './env.ts';
import { newId, sha256Hex } from './auth.ts';
import { extractJsonFromAiText, runWorkersAiText, DEFAULT_TEXT_MODEL } from './ai.ts';
import { extractDocumentText } from './files.ts';
import { resolveStorage } from './storage.ts';

export type KbBookStatus = 'discovered' | 'downloaded' | 'processing' | 'ready' | 'failed' | 'verified';
export type KbSourceProvider = 'literaria' | 'archive_org' | 'manual_url' | 'upload';
export type KbQuestionOrigin = 'original' | 'ai_generated';
export type KbVerificationStatus = 'unverified' | 'needs_review' | 'verified' | 'rejected';

export interface KbBookDto {
  id: string;
  sourceProvider: KbSourceProvider;
  externalId?: string;
  className: string;
  board: string;
  subject: string;
  title: string;
  edition: string;
  medium: 'English' | 'Urdu' | 'Bilingual';
  session: string;
  sourceUrl: string;
  downloadUrl: string;
  alternateTextUrl?: string;
  fileSizeBytes?: number;
  r2PdfKey?: string;
  status: KbBookStatus;
  totalPages: number;
  processedPages: number;
  ocrPages: number;
  failedPages: number;
  failedPageNumbers: number[];
  chaptersCount: number;
  originalQuestionsCount: number;
  aiQuestionsCount: number;
  answersCount: number;
  readyForAi: boolean;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  processedAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
}

export interface KbChapterDto {
  id: string;
  bookId: string;
  number: number;
  title: string;
  startPage: number;
  endPage: number;
  summary: string;
  keyTopics: string[];
  extractedText: string;
  wordCount: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface KbPageDto {
  bookId: string;
  pageNumber: number;
  extractedText: string;
  correctedText?: string;
  method: string;
  confidence: number;
  needsReview: boolean;
  failed: boolean;
  error?: string;
  charCount: number;
  processedAt: string;
}

export interface KbQuestionDto {
  id: string;
  className: string;
  board: string;
  subject: string;
  bookId: string;
  bookTitle: string;
  edition: string;
  medium: string;
  chapterId: string;
  chapterName: string;
  topic: string;
  type: string;
  text: string;
  options?: string[];
  marks: number;
  difficulty: string;
  sourcePage: number;
  originalNumber?: string;
  origin: KbQuestionOrigin;
  verificationStatus: KbVerificationStatus;
  answerId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KbAnswerDto {
  id: string;
  questionId: string;
  bookId: string;
  correctAnswer: string;
  explanation: string;
  solutionSteps?: string[];
  markingPoints?: string[];
  origin: 'textbook_verified' | 'ai_suggested';
  sourcePage?: number;
  verificationStatus: KbVerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface KbJobDto {
  id: string;
  status: string;
  mode: string;
  bookIds: string[];
  currentBookId?: string;
  currentStep?: string;
  completedBookIds: string[];
  failedBookIds: string[];
  logs: string[];
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapBookRow(r: Record<string, unknown>): KbBookDto {
  return {
    id: String(r.id),
    sourceProvider: r.source_provider as KbSourceProvider,
    externalId: r.external_id ? String(r.external_id) : undefined,
    className: String(r.class_name),
    board: String(r.board || 'Punjab'),
    subject: String(r.subject),
    title: String(r.title),
    edition: String(r.edition),
    medium: (r.medium as 'English' | 'Urdu' | 'Bilingual') || 'English',
    session: String(r.session),
    sourceUrl: String(r.source_url),
    downloadUrl: String(r.download_url),
    alternateTextUrl: r.alternate_text_url ? String(r.alternate_text_url) : undefined,
    fileSizeBytes: r.file_size_bytes != null ? Number(r.file_size_bytes) : undefined,
    r2PdfKey: r.r2_pdf_key ? String(r.r2_pdf_key) : undefined,
    status: (r.status as KbBookStatus) || 'discovered',
    totalPages: Number(r.total_pages || 0),
    processedPages: Number(r.processed_pages || 0),
    ocrPages: Number(r.ocr_pages || 0),
    failedPages: Number(r.failed_pages || 0),
    failedPageNumbers: safeJsonParse<number[]>(r.failed_page_numbers_json, []),
    chaptersCount: Number(r.chapters_count || 0),
    originalQuestionsCount: Number(r.original_questions_count || 0),
    aiQuestionsCount: Number(r.ai_questions_count || 0),
    answersCount: Number(r.answers_count || 0),
    readyForAi: Boolean(r.ready_for_ai),
    lastError: r.last_error ? String(r.last_error) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    processedAt: r.processed_at ? String(r.processed_at) : undefined,
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
    verifiedBy: r.verified_by ? String(r.verified_by) : undefined,
  };
}

export function mapChapterRow(r: Record<string, unknown>): KbChapterDto {
  return {
    id: String(r.id),
    bookId: String(r.book_id),
    number: Number(r.number),
    title: String(r.title),
    startPage: Number(r.start_page),
    endPage: Number(r.end_page),
    summary: String(r.summary || ''),
    keyTopics: safeJsonParse<string[]>(r.key_topics_json, []),
    extractedText: String(r.extracted_text || ''),
    wordCount: Number(r.word_count || 0),
    status: String(r.status || 'extracted'),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapPageRow(r: Record<string, unknown>): KbPageDto {
  return {
    bookId: String(r.book_id),
    pageNumber: Number(r.page_number),
    extractedText: String(r.extracted_text || ''),
    correctedText: r.corrected_text ? String(r.corrected_text) : undefined,
    method: String(r.method || 'pdf_text'),
    confidence: Number(r.confidence || 0),
    needsReview: Boolean(r.needs_review),
    failed: Boolean(r.failed),
    error: r.error ? String(r.error) : undefined,
    charCount: Number(r.char_count || 0),
    processedAt: String(r.processed_at),
  };
}

export function mapQuestionRow(r: Record<string, unknown>): KbQuestionDto {
  return {
    id: String(r.id),
    className: String(r.class_name),
    board: String(r.board),
    subject: String(r.subject),
    bookId: String(r.book_id),
    bookTitle: String(r.book_title),
    edition: String(r.edition),
    medium: String(r.medium),
    chapterId: String(r.chapter_id),
    chapterName: String(r.chapter_name),
    topic: String(r.topic),
    type: String(r.type),
    text: String(r.text),
    options: r.options_json ? safeJsonParse<string[]>(r.options_json, []) : undefined,
    marks: Number(r.marks),
    difficulty: String(r.difficulty),
    sourcePage: Number(r.source_page),
    originalNumber: r.original_number ? String(r.original_number) : undefined,
    origin: r.origin as KbQuestionOrigin,
    verificationStatus: r.verification_status as KbVerificationStatus,
    answerId: r.answer_id ? String(r.answer_id) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapAnswerRow(r: Record<string, unknown>): KbAnswerDto {
  return {
    id: String(r.id),
    questionId: String(r.question_id),
    bookId: String(r.book_id),
    correctAnswer: String(r.correct_answer || ''),
    explanation: String(r.explanation || ''),
    solutionSteps: r.solution_steps_json ? safeJsonParse<string[]>(r.solution_steps_json, []) : undefined,
    markingPoints: r.marking_points_json ? safeJsonParse<string[]>(r.marking_points_json, []) : undefined,
    origin: r.origin as 'textbook_verified' | 'ai_suggested',
    sourcePage: r.source_page != null ? Number(r.source_page) : undefined,
    verificationStatus: r.verification_status as KbVerificationStatus,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapJobRow(r: Record<string, unknown>): KbJobDto {
  return {
    id: String(r.id),
    status: String(r.status),
    mode: String(r.mode),
    bookIds: safeJsonParse<string[]>(r.book_ids_json, []),
    currentBookId: r.current_book_id ? String(r.current_book_id) : undefined,
    currentStep: r.current_step ? String(r.current_step) : undefined,
    completedBookIds: safeJsonParse<string[]>(r.completed_book_ids_json, []),
    failedBookIds: safeJsonParse<string[]>(r.failed_book_ids_json, []),
    logs: safeJsonParse<string[]>(r.logs_json, []),
    startedAt: String(r.started_at),
    updatedAt: String(r.updated_at),
    finishedAt: r.finished_at ? String(r.finished_at) : undefined,
  };
}

export async function slugBookIdWorker(provider: string, key: string): Promise<string> {
  const hash = await sha256Hex(`${provider}:${key}`);
  return `book_${hash.slice(0, 12)}`;
}

/**
 * Blocks SSRF targets (localhost, RFC1918 private ranges, link-local metadata endpoints, non-HTTP(S) schemes).
 */
export function assertSafeRemoteUrlWorker(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP and HTTPS URLs are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Access to internal or private network addresses is blocked.');
  }
  return parsed;
}

export async function listKbBooks(
  db: D1Database,
  filter: {
    className?: string;
    subject?: string;
    board?: string;
    medium?: string;
    status?: string;
    provider?: string;
    search?: string;
  } = {},
): Promise<KbBookDto[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.className) {
    clauses.push('LOWER(class_name) LIKE ?');
    params.push(`%${filter.className.toLowerCase()}%`);
  }
  if (filter.subject) {
    clauses.push('LOWER(subject) LIKE ?');
    params.push(`%${filter.subject.toLowerCase()}%`);
  }
  if (filter.board) {
    clauses.push('LOWER(board) = ?');
    params.push(filter.board.toLowerCase());
  }
  if (filter.medium) {
    clauses.push('LOWER(medium) = ?');
    params.push(filter.medium.toLowerCase());
  }
  if (filter.status) {
    clauses.push('status = ?');
    params.push(filter.status);
  }
  if (filter.provider) {
    clauses.push('source_provider = ?');
    params.push(filter.provider);
  }
  if (filter.search?.trim()) {
    clauses.push('(LOWER(title) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(class_name) LIKE ?)');
    const like = `%${filter.search.trim().toLowerCase()}%`;
    params.push(like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { results } = await db
    .prepare(`SELECT * FROM kb_books ${where} ORDER BY class_name ASC, subject ASC, title ASC`)
    .bind(...params)
    .all<Record<string, unknown>>();
  return results.map(mapBookRow);
}

export async function listKbQuestions(
  db: D1Database,
  filter: {
    className?: string;
    subject?: string;
    board?: string;
    bookId?: string;
    chapterId?: string;
    type?: string;
    difficulty?: string;
    origin?: string;
    verificationStatus?: string;
    search?: string;
    includeAiGenerated?: boolean;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ questions: KbQuestionDto[]; total: number; answersByQuestionId: Record<string, KbAnswerDto> }> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (!filter.verificationStatus || filter.verificationStatus === 'all') {
    clauses.push(`verification_status != 'rejected'`);
  } else {
    clauses.push('verification_status = ?');
    params.push(filter.verificationStatus);
  }
  if (filter.className) {
    clauses.push('LOWER(class_name) LIKE ?');
    params.push(`%${filter.className.toLowerCase()}%`);
  }
  if (filter.subject) {
    clauses.push('LOWER(subject) LIKE ?');
    params.push(`%${filter.subject.toLowerCase()}%`);
  }
  if (filter.board) {
    clauses.push('LOWER(board) = ?');
    params.push(filter.board.toLowerCase());
  }
  if (filter.bookId) {
    clauses.push('book_id = ?');
    params.push(filter.bookId);
  }
  if (filter.chapterId) {
    clauses.push('chapter_id = ?');
    params.push(filter.chapterId);
  }
  if (filter.type && filter.type !== 'all') {
    clauses.push('type = ?');
    params.push(filter.type);
  }
  if (filter.difficulty && filter.difficulty !== 'Mixed' && filter.difficulty !== 'all') {
    clauses.push('difficulty = ?');
    params.push(filter.difficulty);
  }
  if (filter.origin && filter.origin !== 'all') {
    clauses.push('origin = ?');
    params.push(filter.origin);
  } else if (filter.includeAiGenerated === false) {
    clauses.push(`origin = 'original'`);
  }
  if (filter.search?.trim()) {
    const like = `%${filter.search.trim().toLowerCase()}%`;
    clauses.push('(LOWER(text) LIKE ? OR LOWER(chapter_name) LIKE ? OR LOWER(topic) LIKE ?)');
    params.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM kb_questions ${where}`)
    .bind(...params)
    .first<{ cnt: number }>();
  const total = Number(countRow?.cnt || 0);

  const limit = Math.min(500, Math.max(1, Number.isFinite(filter.limit) ? Number(filter.limit) : 80));
  const offset = Math.max(0, Number.isFinite(filter.offset) ? Number(filter.offset) : 0);

  const { results } = await db
    .prepare(`SELECT * FROM kb_questions ${where} ORDER BY source_page ASC, id ASC LIMIT ? OFFSET ?`)
    .bind(...params, limit, offset)
    .all<Record<string, unknown>>();

  const questions = results.map(mapQuestionRow);
  const answersByQuestionId: Record<string, KbAnswerDto> = {};
  if (questions.length > 0) {
    const qIds = questions.map((q) => q.id);
    const placeholders = qIds.map(() => '?').join(',');
    const { results: ansRows } = await db
      .prepare(`SELECT * FROM kb_answers WHERE question_id IN (${placeholders})`)
      .bind(...qIds)
      .all<Record<string, unknown>>();
    for (const r of ansRows) {
      const dto = mapAnswerRow(r);
      answersByQuestionId[dto.questionId] = dto;
    }
  }

  return { questions, total, answersByQuestionId };
}

export async function getKbStats(db: D1Database) {
  const [booksRes, chCntRow, qRes, aRes, scansRes, jobsRes] = await Promise.all([
    db.prepare(`SELECT * FROM kb_books`).all<Record<string, unknown>>(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM kb_chapters`).first<{ cnt: number }>(),
    db
      .prepare(`SELECT class_name, subject, origin, verification_status FROM kb_questions WHERE verification_status != 'rejected'`)
      .all<{ class_name: string; subject: string; origin: string; verification_status: string }>(),
    db
      .prepare(`SELECT origin FROM kb_answers WHERE verification_status != 'rejected'`)
      .all<{ origin: string }>(),
    db.prepare(`SELECT * FROM kb_source_scans ORDER BY scanned_at DESC`).all<Record<string, unknown>>(),
    db.prepare(`SELECT * FROM kb_import_jobs ORDER BY started_at DESC LIMIT 1`).all<Record<string, unknown>>(),
  ]);

  const books = booksRes.results.map(mapBookRow);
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
    if (b.r2PdfKey || b.status !== 'discovered') booksDownloaded++;
    if (b.status === 'ready' || b.status === 'verified') booksProcessed++;
    if (b.status === 'verified') booksVerified++;
    if (b.status === 'failed') booksFailed++;
    if (b.readyForAi) booksReadyForAi++;
    totalPagesProcessed += b.processedPages;
    ocrPagesProcessed += b.ocrPages;
    failedPages += b.failedPages;

    const cEntry = classMap.get(b.className) ?? { className: b.className, books: 0, ready: 0, questions: 0 };
    cEntry.books++;
    if (b.readyForAi) cEntry.ready++;
    classMap.set(b.className, cEntry);

    const sEntry = subjectMap.get(b.subject) ?? { subject: b.subject, books: 0, ready: 0, questions: 0 };
    sEntry.books++;
    if (b.readyForAi) sEntry.ready++;
    subjectMap.set(b.subject, sEntry);
  }

  let originalQuestions = 0;
  let aiGeneratedQuestions = 0;
  let verifiedQuestions = 0;
  let needsReviewQuestions = 0;

  for (const q of qRes.results) {
    if (q.origin === 'original') originalQuestions++;
    else aiGeneratedQuestions++;
    if (q.verification_status === 'verified') verifiedQuestions++;
    if (q.verification_status === 'needs_review') needsReviewQuestions++;
    const cEntry = classMap.get(q.class_name);
    if (cEntry) cEntry.questions++;
    const sEntry = subjectMap.get(q.subject);
    if (sEntry) sEntry.questions++;
  }

  let verifiedTextbookAnswers = 0;
  let aiSuggestedAnswers = 0;
  for (const a of aRes.results) {
    if (a.origin === 'textbook_verified') verifiedTextbookAnswers++;
    else aiSuggestedAnswers++;
  }

  return {
    booksDiscovered: books.length,
    booksDownloaded,
    booksProcessed,
    booksVerified,
    booksFailed,
    booksReadyForAi,
    chaptersExtracted: Number(chCntRow?.cnt || 0),
    totalPagesProcessed,
    ocrPagesProcessed,
    failedPages,
    originalQuestions,
    aiGeneratedQuestions,
    totalQuestions: qRes.results.length,
    answersIndexed: aRes.results.length,
    verifiedTextbookAnswers,
    aiSuggestedAnswers,
    verifiedQuestions,
    needsReviewQuestions,
    byClass: [...classMap.values()].sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true })),
    bySubject: [...subjectMap.values()].sort((a, b) => b.questions - a.questions || a.subject.localeCompare(b.subject)),
    byStatus,
    byProvider,
    sourceScans: scansRes.results.map((s) => ({
      provider: String(s.provider),
      url: String(s.url),
      scannedAt: String(s.scanned_at),
      reachable: Boolean(s.reachable),
      discoveredCount: Number(s.discovered_count || 0),
      note: String(s.note || ''),
    })),
    activeJob: jobsRes.results[0] ? mapJobRow(jobsRes.results[0]) : undefined,
  };
}

export async function parseAndImportCatalogHtml(
  db: D1Database,
  html: string,
  baseUrl: string,
): Promise<{ discovered: number; added: number; updated: number; discoveredCount: number; books: KbBookDto[] }> {
  assertSafeRemoteUrlWorker(baseUrl);
  const hrefRegex = /<a[^>]+href=["']([^"']+\.pdf[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set<string>();
  const addedBooks: KbBookDto[] = [];
  let newlyAdded = 0;
  let updatedCount = 0;
  const now = new Date().toISOString();

  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(html)) !== null && addedBooks.length < 300) {
    let absolute: string;
    try {
      absolute = new URL(match[1], baseUrl).toString();
      assertSafeRemoteUrlWorker(absolute);
    } catch {
      continue;
    }
    if (seen.has(absolute)) continue;
    seen.add(absolute);
    const label = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = label.length >= 3 ? label.slice(0, 140) : absolute.split('/').pop()?.replace(/\.pdf.*$/i, '') || 'PCTB Textbook';
    const classMatch = title.match(/\b(9|10|11|12|9th|10th|11th|12th|1st Year|2nd Year)\b/i);
    const className = classMatch ? `Class ${classMatch[1].replace(/\D/g, '') || classMatch[1]}` : 'Class 9';
    const subject = /math/i.test(title)
      ? 'Mathematics'
      : /phys/i.test(title)
        ? 'Physics'
        : /chem/i.test(title)
          ? 'Chemistry'
          : /bio/i.test(title)
            ? 'Biology'
            : /comp/i.test(title)
              ? 'Computer Science'
              : /urdu/i.test(title)
                ? 'Urdu'
                : /eng/i.test(title)
                  ? 'English'
                  : /islam/i.test(title)
                    ? 'Islamiyat'
                    : /pak/i.test(title)
                      ? 'Pakistan Studies'
                      : 'General';
    const medium: 'English' | 'Urdu' = /urdu/i.test(title) ? 'Urdu' : 'English';
    const id = await slugBookIdWorker('literaria', absolute);
    const ins = await db
      .prepare(
        `INSERT OR IGNORE INTO kb_books
         (id, source_provider, class_name, board, subject, title, edition, medium, session, source_url, download_url, status, created_at, updated_at)
         VALUES (?, 'literaria', ?, 'Punjab', ?, ?, 'Catalog Import', ?, '2026-27', ?, ?, 'discovered', ?, ?)`,
      )
      .bind(id, className, subject, title, medium, baseUrl, absolute, now, now)
      .run();
    if ((ins.meta?.changes ?? 0) > 0) newlyAdded++;
    else updatedCount++;
    const row = await db.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    if (row) addedBooks.push(mapBookRow(row));
  }

  await db
    .prepare(
      `INSERT OR REPLACE INTO kb_source_scans (provider, url, scanned_at, reachable, discovered_count, note)
       VALUES ('literaria', ?, ?, 1, ?, 'Parsed from submitted HTML catalog.')`,
    )
    .bind(baseUrl, now, addedBooks.length)
    .run();

  return {
    discovered: addedBooks.length,
    added: newlyAdded,
    updated: updatedCount,
    discoveredCount: addedBooks.length,
    books: addedBooks,
  };
}

export async function processSingleBookWorker(env: Env, bookId: string): Promise<KbBookDto> {
  const row = await env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(bookId).first<Record<string, unknown>>();
  if (!row) throw new Error('Textbook not found.');
  const book = mapBookRow(row);
  const now = new Date().toISOString();

  await env.DB.prepare(`UPDATE kb_books SET status = 'processing', updated_at = ? WHERE id = ?`).bind(now, bookId).run();

  try {
    let pdfBytes: Uint8Array | null = null;
    if (book.r2PdfKey) {
      const obj = await resolveStorage(env).get(book.r2PdfKey);
      if (obj) pdfBytes = new Uint8Array(await obj.arrayBuffer());
    }
    if (!pdfBytes && book.downloadUrl.startsWith('http')) {
      assertSafeRemoteUrlWorker(book.downloadUrl);
      const res = await fetch(book.downloadUrl, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`Remote PDF download failed (${res.status}).`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > 25 * 1024 * 1024) {
        throw new Error('PDF exceeds 25 MB Worker inline processing limit. Use batch ingestion.');
      }
      if (buf.subarray(0, 5).reduce((s, b) => s + String.fromCharCode(b), '') !== '%PDF-') {
        throw new Error('Downloaded file did not have a valid PDF signature.');
      }
      const r2Key = `kb/pdfs/${bookId}.pdf`;
      await resolveStorage(env).put(r2Key, buf, { httpMetadata: { contentType: 'application/pdf' } });
      await env.DB.prepare(`UPDATE kb_books SET r2_pdf_key = ?, file_size_bytes = ? WHERE id = ?`)
        .bind(r2Key, buf.byteLength, bookId)
        .run();
      pdfBytes = buf;
    }

    if (!pdfBytes) {
      throw new Error('No PDF binary available in R2 or reachable download URL.');
    }

    const extracted = extractDocumentText(pdfBytes, 'pdf');
    if (extracted.status !== 'ok' || !extracted.extractedText) {
      const errMsg = extracted.error || 'Could not extract selectable text from textbook PDF.';
      await env.DB.prepare(
        `UPDATE kb_books SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(errMsg, new Date().toISOString(), bookId)
        .run();
      throw new Error(errMsg);
    }

    const chId = newId('ch');
    const words = extracted.extractedText.split(/\s+/).filter(Boolean).length;
    await env.DB.prepare(
      `INSERT OR REPLACE INTO kb_chapters
       (id, book_id, number, title, start_page, end_page, summary, key_topics_json, extracted_text, word_count, status, created_at, updated_at)
       VALUES (?, ?, 1, ?, 1, 1, ?, '[]', ?, ?, 'extracted', ?, ?)`,
    )
      .bind(
        chId,
        bookId,
        `${book.title} — Extracted Content`,
        extracted.summaryPreview,
        extracted.extractedText.slice(0, 50_000),
        words,
        now,
        now,
      )
      .run();

    await env.DB.prepare(
      `INSERT OR REPLACE INTO kb_pages (book_id, page_number, extracted_text, method, confidence, needs_review, failed, char_count, processed_at)
       VALUES (?, 1, ?, 'pdf_text', 0.85, 0, 0, ?, ?)`,
    )
      .bind(bookId, extracted.extractedText.slice(0, 50_000), extracted.extractedText.length, now)
      .run();

    await env.DB.prepare(
      `UPDATE kb_books SET status = 'ready', processed_pages = 1, total_pages = MAX(total_pages, 1), chapters_count = 1, ready_for_ai = 1, last_error = NULL, processed_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(now, now, bookId)
      .run();

    const updated = await env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(bookId).first<Record<string, unknown>>();
    return mapBookRow(updated!);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Book processing failed.';
    await env.DB.prepare(`UPDATE kb_books SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?`)
      .bind(msg, new Date().toISOString(), bookId)
      .run();
    throw err;
  }
}

export async function generateAiQuestionsForBookWorker(
  env: Env,
  bookId: string,
  counts: { mcq: number; short: number; long: number },
): Promise<{ addedQuestions: number; generatedCount: number; questions: KbQuestionDto[] }> {
  const bookRow = await env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(bookId).first<Record<string, unknown>>();
  if (!bookRow) throw new Error('Textbook not found.');
  const book = mapBookRow(bookRow);

  const { results: chapters } = await env.DB.prepare(
    `SELECT * FROM kb_chapters WHERE book_id = ? ORDER BY number ASC LIMIT 2`,
  )
    .bind(bookId)
    .all<Record<string, unknown>>();
  if (chapters.length === 0) {
    throw new Error('No extracted chapters found for this book yet. Process the textbook first.');
  }

  const ch = mapChapterRow(chapters[0]);
  const prompt = `Using ONLY the textbook excerpt below from "${book.title}" (${book.className}, ${book.subject}, Chapter: ${ch.title}), generate strictly valid JSON:
{
  "questions": [
    {
      "type": "mcq" | "short" | "long",
      "text": "question text",
      "options": ["A", "B", "C", "D"],
      "correctAnswer": "exact answer",
      "explanation": "brief explanation",
      "marks": 1,
      "difficulty": "Easy" | "Medium" | "Hard",
      "topic": "topic name"
    }
  ]
}
Counts: ${counts.mcq} mcq, ${counts.short} short, ${counts.long} long. Return ONLY JSON.

Excerpt:
${ch.extractedText.slice(0, 6000)}`;

  const ai = await runWorkersAiText(env, env.DEFAULT_TEXT_MODEL || DEFAULT_TEXT_MODEL, [
    { role: 'system', content: 'You are an expert Pakistani board exam paper setter. Output strictly valid JSON only.' },
    { role: 'user', content: prompt },
  ]);

  const parsed = extractJsonFromAiText<{
    questions?: Array<{
      type?: string;
      text?: string;
      options?: string[];
      correctAnswer?: string;
      explanation?: string;
      marks?: number;
      difficulty?: string;
      topic?: string;
    }>;
  }>(ai.text);

  const items = Array.isArray(parsed.questions) ? parsed.questions : [];
  const now = new Date().toISOString();
  const created: KbQuestionDto[] = [];

  for (const item of items) {
    if (!item.text?.trim()) continue;
    const qId = newId('kbq');
    const aId = newId('kba');
    const qType = item.type === 'mcq' || item.type === 'short' || item.type === 'long' ? item.type : 'short';
    const marks = Number(item.marks) || (qType === 'mcq' ? 1 : qType === 'short' ? 2 : 5);
    const difficulty = item.difficulty === 'Easy' || item.difficulty === 'Hard' ? item.difficulty : 'Medium';

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO kb_questions
         (id, class_name, board, subject, book_id, book_title, edition, medium, chapter_id, chapter_name, topic, type, text, options_json, marks, difficulty, source_page, origin, verification_status, answer_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_generated', 'needs_review', ?, ?, ?)`,
      ).bind(
        qId,
        book.className,
        book.board,
        book.subject,
        book.id,
        book.title,
        book.edition,
        book.medium,
        ch.id,
        ch.title,
        item.topic || ch.title,
        qType,
        item.text.trim(),
        item.options ? JSON.stringify(item.options) : null,
        marks,
        difficulty,
        ch.startPage,
        aId,
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO kb_answers
         (id, question_id, book_id, correct_answer, explanation, origin, source_page, verification_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ai_suggested', ?, 'needs_review', ?, ?)`,
      ).bind(aId, qId, book.id, item.correctAnswer || '', item.explanation || '', ch.startPage, now, now),
    ]);

    created.push({
      id: qId,
      className: book.className,
      board: book.board,
      subject: book.subject,
      bookId: book.id,
      bookTitle: book.title,
      edition: book.edition,
      medium: book.medium,
      chapterId: ch.id,
      chapterName: ch.title,
      topic: item.topic || ch.title,
      type: qType,
      text: item.text.trim(),
      options: item.options,
      marks,
      difficulty,
      sourcePage: ch.startPage,
      origin: 'ai_generated',
      verificationStatus: 'needs_review',
      answerId: aId,
      createdAt: now,
      updatedAt: now,
    });
  }

  await env.DB.prepare(
    `UPDATE kb_books
     SET ai_questions_count = (SELECT COUNT(*) FROM kb_questions WHERE book_id = ? AND origin = 'ai_generated' AND verification_status != 'rejected'),
         answers_count = (SELECT COUNT(*) FROM kb_answers WHERE book_id = ? AND verification_status != 'rejected'),
         ready_for_ai = 1, updated_at = ?
     WHERE id = ?`,
  )
    .bind(bookId, bookId, now, bookId)
    .run();

  return { addedQuestions: created.length, generatedCount: created.length, questions: created };
}
