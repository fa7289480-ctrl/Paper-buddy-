/**
 * Exports existing Paper Buddy JSON store (data/paperbuddy-db.json + data/kb/*.json)
 * into an idempotent Cloudflare D1 SQL migration file (INSERT OR IGNORE) while
 * preserving EXACT original user IDs and Node.js scrypt password hashes.
 *
 * Usage:
 *   npx tsx cloudflare/scripts/migrate-json-to-d1.ts
 * Output:
 *   cloudflare/migrations/0002_seed_existing_data.sql
 */
import fs from 'node:fs';
import path from 'node:path';

function sqlVal(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  const s = String(v).replace(/'/g, "''");
  return `'${s}'`;
}

function readJson<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
}

const root = process.cwd();
const appDb = readJson<Record<string, Array<Record<string, unknown>>>>(
  path.resolve(root, 'data', 'paperbuddy-db.json'),
  {},
);
const kbCatalog = readJson<{ books?: Array<Record<string, unknown>>; sourceScans?: Array<Record<string, unknown>> }>(
  path.resolve(root, 'data', 'kb', 'catalog.json'),
  { books: [], sourceScans: [] },
);
const kbChapters = readJson<Array<Record<string, unknown>>>(path.resolve(root, 'data', 'kb', 'chapters.json'), []);
const kbQuestions = readJson<Array<Record<string, unknown>>>(path.resolve(root, 'data', 'kb', 'questions.json'), []);
const kbAnswers = readJson<Array<Record<string, unknown>>>(path.resolve(root, 'data', 'kb', 'answers.json'), []);

const lines: string[] = [
  '-- Auto-generated idempotent D1 import from Paper Buddy local JSON store.',
  '-- Original user IDs and Node.js scrypt password hashes are preserved verbatim.',
  'PRAGMA foreign_keys = OFF;',
  '',
];

for (const u of appDb['users'] ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO users (id, name, email, password_hash, avatar_url, role, requires_password_reset, created_at, updated_at) VALUES (${[
      u['id'],
      u['name'],
      u['email'],
      u['passwordHash'],
      u['avatarUrl'] ?? null,
      u['role'] ?? 'user',
      0,
      u['createdAt'],
      u['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const s of appDb['settings'] ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO user_settings (user_id, theme, language, default_model, thinking_level, system_prompt, auto_title, send_on_enter, save_history, font_size, updated_at) VALUES (${[
      s['userId'],
      s['theme'] ?? 'light',
      s['language'] ?? 'English',
      '@cf/zai-org/glm-4.7-flash',
      s['thinkingLevel'] ?? 'medium',
      s['systemPrompt'] ?? '',
      s['autoTitle'] ?? true,
      s['sendOnEnter'] ?? true,
      s['saveHistory'] ?? true,
      s['fontSize'] ?? 'default',
      s['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const c of appDb['conversations'] ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO conversations (id, user_id, title, pinned, model, tool_id, branched_from_id, share_token, message_count, last_message_preview, created_at, updated_at) VALUES (${[
      c['id'],
      c['userId'],
      c['title'],
      c['pinned'] ?? false,
      c['model'],
      c['toolId'] ?? null,
      c['branchedFromId'] ?? null,
      c['shareToken'] ?? null,
      c['messageCount'] ?? 0,
      c['lastMessagePreview'] ?? '',
      c['createdAt'],
      c['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const m of appDb['messages'] ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO messages (id, conversation_id, user_id, role, content, model, tool_id, attachments_json, tokens_in, tokens_out, tokens_estimated, error, created_at, updated_at) VALUES (${[
      m['id'],
      m['conversationId'],
      m['userId'],
      m['role'],
      m['content'],
      m['model'] ?? null,
      m['toolId'] ?? null,
      m['attachments'] ? JSON.stringify(m['attachments']) : null,
      m['tokensIn'] ?? null,
      m['tokensOut'] ?? null,
      m['tokensEstimated'] ?? true,
      m['error'] ?? null,
      m['createdAt'],
      m['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const r of appDb['usageRecords'] ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO usage_records (id, user_id, type, model, tokens_in, tokens_out, estimated, created_at) VALUES (${[
      r['id'],
      r['userId'],
      r['type'],
      r['model'],
      r['tokensIn'] ?? 0,
      r['tokensOut'] ?? 0,
      r['estimated'] ?? true,
      r['createdAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const b of kbCatalog.books ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO kb_books (id, source_provider, external_id, class_name, board, subject, title, edition, medium, session, source_url, download_url, alternate_text_url, file_size_bytes, r2_pdf_key, status, total_pages, processed_pages, ocr_pages, failed_pages, failed_page_numbers_json, chapters_count, original_questions_count, ai_questions_count, answers_count, ready_for_ai, last_error, created_at, updated_at, processed_at, verified_at, verified_by) VALUES (${[
      b['id'],
      b['sourceProvider'],
      b['externalId'] ?? null,
      b['className'],
      b['board'] ?? 'Punjab',
      b['subject'],
      b['title'],
      b['edition'],
      b['medium'],
      b['session'],
      b['sourceUrl'],
      b['downloadUrl'],
      b['alternateTextUrl'] ?? null,
      b['fileSizeBytes'] ?? null,
      b['pdfStoredName'] ? `kb/pdfs/${b['pdfStoredName']}` : null,
      b['status'] ?? 'discovered',
      b['totalPages'] ?? 0,
      b['processedPages'] ?? 0,
      b['ocrPages'] ?? 0,
      b['failedPages'] ?? 0,
      JSON.stringify(b['failedPageNumbers'] ?? []),
      b['chaptersCount'] ?? 0,
      b['originalQuestionsCount'] ?? 0,
      b['aiQuestionsCount'] ?? 0,
      b['answersCount'] ?? 0,
      b['readyForAi'] ?? false,
      b['lastError'] ?? null,
      b['createdAt'],
      b['updatedAt'],
      b['processedAt'] ?? null,
      b['verifiedAt'] ?? null,
      b['verifiedBy'] ?? null,
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const ch of kbChapters) {
  lines.push(
    `INSERT OR IGNORE INTO kb_chapters (id, book_id, number, title, start_page, end_page, summary, key_topics_json, extracted_text, word_count, status, created_at, updated_at) VALUES (${[
      ch['id'],
      ch['bookId'],
      ch['number'],
      ch['title'],
      ch['startPage'],
      ch['endPage'],
      ch['summary'] ?? '',
      JSON.stringify(ch['keyTopics'] ?? []),
      ch['extractedText'] ?? '',
      ch['wordCount'] ?? 0,
      ch['status'] ?? 'extracted',
      ch['createdAt'],
      ch['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const q of kbQuestions) {
  lines.push(
    `INSERT OR IGNORE INTO kb_questions (id, class_name, board, subject, book_id, book_title, edition, medium, chapter_id, chapter_name, topic, type, text, options_json, marks, difficulty, source_page, original_number, origin, verification_status, answer_id, created_at, updated_at) VALUES (${[
      q['id'],
      q['className'],
      q['board'],
      q['subject'],
      q['bookId'],
      q['bookTitle'],
      q['edition'],
      q['medium'],
      q['chapterId'],
      q['chapterName'],
      q['topic'],
      q['type'],
      q['text'],
      q['options'] ? JSON.stringify(q['options']) : null,
      q['marks'],
      q['difficulty'],
      q['sourcePage'],
      q['originalNumber'] ?? null,
      q['origin'],
      q['verificationStatus'],
      q['answerId'] ?? null,
      q['createdAt'],
      q['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const a of kbAnswers) {
  lines.push(
    `INSERT OR IGNORE INTO kb_answers (id, question_id, book_id, correct_answer, explanation, solution_steps_json, marking_points_json, origin, source_page, verification_status, created_at, updated_at) VALUES (${[
      a['id'],
      a['questionId'],
      a['bookId'],
      a['correctAnswer'] ?? '',
      a['explanation'] ?? '',
      a['solutionSteps'] ? JSON.stringify(a['solutionSteps']) : null,
      a['markingPoints'] ? JSON.stringify(a['markingPoints']) : null,
      a['origin'],
      a['sourcePage'] ?? null,
      a['verificationStatus'],
      a['createdAt'],
      a['updatedAt'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

for (const scan of kbCatalog.sourceScans ?? []) {
  lines.push(
    `INSERT OR IGNORE INTO kb_source_scans (provider, url, scanned_at, reachable, discovered_count, note) VALUES (${[
      scan['provider'],
      scan['url'],
      scan['scannedAt'],
      scan['reachable'],
      scan['discoveredCount'],
      scan['note'],
    ]
      .map(sqlVal)
      .join(', ')});`,
  );
}

lines.push('', 'PRAGMA foreign_keys = ON;', '');

const outPath = path.resolve(root, 'cloudflare', 'migrations', '0002_seed_existing_data.sql');
fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
console.log(
  `Wrote ${outPath} (${(lines.length - 5).toString()} rows: ${(appDb['users'] ?? []).length} users, ${(kbCatalog.books ?? []).length} KB books, ${kbChapters.length} chapters, ${kbQuestions.length} questions, ${kbAnswers.length} answers)`,
);
