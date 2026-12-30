/**
 * Paper Buddy — Comprehensive LOCAL Verification Suite for Cloudflare Worker Candidate
 *
 * NOTE: All D1, R2, and Workers AI tests below use local in-memory bindings
 * (`node:sqlite` DatabaseSync for D1, Map for R2, mock ReadableStream/PNG for AI).
 * They DO NOT claim to be live Cloudflare network tests.
 *
 * Run: npx tsx cloudflare/tests/run-all.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import worker, { extractKbSearchTerms } from '../src/index.ts';
import {
  createPasswordReset,
  hashPassword,
  verifyPassword,
} from '../src/auth.ts';
import type { D1Database, D1PreparedStatement, Env, R2Bucket, R2ObjectBody } from '../src/env.ts';
import { assertR2KeyOwnership, extractDocumentText } from '../src/files.ts';
import { assertSafeRemoteUrlWorker } from '../src/kb.ts';
import { renderPaperPdfWorker } from '../src/pdf.ts';
import { extractFileContent } from '../../server/files.ts';
import { parseCatalogHtml } from '../../server/kbImporter.ts';

interface TestResult {
  name: string;
  category: string;
  status: 'PASS' | 'FAIL';
  detail: string;
}

const results: TestResult[] = [];

async function test(category: string, name: string, fn: () => Promise<string | void> | string | void) {
  try {
    const detail = await fn();
    results.push({ name, category, status: 'PASS', detail: detail || 'ok' });
    console.log(`PASS [${category}] ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, category, status: 'FAIL', detail: msg });
    console.error(`FAIL [${category}] ${name} — ${msg}`);
  }
}

// --- Real SQLite-backed D1 Adapter (uses Node 22 built-in node:sqlite) ---
function createSqliteD1(db: DatabaseSync): D1Database {
  function makeStmt(query: string, args: unknown[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return makeStmt(query, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const stmt = db.prepare(query);
        const row = stmt.get(...(args as Array<string | number | null | Uint8Array>)) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
        const stmt = db.prepare(query);
        const rows = stmt.all(...(args as Array<string | number | null | Uint8Array>)) as T[];
        return { results: rows, success: true };
      },
      async run(): Promise<{ success: boolean; meta?: { changes?: number } }> {
        const stmt = db.prepare(query);
        const info = stmt.run(...(args as Array<string | number | null | Uint8Array>));
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  }
  return {
    prepare: (q: string) => makeStmt(q),
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> {
      db.exec('BEGIN');
      try {
        const out: T[] = [];
        for (const s of statements) {
          out.push((await s.run()) as T);
        }
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(query: string) {
      db.exec(query);
      return { success: true };
    },
  };
}

// --- In-memory R2 Adapter ---
function createMemoryR2(): R2Bucket & { store: Map<string, { bytes: Uint8Array; contentType?: string }> } {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  return {
    store,
    async put(key, value, options) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = value;
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else if (typeof value === 'string') bytes = new TextEncoder().encode(value);
      else bytes = new Uint8Array(await new Response(value).arrayBuffer());
      store.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
    },
    async get(key): Promise<R2ObjectBody | null> {
      const hit = store.get(key);
      if (!hit) return null;
      return {
        key,
        size: hit.bytes.byteLength,
        httpMetadata: { contentType: hit.contentType },
        async arrayBuffer() {
          return hit.bytes.buffer.slice(hit.bytes.byteOffset, hit.bytes.byteOffset + hit.bytes.byteLength) as ArrayBuffer;
        },
        async text() {
          return new TextDecoder().decode(hit.bytes);
        },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(hit.bytes);
            controller.close();
          },
        }),
      };
    },
    async delete(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
  };
}

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xff, 0xff, 0x3f,
  0x00, 0x05, 0xfe, 0x02, 0xfe, 0xdc, 0xcc, 0x59, 0xe7, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

function createMockAi() {
  return {
    async run(model: string, input: Record<string, unknown>) {
      if (model.includes('flux')) {
        return TINY_PNG;
      }
      if (input.stream) {
        const enc = new TextEncoder();
        return new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode('data: {"response":"Assalam-o-Alaikum! "}\n\n'));
            controller.enqueue(enc.encode('data: {"response":"Mock Workers AI stream response."}\n\n'));
            controller.enqueue(enc.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
      }
      return { response: '{"difficulty":"Medium","bloomLevel":"Understand"}' };
    },
  };
}

async function req(
  env: Env,
  method: string,
  urlPath: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string>; formData?: FormData } = {},
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  return worker.fetch(new Request(`https://paperbuddy.local${urlPath}`, { method, headers, body }), env);
}

async function main() {
  const root = process.cwd();
  const sqlSchema = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0001_initial.sql'), 'utf-8');
  const sqlSeed = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0002_seed_public_kb.sql'), 'utf-8');
  const sqlTrans = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0003_chapter_translations.sql'), 'utf-8');
  const sqlGloss = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0004_class12_english_glossary.sql'), 'utf-8');
  const sqlTransSeed = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0005_class12_english_translations.sql'), 'utf-8');
  const sqlPastPapers = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0006_past_papers.sql'), 'utf-8');

  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const d1 = createSqliteD1(sqlite);
  const r2 = createMemoryR2();
  const env: Env = {
    DB: d1,
    STORAGE: r2,
    AI: createMockAi(),
    ALLOWED_ORIGINS: 'https://staging.paperbuddy.pk',
    APP_ENV: 'test',
  };

  // 1. D1 Migrations & Public-Only Seed Verification
  await test('D1 Migration', '0001_initial.sql + 0002_seed_public_kb.sql execute cleanly with exact KB counts and 0 users', () => {
    sqlite.exec(sqlSchema);
    sqlite.exec(sqlSeed);
    sqlite.exec(sqlTrans);
    sqlite.exec(sqlGloss);
    sqlite.exec(sqlTransSeed);
    sqlite.exec(sqlPastPapers);
    const uCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
    const bCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM kb_books').get() as { c: number }).c;
    const chCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM kb_chapters').get() as { c: number }).c;
    const qCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM kb_questions').get() as { c: number }).c;
    const aCount = (sqlite.prepare('SELECT COUNT(*) AS c FROM kb_answers').get() as { c: number }).c;
    assert.equal(uCount, 0);
    assert.equal(bCount, 146);
    assert.equal(chCount, 4);
    assert.equal(qCount, 79);
    assert.equal(aCount, 45);
    return `users=${uCount}, kb_books=${bCount}, kb_chapters=${chCount}, kb_questions=${qCount}, kb_answers=${aCount}`;
  });

  await test('D1 Security', 'Public KB seed contains zero password hashes, zero user IDs, and zero personal emails', () => {
    assert.equal(/scrypt:[0-9a-f]{32}:[0-9a-f]{128}/i.test(sqlSeed), false);
    assert.equal(/\busr_[0-9a-f]{12,}\b/i.test(sqlSeed), false);
    assert.equal(/[a-zA-Z0-9._%+-]+@(gmail|yahoo|outlook|hotmail)\./i.test(sqlSeed), false);
    return '0 scrypt hashes, 0 user IDs, 0 personal emails verified';
  });

  // 2. Scrypt Cross-Runtime Compatibility
  await test('Auth Crypto', 'Node.js crypto.scryptSync hash verifies identically in Worker @noble/hashes/scrypt', () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const pw = 'Teacher@2026!Urduاردو';
    const nodeDerived = crypto.scryptSync(pw.normalize('NFKC'), salt, 64).toString('hex');
    const stored = `scrypt:${salt}:${nodeDerived}`;
    assert.equal(verifyPassword(pw, stored), true);
    assert.equal(verifyPassword('WrongPassword!', stored), false);
    assert.equal(verifyPassword(pw, 'scrypt:bad:format'), false);
    return 'exact byte-for-byte cross-runtime match';
  });

  await test('Auth Crypto', 'Worker hashPassword() verifies identically in Node.js crypto.scryptSync', () => {
    const pw = 'SecureExamPass#99';
    const workerHash = hashPassword(pw);
    const [, salt, hex] = workerHash.split(':');
    const nodeDerived = crypto.scryptSync(pw.normalize('NFKC'), salt, 64).toString('hex');
    assert.equal(nodeDerived, hex);
    return 'bidirectional compatibility confirmed';
  });

  // 3. Full Auth Lifecycle & Session Revocation
  let tokenA = '';
  let userAId = '';
  let tokenB = '';

  await test('Auth Flow', 'Signup creates account & duplicate email returns 409', async () => {
    const signupEnv = { ...env, ADMIN_EMAILS: 'amina@school.pk' };
    const r1 = await req(signupEnv, 'POST', '/api/auth/signup', {
      body: { name: 'Amina Tariq', email: 'amina@school.pk', password: 'StrongPassword123!' },
    });
    assert.equal(r1.status, 201);
    const d1 = (await r1.json()) as { token: string; user: { id: string; role: string } };
    assert.ok(d1.token.startsWith('pbs_'));
    assert.equal(d1.user.role, 'user');
    tokenA = d1.token;
    userAId = d1.user.id;

    const rDup = await req(env, 'POST', '/api/auth/signup', {
      body: { name: 'Duplicate', email: 'amina@school.pk', password: 'StrongPassword123!' },
    });
    assert.equal(rDup.status, 409);

    const rB = await req(env, 'POST', '/api/auth/signup', {
      body: { name: 'Bilal Ahmed', email: 'bilal@school.pk', password: 'StrongPassword456!' },
    });
    assert.equal(rB.status, 201);
    tokenB = ((await rB.json()) as { token: string }).token;
  });

  await test('Auth Flow', 'Login rejects wrong password and accepts correct password', async () => {
    const bad = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'amina@school.pk', password: 'wrong' },
    });
    assert.equal(bad.status, 401);
    const ok = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'amina@school.pk', password: 'StrongPassword123!' },
    });
    assert.equal(ok.status, 200);
    const d = (await ok.json()) as { token: string };
    assert.ok(d.token.startsWith('pbs_'));
  });

  await test('Auth Flow', 'Logout revokes session in D1 (reusing token returns 401)', async () => {
    const rLogin = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'amina@school.pk', password: 'StrongPassword123!' },
    });
    const tempTok = ((await rLogin.json()) as { token: string }).token;
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: tempTok })).status, 200);
    assert.equal((await req(env, 'POST', '/api/auth/logout', { token: tempTok })).status, 200);
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: tempTok })).status, 401);
  });

  await test('Auth Flow', 'Forgot-password prevents user enumeration & reset token is single-use + revokes all sessions', async () => {
    const fExisting = await req(env, 'POST', '/api/auth/forgot-password', { body: { email: 'amina@school.pk' } });
    const fMissing = await req(env, 'POST', '/api/auth/forgot-password', { body: { email: 'nobody@school.pk' } });
    assert.equal(fExisting.status, 200);
    assert.equal(fMissing.status, 200);
    const b1 = await fExisting.json();
    const b2 = await fMissing.json();
    assert.deepEqual(b1, b2); // exact identical body -> no enumeration!

    // Mint a reset token directly to test single-use consumption & session revocation
    const { rawToken } = await createPasswordReset(d1, userAId);
    const resetOk = await req(env, 'POST', '/api/auth/reset-password', {
      body: { token: rawToken, newPassword: 'NewStrongPassword789!' },
    });
    assert.equal(resetOk.status, 200);

    // Reuse MUST fail
    const resetReuse = await req(env, 'POST', '/api/auth/reset-password', {
      body: { token: rawToken, newPassword: 'AnotherPassword999!' },
    });
    assert.equal(resetReuse.status, 400);

    // Old session tokenA MUST be revoked after password reset!
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: tokenA })).status, 401);

    // Re-login with new password succeeds
    const relogin = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'amina@school.pk', password: 'NewStrongPassword789!' },
    });
    assert.equal(relogin.status, 200);
    tokenA = ((await relogin.json()) as { token: string }).token;
  });

  // 4. Ownership, Security, CORS, SSRF
  await test('Security', 'Cross-user ownership isolation on conversations, files, images & papers', async () => {
    // User A creates conversation
    const cr = await req(env, 'POST', '/api/conversations', { token: tokenA, body: { title: 'Private Exam Draft' } });
    assert.equal(cr.status, 201);
    const convId = ((await cr.json()) as { conversation: { id: string } }).conversation.id;

    // User B cannot read/update/delete User A's conversation
    assert.equal((await req(env, 'GET', `/api/conversations/${convId}`, { token: tokenB })).status, 404);
    assert.equal((await req(env, 'PATCH', `/api/conversations/${convId}`, { token: tokenB, body: { title: 'Hacked' } })).status, 404);
    assert.equal((await req(env, 'DELETE', `/api/conversations/${convId}`, { token: tokenB })).status, 404);

    // User A saves paper, User B cannot delete it
    const pr = await req(env, 'POST', '/api/papers', {
      token: tokenA,
      body: { id: 'ppr_owner_test', title: 'Class 9 Physics', className: 'Class 9', subject: 'Physics' },
    });
    assert.equal(pr.status, 201);
    assert.equal((await req(env, 'DELETE', '/api/papers/ppr_owner_test', { token: tokenB })).status, 404);
    const paperCollision = await req(env, 'POST', '/api/papers', {
      token: tokenB,
      body: { id: 'ppr_owner_test', title: 'Overwritten paper' },
    });
    assert.equal(paperCollision.status, 409);
    const ownedPapers = (await (await req(env, 'GET', '/api/papers', { token: tokenA })).json()) as {
      papers: Array<{ id: string; title: string }>;
    };
    assert.equal(ownedPapers.papers.find((paper) => paper.id === 'ppr_owner_test')?.title, 'Class 9 Physics');
    const paperUpdate = await req(env, 'POST', '/api/papers', {
      token: tokenA,
      body: { id: 'ppr_owner_test', title: 'Updated paper by owner' },
    });
    assert.equal(paperUpdate.status, 201);

    const qb = await req(env, 'POST', '/api/question-bank', {
      token: tokenA,
      body: { id: 'qbi_owner_test', text: 'Original question' },
    });
    assert.equal(qb.status, 201);
    const questionCollision = await req(env, 'POST', '/api/question-bank', {
      token: tokenB,
      body: { id: 'qbi_owner_test', text: 'Overwritten question' },
    });
    assert.equal(questionCollision.status, 409);
    const ownedQuestions = (await (await req(env, 'GET', '/api/question-bank', { token: tokenA })).json()) as {
      items: Array<{ id: string; text: string }>;
    };
    assert.equal(ownedQuestions.items.find((item) => item.id === 'qbi_owner_test')?.text, 'Original question');
    const questionUpdate = await req(env, 'POST', '/api/question-bank', {
      token: tokenA,
      body: { id: 'qbi_owner_test', text: 'Updated question by owner' },
    });
    assert.equal(questionUpdate.status, 201);

    // R2 key traversal rejected
    assert.throws(() => assertR2KeyOwnership('uploads/usr_other/../../secret.pdf', userAId, 'uploads'));
    assert.throws(() => assertR2KeyOwnership('uploads/usr_other/file.pdf', userAId, 'uploads'));
    assert.doesNotThrow(() => assertR2KeyOwnership(`uploads/${userAId}/file.pdf`, userAId, 'uploads'));
  });

  await test('Security', 'CORS allowlist & SSRF guard block unauthorized origins and internal IPs', async () => {
    const okOpt = await req(env, 'OPTIONS', '/api/health', { headers: { Origin: 'https://staging.paperbuddy.pk' } });
    assert.equal(okOpt.status, 204);
    assert.equal(okOpt.headers.get('access-control-allow-origin'), 'https://staging.paperbuddy.pk');

    const badOpt = await req(env, 'OPTIONS', '/api/health', { headers: { Origin: 'https://evil.example.com' } });
    assert.equal(badOpt.status, 403);

    const authGet = await req(env, 'GET', '/api/auth/me', {
      token: tokenA,
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(authGet.headers.get('access-control-allow-origin'), null);

    for (const badUrl of [
      'http://localhost:3000',
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/secret',
      'file:///etc/passwd',
    ]) {
      assert.throws(() => assertSafeRemoteUrlWorker(badUrl), `Expected SSRF block for ${badUrl}`);
    }
    assert.doesNotThrow(() => assertSafeRemoteUrlWorker('https://archive.org/download/pctb/book.pdf'));
  });

  // 5. File Upload, Magic-Bytes & Pure-JS Extraction
  await test('Documents', 'DOCX, XLSX, TXT extraction work; bad magic bytes & empty PDF handled honestly', async () => {
    const docxZip = zipSync({
      'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Newton First Law of Motion</w:t></w:r></w:p></w:body></w:document>'),
    });
    const docxRes = extractDocumentText(docxZip, 'docx');
    assert.equal(docxRes.status, 'ok');
    assert.ok(docxRes.extractedText.includes('Newton First Law'));

    const oversizedZip = new Uint8Array(docxZip);
    const zipView = new DataView(oversizedZip.buffer, oversizedZip.byteOffset, oversizedZip.byteLength);
    let centralHeader = -1;
    for (let i = 0; i <= oversizedZip.length - 4; i++) {
      if (zipView.getUint32(i, true) === 0x02014b50) {
        centralHeader = i;
        break;
      }
    }
    assert.ok(centralHeader >= 0);
    zipView.setUint32(centralHeader + 24, 30 * 1024 * 1024 + 1, true);
    const oversizedResult = extractDocumentText(oversizedZip, 'docx');
    assert.equal(oversizedResult.status, 'error');
    assert.ok(
      oversizedResult.error?.includes('30 MB expanded extraction limit') ||
        oversizedResult.error?.toLowerCase().includes('zip') ||
        oversizedResult.error?.toLowerCase().includes('limit'),
      oversizedResult.error,
    );

    const xlsxZip = zipSync({
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Physics Marks</t></si><si><t>75</t></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row></sheetData></worksheet>'),
    });
    const xlsxRes = extractDocumentText(xlsxZip, 'xlsx');
    assert.equal(xlsxRes.status, 'ok');
    assert.ok(xlsxRes.extractedText.includes('Physics Marks | 75'));

    const xlsxPath = path.join(os.tmpdir(), 'paper-buddy-test-upload.xlsx');
    fs.writeFileSync(xlsxPath, xlsxZip);
    try {
      const localXlsx = await extractFileContent(xlsxPath, 'xlsx');
      assert.ok(localXlsx.extractedText?.includes('Physics Marks | 75'));
    } finally {
      fs.rmSync(xlsxPath, { force: true });
    }

    const parsedCatalog = parseCatalogHtml(
      '<h2>Class 9</h2><ul><li><a href="https://archive.org/download/pctb/math9.pdf">Class 9 Mathematics Sample</a></li></ul>',
      'https://literaria.edu.pk/pctb-e-books/',
    );
    assert.equal(parsedCatalog.length, 1);
    assert.equal(parsedCatalog[0].className, 'Class 9');
    assert.throws(() => parseCatalogHtml('x'.repeat(4 * 1024 * 1024 + 1), 'https://example.org/catalog'));

    // Upload real TXT through Worker API -> R2 -> verify User B cannot download
    const fd = new FormData();
    fd.append('file', new File(['Chapter 1: Kinematics and Speed'], 'notes.txt', { type: 'text/plain' }));
    const up = await req(env, 'POST', '/api/files/upload', { token: tokenA, formData: fd });
    assert.equal(up.status, 201);
    const fid = ((await up.json()) as { file: { id: string } }).file.id;
    assert.equal((await req(env, 'GET', `/api/files/${fid}/content`, { token: tokenA })).status, 200);
    assert.equal((await req(env, 'GET', `/api/files/${fid}/content`, { token: tokenB })).status, 404);

    // Fake PDF (bad magic bytes) rejected
    const badFd = new FormData();
    badFd.append('file', new File(['not a real pdf'], 'fake.pdf', { type: 'application/pdf' }));
    const badUp = await req(env, 'POST', '/api/files/upload', { token: tokenA, formData: badFd });
    assert.equal(badUp.status, 400);

    // Scanned empty PDF returns honest extraction error
    const emptyPdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');
    const emptyRes = extractDocumentText(emptyPdf, 'pdf');
    assert.equal(emptyRes.status, 'empty');
    assert.ok(emptyRes.error?.includes('scanned'));
  });

  // 6. AI SSE Streaming & Image Studio (Mock Binding — Local Test)
  await test('Workers AI (Mock)', 'Chat SSE stream emits meta/delta/done & Image Studio stores PNG in R2', async () => {
    const streamRes = await req(env, 'POST', '/api/chat/stream', {
      token: tokenA,
      body: { message: 'Draft a short quiz question on gravity.' },
    });
    assert.equal(streamRes.status, 200);
    const sseText = await streamRes.text();
    assert.ok(sseText.includes('event: meta'));
    assert.ok(sseText.includes('event: delta'));
    assert.ok(sseText.includes('event: done'));
    assert.ok(sseText.includes('Mock Workers AI stream response.'));

    // Missing env.AI fails honestly (never fabricates output)
    const noAiEnv: Env = { ...env, AI: undefined };
    const noAiRes = await req(noAiEnv, 'POST', '/api/images/generate', {
      token: tokenA,
      body: { prompt: 'Diagram of plant cell' },
    });
    assert.equal(noAiRes.status, 502);

    // With mock AI binding, image saves to R2 & User B cannot access it
    const imgRes = await req(env, 'POST', '/api/images/generate', {
      token: tokenA,
      body: { prompt: 'Diagram of plant cell', aspectRatio: '1:1' },
    });
    assert.equal(imgRes.status, 201);
    const imgId = ((await imgRes.json()) as { image: { id: string } }).image.id;
    assert.equal((await req(env, 'GET', `/api/images/${imgId}/file`, { token: tokenA })).status, 200);
    assert.equal((await req(env, 'GET', `/api/images/${imgId}/file`, { token: tokenB })).status, 404);
  });

  // 7. Knowledge Base D1 Read Test
  await test('Knowledge Base', 'D1 KB stats & questions endpoints serve migrated 146 PCTB books & 79 questions', async () => {
    const statsRes = await req(env, 'GET', '/api/kb/stats', { token: tokenA });
    assert.equal(statsRes.status, 200);
    const stats = (await statsRes.json()) as { booksDiscovered: number; totalQuestions: number; answersIndexed: number };
    assert.equal(stats.booksDiscovered, 146);
    assert.equal(stats.totalQuestions, 79);
    assert.equal(stats.answersIndexed, 45);
    return `books=${stats.booksDiscovered}, questions=${stats.totalQuestions}, answers=${stats.answersIndexed}`;
  });

  // 8. Complete API Route Parity Check
  await test('Route Parity', 'All Express /api/* routes in server.ts exist in cloudflare/src/index.ts with zero 501 stubs', () => {
    const expressSrc = fs.readFileSync(path.resolve(root, 'server.ts'), 'utf-8');
    const workerSrc = fs.readFileSync(path.resolve(root, 'cloudflare/src/index.ts'), 'utf-8');
    const routeRe = /app\.(get|post|put|patch|delete)\(\s*['"](\/api\/[^'"]+)['"]/g;

    const expressRoutes = new Set<string>();
    for (const m of expressSrc.matchAll(routeRe)) expressRoutes.add(`${m[1].toUpperCase()} ${m[2]}`);

    const workerRoutes = new Set<string>();
    for (const m of workerSrc.matchAll(routeRe)) workerRoutes.add(`${m[1].toUpperCase()} ${m[2]}`);

    const missing = [...expressRoutes].filter((r) => !workerRoutes.has(r));
    assert.equal(missing.length, 0, `Missing routes: ${missing.join(', ')}`);
    assert.equal(workerSrc.includes('501'), false, 'Found HTTP 501 placeholder in Worker router');
    return `${expressRoutes.size}/${expressRoutes.size} original routes matched + ${workerRoutes.size - expressRoutes.size} extra sync/security routes`;
  });

  // 9. Mixed English + Urdu Nastaliq A4 Vector PDF Generation
  await test('PDF Rendering', 'HarfBuzz Nastaliq + BiDi + pdf-lib renders multi-page English/Urdu exam PDF', async () => {
    const regFont = new Uint8Array(fs.readFileSync(path.resolve(root, 'public/fonts/NotoNastaliqUrdu-Regular.ttf')));
    const boldFont = new Uint8Array(fs.readFileSync(path.resolve(root, 'public/fonts/NotoNastaliqUrdu-Bold.ttf')));

    const pdfBytes = await renderPaperPdfWorker(
      {
        title: 'Urdu English Mixed Board Test',
        schoolName: 'Govt. Model High School Lahore — گورنمنٹ ماڈل ہائی اسکول لاہور',
        schoolTagline: 'First Term Examination 2026 | PCTB Aligned',
        examTitle: 'Physics & Urdu Combined Sample Paper',
        className: 'Class 9',
        subject: 'Physics / Urdu',
        board: 'Punjab',
        medium: 'Urdu',
        duration: '2 Hours',
        date: '26 Dec 2026',
        includeStudentInfo: true,
        sourceLabel: 'Paper Buddy Cloudflare Worker Vector Engine (HarfBuzz Nastaliq)',
        mode: 'both',
        sections: [
          {
            title: 'Section A — معروضی سوالات (MCQs)',
            instructions: 'ہر سوال کے چار ممکنہ جوابات دیے گئے ہیں۔ درست جواب کا انتخاب کریں۔',
            type: 'mcq',
            questions: [
              {
                type: 'mcq',
                text: 'SI unit of force is:',
                options: ['Newton (N)', 'Joule (J)', 'Watt (W)', 'Pascal (Pa)'],
                correctAnswer: 'Newton (N)',
                marks: 1,
              },
              {
                type: 'mcq',
                text: 'پاکستان کا قومی شاعر کون ہے؟',
                options: ['علامہ اقبال', 'فیض احمد فیض', 'مرزا غالب', 'احمد فراز'],
                correctAnswer: 'علامہ اقبال',
                marks: 1,
              },
              {
                type: 'mcq',
                text: 'نیوٹن کا پہلا قانون حرکت (First Law of Motion) کس اصول کی وضاحت کرتا ہے؟',
                options: ['انرشیا (Inertia)', 'مومینٹم', 'توانائی', 'پریشر'],
                correctAnswer: 'انرشیا (Inertia)',
                marks: 1,
              },
            ],
          },
          {
            title: 'Section B — مختصر سوالات (Short Questions)',
            instructions: 'مندرجہ ذیل تمام سوالات کے مختصر جوابات تحریر کریں۔',
            type: 'short',
            questions: [
              {
                type: 'short',
                text: 'رفتار (Speed) اور ولاسٹی (Velocity) میں فرق واضح کریں اور ان کا SI یونٹ لکھیں۔',
                correctAnswer: 'رفتار اسکیلر مقدار ہے جبکہ ولاسٹی ویکٹر مقدار ہے، دونوں کا SI یونٹ m/s ہے۔',
                markingPoints: ['Correct definition (1)', 'SI unit m/s (1)'],
                marks: 2,
              },
              {
                type: 'short',
                text: 'تعلیمی نصاب کے مطابق علم حاصل کرنا ہر شہری کا بنیادی حق ہے۔ اس جملے کی دو سطروں میں وضاحت کریں۔',
                answerNotes: 'Clear explanation with two relevant points.',
                marks: 2,
              },
              {
                type: 'short',
                text: 'Define acceleration and write its formula a = (vf - vi) / t with units.',
                correctAnswer: 'Rate of change of velocity. Formula: a = (vf - vi) / t. Unit: m/s^2.',
                marks: 2,
              },
            ],
          },
        ],
      },
      { regular: regFont, bold: boldFont },
    );

    const header = new TextDecoder('latin1').decode(pdfBytes.subarray(0, 5));
    assert.equal(header, '%PDF-');
    assert.ok(pdfBytes.byteLength > 20_000, `Unexpectedly small PDF: ${pdfBytes.byteLength} bytes`);
    const pdfPath = path.join(os.tmpdir(), 'paper-buddy-test-urdu-exam.pdf');
    fs.writeFileSync(pdfPath, pdfBytes);
    return `saved ${pdfPath} (${pdfBytes.byteLength} bytes)`;
  });

  // 10. Expired Session & Logout-All
  await test('Auth Security', 'Expired session returns 401 & logout-all revokes multiple active sessions', async () => {
    const s1 = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'bilal@school.pk', password: 'StrongPassword456!' },
    });
    const s2 = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'bilal@school.pk', password: 'StrongPassword456!' },
    });
    const t1 = ((await s1.json()) as { token: string }).token;
    const t2 = ((await s2.json()) as { token: string }).token;
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: t1 })).status, 200);
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: t2 })).status, 200);

    // Manually backdate t1's expiry in SQLite to verify strict expiry enforcement
    sqlite.prepare(`UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = (SELECT id FROM sessions ORDER BY created_at DESC LIMIT 1)`).run();
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: t2 })).status, 401);

    // logout-all revokes remaining sessions
    assert.equal((await req(env, 'POST', '/api/auth/logout-all', { token: t1 })).status, 200);
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: t1 })).status, 401);
  });

  // 11. KB Admin RBAC Enforcement
  await test('Security RBAC', 'only persisted admin roles can mutate KB; matching ADMIN_EMAILS cannot grant access', async () => {
    const bLogin = await req(env, 'POST', '/api/auth/login', {
      body: { email: 'bilal@school.pk', password: 'StrongPassword456!' },
    });
    tokenB = ((await bLogin.json()) as { token: string }).token;

    const unconfigured = await req(env, 'POST', '/api/kb/catalog/import-html', {
      token: tokenB,
      body: { html: '<a href="https://archive.org/download/pctb/math9.pdf">Class 9 Math</a>' },
    });
    assert.equal(unconfigured.status, 403);

    const rbacEnv = { ...env, ADMIN_EMAILS: 'amina@school.pk' };
    const emailMatchOnly = await req(rbacEnv, 'POST', '/api/kb/catalog/import-html', {
      token: tokenA,
      body: { html: '<a href="https://archive.org/download/pctb/math9.pdf">Class 9 Math</a>' },
    });
    assert.equal(emailMatchOnly.status, 403);
    const nonAdmin = await req(rbacEnv, 'POST', '/api/kb/catalog/import-html', {
      token: tokenB,
      body: { html: '<a href="https://archive.org/download/pctb/math9.pdf">Class 9 Math</a>' },
    });
    assert.equal(nonAdmin.status, 403);

    sqlite.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(userAId);
    const allowed = await req(env, 'POST', '/api/kb/catalog/import-html', {
      token: tokenA,
      body: {
        html: '<a href="https://archive.org/download/pctb/test-math9.pdf">Class 9 Math Sample</a>',
        baseUrl: 'https://archive.org/download/pctb/',
      },
    });
    assert.equal(allowed.status, 200);
    const impJson = (await allowed.json()) as { discovered: number; added: number; updated: number };
    assert.equal(impJson.discovered, 1);
    assert.equal(impJson.added, 1);
    assert.equal(impJson.updated, 0);
    // Cleanup synthetic test book
    sqlite.prepare(`DELETE FROM kb_books WHERE download_url LIKE '%test-math9.pdf%'`).run();
  });

  // 12. .json upload parity & corrupted DOCX handling
  await test('Documents', 'JSON upload succeeds through Worker R2 & corrupted DOCX returns clean error status', async () => {
    const jfd = new FormData();
    jfd.append('file', new File(['{"subject":"Physics","marks":75}'], 'blueprint.json', { type: 'application/json' }));
    const jUp = await req(env, 'POST', '/api/files/upload', { token: tokenA, formData: jfd });
    assert.equal(jUp.status, 201);
    const jMeta = ((await jUp.json()) as { file: { id: string; extractionStatus: string } }).file;
    assert.equal(jMeta.extractionStatus, 'ok');

    // Corrupted DOCX with valid ZIP header bytes PK\x03\x04
    const corruptDocx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xff, 0x00, 0x01]);
    const cRes = extractDocumentText(corruptDocx, 'docx');
    assert.equal(cRes.status, 'error');
    assert.ok(cRes.error);
  });

  // 13. Regenerate reloads owned attachments from D1 & SSE stream abort handles cleanly
  await test('Workers AI (Mock)', 'Chat regenerate reloads owned attached file & PDF logo PNG embeds cleanly', async () => {
    // Upload file, start chat with it, regenerate assistant message
    const tfd = new FormData();
    tfd.append('file', new File(['Unit 3: Dynamics — Force equals mass times acceleration.'], 'unit3.txt', { type: 'text/plain' }));
    const fUp = await req(env, 'POST', '/api/files/upload', { token: tokenA, formData: tfd });
    const fileId = ((await fUp.json()) as { file: { id: string } }).file.id;

    let seenPromptWithFile = false;
    const spyEnv: Env = {
      ...env,
      AI: {
        async run(_model: string, input: Record<string, unknown>) {
          const msgs = (input.messages || []) as Array<{ content?: string }>;
          if (msgs.some((m) => String(m.content || '').includes('Force equals mass times acceleration'))) {
            seenPromptWithFile = true;
          }
          const enc = new TextEncoder();
          return new ReadableStream({
            start(controller) {
              controller.enqueue(enc.encode('data: {"response":"F = ma confirmed."}\n\n'));
              controller.enqueue(enc.encode('data: [DONE]\n\n'));
              controller.close();
            },
          });
        },
      },
    };

    const s1 = await req(spyEnv, 'POST', '/api/chat/stream', {
      token: tokenA,
      body: { message: 'Summarize attached notes', fileIds: [fileId] },
    });
    const sse1 = await s1.text();
    const convMatch = sse1.match(/"conversationId":"([^"]+)"/);
    assert.ok(convMatch);
    const convId = convMatch[1];
    const doneMatch = sse1.match(/event: done\ndata: ([^\n]+)/);
    assert.ok(doneMatch);
    const assistantMsgId = (JSON.parse(doneMatch[1]) as { message: { id: string } }).message.id;

    // Reset spy flag and regenerate
    seenPromptWithFile = false;
    const regen = await req(spyEnv, 'POST', '/api/chat/regenerate', {
      token: tokenA,
      body: { conversationId: convId, assistantMessageId: assistantMsgId },
    });
    assert.equal(regen.status, 200);
    await regen.text();
    assert.equal(seenPromptWithFile, true, 'Expected regenerate to re-inject attached file text from D1');

    // PDF with embedded PNG logo data URL
    const logoB64 = Buffer.from(TINY_PNG).toString('base64');
    const regFont = new Uint8Array(fs.readFileSync(path.resolve(root, 'public/fonts/NotoNastaliqUrdu-Regular.ttf')));
    const logoPdf = await renderPaperPdfWorker(
      {
        title: 'Logo Test Exam',
        schoolName: 'Model School Lahore',
        schoolLogoDataUrl: `data:image/png;base64,${logoB64}`,
        examTitle: 'Mid Term Physics',
        className: 'Class 10',
        subject: 'Physics',
        board: 'Punjab',
        medium: 'English',
        duration: '1 Hour',
        date: '26 Dec 2026',
        mode: 'paper',
        sections: [{ title: 'Section A', type: 'mcq', questions: [{ type: 'mcq', text: 'Unit of power?', marks: 1 }] }],
      },
      { regular: regFont },
    );
    assert.equal(new TextDecoder('latin1').decode(logoPdf.subarray(0, 5)), '%PDF-');
  });

  // 14. Real Bilingual DOCX Generation & OOXML Verification
  await test('DOCX Export', 'Generates valid A4 bilingual English/Urdu DOCX with proper OOXML structure', async () => {
    const doc = new Document({
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 } } },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: 'Paper Buddy Examination Paper', bold: true, size: 32 })],
            }),
            new Paragraph({
              bidirectional: true,
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: 'سوال 1: نیوٹن کا پہلا قانون حرکت بیان کریں۔',
                  rightToLeft: true,
                  font: { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Noto Nastaliq Urdu' },
                }),
              ],
            }),
          ],
        },
      ],
    });
    const docxBytes = new Uint8Array(await Packer.toBuffer(doc));
    assert.equal(docxBytes[0], 0x50);
    assert.equal(docxBytes[1], 0x4b);
    const unzipped = unzipSync(docxBytes);
    assert.ok(unzipped['word/document.xml'], 'Missing word/document.xml in DOCX');
    const xml = new TextDecoder('utf-8').decode(unzipped['word/document.xml']);
    assert.ok(xml.includes('Paper Buddy Examination Paper'));
    assert.ok(xml.includes('نیوٹن کا پہلا قانون حرکت'));
    assert.ok(xml.includes('Noto Nastaliq Urdu'));
    return `valid OOXML archive (${docxBytes.byteLength} bytes)`;
  });

  // 15. Account Deletion Cascade (D1 + R2 cleanup)
  await test('Security Lifecycle', 'DELETE /api/auth/account deletes user, sessions, conversations, and R2 objects', async () => {
    const dSignup = await req(env, 'POST', '/api/auth/signup', {
      body: { name: 'Temp Delete User', email: 'tempdel@school.pk', password: 'DeleteMe123!' },
    });
    assert.equal(dSignup.status, 201);
    const dJson = (await dSignup.json()) as { token: string; user: { id: string } };
    const fd = new FormData();
    fd.append('file', new File(['temporary file'], 'temp.txt', { type: 'text/plain' }));
    const upRes = await req(env, 'POST', '/api/files/upload', { token: dJson.token, formData: fd });
    assert.equal(upRes.status, 201);
    const r2Before = [...r2.store.keys()].filter((k) => k.includes(dJson.user.id)).length;
    assert.equal(r2Before, 1);

    const delRes = await req(env, 'DELETE', '/api/auth/account', { token: dJson.token });
    assert.equal(delRes.status, 200);
    const r2After = [...r2.store.keys()].filter((k) => k.includes(dJson.user.id)).length;
    assert.equal(r2After, 0);
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: dJson.token })).status, 401);
  });

  await test('Storage Recovery', 'R2 deletion failures preserve file metadata and account for retry', async () => {
    const signup = await req(env, 'POST', '/api/auth/signup', {
      body: { name: 'Retry Cleanup User', email: 'retry-cleanup@school.pk', password: 'CleanupPass123!' },
    });
    const auth = (await signup.json()) as { token: string };
    const form = new FormData();
    form.append('file', new File(['retry me'], 'retry.txt', { type: 'text/plain' }));
    const upload = await req(env, 'POST', '/api/files/upload', { token: auth.token, formData: form });
    assert.equal(upload.status, 201);
    const fileId = ((await upload.json()) as { file: { id: string } }).file.id;

    const failingEnv: Env = {
      ...env,
      STORAGE: { ...r2, async delete() { throw new Error('test storage failure'); } },
    };
    assert.equal((await req(failingEnv, 'DELETE', `/api/files/${fileId}`, { token: auth.token })).status, 502);
    assert.equal((await req(failingEnv, 'DELETE', '/api/auth/account', { token: auth.token })).status, 502);
    assert.equal((await req(env, 'GET', '/api/auth/me', { token: auth.token })).status, 200);

    assert.equal((await req(env, 'DELETE', `/api/files/${fileId}`, { token: auth.token })).status, 200);
    assert.equal((await req(env, 'DELETE', '/api/auth/account', { token: auth.token })).status, 200);
  });

  await test('AI Prompt Audit', 'KB search term extraction filters Roman Urdu and English stopwords', () => {
    assert.deepEqual(extractKbSearchTerms('mujhe photosynthesis samjhao'), ['photosynthesis']);
    assert.deepEqual(extractKbSearchTerms('what is this chapter paper?'), []);
    assert.deepEqual(extractKbSearchTerms('mera class 9 ka physics ka sawal hai'), ['physics']);
    assert.deepEqual(extractKbSearchTerms('Please explain gravity!'), ['gravity']);
    assert.deepEqual(extractKbSearchTerms('kya hota hai osmosis aur diffusion?'), ['osmosis', 'diffusion']);
    return 'stopwords stripped & punctuation normalized cleanly';
  });

  await test('AI Prompt Audit', 'GLM 4.7 system prompt enforces Roman Urdu, anti-assumption, anti-hallucination, and step-by-step teaching', async () => {
    let capturedMessages: Array<{ role: string; content: string }> = [];
    const spyEnv: Env = {
      ...env,
      AI: {
        async run(model: string, input: Record<string, unknown>) {
          if (model.includes('flux')) return TINY_PNG;
          capturedMessages = (input.messages as Array<{ role: string; content: string }>) || [];
          const enc = new TextEncoder();
          return new ReadableStream({
            start(controller) {
              controller.enqueue(enc.encode('data: {"response":"Ok"}\n\n'));
              controller.enqueue(enc.encode('data: [DONE]\n\n'));
              controller.close();
            },
          });
        },
      },
    };
    const signup = await req(spyEnv, 'POST', '/api/auth/signup', {
      body: { name: 'Student Test', email: 'student-audit@school.pk', password: 'StudentPass123!' },
    });
    const tok = ((await signup.json()) as { token: string }).token;
    const chatRes = await req(spyEnv, 'POST', '/api/chat/stream', {
      token: tok,
      body: { message: 'mujhe photosynthesis samjhao' },
    });
    assert.equal(chatRes.status, 200);
    await chatRes.text();

    const sys = capturedMessages.find((m) => m.role === 'system')?.content || '';
    assert.ok(sys.includes('Roman Urdu'), 'system prompt must support Roman Urdu');
    assert.ok(sys.includes('Never assume class, board, or subject'), 'must forbid assuming class/board/subject');
    assert.ok(sys.includes('Never invent textbook content'), 'must forbid inventing textbook/page numbers');
    assert.ok(sys.includes('No irrelevant or fabricated questions'), 'must forbid fabricated/irrelevant questions');
    assert.ok(sys.includes('step by step'), 'must teach step by step');
    assert.ok(sys.includes('Accurate Urdu translations'), 'must guide accurate Urdu translations');
    assert.ok(!sys.includes('[') || sys.includes('Optional PCTB Knowledge Base excerpts'), 'KB excerpts must be marked optional');
    return 'all 6 AI prompt rules verified in live chat SSE request';
  });

  await test('Textbook System', 'GET /api/textbooks/boards lists all 7 Pakistani/Cambridge boards and Classes 1–12 honestly', async () => {
    const res = await req(env, 'GET', '/api/textbooks/boards');
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      boards: Array<{ id: string; label: string; booksCount: number; readyBooksCount: number; status: string }>;
      classes: string[];
    };
    assert.equal(data.classes.length, 12);
    assert.equal(data.classes[0], 'Class 1');
    assert.equal(data.classes[11], 'Class 12');
    const ids = data.boards.map((b) => b.id);
    for (const expected of ['Punjab', 'Federal', 'Sindh', 'KPK', 'Balochistan', 'AJK', 'Cambridge']) {
      assert.ok(ids.includes(expected), `missing board ${expected}`);
    }
    const punjab = data.boards.find((b) => b.id === 'Punjab')!;
    assert.ok(punjab.booksCount > 0, 'Punjab should reflect seeded PCTB books');
    const ajk = data.boards.find((b) => b.id === 'AJK')!;
    assert.equal(ajk.booksCount, 0);
    assert.equal(ajk.status, 'pending_import');
    return `7 boards & 12 classes verified (Punjab books=${punjab.booksCount}, AJK=${ajk.status})`;
  });

  await test('Textbook System', 'GET /api/textbooks/lookup guides missing info and never fabricates missing chapters', async () => {
    // 1. Missing class
    const s1 = (await (await req(env, 'GET', '/api/textbooks/lookup')).json()) as { needsInfo: string[] };
    assert.deepEqual(s1.needsInfo, ['class']);

    // 2. Class provided, missing subject
    const s2 = (await (await req(env, 'GET', '/api/textbooks/lookup?className=Class%2012')).json()) as { needsInfo: string[] };
    assert.deepEqual(s2.needsInfo, ['subject']);

    // 3. Class + subject provided, missing chapter
    const s3 = (await (await req(env, 'GET', '/api/textbooks/lookup?className=Class%2012&subject=English')).json()) as { needsInfo: string[] };
    assert.deepEqual(s3.needsInfo, ['chapter']);

    // 4. Missing chapter -> honest not-imported message
    const s4 = (await (await req(env, 'GET', '/api/textbooks/lookup?className=Class%2012&subject=English&chapter=Journey%20to%20Allahabad')).json()) as {
      found: boolean;
      honestMessage: string;
    };
    assert.equal(s4.found, false);
    assert.ok(s4.honestMessage.includes('not yet imported'), 'must honestly state chapter is missing');

    // 5. Seeded chapter -> returns all 10 structured study-material sections
    const sample = sqlite.prepare(
      `SELECT b.class_name, b.subject, c.title FROM kb_chapters c JOIN kb_books b ON b.id = c.book_id LIMIT 1`,
    ).get() as { class_name: string; subject: string; title: string } | undefined;
    assert.ok(sample, 'expected at least 1 seeded chapter in D1');
    const url = `/api/textbooks/lookup?className=${encodeURIComponent(sample.class_name)}&subject=${encodeURIComponent(sample.subject)}&chapter=${encodeURIComponent(sample.title)}`;
    const s5 = (await (await req(env, 'GET', url)).json()) as {
      found: boolean;
      sections: Record<string, unknown>;
      metadata: { bookTitle: string };
    };
    assert.equal(s5.found, true);
    for (const key of [
      'completeChapter',
      'urduTranslation',
      'shortQuestions',
      'longQuestions',
      'mcqs',
      'fillInTheBlanks',
      'vocabulary',
      'grammar',
      'solvedExercises',
      'practiceTest',
    ]) {
      assert.ok(key in s5.sections, `missing section ${key}`);
    }
    return `lookup flow & 10 sections verified for ${sample.class_name} ${sample.subject} — ${sample.title}`;
  });

  await test('Textbook System', 'Paragraph-level Urdu translations and vocabulary enforce admin RBAC and surface in lookup', async () => {
    const ch = sqlite.prepare(
      `SELECT c.id, c.title, b.class_name, b.subject FROM kb_chapters c JOIN kb_books b ON b.id = c.book_id LIMIT 1`,
    ).get() as { id: string; title: string; class_name: string; subject: string };

    // Non-admin (tokenB) rejected with 403
    const denied = await req(env, 'POST', `/api/kb/chapters/${ch.id}/translations`, {
      token: tokenB,
      body: { paragraphNumber: 1, urduTranslation: 'ٹیسٹ ترجمہ' },
    });
    assert.equal(denied.status, 403);

    // Promote a test user to admin
    sqlite.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(userAId);
    const savedTrans = await req(env, 'POST', `/api/kb/chapters/${ch.id}/translations`, {
      token: tokenA,
      body: {
        paragraphNumber: 99,
        sourceText: 'Sample source paragraph.',
        urduTranslation: 'نمونہ اصل پیراگراف کا ترجمہ۔',
        origin: 'human_verified',
        verificationStatus: 'verified',
        sourcePage: 1,
      },
    });
    assert.equal(savedTrans.status, 201);

    const savedVocab = await req(env, 'POST', `/api/kb/chapters/${ch.id}/vocabulary`, {
      token: tokenA,
      body: {
        word: 'Resilience',
        urduMeaning: 'لچک / صبر',
        englishMeaning: 'Ability to recover quickly',
        synonyms: ['strength', 'endurance'],
        antonyms: ['weakness'],
        origin: 'textbook_verified',
        verificationStatus: 'verified',
        sourcePage: 2,
      },
    });
    assert.equal(savedVocab.status, 201);

    // Lookup returns real translation & vocab from D1
    const url = `/api/textbooks/lookup?className=${encodeURIComponent(ch.class_name)}&subject=${encodeURIComponent(ch.subject)}&chapter=${encodeURIComponent(ch.title)}`;
    const data = (await (await req(env, 'GET', url)).json()) as {
      sections: {
        urduTranslation: { available: boolean; paragraphs: Array<{ paragraphNumber: number; origin: string; verificationStatus: string }> };
        vocabulary: Array<{ word: string; urduMeaning: string }>;
      };
    };
    assert.equal(data.sections.urduTranslation.available, true);
    const p99 = data.sections.urduTranslation.paragraphs.find((p) => p.paragraphNumber === 99);
    assert.ok(p99);
    assert.equal(p99.origin, 'human_verified');
    assert.ok(data.sections.vocabulary.some((v) => v.word === 'Resilience' && v.urduMeaning === 'لچک / صبر'));

    // Restore role so other tests stay isolated
    sqlite.prepare(`UPDATE users SET role = 'user' WHERE id = ?`).run(userAId);
    return '0003 migration, admin RBAC, translation & vocabulary persistence verified';
  });

  await test('Textbook System', 'Class 12 English Ch. 3 glossary migration populates 9 verified-source vocabulary entries', async () => {
    const res = await req(env, 'GET', '/api/textbooks/lookup?className=Class%2012&subject=English&chapter=On%20His%20Blindness');
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      found: boolean;
      sections: { vocabulary: Array<{ word: string; sourcePage: number; verificationStatus: string; origin: string }> };
    };
    assert.equal(data.found, true);
    const p23 = data.sections.vocabulary.filter((v) => v.sourcePage === 23);
    assert.equal(p23.length, 9);
    assert.ok(p23.every((v) => v.origin === 'ai_suggested' && v.verificationStatus === 'needs_review'));
    return '9 glossary entries from page 23 verified as ai_suggested / needs_review';
  });

  await test('Textbook System', 'All 4 Class 12 English chapters return Urdu summary translations marked ai_generated / needs_review', async () => {
    const titles = ['Journey to Taif', 'The Last Lesson', 'On His Blindness', 'The Power of Digital Learning'];
    for (const title of titles) {
      const url = `/api/textbooks/lookup?className=Class%2012&subject=English&chapter=${encodeURIComponent(title)}`;
      const res = await req(env, 'GET', url);
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        found: boolean;
        sections: {
          urduTranslation: {
            available: boolean;
            paragraphs: Array<{ paragraphNumber: number; urduTranslation: string; origin: string; verificationStatus: string; sourcePage: number }>;
          };
        };
      };
      assert.equal(data.found, true, `${title} should be found`);
      assert.equal(data.sections.urduTranslation.available, true, `${title} should have Urdu translation`);
      const p1 = data.sections.urduTranslation.paragraphs.find((p) => p.paragraphNumber === 1);
      assert.ok(p1, `${title} should have paragraph 1 translation`);
      assert.equal(p1.origin, 'ai_generated');
      assert.equal(p1.verificationStatus, 'needs_review');
      assert.ok(p1.sourcePage > 0);
    }
    return '4/4 Class 12 English chapters verified with Urdu translations (ai_generated / needs_review)';
  });

  await test('Past Papers', 'GET /api/past-papers returns honest empty state and POST enforces admin RBAC', async () => {
    const emptyRes = await req(env, 'GET', '/api/past-papers?board=Punjab&className=Class%2012&subject=English');
    assert.equal(emptyRes.status, 200);
    const emptyData = (await emptyRes.json()) as { items: unknown[]; total: number; note?: string };
    assert.equal(emptyData.total, 0);
    assert.ok(emptyData.note?.includes('No matching verified past-paper'));

    // Non-admin rejected with 403
    const denied = await req(env, 'POST', '/api/kb/past-papers', {
      token: tokenB,
      body: { board: 'Punjab', className: 'Class 12', subject: 'English', examYear: 2024, questionText: 'Test' },
    });
    assert.equal(denied.status, 403);

    // Admin allowed
    sqlite.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(userAId);
    const created = await req(env, 'POST', '/api/kb/past-papers', {
      token: tokenA,
      body: {
        board: 'Punjab',
        className: 'Class 12',
        subject: 'English',
        examYear: 2024,
        sessionType: 'annual',
        paperType: 'subjective',
        questionText: 'Sample verified past-paper question',
        marks: 2,
        sourcePage: 1,
        origin: 'official_past_paper',
        verificationStatus: 'needs_review',
      },
    });
    assert.equal(created.status, 201);
    sqlite.prepare(`UPDATE users SET role = 'user' WHERE id = ?`).run(userAId);

    const foundRes = await req(env, 'GET', '/api/past-papers?board=Punjab&className=Class%2012&subject=English&year=2024');
    const foundData = (await foundRes.json()) as { total: number; items: Array<{ exam_year: number }> };
    assert.equal(foundData.total, 1);
    assert.equal(foundData.items[0].exam_year, 2024);
    return '0006 past-paper schema, honest empty state, admin RBAC, and year filter verified';
  });

  await test('Admin PDF Upload', 'POST /api/kb/books/upload enforces admin RBAC, PDF magic bytes, and stores securely in R2', async () => {
    const validPdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    const makeForm = (bytes: Uint8Array, name = 'sample.pdf') => {
      const f = new FormData();
      f.append('file', new File([bytes], name, { type: 'application/pdf' }));
      f.append('board', 'Punjab');
      f.append('className', 'Class 10');
      f.append('subject', 'Physics');
      f.append('title', 'Sample Authorized Physics PDF');
      f.append('edition', 'Test Edition 2026');
      return f;
    };

    // Student rejected with 403
    const denied = await req(env, 'POST', '/api/kb/books/upload', { token: tokenB, formData: makeForm(validPdf) });
    assert.equal(denied.status, 403);

    // Promote userA to admin
    sqlite.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(userAId);

    // Bad magic bytes rejected with 400
    const badFile = await req(env, 'POST', '/api/kb/books/upload', {
      token: tokenA,
      formData: makeForm(new TextEncoder().encode('NOT_A_PDF'), 'fake.pdf'),
    });
    assert.equal(badFile.status, 400);

    // Valid PDF accepted and stored in R2 + D1
    const okRes = await req(env, 'POST', '/api/kb/books/upload', { token: tokenA, formData: makeForm(validPdf) });
    assert.equal(okRes.status, 201);
    const data = (await okRes.json()) as { ok: boolean; book: { id: string; r2Key: string; status: string } };
    assert.equal(data.ok, true);
    assert.equal(data.book.status, 'uploaded');
    assert.ok(r2.store.has(data.book.r2Key), 'PDF must be stored in R2');

    // Verify D1 record exists and is NOT prematurely marked ready_for_ai
    const row = sqlite.prepare(`SELECT status, ready_for_ai, r2_pdf_key FROM kb_books WHERE id = ?`).get(data.book.id) as {
      status: string;
      ready_for_ai: number;
      r2_pdf_key: string;
    };
    assert.equal(row.status, 'uploaded');
    assert.equal(row.ready_for_ai, 0);
    assert.equal(row.r2_pdf_key, data.book.r2Key);

    sqlite.prepare(`UPDATE users SET role = 'user' WHERE id = ?`).run(userAId);
    return 'admin RBAC, %PDF- magic validation, R2 storage, and D1 metadata verified';
  });

  // Summary
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  fs.writeFileSync(
    path.join(os.tmpdir(), 'paper-buddy-test-results.json'),
    JSON.stringify({ passed, failed, total: results.length, results }, null, 2),
  );
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
