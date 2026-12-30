import { Hono, type Context } from 'hono';
import {
  consumePasswordReset,
  createPasswordReset,
  createSession,
  extractBearerToken,
  hashPassword,
  isRateLimitedMemory,
  newId,
  randomBase64Url,
  revokeAllUserSessions,
  revokeSessionByToken,
  verifyPassword,
  verifySession,
} from './auth.ts';
import {
  CF_MODELS,
  DEFAULT_TEXT_MODEL,
  createWorkersAiSseStream,
  extractJsonFromAiText,
  generateImageWithWorkersAi,
  runWorkersAiText,
  sanitizeModelId,
  type ChatTurnMessage,
} from './ai.ts';
import type { Env, SafeUser } from './env.ts';
import {
  MAX_UPLOAD_BYTES,
  assertR2KeyOwnership,
  buildUserR2Key,
  classifyUploadedFile,
  extractDocumentText,
  sanitizeFilename,
  verifyMagicBytes,
} from './files.ts';
import {
  assertSafeRemoteUrlWorker,
  generateAiQuestionsForBookWorker,
  getKbStats,
  listKbBooks,
  listKbQuestions,
  mapAnswerRow,
  mapBookRow,
  mapChapterRow,
  mapJobRow,
  mapPageRow,
  mapQuestionRow,
  parseAndImportCatalogHtml,
  processSingleBookWorker,
  slugBookIdWorker,
} from './kb.ts';
import { renderPaperPdfWorker, type UrduFontAssets, type WorkerPdfPayload } from './pdf.ts';
import { resolveStorage } from './storage.ts';
import { MalwareScanError, requireCleanUpload } from '../../shared/malwareScan.ts';
import { createEntityTag, ifNoneMatchMatches } from '../../shared/etag.ts';

type Variables = {
  user: SafeUser;
  sessionToken: string;
};

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

const BASE_SYSTEM_INSTRUCTION = [
  'You are Paper Buddy, an accurate, helpful educational assistant for Pakistani students and school teachers (PCTB, Federal, Sindh, KPK, Balochistan, and O/A Level boards).',
  'If asked who built or created Paper Buddy, say it was built by Ranjha Farhan.',
  '',
  'Core Rules:',
  '1. Match the user\'s language: If the user writes in English, reply in English. If in Urdu script (اردو), reply in natural, accurate Urdu script. If in Roman Urdu (e.g., "mujhe samjhao", "kya hota hai", "class 9"), reply in clear Roman Urdu.',
  '2. Never assume class, board, or subject: Do NOT guess the student\'s class/grade, education board, or subject when it is not stated. If those details are needed to answer accurately, ask briefly for the missing information before answering.',
  '3. Never invent textbook content: Do NOT fabricate textbook quotes, page numbers, chapter numbers, exercise numbers, or board syllabus claims. If you do not have the exact verified text, say so honestly.',
  '4. No irrelevant or fabricated questions: Only generate practice or exam questions when the user explicitly asks for them, and keep them strictly on-topic.',
  '5. Short, clear, step-by-step: Keep responses concise, accurate, and easy to read. When explaining a concept, teach it step by step with a simple example.',
  '6. Accurate Urdu translations: Ensure Urdu translations are natural, grammatically correct, and contextually accurate—avoid awkward literal word-for-word translation.',
  '7. Verified textbook honesty: If a student asks for a textbook or chapter not present in Paper Buddy\'s verified database, tell them clearly that it is not yet imported instead of inventing content. Label any AI-suggested practice questions or guess papers as suggestions/predictions, never as official textbook answers.',
].join('\n');

const CHAT_STOPWORDS = new Set([
  'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'that', 'this', 'these', 'those',
  'with', 'from', 'have', 'has', 'had', 'about', 'into', 'over', 'after', 'before', 'between',
  'please', 'explain', 'teach', 'tell', 'give', 'make', 'create', 'write', 'help', 'show',
  'need', 'want', 'know', 'understand', 'mean', 'means', 'meaning', 'like', 'just', 'some',
  'more', 'most', 'very', 'good', 'best', 'only', 'also', 'can', 'could', 'would', 'should',
  'will', 'shall', 'does', 'did', 'done', 'being', 'been', 'were', 'was', 'are', 'your',
  'class', 'grade', 'chapter', 'unit', 'topic', 'subject', 'board', 'book', 'textbook',
  'page', 'question', 'questions', 'answer', 'answers', 'paper', 'exam', 'test', 'quiz',
  'notes', 'summary', 'english', 'urdu', 'roman', 'hindi', 'translate', 'translation',
  // Common Roman Urdu stopwords
  'mujhe', 'mujh', 'mera', 'meri', 'mere', 'hum', 'humein', 'hamara', 'aap', 'apka', 'apki',
  'tum', 'tumhara', 'kya', 'kyun', 'kaise', 'kaisa', 'kaisi', 'konsa', 'konsi', 'kitna', 'kitne',
  'hai', 'hain', 'tha', 'thi', 'the', 'hoga', 'hogi', 'hota', 'hoti', 'hote', 'karo', 'karein',
  'karna', 'karti', 'karta', 'karte', 'samjhao', 'samjhna', 'samjho', 'batao', 'batayein',
  'bataye', 'mein', 'par', 'liye', 'wala', 'wali', 'wale', 'aur', 'nahi', 'nahin', 'haan',
  'bhi', 'yeh', 'woh', 'iska', 'iski', 'iske', 'uska', 'uski', 'uske', 'sawal', 'jawab',
  'sabaq', 'kitab', 'tarjuma', 'urdu', 'english', 'likho', 'banado', 'banao', 'bhej', 'dein',
]);

export function extractKbSearchTerms(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!cleaned) return [];
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const word of cleaned.split(/\s+/)) {
    if (word.length < 4 || /^\d+$/.test(word) || CHAT_STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    terms.push(word);
    if (terms.length >= 2) break;
  }
  return terms;
}

const TOOL_INSTRUCTIONS: Record<string, string> = {
  chat: BASE_SYSTEM_INSTRUCTION,
  pdf_analyzer: `${BASE_SYSTEM_INSTRUCTION}\nFocus on deep document analysis: cite specific sections, key metrics, and exact facts found in attached documents.`,
  summarizer: `${BASE_SYSTEM_INSTRUCTION}\nProvide: 1) TL;DR, 2) Key Takeaways, 3) Action Items, and 4) Notable Numbers/Dates.`,
  writer: `${BASE_SYSTEM_INSTRUCTION}\nAct as a crisp, engaging editorial writer.`,
  code_assistant: `${BASE_SYSTEM_INSTRUCTION}\nAct as a senior software engineer providing clean, well-typed code.`,
  translator: `${BASE_SYSTEM_INSTRUCTION}\nAct as a natural, culturally accurate English/Urdu/Roman Urdu translator. Preserve meaning and tone without literal word-for-word errors.`,
  study_assistant: `${BASE_SYSTEM_INSTRUCTION}\nBreak concepts down step by step with simple analogies and short notes. Only add practice questions if asked.`,
  qa: `${BASE_SYSTEM_INSTRUCTION}\nAnswer directly and concisely first, then provide supporting steps.`,
  brainstorm: `${BASE_SYSTEM_INSTRUCTION}\nGenerate diverse, practical educational ideas organized by theme.`,
};

// Per-isolate sliding-window rate limit buckets (supplement with Cloudflare WAF/Rate Limiting rules in production)
const authRateBuckets = new Map<string, number[]>();
const aiRateBuckets = new Map<string, number[]>();
const uploadRateBuckets = new Map<string, number[]>();
const pdfRateBuckets = new Map<string, number[]>();

// Cached Urdu Nastaliq font buffers per isolate
let cachedUrduFonts: UrduFontAssets | null | undefined;

function getClientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

function getAllowedOrigins(env: Env): Set<string> {
  const raw = env.ALLOWED_ORIGINS || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
}

// Security headers & strict CORS allowlist (never emits Access-Control-Allow-Origin: * on authenticated routes)
app.use('*', async (c, next) => {
  const origin = c.req.header('origin');
  const reqOrigin = new URL(c.req.url).origin;
  const allowed = getAllowedOrigins(c.env);
  const isAllowedOrigin = Boolean(origin && (origin === reqOrigin || allowed.has(origin)));

  if (c.req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin) {
      return c.body(null, 403);
    }
    const headers: Record<string, string> = {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    };
    if (isAllowedOrigin && origin) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
    }
    return c.body(null, 204, headers);
  }

  await next();

  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
  if (isAllowedOrigin && origin) {
    c.header('Access-Control-Allow-Origin', origin);
    const vary = (c.res.headers.get('Vary') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!vary.some((value) => value.toLowerCase() === 'origin')) vary.push('Origin');
    c.header('Vary', vary.join(', '));
  }
});

app.use('*', async (c, next) => {
  if (c.req.method !== 'GET' || !new URL(c.req.url).pathname.startsWith('/api/kb/')) return next();
  await next();

  const response = c.res;
  if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json')) {
    return response;
  }

  const etag = await createEntityTag(await response.clone().text());
  const headers = new Headers(response.headers);
  headers.set('ETag', etag);
  headers.set('Cache-Control', 'private, no-cache');
  headers.set('Vary', 'Authorization, Origin');

  if (ifNoneMatchMatches(c.req.header('if-none-match'), etag)) {
    c.res = new Response(null, { status: 304, headers });
    return c.res;
  }
  c.res = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return c.res;
});

// Helper mappers
function mapSettingsRow(row: Record<string, unknown> | null, userId: string) {
  if (!row) {
    return {
      userId,
      theme: 'light',
      language: 'English',
      defaultModel: DEFAULT_TEXT_MODEL,
      thinkingLevel: 'medium',
      systemPrompt: '',
      autoTitle: true,
      sendOnEnter: true,
      saveHistory: true,
      fontSize: 'default',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    userId: String(row.user_id),
    theme: String(row.theme || 'light'),
    language: String(row.language || 'English'),
    defaultModel: String(row.default_model || DEFAULT_TEXT_MODEL),
    thinkingLevel: String(row.thinking_level || 'medium'),
    systemPrompt: String(row.system_prompt || ''),
    autoTitle: Boolean(row.auto_title),
    sendOnEnter: Boolean(row.send_on_enter),
    saveHistory: Boolean(row.save_history),
    fontSize: String(row.font_size || 'default'),
    updatedAt: String(row.updated_at),
  };
}

function mapConversationRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    pinned: Boolean(row.pinned),
    model: String(row.model),
    toolId: row.tool_id ? String(row.tool_id) : undefined,
    branchedFromId: row.branched_from_id ? String(row.branched_from_id) : undefined,
    shareToken: row.share_token ? String(row.share_token) : undefined,
    messageCount: Number(row.message_count || 0),
    lastMessagePreview: String(row.last_message_preview || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapMessageRow(row: Record<string, unknown>) {
  let attachments: unknown;
  if (typeof row.attachments_json === 'string' && row.attachments_json) {
    try {
      attachments = JSON.parse(row.attachments_json);
    } catch {
      attachments = undefined;
    }
  }
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    userId: String(row.user_id),
    role: String(row.role),
    content: String(row.content),
    model: row.model ? String(row.model) : undefined,
    toolId: row.tool_id ? String(row.tool_id) : undefined,
    attachments,
    tokensIn: row.tokens_in != null ? Number(row.tokens_in) : undefined,
    tokensOut: row.tokens_out != null ? Number(row.tokens_out) : undefined,
    tokensEstimated: Boolean(row.tokens_estimated),
    error: row.error ? String(row.error) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapFileRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    originalName: String(row.original_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    kind: String(row.kind),
    summaryPreview: String(row.summary_preview || ''),
    extractionStatus: String(row.extraction_status || 'ok'),
    extractionError: row.extraction_error ? String(row.extraction_error) : undefined,
    createdAt: String(row.created_at),
  };
}

function mapImageRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    prompt: String(row.prompt),
    aspectRatio: String(row.aspect_ratio),
    stylePreset: String(row.style_preset),
    model: String(row.model),
    mimeType: String(row.mime_type),
    createdAt: String(row.created_at),
  };
}

async function getUsageSummaryD1(env: Env, userId: string) {
  const [usageRes, convCnt, fileCnt, imgCnt] = await Promise.all([
    env.DB.prepare(`SELECT * FROM usage_records WHERE user_id = ? ORDER BY created_at DESC LIMIT 200`)
      .bind(userId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM conversations WHERE user_id = ?`).bind(userId).first<{ cnt: number }>(),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM uploaded_files WHERE user_id = ?`).bind(userId).first<{ cnt: number }>(),
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM generated_images WHERE user_id = ?`).bind(userId).first<{ cnt: number }>(),
  ]);

  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let chatRequests = 0;
  let fileAnalyses = 0;
  let imageRequests = 0;

  for (const r of usageRes.results) {
    totalTokensIn += Number(r.tokens_in || 0);
    totalTokensOut += Number(r.tokens_out || 0);
    if (r.type === 'chat' || r.type === 'tool') chatRequests++;
    if (r.type === 'file_analysis') fileAnalyses++;
    if (r.type === 'image') imageRequests++;
  }

  return {
    totalTokensIn,
    totalTokensOut,
    totalTokens: totalTokensIn + totalTokensOut,
    chatRequests,
    fileAnalyses,
    imageRequests,
    conversations: Number(convCnt?.cnt || 0),
    filesStored: Number(fileCnt?.cnt || 0),
    imagesStored: Number(imgCnt?.cnt || 0),
    recentRecords: usageRes.results.slice(0, 20).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      type: String(r.type),
      model: String(r.model),
      tokensIn: Number(r.tokens_in || 0),
      tokensOut: Number(r.tokens_out || 0),
      estimated: Boolean(r.estimated),
      createdAt: String(r.created_at),
    })),
  };
}

async function getUserSettingsD1(env: Env, userId: string) {
  const row = await env.DB.prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
    .bind(userId)
    .first<Record<string, unknown>>();
  return mapSettingsRow(row, userId);
}

async function recordUsageD1(
  env: Env,
  input: { userId: string; type: 'chat' | 'image' | 'file_analysis' | 'tool'; model: string; tokensIn: number; tokensOut: number },
) {
  await env.DB.prepare(
    `INSERT INTO usage_records (id, user_id, type, model, tokens_in, tokens_out, estimated, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
  )
    .bind(newId('usg'), input.userId, input.type, input.model, input.tokensIn, input.tokensOut, new Date().toISOString())
    .run();
}

async function requireAuthUser(c: Context<{ Bindings: Env; Variables: Variables }>): Promise<Response | null> {
  const token = extractBearerToken(c.req.raw);
  if (!token) {
    return c.json({ error: 'Authentication required.' }, 401);
  }
  const verified = await verifySession(c.env.DB, token);
  if (!verified) {
    return c.json({ error: 'Invalid or expired session.' }, 401);
  }
  c.set('user', verified.user);
  c.set('sessionToken', token);
  return null;
}

function isKbAdmin(c: Context<{ Bindings: Env; Variables: Variables }>): boolean {
  const user = c.get('user');
  return user?.role === 'admin';
}

function checkLimit(
  c: Context,
  buckets: Map<string, number[]>,
  prefix: string,
  max: number,
  windowMs: number,
): Response | null {
  const retry = isRateLimitedMemory(buckets, `${prefix}:${getClientIp(c)}`, max, windowMs);
  if (retry !== null) {
    c.header('Retry-After', String(retry));
    return c.json({ error: 'Too many requests. Please slow down and try again.' }, 429);
  }
  return null;
}

async function loadUrduFontsForWorker(env: Env): Promise<UrduFontAssets | null> {
  if (cachedUrduFonts !== undefined) return cachedUrduFonts;
  try {
    // 1. Try configured object storage (R2 or Backblaze B2) keys fonts/NotoNastaliqUrdu-*.ttf
    const storage = resolveStorage(env);
    const regObj = await storage.get('fonts/NotoNastaliqUrdu-Regular.ttf');
    if (regObj) {
      const boldObj = await storage.get('fonts/NotoNastaliqUrdu-Bold.ttf');
      cachedUrduFonts = {
        regular: new Uint8Array(await regObj.arrayBuffer()),
        bold: boldObj ? new Uint8Array(await boldObj.arrayBuffer()) : undefined,
      };
      return cachedUrduFonts;
    }
  } catch {
    // ignore and try ASSETS fallback
  }
  try {
    // 2. Try static ASSETS binding (/fonts/NotoNastaliqUrdu-*.ttf)
    if (env.ASSETS) {
      const regRes = await env.ASSETS.fetch(new Request('https://assets.local/fonts/NotoNastaliqUrdu-Regular.ttf'));
      if (regRes.ok) {
        const boldRes = await env.ASSETS.fetch(new Request('https://assets.local/fonts/NotoNastaliqUrdu-Bold.ttf'));
        cachedUrduFonts = {
          regular: new Uint8Array(await regRes.arrayBuffer()),
          bold: boldRes.ok ? new Uint8Array(await boldRes.arrayBuffer()) : undefined,
        };
        return cachedUrduFonts;
      }
    }
  } catch {
    // fall through
  }
  cachedUrduFonts = null;
  return null;
}

async function sendResetEmailViaResend(
  env: Env,
  toEmail: string,
  resetToken: string,
  expiresAt: string,
): Promise<boolean> {
  if (!env.RESEND_API_KEY?.trim() || !env.EMAIL_FROM?.trim()) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [toEmail],
      subject: 'Paper Buddy — Password Reset Code',
      text: `Your Paper Buddy password reset token is:\n\n${resetToken}\n\nThis token expires at ${expiresAt} and can only be used once. If you did not request this, ignore this email.`,
    }),
  });
  return res.ok;
}

// ===========================================================================
// 1. HEALTH & MODELS
// ===========================================================================
app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    runtime: 'cloudflare-workers',
    workersAiConfigured: Boolean(c.env.AI),
    geminiConfigured: Boolean(c.env.AI),
    pdfEngine: 'harfbuzzjs+bidi-js+pdf-lib',
    pdfBrowserAvailable: true,
    smtpConfigured: Boolean(c.env.RESEND_API_KEY?.trim() && c.env.EMAIL_FROM?.trim()),
    emailProvider: c.env.RESEND_API_KEY?.trim() ? 'resend' : 'none',
    defaultTextModel: c.env.DEFAULT_TEXT_MODEL || DEFAULT_TEXT_MODEL,
  });
});

app.get('/api/models', (c) => {
  return c.json({
    models: CF_MODELS,
    defaultTextModel: c.env.DEFAULT_TEXT_MODEL || DEFAULT_TEXT_MODEL,
    geminiConfigured: Boolean(c.env.AI),
    workersAiConfigured: Boolean(c.env.AI),
  });
});

// ===========================================================================
// 2. AUTH ROUTES (D1 revocable sessions + Node-compatible scrypt)
// ===========================================================================
app.post('/api/auth/signup', async (c) => {
  const limited = checkLimit(c, authRateBuckets, 'auth', 30, 60_000);
  if (limited) return limited;
  const body = (await c.req.json().catch(() => ({}))) as { name?: string; email?: string; password?: string };
  const name = (body.name || '').trim();
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  if (name.length < 2 || name.length > 80) return c.json({ error: 'Name must be between 2 and 80 characters.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: 'Please enter a valid email address.' }, 400);
  if (password.length < 8 || password.length > 128) return c.json({ error: 'Password must be at least 8 characters.' }, 400);

  const existing = await c.env.DB.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).bind(email).first();
  if (existing) return c.json({ error: 'An account with this email already exists.' }, 409);

  const now = new Date().toISOString();
  const userId = newId('usr');
  const passwordHash = hashPassword(password);
  const role: 'user' = 'user';

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, requires_password_reset, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    ).bind(userId, name, email, passwordHash, role, now, now),
    c.env.DB.prepare(
      `INSERT INTO user_settings (user_id, default_model, updated_at) VALUES (?, ?, ?)`,
    ).bind(userId, c.env.DEFAULT_TEXT_MODEL || DEFAULT_TEXT_MODEL, now),
  ]);

  const session = await createSession(c.env.DB, userId, c.req.header('user-agent'));
  const user: SafeUser = { id: userId, name, email, role, createdAt: now, updatedAt: now };
  const settings = await getUserSettingsD1(c.env, userId);
  return c.json({ token: session.token, expiresAt: session.expiresAt, user, settings }, 201);
});

app.post('/api/auth/login', async (c) => {
  const limited = checkLimit(c, authRateBuckets, 'auth', 30, 60_000);
  if (limited) return limited;
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  if (!email || !password) return c.json({ error: 'Email and password are required.' }, 400);

  const row = await c.env.DB.prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
    .bind(email)
    .first<Record<string, unknown>>();
  if (!row || !verifyPassword(password, String(row.password_hash))) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }
  if (Number(row.requires_password_reset) === 1) {
    return c.json({ error: 'A password reset is required for this account before signing in.' }, 403);
  }

  const userId = String(row.id);
  const session = await createSession(c.env.DB, userId, c.req.header('user-agent'));
  const user: SafeUser = {
    id: userId,
    name: String(row.name),
    email: String(row.email),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
  const settings = await getUserSettingsD1(c.env, userId);
  return c.json({ token: session.token, expiresAt: session.expiresAt, user, settings });
});

app.post('/api/auth/logout', async (c) => {
  const token = extractBearerToken(c.req.raw);
  if (token) {
    await revokeSessionByToken(c.env.DB, token);
  }
  return c.json({ ok: true });
});

app.post('/api/auth/logout-all', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  await revokeAllUserSessions(c.env.DB, c.get('user').id);
  return c.json({ ok: true });
});

app.get('/api/auth/me', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  const settings = await getUserSettingsD1(c.env, user.id);
  return c.json({ user, settings });
});

app.post('/api/auth/forgot-password', async (c) => {
  const limited = checkLimit(c, authRateBuckets, 'auth', 20, 60_000);
  if (limited) return limited;
  const body = (await c.req.json().catch(() => ({}))) as { email?: string };
  const email = (body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }

  const emailConfigured = Boolean(c.env.RESEND_API_KEY?.trim() && c.env.EMAIL_FROM?.trim());
  const row = await c.env.DB.prepare(`SELECT id, email FROM users WHERE LOWER(email) = ?`)
    .bind(email)
    .first<{ id: string; email: string }>();

  if (row) {
    const reset = await createPasswordReset(c.env.DB, row.id);
    if (emailConfigured) {
      try {
        const sent = await sendResetEmailViaResend(c.env, row.email, reset.rawToken, reset.expiresAt);
        if (!sent) console.error('[Paper Buddy Auth] Password reset email provider returned a failure response.');
      } catch {
        console.error('[Paper Buddy Auth] Password reset email delivery failed.');
      }
    }
  }

  // Identical response regardless of whether account exists — prevents user enumeration!
  return c.json({
    ok: true,
    message: emailConfigured
      ? 'If an account matches that email, password reset instructions have been sent.'
      : 'Email delivery is not configured on this server yet. Contact the administrator to complete a password reset.',
  });
});

app.post('/api/auth/reset-password', async (c) => {
  const limited = checkLimit(c, authRateBuckets, 'auth', 20, 60_000);
  if (limited) return limited;
  const body = (await c.req.json().catch(() => ({}))) as { token?: string; newPassword?: string };
  const token = (body.token || '').trim();
  const newPassword = body.newPassword || '';
  if (token.length < 10) return c.json({ error: 'Reset token is required.' }, 400);
  if (newPassword.length < 8 || newPassword.length > 128) {
    return c.json({ error: 'Password must be at least 8 characters.' }, 400);
  }

  const ok = await consumePasswordReset(c.env.DB, token, hashPassword(newPassword));
  if (!ok) return c.json({ error: 'Reset token is invalid or expired.' }, 400);
  return c.json({ ok: true, message: 'Password updated. All previous sessions have been revoked. Please sign in again.' });
});

app.patch('/api/auth/profile', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    currentPassword?: string;
    newPassword?: string;
  };
  const row = await c.env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(user.id).first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'User not found.' }, 404);

  const nextName = body.name?.trim() || String(row.name);
  if (nextName.length < 2 || nextName.length > 80) {
    return c.json({ error: 'Name must be between 2 and 80 characters.' }, 400);
  }

  let nextHash = String(row.password_hash);
  if (body.newPassword) {
    if (!body.currentPassword || !verifyPassword(body.currentPassword, nextHash)) {
      return c.json({ error: 'Current password is incorrect.' }, 400);
    }
    if (body.newPassword.length < 8 || body.newPassword.length > 128) {
      return c.json({ error: 'New password must be at least 8 characters.' }, 400);
    }
    nextHash = hashPassword(body.newPassword);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(`UPDATE users SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?`)
    .bind(nextName, nextHash, now, user.id)
    .run();

  if (body.newPassword) {
    await revokeAllUserSessions(c.env.DB, user.id);
    const fresh = await createSession(c.env.DB, user.id, c.req.header('user-agent'));
    return c.json({ user: { ...user, name: nextName, updatedAt: now }, token: fresh.token });
  }
  return c.json({ user: { ...user, name: nextName, updatedAt: now } });
});

app.delete('/api/auth/account', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  // Clean up R2 objects owned by user before cascading D1 delete
  const [filesRes, imgsRes] = await Promise.all([
    c.env.DB.prepare(`SELECT r2_key FROM uploaded_files WHERE user_id = ?`).bind(userId).all<{ r2_key: string }>(),
    c.env.DB.prepare(`SELECT r2_key FROM generated_images WHERE user_id = ?`).bind(userId).all<{ r2_key: string }>(),
  ]);
  const keys = [
    ...filesRes.results.map((r) => ({ key: r.r2_key, prefix: 'uploads' as const })),
    ...imgsRes.results.map((r) => ({ key: r.r2_key, prefix: 'images' as const })),
  ];
  try {
    for (const { key, prefix } of keys) assertR2KeyOwnership(key, userId, prefix);
  } catch {
    return c.json({ error: 'Account storage references are invalid. Contact support before retrying deletion.' }, 500);
  }
  if (keys.length > 0) {
    try {
      await resolveStorage(c.env).delete(keys.map(({ key }) => key));
    } catch (deleteError) {
      const errorType = deleteError instanceof Error ? deleteError.name : 'unknown';
      console.error(`[Paper Buddy Auth] R2 cleanup failed before account deletion (${errorType}).`);
      return c.json({ error: 'Could not remove all account files. Your account is unchanged; please retry later.' }, 502);
    }
  }
  await c.env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(userId).run();
  return c.json({ ok: true });
});

// ===========================================================================
// 3. SETTINGS, USAGE & EXPORT
// ===========================================================================
app.get('/api/settings', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  return c.json({ settings: await getUserSettingsD1(c.env, c.get('user').id) });
});

app.patch('/api/settings', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const current = await getUserSettingsD1(c.env, userId);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const now = new Date().toISOString();
  const next = {
    theme: ['light', 'dark', 'system'].includes(String(body.theme)) ? String(body.theme) : current.theme,
    language: typeof body.language === 'string' && body.language.trim() ? body.language.trim().slice(0, 40) : current.language,
    defaultModel: body.defaultModel ? sanitizeModelId(String(body.defaultModel), c.env) : current.defaultModel,
    thinkingLevel: ['minimal', 'low', 'medium', 'high'].includes(String(body.thinkingLevel))
      ? String(body.thinkingLevel)
      : current.thinkingLevel,
    systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt.slice(0, 1500) : current.systemPrompt,
    autoTitle: typeof body.autoTitle === 'boolean' ? body.autoTitle : current.autoTitle,
    sendOnEnter: typeof body.sendOnEnter === 'boolean' ? body.sendOnEnter : current.sendOnEnter,
    saveHistory: typeof body.saveHistory === 'boolean' ? body.saveHistory : current.saveHistory,
    fontSize: ['compact', 'default', 'comfortable'].includes(String(body.fontSize))
      ? String(body.fontSize)
      : current.fontSize,
  };
  await c.env.DB.prepare(
    `INSERT OR REPLACE INTO user_settings
     (user_id, theme, language, default_model, thinking_level, system_prompt, auto_title, send_on_enter, save_history, font_size, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      userId,
      next.theme,
      next.language,
      next.defaultModel,
      next.thinkingLevel,
      next.systemPrompt,
      next.autoTitle ? 1 : 0,
      next.sendOnEnter ? 1 : 0,
      next.saveHistory ? 1 : 0,
      next.fontSize,
      now,
    )
    .run();
  return c.json({ settings: { userId, ...next, updatedAt: now } });
});

app.get('/api/usage', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  return c.json({ usage: await getUsageSummaryD1(c.env, c.get('user').id) });
});

app.get('/api/export', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  const [settings, convRes, msgRes, filesRes, usage] = await Promise.all([
    getUserSettingsD1(c.env, user.id),
    c.env.DB.prepare(`SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC`)
      .bind(user.id)
      .all<Record<string, unknown>>(),
    c.env.DB.prepare(`SELECT * FROM messages WHERE user_id = ? ORDER BY created_at ASC`)
      .bind(user.id)
      .all<Record<string, unknown>>(),
    c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE user_id = ? ORDER BY created_at DESC`)
      .bind(user.id)
      .all<Record<string, unknown>>(),
    getUsageSummaryD1(c.env, user.id),
  ]);
  const msgByConv = new Map<string, ReturnType<typeof mapMessageRow>[]>();
  for (const mr of msgRes.results) {
    const dto = mapMessageRow(mr);
    const list = msgByConv.get(dto.conversationId) ?? [];
    list.push(dto);
    msgByConv.set(dto.conversationId, list);
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    user,
    settings,
    conversations: convRes.results.map((r) => {
      const conv = mapConversationRow(r);
      return { ...conv, messages: msgByConv.get(conv.id) ?? [] };
    }),
    files: filesRes.results.map(mapFileRow),
    usage,
  };
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="paper-buddy-export.json"',
    },
  });
});

// ===========================================================================
// 4. CONVERSATIONS & SHARED LINKS
// ===========================================================================
app.get('/api/conversations', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const q = c.req.query('q')?.trim().toLowerCase();
  const res = q
    ? await c.env.DB.prepare(
        `SELECT * FROM conversations WHERE user_id = ? AND (LOWER(title) LIKE ? OR LOWER(last_message_preview) LIKE ?) ORDER BY pinned DESC, updated_at DESC`,
      )
        .bind(userId, `%${q}%`, `%${q}%`)
        .all<Record<string, unknown>>()
    : await c.env.DB.prepare(
        `SELECT * FROM conversations WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC`,
      )
        .bind(userId)
        .all<Record<string, unknown>>();
  return c.json({ conversations: res.results.map(mapConversationRow) });
});

app.post('/api/conversations', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const body = (await c.req.json().catch(() => ({}))) as { title?: string; model?: string; toolId?: string };
  const settings = await getUserSettingsD1(c.env, userId);
  const id = newId('conv');
  const now = new Date().toISOString();
  const title = (body.title || 'New chat').trim().slice(0, 120) || 'New chat';
  const model = sanitizeModelId(body.model || settings.defaultModel, c.env);
  await c.env.DB.prepare(
    `INSERT INTO conversations (id, user_id, title, pinned, model, tool_id, message_count, last_message_preview, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?, 0, '', ?, ?)`,
  )
    .bind(id, userId, title, model, body.toolId || null, now, now)
    .run();
  const row = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Record<string, unknown>>();
  return c.json({ conversation: mapConversationRow(row!) }, 201);
});

app.get('/api/conversations/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);
  const msgs = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC`,
  )
    .bind(id, userId)
    .all<Record<string, unknown>>();
  return c.json({ conversation: mapConversationRow(conv), messages: msgs.results.map(mapMessageRow) });
});

app.patch('/api/conversations/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as { title?: string; pinned?: boolean; model?: string };
  const title = body.title?.trim() ? body.title.trim().slice(0, 120) : String(conv.title);
  const pinned = typeof body.pinned === 'boolean' ? (body.pinned ? 1 : 0) : Number(conv.pinned);
  const model = body.model ? sanitizeModelId(body.model, c.env) : String(conv.model);
  const now = new Date().toISOString();
  await c.env.DB.prepare(`UPDATE conversations SET title = ?, pinned = ?, model = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
    .bind(title, pinned, model, now, id, userId)
    .run();
  const updated = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Record<string, unknown>>();
  return c.json({ conversation: mapConversationRow(updated!) });
});

app.delete('/api/conversations/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`DELETE FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), c.get('user').id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return c.json({ error: 'Conversation not found.' }, 404);
  return c.json({ ok: true });
});

app.delete('/api/conversations', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  await c.env.DB.prepare(`DELETE FROM conversations WHERE user_id = ?`).bind(c.get('user').id).run();
  return c.json({ ok: true });
});

app.post('/api/conversations/:id/share', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare(`SELECT share_token FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<{ share_token: string | null }>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);
  const shareToken = conv.share_token || randomBase64Url(12);
  await c.env.DB.prepare(`UPDATE conversations SET share_token = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
    .bind(shareToken, new Date().toISOString(), id, userId)
    .run();
  return c.json({ shareToken });
});

app.delete('/api/conversations/:id/share', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`UPDATE conversations SET share_token = NULL WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), c.get('user').id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return c.json({ error: 'Conversation not found.' }, 404);
  return c.json({ ok: true });
});

app.post('/api/conversations/:id/branch', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { messageId?: string };
  if (!body.messageId) return c.json({ error: 'messageId is required.' }, 400);

  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);

  const msgs = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC`,
  )
    .bind(id, userId)
    .all<Record<string, unknown>>();
  const idx = msgs.results.findIndex((m) => String(m.id) === body.messageId);
  if (idx === -1) return c.json({ error: 'Could not branch conversation from that message.' }, 404);

  const subset = msgs.results.slice(0, idx + 1);
  const newConvId = newId('conv');
  const now = new Date().toISOString();
  const lastPreview = String(subset[subset.length - 1]?.content || '').slice(0, 120);

  const stmts = [
    c.env.DB.prepare(
      `INSERT INTO conversations (id, user_id, title, pinned, model, tool_id, branched_from_id, message_count, last_message_preview, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newConvId,
      userId,
      `${String(conv.title)} (Branch)`.slice(0, 120),
      String(conv.model),
      conv.tool_id ?? null,
      id,
      subset.length,
      lastPreview,
      now,
      now,
    ),
    ...subset.map((m) =>
      c.env.DB.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, model, tool_id, attachments_json, tokens_in, tokens_out, tokens_estimated, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        newId('msg'),
        newConvId,
        userId,
        m.role,
        m.content,
        m.model ?? null,
        m.tool_id ?? null,
        m.attachments_json ?? null,
        m.tokens_in ?? null,
        m.tokens_out ?? null,
        m.tokens_estimated ?? 1,
        m.error ?? null,
        m.created_at,
        now,
      ),
    ),
  ];
  await c.env.DB.batch(stmts);
  const newConv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ?`).bind(newConvId).first<Record<string, unknown>>();
  const newMsgs = await c.env.DB.prepare(`SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`)
    .bind(newConvId)
    .all<Record<string, unknown>>();
  return c.json({ conversation: mapConversationRow(newConv!), messages: newMsgs.results.map(mapMessageRow) }, 201);
});

app.get('/api/shared/:token', async (c) => {
  const token = c.req.param('token');
  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE share_token = ?`)
    .bind(token)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Shared conversation not found or link expired.' }, 404);
  const msgs = await c.env.DB.prepare(
    `SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`,
  )
    .bind(String(conv.id))
    .all<{ id: string; role: string; content: string; created_at: string }>();
  return c.json({
    title: String(conv.title),
    model: String(conv.model),
    updatedAt: String(conv.updated_at),
    messages: msgs.results.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at })),
  });
});

// ===========================================================================
// 5. FILE UPLOADS (R2 + magic bytes + pure-JS extraction)
// ===========================================================================
app.get('/api/files', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE user_id = ? ORDER BY created_at DESC`)
    .bind(c.get('user').id)
    .all<Record<string, unknown>>();
  return c.json({ files: res.results.map(mapFileRow) });
});

app.post('/api/files/upload', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, uploadRateBuckets, 'upload', 20, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;

  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return c.json({ error: 'No file provided.' }, 400);
  if (file.size === 0) return c.json({ error: 'Uploaded file is empty.' }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'File exceeds the 15 MB upload limit.' }, 400);

  const safeName = sanitizeFilename(file.name);
  const cls = classifyUploadedFile(safeName, file.type);
  if (!cls) {
    return c.json({ error: 'Unsupported file type. Supported: PDF, DOCX, XLSX, TXT, MD, CSV, PNG, JPG, WEBP, GIF.' }, 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!verifyMagicBytes(bytes, cls.kind, cls.normalizedMime)) {
    return c.json({ error: 'Uploaded file content does not match its extension/signature.' }, 400);
  }
  try {
    await requireCleanUpload(
      c.env.MALWARE_SCANNER
        ? ({ bytes: scanBytes, headers, signal }) => {
            const body = new Uint8Array(scanBytes.byteLength);
            body.set(scanBytes);
            return c.env.MALWARE_SCANNER!.fetch(
              new Request('https://malware-scanner.internal/v1/scan', {
                method: 'POST',
                headers,
                body: body.buffer,
                signal,
              }),
            );
          }
        : undefined,
      c.env.MALWARE_SCANNER_TOKEN,
      { bytes, filename: safeName, mimeType: cls.normalizedMime },
    );
  } catch (scanErr) {
    if (scanErr instanceof MalwareScanError) return c.json({ error: scanErr.message }, scanErr.status);
    throw scanErr;
  }

  const extraction = extractDocumentText(bytes, cls.kind);
  const fileId = newId('fil');
  const r2Key = buildUserR2Key('uploads', userId, fileId, cls.ext);
  await resolveStorage(c.env).put(r2Key, bytes, { httpMetadata: { contentType: cls.normalizedMime } });

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO uploaded_files
     (id, user_id, original_name, r2_key, mime_type, size_bytes, kind, extracted_text, summary_preview, extraction_status, extraction_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      fileId,
      userId,
      safeName,
      r2Key,
      cls.normalizedMime,
      bytes.byteLength,
      cls.kind,
      extraction.extractedText,
      extraction.summaryPreview,
      extraction.status,
      extraction.error ?? null,
      now,
    )
    .run();

  return c.json(
    {
      file: {
        id: fileId,
        userId,
        originalName: safeName,
        mimeType: cls.normalizedMime,
        sizeBytes: bytes.byteLength,
        kind: cls.kind,
        summaryPreview: extraction.summaryPreview,
        extractionStatus: extraction.status,
        extractionError: extraction.error,
        createdAt: now,
      },
    },
    201,
  );
});

app.get('/api/files/:id/content', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const row = await c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), userId)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'File not found.' }, 404);
  const r2Key = String(row.r2_key);
  try {
    assertR2KeyOwnership(r2Key, userId, 'uploads');
  } catch {
    return c.json({ error: 'Forbidden storage object.' }, 403);
  }
  const obj = await resolveStorage(c.env).get(r2Key);
  if (!obj) return c.json({ error: 'File missing in storage.' }, 404);
  return new Response(obj.body, {
    headers: {
      'Content-Type': String(row.mime_type),
      'Content-Disposition': `inline; filename="${sanitizeFilename(String(row.original_name)).replace(/"/g, '')}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

app.delete('/api/files/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(`SELECT r2_key FROM uploaded_files WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<{ r2_key: string }>();
  if (!row) return c.json({ error: 'File not found.' }, 404);
  try {
    assertR2KeyOwnership(row.r2_key, userId, 'uploads');
  } catch {
    return c.json({ error: 'Forbidden storage object.' }, 403);
  }
  try {
    await resolveStorage(c.env).delete(row.r2_key);
  } catch (deleteError) {
    const errorType = deleteError instanceof Error ? deleteError.name : 'unknown';
    console.error(`[Paper Buddy Files] R2 deletion failed (${errorType}).`);
    return c.json({ error: 'Could not delete the file from storage. Please retry later.' }, 502);
  }
  await c.env.DB.prepare(`DELETE FROM uploaded_files WHERE id = ? AND user_id = ?`).bind(id, userId).run();
  return c.json({ ok: true });
});

// ===========================================================================
// 6. STREAMING AI CHAT (Workers AI @cf/zai-org/glm-4.7-flash)
// ===========================================================================
async function runChatSseTurn(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  options: {
    userId: string;
    conversationId: string;
    history: Array<Record<string, unknown>>;
    userContent: string;
    attachedFileRows: Array<Record<string, unknown>>;
    model: string;
    toolId?: string;
    isFirstTurn: boolean;
    userMessageId: string;
  },
) {
  const settings = await getUserSettingsD1(c.env, options.userId);
  const sysParts = [(options.toolId && TOOL_INSTRUCTIONS[options.toolId]) || BASE_SYSTEM_INSTRUCTION];
  if (settings.language && settings.language !== 'English') {
    sysParts.push(
      `Default language preference is ${settings.language}, but always match the language of the user's latest message (English, Urdu script, or Roman Urdu).`,
    );
  }
  if (settings.systemPrompt.trim()) sysParts.push(settings.systemPrompt.trim());

  // Focused KB retrieval grounding: ignore stopwords and only include matches when genuinely relevant
  const qTerms = extractKbSearchTerms(options.userContent);
  if (qTerms.length > 0) {
    const like = `%${qTerms[0]}%`;
    const kbMatches = await c.env.DB.prepare(
      `SELECT book_title, chapter_name, text FROM kb_questions WHERE verification_status != 'rejected' AND (LOWER(text) LIKE ? OR LOWER(chapter_name) LIKE ? OR LOWER(subject) LIKE ?) LIMIT 3`,
    )
      .bind(like, like, like)
      .all<{ book_title: string; chapter_name: string; text: string }>();
    if (kbMatches.results.length > 0) {
      sysParts.push(
        `Optional PCTB Knowledge Base excerpts (use ONLY if directly relevant to the user's exact question and stated class/board/subject; otherwise ignore completely):\n${kbMatches.results.map((m) => `- [${m.book_title} / ${m.chapter_name}] ${m.text}`).join('\n')}`,
      );
    }
  }

  const messages: ChatTurnMessage[] = [{ role: 'system', content: sysParts.join('\n\n') }];
  for (const h of options.history.slice(-16)) {
    const role = h.role === 'assistant' ? 'assistant' : 'user';
    messages.push({ role, content: String(h.content || '') });
  }
  const fileContext = options.attachedFileRows
    .filter((f) => typeof f.extracted_text === 'string' && f.extracted_text)
    .map((f) => `\n[Attached file: ${String(f.original_name)}]\n${String(f.extracted_text).slice(0, 8000)}`)
    .join('\n');
  messages.push({ role: 'user', content: `${options.userContent}${fileContext}` });

  const stream = createWorkersAiSseStream(c.env, {
    model: options.model,
    messages,
    deepThinking: settings.thinkingLevel === 'high',
    signal: c.req.raw.signal,
    meta: {
      conversationId: options.conversationId,
      userMessageId: options.userMessageId,
      model: options.model,
      toolId: options.toolId,
    },
    onComplete: async (fullText, tokensIn, tokensOut) => {
      const msgId = newId('msg');
      const now = new Date().toISOString();
      await c.env.DB.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, model, tool_id, tokens_in, tokens_out, tokens_estimated, created_at, updated_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
        .bind(msgId, options.conversationId, options.userId, fullText, options.model, options.toolId ?? null, tokensIn, tokensOut, now, now)
        .run();

      const nextTitle =
        options.isFirstTurn && settings.autoTitle && options.userContent.trim()
          ? options.userContent.trim().slice(0, 56)
          : undefined;
      if (nextTitle) {
        await c.env.DB.prepare(
          `UPDATE conversations SET title = ?, message_count = message_count + 1, last_message_preview = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(nextTitle, fullText.slice(0, 120), now, options.conversationId)
          .run();
      } else {
        await c.env.DB.prepare(
          `UPDATE conversations SET message_count = message_count + 1, last_message_preview = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(fullText.slice(0, 120), now, options.conversationId)
          .run();
      }

      await recordUsageD1(c.env, {
        userId: options.userId,
        type: options.attachedFileRows.length > 0 ? 'file_analysis' : options.toolId && options.toolId !== 'chat' ? 'tool' : 'chat',
        model: options.model,
        tokensIn,
        tokensOut,
      });

      const [msgRow, convRow] = await Promise.all([
        c.env.DB.prepare(`SELECT * FROM messages WHERE id = ?`).bind(msgId).first<Record<string, unknown>>(),
        c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ?`).bind(options.conversationId).first<Record<string, unknown>>(),
      ]);
      return {
        message: mapMessageRow(msgRow!),
        title: nextTitle,
        conversation: convRow ? mapConversationRow(convRow) : undefined,
      };
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

app.post('/api/chat/stream', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'ai', 30, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;

  const body = (await c.req.json().catch(() => ({}))) as {
    conversationId?: string;
    message?: string;
    model?: string;
    toolId?: string;
    fileIds?: string[];
  };
  const msgText = (body.message || '').trim();
  const fileIds = Array.isArray(body.fileIds) ? body.fileIds.slice(0, 6) : [];
  const attachedRows: Array<Record<string, unknown>> = [];
  for (const fid of fileIds) {
    const f = await c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE id = ? AND user_id = ?`)
      .bind(fid, userId)
      .first<Record<string, unknown>>();
    if (f) attachedRows.push(f);
  }
  if (!msgText && attachedRows.length === 0) {
    return c.json({ error: 'Please enter a message or attach a file.' }, 400);
  }

  const settings = await getUserSettingsD1(c.env, userId);
  const model = sanitizeModelId(body.model || settings.defaultModel, c.env);
  let convId = body.conversationId;
  if (convId) {
    const owns = await c.env.DB.prepare(`SELECT id FROM conversations WHERE id = ? AND user_id = ?`)
      .bind(convId, userId)
      .first();
    if (!owns) convId = undefined;
  }
  const now = new Date().toISOString();
  if (!convId) {
    convId = newId('conv');
    await c.env.DB.prepare(
      `INSERT INTO conversations (id, user_id, title, pinned, model, tool_id, message_count, last_message_preview, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?, 0, '', ?, ?)`,
    )
      .bind(convId, userId, (msgText || 'New chat').slice(0, 56), model, body.toolId ?? null, now, now)
      .run();
  }

  const priorRes = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC`,
  )
    .bind(convId, userId)
    .all<Record<string, unknown>>();

  const userMsgId = newId('msg');
  const attachments = attachedRows.map((f) => ({
    id: String(f.id),
    originalName: String(f.original_name),
    mimeType: String(f.mime_type),
    sizeBytes: Number(f.size_bytes),
    kind: String(f.kind),
  }));
  const finalUserContent = msgText || `Analyze ${attachments.map((a) => a.originalName).join(', ')}`;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, model, tool_id, attachments_json, created_at, updated_at)
       VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?, ?)`,
    ).bind(userMsgId, convId, userId, finalUserContent, model, body.toolId ?? null, attachments.length ? JSON.stringify(attachments) : null, now, now),
    c.env.DB.prepare(
      `UPDATE conversations SET message_count = message_count + 1, last_message_preview = ?, updated_at = ? WHERE id = ?`,
    ).bind(finalUserContent.slice(0, 120), now, convId),
  ]);

  return runChatSseTurn(c, {
    userId,
    conversationId: convId,
    history: priorRes.results,
    userContent: finalUserContent,
    attachedFileRows: attachedRows,
    model,
    toolId: body.toolId,
    isFirstTurn: priorRes.results.length === 0,
    userMessageId: userMsgId,
  });
});

app.post('/api/chat/regenerate', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'ai', 30, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;
  const body = (await c.req.json().catch(() => ({}))) as {
    conversationId?: string;
    assistantMessageId?: string;
    model?: string;
  };
  if (!body.conversationId || !body.assistantMessageId) {
    return c.json({ error: 'Invalid regenerate request.' }, 400);
  }
  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(body.conversationId, userId)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);
  const all = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC`,
  )
    .bind(body.conversationId, userId)
    .all<Record<string, unknown>>();
  const targetIdx = all.results.findIndex((m) => String(m.id) === body.assistantMessageId);
  if (targetIdx === -1) return c.json({ error: 'Message not found.' }, 404);
  let userIdx = targetIdx - 1;
  while (userIdx >= 0 && all.results[userIdx].role !== 'user') userIdx--;
  if (userIdx < 0) return c.json({ error: 'No preceding user prompt found.' }, 400);

  const toDeleteIds = all.results.slice(targetIdx).map((m) => String(m.id));
  if (toDeleteIds.length > 0) {
    await c.env.DB.prepare(
      `DELETE FROM messages WHERE id IN (${toDeleteIds.map(() => '?').join(',')}) AND user_id = ?`,
    )
      .bind(...toDeleteIds, userId)
      .run();
  }
  const userMsg = all.results[userIdx];
  const attachedFileRows: Array<Record<string, unknown>> = [];
  if (typeof userMsg.attachments_json === 'string' && userMsg.attachments_json) {
    try {
      const refs = JSON.parse(userMsg.attachments_json) as Array<{ id?: string }>;
      for (const ref of refs.slice(0, 6)) {
        if (!ref?.id) continue;
        const f = await c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE id = ? AND user_id = ?`)
          .bind(ref.id, userId)
          .first<Record<string, unknown>>();
        if (f) attachedFileRows.push(f);
      }
    } catch {
      // ignore malformed historical attachments JSON
    }
  }
  return runChatSseTurn(c, {
    userId,
    conversationId: body.conversationId,
    history: all.results.slice(0, userIdx),
    userContent: String(userMsg.content),
    attachedFileRows,
    model: sanitizeModelId(body.model || String(conv.model), c.env),
    toolId: userMsg.tool_id ? String(userMsg.tool_id) : undefined,
    isFirstTurn: false,
    userMessageId: String(userMsg.id),
  });
});

app.post('/api/chat/edit', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'ai', 30, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;
  const body = (await c.req.json().catch(() => ({}))) as {
    conversationId?: string;
    messageId?: string;
    content?: string;
    model?: string;
  };
  if (!body.conversationId || !body.messageId || !body.content?.trim()) {
    return c.json({ error: 'Invalid edit request.' }, 400);
  }
  const conv = await c.env.DB.prepare(`SELECT * FROM conversations WHERE id = ? AND user_id = ?`)
    .bind(body.conversationId, userId)
    .first<Record<string, unknown>>();
  if (!conv) return c.json({ error: 'Conversation not found.' }, 404);
  const all = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC`,
  )
    .bind(body.conversationId, userId)
    .all<Record<string, unknown>>();
  const targetIdx = all.results.findIndex((m) => String(m.id) === body.messageId && m.role === 'user');
  if (targetIdx === -1) return c.json({ error: 'User message not found.' }, 404);

  const now = new Date().toISOString();
  await c.env.DB.prepare(`UPDATE messages SET content = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
    .bind(body.content.trim(), now, body.messageId, userId)
    .run();
  const afterIds = all.results.slice(targetIdx + 1).map((m) => String(m.id));
  if (afterIds.length > 0) {
    await c.env.DB.prepare(`DELETE FROM messages WHERE id IN (${afterIds.map(() => '?').join(',')}) AND user_id = ?`)
      .bind(...afterIds, userId)
      .run();
  }
  const targetMsg = all.results[targetIdx];
  const attachedFileRows: Array<Record<string, unknown>> = [];
  if (typeof targetMsg.attachments_json === 'string' && targetMsg.attachments_json) {
    try {
      const refs = JSON.parse(targetMsg.attachments_json) as Array<{ id?: string }>;
      for (const ref of refs.slice(0, 6)) {
        if (!ref?.id) continue;
        const f = await c.env.DB.prepare(`SELECT * FROM uploaded_files WHERE id = ? AND user_id = ?`)
          .bind(ref.id, userId)
          .first<Record<string, unknown>>();
        if (f) attachedFileRows.push(f);
      }
    } catch {
      // ignore malformed historical attachments JSON
    }
  }
  return runChatSseTurn(c, {
    userId,
    conversationId: body.conversationId,
    history: all.results.slice(0, targetIdx),
    userContent: body.content.trim(),
    attachedFileRows,
    model: sanitizeModelId(body.model || String(conv.model), c.env),
    toolId: conv.tool_id ? String(conv.tool_id) : undefined,
    isFirstTurn: false,
    userMessageId: body.messageId,
  });
});

// ===========================================================================
// 7. IMAGE STUDIO (Workers AI FLUX.1 Schnell -> R2)
// ===========================================================================
app.get('/api/images', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`SELECT * FROM generated_images WHERE user_id = ? ORDER BY created_at DESC`)
    .bind(c.get('user').id)
    .all<Record<string, unknown>>();
  return c.json({ images: res.results.map(mapImageRow) });
});

app.post('/api/images/generate', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'img', 15, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;

  const body = (await c.req.json().catch(() => ({}))) as { prompt?: string; aspectRatio?: string; stylePreset?: string };
  const prompt = (body.prompt || '').trim();
  if (prompt.length < 3 || prompt.length > 2000) {
    return c.json({ error: 'Please describe the image you want to create (3-2000 chars).' }, 400);
  }
  const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'].includes(String(body.aspectRatio))
    ? String(body.aspectRatio)
    : '1:1';
  const stylePreset = (body.stylePreset || 'none').trim().slice(0, 80);

  try {
    const generated = await generateImageWithWorkersAi(c.env, { prompt, aspectRatio, stylePreset });
    const ext = generated.mimeType.includes('png') ? '.png' : generated.mimeType.includes('webp') ? '.webp' : '.jpg';
    const imgId = newId('img');
    const r2Key = buildUserR2Key('images', userId, imgId, ext);
    await resolveStorage(c.env).put(r2Key, generated.bytes, { httpMetadata: { contentType: generated.mimeType } });

    const now = new Date().toISOString();
    await c.env.DB.prepare(
      `INSERT INTO generated_images (id, user_id, prompt, aspect_ratio, style_preset, model, mime_type, r2_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(imgId, userId, prompt, aspectRatio, stylePreset, generated.model, generated.mimeType, r2Key, now)
      .run();

    await recordUsageD1(c.env, {
      userId,
      type: 'image',
      model: generated.model,
      tokensIn: Math.ceil(prompt.length / 4),
      tokensOut: 0,
    });

    let binary = '';
    for (let i = 0; i < generated.bytes.length; i++) binary += String.fromCharCode(generated.bytes[i]);
    const dataUrl = `data:${generated.mimeType};base64,${btoa(binary)}`;

    return c.json(
      {
        image: { id: imgId, userId, prompt, aspectRatio, stylePreset, model: generated.model, mimeType: generated.mimeType, createdAt: now },
        dataUrl,
      },
      201,
    );
  } catch (genErr) {
    return c.json({ error: genErr instanceof Error ? genErr.message : 'Image generation failed.' }, 502);
  }
});

app.get('/api/images/:id/file', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const row = await c.env.DB.prepare(`SELECT * FROM generated_images WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), userId)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Image not found.' }, 404);
  const r2Key = String(row.r2_key);
  try {
    assertR2KeyOwnership(r2Key, userId, 'images');
  } catch {
    return c.json({ error: 'Forbidden storage object.' }, 403);
  }
  const obj = await resolveStorage(c.env).get(r2Key);
  if (!obj) return c.json({ error: 'Image missing in storage.' }, 404);
  return new Response(obj.body, {
    headers: { 'Content-Type': String(row.mime_type), 'X-Content-Type-Options': 'nosniff' },
  });
});

app.delete('/api/images/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(`SELECT r2_key FROM generated_images WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<{ r2_key: string }>();
  if (!row) return c.json({ error: 'Image not found.' }, 404);
  try {
    assertR2KeyOwnership(row.r2_key, userId, 'images');
  } catch {
    return c.json({ error: 'Forbidden storage object.' }, 403);
  }
  try {
    await resolveStorage(c.env).delete(row.r2_key);
  } catch (deleteError) {
    const errorType = deleteError instanceof Error ? deleteError.name : 'unknown';
    console.error(`[Paper Buddy Images] R2 deletion failed (${errorType}).`);
    return c.json({ error: 'Could not delete the image from storage. Please retry later.' }, 502);
  }
  await c.env.DB.prepare(`DELETE FROM generated_images WHERE id = ? AND user_id = ?`).bind(id, userId).run();
  return c.json({ ok: true });
});

// ===========================================================================
// 8. EXAM PAPER GENERATION & ENHANCEMENT (KB-Grounded + Workers AI)
// ===========================================================================
app.post('/api/papers/generate', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'paper', 20, 60_000);
  if (limited) return limited;
  const userId = c.get('user').id;

  const body = (await c.req.json().catch(() => ({}))) as {
    className?: string;
    subject?: string;
    board?: string;
    medium?: 'English' | 'Urdu';
    examTitle?: string;
    bookId?: string;
    chapters?: string[];
    duration?: string;
    difficulty?: string;
    model?: string;
    useKnowledgeBase?: boolean;
    includeAiGenerated?: boolean;
    questionTypes?: Array<{ type: string; count: number; marksEach: number; optionalCount?: number }>;
  };

  if (!body.className || !body.subject || !body.board || !body.examTitle || !body.questionTypes?.length) {
    return c.json({ error: 'Invalid paper blueprint.' }, 400);
  }

  try {
    const kbMatches =
      body.useKnowledgeBase !== false
        ? await listKbQuestions(c.env.DB, {
            className: body.className,
            subject: body.subject,
            board: body.board,
            bookId: body.bookId,
            includeAiGenerated: body.includeAiGenerated !== false,
            limit: 120,
          })
        : { questions: [], total: 0, answersByQuestionId: {} };

    const sections: Array<Record<string, unknown>> = [];
    const missingTypes: string[] = [];
    let kbMatchedCount = 0;
    let origCount = 0;
    let aiKbCount = 0;

    for (let si = 0; si < body.questionTypes.length; si++) {
      const qt = body.questionTypes[si];
      const pool = kbMatches.questions.filter((q) => q.type === qt.type);
      const picked = pool.slice(0, qt.count);
      if (picked.length < qt.count) missingTypes.push(`${qt.type}:${qt.count - picked.length}`);
      kbMatchedCount += picked.length;
      origCount += picked.filter((q) => q.origin === 'original').length;
      aiKbCount += picked.filter((q) => q.origin === 'ai_generated').length;

      sections.push({
        id: newId('sec'),
        title: `Section ${String.fromCharCode(65 + si)} — ${qt.type.toUpperCase()}`,
        type: qt.type,
        instructions: qt.type === 'mcq' ? 'Choose the correct option.' : `Attempt ${qt.optionalCount ? qt.count - qt.optionalCount : 'all'} questions.`,
        questions: picked.map((q) => {
          const ans = kbMatches.answersByQuestionId[q.id];
          return {
            id: newId('q'),
            type: q.type,
            text: q.text,
            options: q.options,
            correctAnswer: ans?.correctAnswer,
            answerNotes: ans?.explanation,
            markingPoints: ans?.markingPoints,
            marks: qt.marksEach,
            difficulty: q.difficulty,
            chapter: q.chapterName,
            sourceType: q.origin,
            sourceBook: q.bookTitle,
            sourcePage: q.sourcePage,
          };
        }),
      });
    }

    let modelUsed = sanitizeModelId(body.model, c.env);
    let aiGapFilledCount = 0;

    if (missingTypes.length > 0 && c.env.AI) {
      const prompt = `Create Pakistani board exam questions for Class ${body.className}, ${body.subject} (${body.board} Board, Medium: ${body.medium || 'English'}, Difficulty: ${body.difficulty || 'Mixed'}, Chapters: ${(body.chapters || []).join(', ')}).
Generate strictly valid JSON matching:
{ "sections": [ { "type": "mcq|short|long|fill_blank|true_false|numerical", "questions": [ { "text": "...", "options": ["A","B","C","D"], "correctAnswer": "...", "answerNotes": "...", "difficulty": "Medium" } ] } ] }
Required counts: ${missingTypes.join(', ')}. Output JSON ONLY.`;
      const aiRes = await runWorkersAiText(c.env, modelUsed, [
        { role: 'system', content: 'You are an expert Pakistani board exam setter. Return strictly valid JSON.' },
        { role: 'user', content: prompt },
      ]);
      modelUsed = aiRes.model;
      const parsed = extractJsonFromAiText<{
        sections?: Array<{ type?: string; questions?: Array<Record<string, unknown>> }>;
      }>(aiRes.text);

      for (const aiSec of parsed.sections || []) {
        const target = sections.find((s) => s.type === aiSec.type);
        const qtCfg = body.questionTypes.find((q) => q.type === aiSec.type);
        if (!target || !qtCfg) continue;
        const arr = target.questions as Array<Record<string, unknown>>;
        for (const aq of aiSec.questions || []) {
          if (arr.length >= qtCfg.count) break;
          if (!aq.text) continue;
          arr.push({
            id: newId('q'),
            type: aiSec.type,
            text: String(aq.text),
            options: Array.isArray(aq.options) ? aq.options.map(String) : undefined,
            correctAnswer: aq.correctAnswer ? String(aq.correctAnswer) : undefined,
            answerNotes: aq.answerNotes ? String(aq.answerNotes) : undefined,
            marks: qtCfg.marksEach,
            difficulty: String(aq.difficulty || body.difficulty || 'Medium'),
            chapter: (body.chapters || [])[0] || '',
            sourceType: 'ai_gap_fill',
          });
          aiGapFilledCount++;
        }
      }
      await recordUsageD1(c.env, {
        userId,
        type: 'tool',
        model: aiRes.model,
        tokensIn: aiRes.tokensIn,
        tokensOut: aiRes.tokensOut,
      });
    } else if (missingTypes.length > 0 && !c.env.AI) {
      return c.json(
        { error: 'Workers AI binding (env.AI) is not configured and the Knowledge Base did not have enough matching questions.' },
        503,
      );
    }

    return c.json({
      sections,
      model: modelUsed,
      kbMetadata: {
        usedKnowledgeBase: kbMatchedCount > 0,
        kbMatchedCount,
        originalTextbookCount: origCount,
        aiKbCount,
        aiGapFilledCount,
        syllabusCoverage: body.chapters || [],
        missingTypesFilledByAi: missingTypes,
      },
    });
  } catch (err2) {
    return c.json({ error: err2 instanceof Error ? err2.message : 'Paper generation failed.' }, 502);
  }
});

app.post('/api/papers/enhance-question', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, aiRateBuckets, 'enhance', 25, 60_000);
  if (limited) return limited;
  const body = (await c.req.json().catch(() => ({}))) as {
    mode?: 'regenerate' | 'answer_key' | 'classify';
    className?: string;
    subject?: string;
    board?: string;
    medium?: string;
    type?: string;
    marks?: number;
    currentText?: string;
    options?: string[];
    model?: string;
  };
  if (!body.mode || !body.currentText?.trim()) return c.json({ error: 'Invalid question enhancement request.' }, 400);

  try {
    const prompt =
      body.mode === 'regenerate'
        ? `Rewrite this ${body.subject} (${body.className}, ${body.medium}) ${body.type} question into a fresh board-standard question. Return JSON: {"text":"...","options":["..."],"correctAnswer":"...","answerNotes":"..."}\nOriginal: ${body.currentText}`
        : body.mode === 'answer_key'
          ? `Provide an accurate Pakistani board answer key and marking rubric as JSON: {"correctAnswer":"...","answerNotes":"...","markingPoints":["..."]}\nQuestion: ${body.currentText}`
          : `Classify difficulty and Bloom's taxonomy level as JSON: {"difficulty":"Easy|Medium|Hard","bloomLevel":"Remember|Understand|Apply|Analyze"}\nQuestion: ${body.currentText}`;

    const ai = await runWorkersAiText(c.env, sanitizeModelId(body.model, c.env), [
      { role: 'system', content: 'Return strictly valid JSON only.' },
      { role: 'user', content: prompt },
    ]);
    const parsed = extractJsonFromAiText<Record<string, unknown>>(ai.text);
    await recordUsageD1(c.env, {
      userId: c.get('user').id,
      type: 'tool',
      model: ai.model,
      tokensIn: ai.tokensIn,
      tokensOut: ai.tokensOut,
    });
    return c.json({ ...parsed, model: ai.model, tokensIn: ai.tokensIn, tokensOut: ai.tokensOut });
  } catch (err2) {
    return c.json({ error: err2 instanceof Error ? err2.message : 'Question enhancement failed.' }, 502);
  }
});

// ===========================================================================
// 9. OPTIONAL D1 SYNC FOR SAVED PAPERS, QUESTION BANK & SCHOOL SETTINGS
// ===========================================================================
app.get('/api/papers', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const { results } = await c.env.DB.prepare(`SELECT * FROM saved_papers WHERE user_id = ? ORDER BY updated_at DESC`)
    .bind(c.get('user').id)
    .all<Record<string, unknown>>();
  return c.json({
    papers: results.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      className: String(r.class_name),
      subject: String(r.subject),
      board: String(r.board),
      medium: String(r.medium),
      data: JSON.parse(String(r.payload_json)),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
  });
});

app.post('/api/papers', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim().slice(0, 80) : newId('ppr');
  const now = new Date().toISOString();
  const existing = await c.env.DB.prepare(`SELECT user_id, created_at FROM saved_papers WHERE id = ?`)
    .bind(id)
    .first<{ user_id: string; created_at: string }>();
  if (existing && existing.user_id !== userId) {
    return c.json({ error: 'A paper with this ID belongs to another account.' }, 409);
  }
  if (existing) {
    await c.env.DB.prepare(
      `UPDATE saved_papers SET title = ?, class_name = ?, subject = ?, board = ?, medium = ?, payload_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
      .bind(
        String(body.title || 'Untitled Paper').slice(0, 180),
        String(body.className || 'Class 9').slice(0, 40),
        String(body.subject || 'General').slice(0, 60),
        String(body.board || 'Punjab').slice(0, 40),
        String(body.medium || 'English').slice(0, 20),
        JSON.stringify(body),
        now,
        id,
        userId,
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO saved_papers (id, user_id, title, class_name, subject, board, medium, payload_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        userId,
        String(body.title || 'Untitled Paper').slice(0, 180),
        String(body.className || 'Class 9').slice(0, 40),
        String(body.subject || 'General').slice(0, 60),
        String(body.board || 'Punjab').slice(0, 40),
        String(body.medium || 'English').slice(0, 20),
        JSON.stringify(body),
        now,
        now,
      )
      .run();
  }
  const saved = await c.env.DB.prepare(
    `INSERT INTO saved_papers (id, user_id, title, class_name, subject, board, medium, payload_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM saved_papers WHERE id = ? AND user_id = ?), ?), ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       class_name = excluded.class_name,
       subject = excluded.subject,
       board = excluded.board,
       medium = excluded.medium,
       payload_json = excluded.payload_json,
       updated_at = excluded.updated_at
     WHERE saved_papers.user_id = excluded.user_id`,
  )
    .bind(
      id,
      userId,
      String(body.title || 'Untitled Paper').slice(0, 180),
      String(body.className || 'Class 9').slice(0, 40),
      String(body.subject || 'General').slice(0, 60),
      String(body.board || 'Punjab').slice(0, 40),
      String(body.medium || 'English').slice(0, 20),
      JSON.stringify(body),
      id,
      userId,
      now,
      now,
    )
    .run();
  if ((saved.meta?.changes ?? 0) === 0) return c.json({ error: 'Paper ID is already in use.' }, 409);
  return c.json({ id, ok: true, updatedAt: now }, 201);
});

app.delete('/api/papers/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`DELETE FROM saved_papers WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), c.get('user').id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return c.json({ error: 'Paper not found.' }, 404);
  return c.json({ ok: true });
});

app.get('/api/question-bank', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const { results } = await c.env.DB.prepare(`SELECT * FROM question_bank_items WHERE user_id = ? ORDER BY updated_at DESC`)
    .bind(c.get('user').id)
    .all<Record<string, unknown>>();
  return c.json({ items: results.map((r) => JSON.parse(String(r.payload_json))) });
});

app.post('/api/question-bank', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const userId = c.get('user').id;
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim().slice(0, 80) : newId('qbi');
  const now = new Date().toISOString();
  const existing = await c.env.DB.prepare(`SELECT user_id FROM question_bank_items WHERE id = ?`)
    .bind(id)
    .first<{ user_id: string }>();
  if (existing && existing.user_id !== userId) {
    return c.json({ error: 'A question-bank item with this ID belongs to another account.' }, 409);
  }
  if (existing) {
    await c.env.DB.prepare(
      `UPDATE question_bank_items SET class_name = ?, subject = ?, board = ?, type = ?, difficulty = ?, payload_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
      .bind(
        String(body.className || 'Class 9'),
        String(body.subject || 'General'),
        String(body.board || 'Punjab'),
        String(body.type || 'short'),
        String(body.difficulty || 'Medium'),
        JSON.stringify({ ...body, id }),
        now,
        id,
        userId,
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO question_bank_items (id, user_id, class_name, subject, board, type, difficulty, payload_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        userId,
        String(body.className || 'Class 9'),
        String(body.subject || 'General'),
        String(body.board || 'Punjab'),
        String(body.type || 'short'),
        String(body.difficulty || 'Medium'),
        JSON.stringify({ ...body, id }),
        now,
        now,
      )
      .run();
  }
  const saved = await c.env.DB.prepare(
    `INSERT INTO question_bank_items (id, user_id, class_name, subject, board, type, difficulty, payload_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM question_bank_items WHERE id = ? AND user_id = ?), ?), ?)
     ON CONFLICT(id) DO UPDATE SET
       class_name = excluded.class_name,
       subject = excluded.subject,
       board = excluded.board,
       type = excluded.type,
       difficulty = excluded.difficulty,
       payload_json = excluded.payload_json,
       updated_at = excluded.updated_at
     WHERE question_bank_items.user_id = excluded.user_id`,
  )
    .bind(
      id,
      userId,
      String(body.className || 'Class 9'),
      String(body.subject || 'General'),
      String(body.board || 'Punjab'),
      String(body.type || 'short'),
      String(body.difficulty || 'Medium'),
      JSON.stringify({ ...body, id }),
      id,
      userId,
      now,
      now,
    )
    .run();
  if ((saved.meta?.changes ?? 0) === 0) return c.json({ error: 'Question bank item ID is already in use.' }, 409);
  return c.json({ id, ok: true }, 201);
});

app.delete('/api/question-bank/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const res = await c.env.DB.prepare(`DELETE FROM question_bank_items WHERE id = ? AND user_id = ?`)
    .bind(c.req.param('id'), c.get('user').id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return c.json({ error: 'Question bank item not found.' }, 404);
  return c.json({ ok: true });
});

app.get('/api/school-settings', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const row = await c.env.DB.prepare(`SELECT payload_json, updated_at FROM school_settings WHERE user_id = ?`)
    .bind(c.get('user').id)
    .first<{ payload_json: string; updated_at: string }>();
  return c.json({ settings: row ? JSON.parse(row.payload_json) : null, updatedAt: row?.updated_at });
});

app.put('/api/school-settings', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT OR REPLACE INTO school_settings (user_id, payload_json, updated_at) VALUES (?, ?, ?)`,
  )
    .bind(c.get('user').id, JSON.stringify(body), now)
    .run();
  return c.json({ ok: true, settings: body, updatedAt: now });
});

// ===========================================================================
// 9B. PAKISTANI TEXTBOOK LEARNING SYSTEM (Board -> Class -> Subject -> Book -> Chapter)
// ===========================================================================
export const SUPPORTED_EDUCATION_BOARDS = [
  { id: 'Punjab', label: 'Punjab Boards (PCTB)', matchPrefix: 'punjab' },
  { id: 'Federal', label: 'Federal Board (FBISE)', matchPrefix: 'federal' },
  { id: 'Sindh', label: 'Sindh Boards (STBB)', matchPrefix: 'sindh' },
  { id: 'KPK', label: 'KPK Boards (KPTBB)', matchPrefix: 'kpk' },
  { id: 'Balochistan', label: 'Balochistan Board (BTBB)', matchPrefix: 'balochistan' },
  { id: 'AJK', label: 'AJK Board', matchPrefix: 'ajk' },
  { id: 'Cambridge', label: 'Cambridge O/A Levels', matchPrefix: 'cambridge' },
] as const;

export const SUPPORTED_CLASSES = Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`);

app.get('/api/textbooks/boards', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT LOWER(board) AS board_key, COUNT(*) AS books_count, SUM(CASE WHEN ready_for_ai = 1 THEN 1 ELSE 0 END) AS ready_books_count
     FROM kb_books GROUP BY LOWER(board)`,
  ).all<{ board_key: string; books_count: number; ready_books_count: number }>();

  const countMap = new Map<string, { books: number; ready: number }>();
  for (const r of rows.results) {
    countMap.set(r.board_key, { books: Number(r.books_count || 0), ready: Number(r.ready_books_count || 0) });
  }

  const boards = SUPPORTED_EDUCATION_BOARDS.map((b) => {
    let booksCount = 0;
    let readyBooksCount = 0;
    for (const [key, val] of countMap.entries()) {
      if (key.includes(b.matchPrefix)) {
        booksCount += val.books;
        readyBooksCount += val.ready;
      }
    }
    return {
      id: b.id,
      label: b.label,
      booksCount,
      readyBooksCount,
      status: readyBooksCount > 0 ? 'verified' : booksCount > 0 ? 'catalogued' : 'pending_import',
    };
  });

  return c.json({ boards, classes: SUPPORTED_CLASSES });
});

app.get('/api/textbooks/lookup', async (c) => {
  const className = (c.req.query('className') || '').trim();
  const subject = (c.req.query('subject') || '').trim();
  const board = (c.req.query('board') || '').trim();
  const chapterQuery = (c.req.query('chapter') || '').trim();

  if (!className) {
    return c.json({ found: false, needsInfo: ['class'], prompt: 'Which class are you in (1–12)?', classes: SUPPORTED_CLASSES });
  }

  const classFilter = className.toLowerCase().startsWith('class') ? className : `Class ${className}`;

  if (!subject) {
    const subjRows = await c.env.DB.prepare(
      `SELECT DISTINCT subject FROM kb_books WHERE LOWER(class_name) = LOWER(?) ${board ? 'AND LOWER(board) LIKE ?' : ''} ORDER BY subject ASC`,
    )
      .bind(...(board ? [classFilter, `%${board.toLowerCase()}%`] : [classFilter]))
      .all<{ subject: string }>();
    return c.json({
      found: false,
      needsInfo: ['subject'],
      prompt: 'Which subject?',
      className: classFilter,
      availableSubjects: subjRows.results.map((r) => r.subject),
    });
  }

  const bookRows = await c.env.DB.prepare(
    `SELECT id, board, class_name, subject, title, edition, medium, session, source_url, status, ready_for_ai, chapters_count, verified_at
     FROM kb_books
     WHERE LOWER(class_name) = LOWER(?) AND LOWER(subject) LIKE ? ${board ? 'AND LOWER(board) LIKE ?' : ''}
     ORDER BY ready_for_ai DESC, chapters_count DESC, title ASC`,
  )
    .bind(...(board ? [classFilter, `%${subject.toLowerCase()}%`, `%${board.toLowerCase()}%`] : [classFilter, `%${subject.toLowerCase()}%`]))
    .all<{
      id: string;
      board: string;
      class_name: string;
      subject: string;
      title: string;
      edition: string;
      medium: string;
      session: string;
      source_url: string;
      status: string;
      ready_for_ai: number;
      chapters_count: number;
      verified_at: string | null;
    }>();

  if (!chapterQuery) {
    if (bookRows.results.length === 0) {
      return c.json({
        found: false,
        needsInfo: ['chapter'],
        prompt: 'Which chapter name or number?',
        className: classFilter,
        subject,
        books: [],
        availableChapters: [],
        honestMessage: `No verified textbook for ${classFilter} ${subject}${board ? ` (${board})` : ''} is imported yet.`,
      });
    }
    const chRows = await c.env.DB.prepare(
      `SELECT id, book_id, number, title, start_page, end_page FROM kb_chapters WHERE book_id = ? ORDER BY number ASC`,
    )
      .bind(bookRows.results[0].id)
      .all<{ id: string; book_id: string; number: number; title: string; start_page: number; end_page: number }>();
    return c.json({
      found: false,
      needsInfo: ['chapter'],
      prompt: 'Which chapter name or number?',
      className: classFilter,
      subject,
      books: bookRows.results,
      availableChapters: chRows.results,
    });
  }

  if (bookRows.results.length === 0) {
    return c.json({
      found: false,
      needsInfo: [],
      honestMessage: `The textbook for ${classFilter} ${subject}${board ? ` (${board})` : ''} is not yet imported in Paper Buddy's verified database. No textbook content will be invented.`,
    });
  }

  const chNumMatch = chapterQuery.match(/\d+/);
  const chNum = chNumMatch ? Number(chNumMatch[0]) : -1;
  let matchedBook = bookRows.results[0];
  let matchedChapter: {
    id: string;
    book_id: string;
    number: number;
    title: string;
    start_page: number;
    end_page: number;
    summary: string;
    key_topics_json: string;
    extracted_text: string;
    word_count: number;
    status: string;
  } | null = null;

  for (const b of bookRows.results) {
    const ch = await c.env.DB.prepare(
      `SELECT id, book_id, number, title, start_page, end_page, summary, key_topics_json, extracted_text, word_count, status
       FROM kb_chapters
       WHERE book_id = ? AND (LOWER(title) LIKE ? OR (? >= 0 AND number = ?))
       LIMIT 1`,
    )
      .bind(b.id, `%${chapterQuery.toLowerCase()}%`, chNum, chNum)
      .first<typeof matchedChapter>();
    if (ch) {
      matchedBook = b;
      matchedChapter = ch;
      break;
    }
  }

  if (!matchedChapter) {
    return c.json({
      found: false,
      needsInfo: [],
      book: {
        id: matchedBook.id,
        board: matchedBook.board,
        className: matchedBook.class_name,
        subject: matchedBook.subject,
        title: matchedBook.title,
        edition: matchedBook.edition,
        session: matchedBook.session,
        sourceUrl: matchedBook.source_url,
      },
      honestMessage: `Chapter "${chapterQuery}" for ${classFilter} ${subject} is not yet imported in Paper Buddy's verified database. No textbook content will be invented.`,
    });
  }

  const qRows = await c.env.DB.prepare(
    `SELECT q.id, q.type, q.text, q.options_json, q.marks, q.difficulty, q.source_page, q.original_number, q.origin, q.verification_status,
            a.correct_answer, a.explanation, a.origin AS answer_origin, a.verification_status AS answer_verification_status
     FROM kb_questions q
     LEFT JOIN kb_answers a ON a.question_id = q.id
     WHERE q.chapter_id = ? AND q.verification_status != 'rejected'
     ORDER BY q.source_page ASC, q.id ASC`,
  )
    .bind(matchedChapter.id)
    .all<{
      id: string;
      type: string;
      text: string;
      options_json: string | null;
      marks: number;
      difficulty: string;
      source_page: number;
      original_number: string | null;
      origin: string;
      verification_status: string;
      correct_answer: string | null;
      explanation: string | null;
      answer_origin: string | null;
      answer_verification_status: string | null;
    }>();

  const items = qRows.results.map((q) => ({
    id: q.id,
    type: q.type,
    text: q.text,
    options: q.options_json ? JSON.parse(q.options_json) : undefined,
    marks: q.marks,
    difficulty: q.difficulty,
    sourcePage: q.source_page,
    originalNumber: q.original_number,
    origin: q.origin,
    verificationStatus: q.verification_status,
    answer: q.correct_answer
      ? {
          correctAnswer: q.correct_answer,
          explanation: q.explanation || '',
          origin: q.answer_origin || 'ai_suggested',
          verificationStatus: q.answer_verification_status || 'needs_review',
        }
      : null,
  }));

  const byType = (re: RegExp) => items.filter((i) => re.test(i.type.toLowerCase()));
  const keyTopics = matchedChapter.key_topics_json ? JSON.parse(matchedChapter.key_topics_json) : [];

  const transRows = await c.env.DB.prepare(
    `SELECT paragraph_number, source_text, urdu_translation, origin, verification_status, source_page
     FROM kb_chapter_translations
     WHERE chapter_id = ? AND verification_status != 'rejected'
     ORDER BY paragraph_number ASC`,
  )
    .bind(matchedChapter.id)
    .all<{
      paragraph_number: number;
      source_text: string;
      urdu_translation: string;
      origin: string;
      verification_status: string;
      source_page: number | null;
    }>();

  const vocabRows = await c.env.DB.prepare(
    `SELECT word, urdu_meaning, english_meaning, synonyms_json, antonyms_json, origin, verification_status, source_page
     FROM kb_chapter_vocabulary
     WHERE chapter_id = ? AND verification_status != 'rejected'
     ORDER BY word ASC`,
  )
    .bind(matchedChapter.id)
    .all<{
      word: string;
      urdu_meaning: string;
      english_meaning: string;
      synonyms_json: string;
      antonyms_json: string;
      origin: string;
      verification_status: string;
      source_page: number | null;
    }>();

  const questionVocab = byType(/vocab|word|meaning|synonym|antonym/);
  const dbVocab = vocabRows.results.map((v) => ({
    word: v.word,
    urduMeaning: v.urdu_meaning,
    englishMeaning: v.english_meaning,
    synonyms: JSON.parse(v.synonyms_json || '[]'),
    antonyms: JSON.parse(v.antonyms_json || '[]'),
    origin: v.origin,
    verificationStatus: v.verification_status,
    sourcePage: v.source_page,
  }));

  return c.json({
    found: true,
    metadata: {
      board: matchedBook.board,
      className: matchedBook.class_name,
      subject: matchedBook.subject,
      bookTitle: matchedBook.title,
      edition: matchedBook.edition,
      medium: matchedBook.medium,
      academicYear: matchedBook.session,
      sourceUrl: matchedBook.source_url,
      verifiedAt: matchedBook.verified_at,
    },
    chapter: {
      id: matchedChapter.id,
      number: matchedChapter.number,
      title: matchedChapter.title,
      pageRange: `${matchedChapter.start_page}-${matchedChapter.end_page}`,
      wordCount: matchedChapter.word_count,
    },
    sections: {
      completeChapter: {
        available: Boolean(matchedChapter.extracted_text.trim()),
        summary: matchedChapter.summary,
        keyTopics,
        content: matchedChapter.extracted_text,
      },
      urduTranslation:
        transRows.results.length > 0
          ? {
              available: true,
              paragraphs: transRows.results.map((t) => ({
                paragraphNumber: t.paragraph_number,
                sourceText: t.source_text,
                urduTranslation: t.urdu_translation,
                origin: t.origin,
                verificationStatus: t.verification_status,
                sourcePage: t.source_page,
              })),
            }
          : { available: false, paragraphs: [], note: 'Verified Urdu translation not yet imported for this chapter.' },
      shortQuestions: byType(/short/),
      longQuestions: byType(/long|essay|descriptive/),
      mcqs: byType(/mcq|multiple/),
      fillInTheBlanks: byType(/blank|fill/),
      vocabulary: [...dbVocab, ...questionVocab],
      grammar: byType(/grammar|tense|sentence|speech/),
      solvedExercises: items.filter((i) => i.answer?.origin === 'textbook_verified'),
      practiceTest: items,
    },
  });
});

app.post('/api/kb/chapters/:chapterId/translations', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  if (user.role !== 'admin') return c.json({ error: 'Admin access required.' }, 403);

  const chapterId = c.req.param('chapterId');
  const ch = await c.env.DB.prepare(`SELECT id, book_id FROM kb_chapters WHERE id = ?`)
    .bind(chapterId)
    .first<{ id: string; book_id: string }>();
  if (!ch) return c.json({ error: 'Chapter not found.' }, 404);

  const body = (await c.req.json()) as {
    paragraphNumber?: number;
    sourceText?: string;
    urduTranslation?: string;
    origin?: string;
    verificationStatus?: string;
    sourcePage?: number | null;
  };
  const paragraphNumber = Number(body.paragraphNumber);
  const urduTranslation = String(body.urduTranslation || '').trim();
  if (!Number.isInteger(paragraphNumber) || paragraphNumber < 1 || !urduTranslation) {
    return c.json({ error: 'paragraphNumber (>= 1) and urduTranslation are required.' }, 400);
  }
  const origin = body.origin === 'human_verified' ? 'human_verified' : 'ai_generated';
  const verificationStatus =
    body.verificationStatus === 'verified' || body.verificationStatus === 'rejected'
      ? body.verificationStatus
      : 'needs_review';
  const now = new Date().toISOString();
  const id = newId('ktr');

  await c.env.DB.prepare(
    `INSERT INTO kb_chapter_translations
       (id, chapter_id, book_id, paragraph_number, source_text, urdu_translation, origin, verification_status, source_page, reviewer_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (chapter_id, paragraph_number) DO UPDATE SET
       source_text = excluded.source_text,
       urdu_translation = excluded.urdu_translation,
       origin = excluded.origin,
       verification_status = excluded.verification_status,
       source_page = excluded.source_page,
       reviewer_id = excluded.reviewer_id,
       updated_at = excluded.updated_at`,
  )
    .bind(
      id,
      ch.id,
      ch.book_id,
      paragraphNumber,
      String(body.sourceText || '').trim(),
      urduTranslation,
      origin,
      verificationStatus,
      typeof body.sourcePage === 'number' ? body.sourcePage : null,
      user.id,
      now,
      now,
    )
    .run();

  return c.json({ ok: true, chapterId: ch.id, paragraphNumber, origin, verificationStatus }, 201);
});

app.post('/api/kb/chapters/:chapterId/vocabulary', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  if (user.role !== 'admin') return c.json({ error: 'Admin access required.' }, 403);

  const chapterId = c.req.param('chapterId');
  const ch = await c.env.DB.prepare(`SELECT id, book_id FROM kb_chapters WHERE id = ?`)
    .bind(chapterId)
    .first<{ id: string; book_id: string }>();
  if (!ch) return c.json({ error: 'Chapter not found.' }, 404);

  const body = (await c.req.json()) as {
    word?: string;
    urduMeaning?: string;
    englishMeaning?: string;
    synonyms?: string[];
    antonyms?: string[];
    origin?: string;
    verificationStatus?: string;
    sourcePage?: number | null;
  };
  const word = String(body.word || '').trim();
  const urduMeaning = String(body.urduMeaning || '').trim();
  if (!word || !urduMeaning) {
    return c.json({ error: 'word and urduMeaning are required.' }, 400);
  }
  const origin = body.origin === 'textbook_verified' ? 'textbook_verified' : 'ai_suggested';
  const verificationStatus =
    body.verificationStatus === 'verified' || body.verificationStatus === 'rejected'
      ? body.verificationStatus
      : 'needs_review';
  const now = new Date().toISOString();
  const id = newId('kvoc');

  await c.env.DB.prepare(
    `INSERT INTO kb_chapter_vocabulary
       (id, chapter_id, book_id, word, urdu_meaning, english_meaning, synonyms_json, antonyms_json, origin, verification_status, source_page, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (chapter_id, word) DO UPDATE SET
       urdu_meaning = excluded.urdu_meaning,
       english_meaning = excluded.english_meaning,
       synonyms_json = excluded.synonyms_json,
       antonyms_json = excluded.antonyms_json,
       origin = excluded.origin,
       verification_status = excluded.verification_status,
       source_page = excluded.source_page,
       updated_at = excluded.updated_at`,
  )
    .bind(
      id,
      ch.id,
      ch.book_id,
      word,
      urduMeaning,
      String(body.englishMeaning || '').trim(),
      JSON.stringify(Array.isArray(body.synonyms) ? body.synonyms : []),
      JSON.stringify(Array.isArray(body.antonyms) ? body.antonyms : []),
      origin,
      verificationStatus,
      typeof body.sourcePage === 'number' ? body.sourcePage : null,
      now,
      now,
    )
    .run();

  return c.json({ ok: true, chapterId: ch.id, word, origin, verificationStatus }, 201);
});

app.get('/api/past-papers', async (c) => {
  const board = (c.req.query('board') || '').trim();
  const className = (c.req.query('className') || '').trim();
  const subject = (c.req.query('subject') || '').trim();
  const year = Number(c.req.query('year') || 0);
  const q = (c.req.query('q') || '').trim();

  const where: string[] = [`verification_status != 'rejected'`];
  const params: Array<string | number> = [];
  if (board) {
    where.push(`LOWER(board) LIKE ?`);
    params.push(`%${board.toLowerCase()}%`);
  }
  if (className) {
    const cf = className.toLowerCase().startsWith('class') ? className : `Class ${className}`;
    where.push(`LOWER(class_name) = LOWER(?)`);
    params.push(cf);
  }
  if (subject) {
    where.push(`LOWER(subject) LIKE ?`);
    params.push(`%${subject.toLowerCase()}%`);
  }
  if (Number.isInteger(year) && year > 1990) {
    where.push(`exam_year = ?`);
    params.push(year);
  }
  if (q) {
    where.push(`LOWER(question_text) LIKE ?`);
    params.push(`%${q.toLowerCase()}%`);
  }

  const rows = await c.env.DB.prepare(
    `SELECT id, board, class_name, subject, exam_year, session_type, paper_type, exam_group, question_text, marks, source_url, source_page, origin, verification_status
     FROM kb_past_papers
     WHERE ${where.join(' AND ')}
     ORDER BY exam_year DESC, id ASC
     LIMIT 100`,
  )
    .bind(...params)
    .all();

  return c.json({
    items: rows.results,
    total: rows.results.length,
    note: rows.results.length === 0 ? 'No matching verified past-paper questions are imported yet.' : undefined,
  });
});

app.post('/api/kb/past-papers', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  if (user.role !== 'admin') return c.json({ error: 'Admin access required.' }, 403);

  const body = (await c.req.json()) as {
    board?: string;
    className?: string;
    subject?: string;
    examYear?: number;
    sessionType?: string;
    paperType?: string;
    examGroup?: string;
    questionText?: string;
    marks?: number;
    sourceUrl?: string;
    sourcePage?: number | null;
    origin?: string;
    verificationStatus?: string;
  };
  const board = String(body.board || '').trim();
  const className = String(body.className || '').trim();
  const subject = String(body.subject || '').trim();
  const examYear = Number(body.examYear);
  const questionText = String(body.questionText || '').trim();
  if (!board || !className || !subject || !Number.isInteger(examYear) || examYear < 1990 || !questionText) {
    return c.json({ error: 'board, className, subject, examYear, and questionText are required.' }, 400);
  }
  const sessionType = body.sessionType === 'supplementary' ? 'supplementary' : 'annual';
  const origin = body.origin === 'official_past_paper' ? 'official_past_paper' : 'ai_practice';
  const verificationStatus =
    body.verificationStatus === 'verified' || body.verificationStatus === 'rejected'
      ? body.verificationStatus
      : 'needs_review';
  const now = new Date().toISOString();
  const id = newId('kpp');

  await c.env.DB.prepare(
    `INSERT INTO kb_past_papers
       (id, board, class_name, subject, exam_year, session_type, paper_type, exam_group, question_text, marks, source_url, source_page, origin, verification_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      board,
      className,
      subject,
      examYear,
      sessionType,
      String(body.paperType || 'objective'),
      String(body.examGroup || ''),
      questionText,
      typeof body.marks === 'number' ? body.marks : 1,
      String(body.sourceUrl || ''),
      typeof body.sourcePage === 'number' ? body.sourcePage : null,
      origin,
      verificationStatus,
      now,
      now,
    )
    .run();

  return c.json({ ok: true, id, origin, verificationStatus }, 201);
});

app.post('/api/kb/books/upload', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const user = c.get('user');
  if (user.role !== 'admin') return c.json({ error: 'Admin access required.' }, 403);

  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: 'PDF file is required.' }, 400);

  const board = String(form.get('board') || 'Punjab').trim();
  const className = String(form.get('className') || '').trim();
  const subject = String(form.get('subject') || '').trim();
  const title = String(form.get('title') || file.name.replace(/\.pdf$/i, '')).trim();
  const edition = String(form.get('edition') || 'Admin Upload').trim();
  const medium = String(form.get('medium') || 'English').trim();
  const session = String(form.get('session') || new Date().getFullYear().toString()).trim();
  const sourceUrl = String(form.get('sourceUrl') || '').trim();

  if (!className || !subject || !title) {
    return c.json({ error: 'className, subject, and title are required.' }, 400);
  }
  const MAX_KB_PDF_BYTES = 50 * 1024 * 1024; // 50 MB ceiling
  if (file.size === 0 || file.size > MAX_KB_PDF_BYTES) {
    return c.json({ error: 'PDF must be between 1 byte and 50 MB.' }, 400);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdfMagic = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  if (!isPdfMagic) {
    return c.json({ error: 'Invalid file signature. Only real PDF files (%PDF-) are accepted.' }, 400);
  }

  const bookId = newId('book');
  const r2Key = `kb-pdfs/${bookId}.pdf`;
  await c.env.STORAGE.put(r2Key, bytes, { httpMetadata: { contentType: 'application/pdf' } });

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO kb_books
       (id, source_provider, class_name, board, subject, title, edition, medium, session, source_url, download_url, file_size_bytes, r2_pdf_key, status, created_at, updated_at)
     VALUES (?, 'admin_upload', ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'uploaded', ?, ?)`,
  )
    .bind(bookId, className, board, subject, title, edition, medium, session, sourceUrl, bytes.byteLength, r2Key, now, now)
    .run();

  return c.json(
    {
      ok: true,
      book: { id: bookId, board, className, subject, title, edition, medium, session, r2Key, fileSizeBytes: bytes.byteLength, status: 'uploaded' },
    },
    201,
  );
});

// ===========================================================================
// 10. PCTB PRELOADED KNOWLEDGE BASE (22 ROUTES, FULL PARITY)
// ===========================================================================
app.get('/api/kb/stats', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  return c.json(await getKbStats(c.env.DB));
});

app.get('/api/kb/availability', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const className = c.req.query('className');
  const subject = c.req.query('subject');
  const board = c.req.query('board');
  const bookId = c.req.query('bookId');
  const { total, questions } = await listKbQuestions(c.env.DB, { className, subject, board, bookId, limit: 500 });
  const books = (await listKbBooks(c.env.DB, { className, subject, board })).filter(
    (b) => b.readyForAi || b.originalQuestionsCount > 0 || b.aiQuestionsCount > 0,
  );
  const chapters: Array<{ id: string; number: number; title: string; bookId: string }> = [];
  for (const b of books.slice(0, 20)) {
    const res = await c.env.DB.prepare(`SELECT id, number, title, book_id FROM kb_chapters WHERE book_id = ? ORDER BY number ASC`)
      .bind(b.id)
      .all<{ id: string; number: number; title: string; book_id: string }>();
    chapters.push(...res.results.map((ch) => ({ id: ch.id, number: ch.number, title: ch.title, bookId: ch.book_id })));
  }
  return c.json({
    totalQuestions: total,
    originalCount: questions.filter((q) => q.origin === 'original').length,
    aiCount: questions.filter((q) => q.origin === 'ai_generated').length,
    readyBooks: books.map((b) => ({ id: b.id, title: b.title, className: b.className, subject: b.subject, medium: b.medium })),
    chapters,
  });
});

app.get('/api/kb/books', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const books = await listKbBooks(c.env.DB, {
    className: c.req.query('className'),
    subject: c.req.query('subject'),
    board: c.req.query('board'),
    medium: c.req.query('medium'),
    status: c.req.query('status'),
    provider: c.req.query('provider'),
    search: c.req.query('q'),
  });
  return c.json({ books });
});

app.get('/api/kb/books/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Textbook not found.' }, 404);
  const chRes = await c.env.DB.prepare(`SELECT * FROM kb_chapters WHERE book_id = ? ORDER BY number ASC`)
    .bind(id)
    .all<Record<string, unknown>>();
  return c.json({ book: mapBookRow(row), chapters: chRes.results.map(mapChapterRow) });
});

app.get('/api/kb/books/:id/chapters', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const chRes = await c.env.DB.prepare(`SELECT * FROM kb_chapters WHERE book_id = ? ORDER BY number ASC`)
    .bind(c.req.param('id'))
    .all<Record<string, unknown>>();
  return c.json({ chapters: chRes.results.map(mapChapterRow) });
});

app.get('/api/kb/books/:id/pages', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const needsReview = c.req.query('needsReview') === 'true';
  const res = needsReview
    ? await c.env.DB.prepare(
        `SELECT * FROM kb_pages WHERE book_id = ? AND (needs_review = 1 OR failed = 1) ORDER BY page_number ASC`,
      )
        .bind(c.req.param('id'))
        .all<Record<string, unknown>>()
    : await c.env.DB.prepare(`SELECT * FROM kb_pages WHERE book_id = ? ORDER BY page_number ASC`)
        .bind(c.req.param('id'))
        .all<Record<string, unknown>>();
  return c.json({ pages: res.results.map(mapPageRow) });
});

app.get('/api/kb/questions', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const result = await listKbQuestions(c.env.DB, {
    className: c.req.query('className'),
    subject: c.req.query('subject'),
    board: c.req.query('board'),
    bookId: c.req.query('bookId'),
    chapterId: c.req.query('chapterId'),
    type: c.req.query('type'),
    difficulty: c.req.query('difficulty'),
    origin: c.req.query('origin'),
    verificationStatus: c.req.query('verificationStatus'),
    search: c.req.query('q'),
    limit: c.req.query('limit') ? Number(c.req.query('limit')) : 80,
    offset: c.req.query('offset') ? Number(c.req.query('offset')) : 0,
  });
  return c.json(result);
});

app.get('/api/kb/answers/:questionId', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const row = await c.env.DB.prepare(`SELECT * FROM kb_answers WHERE question_id = ?`)
    .bind(c.req.param('questionId'))
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Answer record not found.' }, 404);
  return c.json({ answer: mapAnswerRow(row) });
});

app.get('/api/kb/jobs', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const { results } = await c.env.DB.prepare(`SELECT * FROM kb_import_jobs ORDER BY started_at DESC LIMIT 20`).all<Record<string, unknown>>();
  const jobs = results.map(mapJobRow);
  return c.json({ jobs, running: jobs.some((j) => j.status === 'running') });
});

app.post('/api/kb/catalog/scan', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as { provider?: string; url?: string };
  const provider = body.provider || 'archive_org';
  const now = new Date().toISOString();

  if (provider === 'archive_org') {
    try {
      const apiUrl =
        'https://archive.org/advancedsearch.php?q=title%3A(PCTB+OR+Punjab+Textbook)+AND+mediatype%3Atexts&fl%5B%5D=identifier&fl%5B%5D=title&rows=50&output=json';
      const resp = await fetch(apiUrl, { signal: AbortSignal.timeout(12_000) });
      if (!resp.ok) throw new Error(`Archive.org returned HTTP ${resp.status}`);
      const json = (await resp.json()) as { response?: { docs?: Array<{ identifier?: string; title?: string }> } };
      const docs = json.response?.docs ?? [];
      await c.env.DB.prepare(
        `INSERT OR REPLACE INTO kb_source_scans (provider, url, scanned_at, reachable, discovered_count, note)
         VALUES ('archive_org', ?, ?, 1, ?, 'Live Internet Archive catalog scan.')`,
      )
        .bind(apiUrl, now, docs.length)
        .run();
      return c.json({
        provider: 'archive_org',
        reachable: true,
        discovered: docs.length,
        discoveredCount: docs.length,
        note: `Found ${docs.length} PCTB records on Internet Archive.`,
        docs,
      });
    } catch (scanErr) {
      return c.json({ error: scanErr instanceof Error ? scanErr.message : 'Catalog scan failed.' }, 502);
    }
  }

  try {
    const targetUrl = body.url || 'https://literaria.edu.pk/pctb-e-books/';
    assertSafeRemoteUrlWorker(targetUrl);
    const resp = await fetch(targetUrl, { signal: AbortSignal.timeout(10_000) });
    if (!resp.ok) throw new Error(`Remote catalog returned HTTP ${resp.status}`);
    const html = await resp.text();
    const parsed = await parseAndImportCatalogHtml(c.env.DB, html, targetUrl);
    return c.json({ ...parsed, reachable: true, note: `Imported ${parsed.added} new textbook links from catalog.` });
  } catch (scanErr) {
    const msg = scanErr instanceof Error ? scanErr.message : 'Catalog unreachable.';
    await c.env.DB.prepare(
      `INSERT OR REPLACE INTO kb_source_scans (provider, url, scanned_at, reachable, discovered_count, note)
       VALUES (?, ?, ?, 0, 0, ?)`,
    )
      .bind(provider, body.url || 'https://literaria.edu.pk/pctb-e-books/', now, msg)
      .run();
    return c.json({ error: msg }, 502);
  }
});

app.post('/api/kb/catalog/import-html', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as { html?: string; baseUrl?: string };
  if (!body.html || body.html.length < 20) return c.json({ error: 'Provide valid catalog HTML.' }, 400);
  try {
    return c.json(await parseAndImportCatalogHtml(c.env.DB, body.html, body.baseUrl || 'https://literaria.edu.pk/pctb-e-books/'));
  } catch (impErr) {
    return c.json({ error: impErr instanceof Error ? impErr.message : 'HTML import failed.' }, 400);
  }
});

app.post('/api/kb/books/add-url', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, string>;
  if (!body.title || !body.className || !body.subject || !body.url) {
    return c.json({ error: 'title, className, subject, and url are required.' }, 400);
  }
  try {
    assertSafeRemoteUrlWorker(body.url);
    const id = await slugBookIdWorker('manual_url', body.url);
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      `INSERT OR REPLACE INTO kb_books
       (id, source_provider, class_name, board, subject, title, edition, medium, session, source_url, download_url, status, created_at, updated_at)
       VALUES (?, 'manual_url', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'discovered', ?, ?)`,
    )
      .bind(
        id,
        body.className,
        body.board || 'Punjab',
        body.subject,
        body.title.trim(),
        body.edition || 'Teacher Added',
        body.medium || 'English',
        body.session || '2026-27',
        body.url,
        body.url,
        now,
        now,
      )
      .run();
    const row = await c.env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    return c.json({ book: mapBookRow(row!) }, 201);
  } catch (urlErr) {
    return c.json({ error: urlErr instanceof Error ? urlErr.message : 'Invalid URL.' }, 400);
  }
});

app.post('/api/kb/books/upload-pdf', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const limited = checkLimit(c, uploadRateBuckets, 'kb_pdf', 10, 60_000);
  if (limited) return limited;

  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return c.json({ error: 'No PDF file provided.' }, 400);
  if (file.size > 25 * 1024 * 1024) return c.json({ error: 'PDF exceeds 25 MB Worker upload limit.' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!verifyMagicBytes(bytes, 'pdf', 'application/pdf')) {
    return c.json({ error: 'Uploaded file is not a valid PDF document.' }, 400);
  }
  try {
    await requireCleanUpload(
      c.env.MALWARE_SCANNER
        ? ({ bytes: scanBytes, headers, signal }) => {
            const body = new Uint8Array(scanBytes.byteLength);
            body.set(scanBytes);
            return c.env.MALWARE_SCANNER!.fetch(
              new Request('https://malware-scanner.internal/v1/scan', {
                method: 'POST',
                headers,
                body: body.buffer,
                signal,
              }),
            );
          }
        : undefined,
      c.env.MALWARE_SCANNER_TOKEN,
      { bytes, filename: sanitizeFilename(file.name), mimeType: 'application/pdf' },
    );
  } catch (scanErr) {
    if (scanErr instanceof MalwareScanError) return c.json({ error: scanErr.message }, scanErr.status);
    throw scanErr;
  }

  const title = String(form?.get('title') || file.name).trim();
  const className = String(form?.get('className') || 'Class 9').trim();
  const subject = String(form?.get('subject') || 'General').trim();
  const board = String(form?.get('board') || 'Punjab').trim();
  const medium = String(form?.get('medium') || 'English').trim();
  const bookId = await slugBookIdWorker('upload', `${file.name}:${Date.now()}`);
  const r2Key = `kb/pdfs/${bookId}.pdf`;
  await resolveStorage(c.env).put(r2Key, bytes, { httpMetadata: { contentType: 'application/pdf' } });
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_books
     (id, source_provider, class_name, board, subject, title, edition, medium, session, source_url, download_url, file_size_bytes, r2_pdf_key, status, created_at, updated_at)
     VALUES (?, 'upload', ?, ?, ?, ?, 'Uploaded PDF', ?, '2026-27', ?, ?, ?, ?, 'downloaded', ?, ?)`,
  )
    .bind(bookId, className, board, subject, title, medium, `upload://${sanitizeFilename(file.name)}`, `r2://${r2Key}`, bytes.byteLength, r2Key, now, now)
    .run();
  const row = await c.env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(bookId).first<Record<string, unknown>>();
  return c.json({ book: mapBookRow(row!) }, 201);
});

app.post('/api/kb/import/start', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as { bookIds?: string[] };
  const targetIds = body.bookIds?.length
    ? body.bookIds.slice(0, 5)
    : (
        await c.env.DB.prepare(`SELECT id FROM kb_books WHERE status IN ('discovered', 'downloaded') LIMIT 5`).all<{ id: string }>()
      ).results.map((r) => r.id);

  if (targetIds.length === 0) return c.json({ message: 'No pending books to import.' });

  const jobId = newId('job');
  const now = new Date().toISOString();
  const completed: string[] = [];
  const failed: string[] = [];
  const logs: string[] = [];
  await c.env.DB.prepare(
    `INSERT INTO kb_import_jobs (id, status, mode, book_ids_json, started_at, updated_at) VALUES (?, 'running', 'batch', ?, ?, ?)`,
  )
    .bind(jobId, JSON.stringify(targetIds), now, now)
    .run();

  for (const bid of targetIds) {
    try {
      await processSingleBookWorker(c.env, bid);
      completed.push(bid);
      logs.push(`Processed ${bid}`);
    } catch (pErr) {
      failed.push(bid);
      logs.push(`Failed ${bid}: ${pErr instanceof Error ? pErr.message : 'unknown error'}`);
    }
  }
  const doneAt = new Date().toISOString();
  const finalStatus = failed.length === targetIds.length ? 'failed' : 'completed';
  await c.env.DB.prepare(
    `UPDATE kb_import_jobs SET status = ?, completed_book_ids_json = ?, failed_book_ids_json = ?, logs_json = ?, updated_at = ?, finished_at = ? WHERE id = ?`,
  )
    .bind(finalStatus, JSON.stringify(completed), JSON.stringify(failed), JSON.stringify(logs), doneAt, doneAt, jobId)
    .run();
  const jobRow = await c.env.DB.prepare(`SELECT * FROM kb_import_jobs WHERE id = ?`).bind(jobId).first<Record<string, unknown>>();
  return c.json({ job: mapJobRow(jobRow!) });
});

app.post('/api/kb/import/resume', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const next = await c.env.DB.prepare(`SELECT id FROM kb_books WHERE status IN ('discovered', 'downloaded') LIMIT 1`).first<{ id: string }>();
  if (!next) return c.json({ message: 'No pending books left to resume.' });
  try {
    const book = await processSingleBookWorker(c.env, next.id);
    return c.json({ ok: true, book });
  } catch (rErr) {
    return c.json({ error: rErr instanceof Error ? rErr.message : 'Resume failed.' }, 502);
  }
});

app.post('/api/kb/import/pause', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  await c.env.DB.prepare(`UPDATE kb_import_jobs SET status = 'paused', updated_at = ? WHERE status = 'running'`)
    .bind(new Date().toISOString())
    .run();
  return c.json({ ok: true, message: 'Import jobs marked paused.' });
});

app.post('/api/kb/import/retry-failed', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const next = await c.env.DB.prepare(`SELECT id FROM kb_books WHERE status = 'failed' LIMIT 1`).first<{ id: string }>();
  if (!next) return c.json({ message: 'No failed books to retry.' });
  try {
    const book = await processSingleBookWorker(c.env, next.id);
    return c.json({ ok: true, book });
  } catch (rErr) {
    return c.json({ error: rErr instanceof Error ? rErr.message : 'Retry failed.' }, 502);
  }
});

app.post('/api/kb/books/:id/reprocess', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  try {
    const book = await processSingleBookWorker(c.env, c.req.param('id'));
    return c.json({ book });
  } catch (rErr) {
    return c.json({ error: rErr instanceof Error ? rErr.message : 'Reprocess failed.' }, 502);
  }
});

app.post('/api/kb/books/:id/generate-ai-questions', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const limited = checkLimit(c, aiRateBuckets, 'kb_ai', 10, 60_000);
  if (limited) return limited;
  try {
    const result = await generateAiQuestionsForBookWorker(c.env, c.req.param('id'), { mcq: 5, short: 4, long: 1 });
    const row = await c.env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(c.req.param('id')).first<Record<string, unknown>>();
    return c.json({ ...result, book: row ? mapBookRow(row) : undefined });
  } catch (gErr) {
    return c.json({ error: gErr instanceof Error ? gErr.message : 'AI question generation failed.' }, 502);
  }
});

app.post('/api/kb/books/:id/approve', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(`SELECT id FROM kb_books WHERE id = ?`).bind(id).first();
  if (!existing) return c.json({ error: 'Textbook not found.' }, 404);
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE kb_books SET status = 'verified', ready_for_ai = 1, verified_at = ?, verified_by = ?, updated_at = ? WHERE id = ?`).bind(
      now,
      c.get('user').email,
      now,
      id,
    ),
    c.env.DB.prepare(`UPDATE kb_questions SET verification_status = 'verified', updated_at = ? WHERE book_id = ? AND verification_status != 'rejected'`).bind(now, id),
    c.env.DB.prepare(`UPDATE kb_answers SET verification_status = 'verified', updated_at = ? WHERE book_id = ? AND verification_status != 'rejected'`).bind(now, id),
  ]);
  const updated = await c.env.DB.prepare(`SELECT * FROM kb_books WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  return c.json({ book: mapBookRow(updated!) });
});

app.patch('/api/kb/questions/:id', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(`SELECT * FROM kb_questions WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Question not found.' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as {
    text?: string;
    options?: string[];
    marks?: number;
    difficulty?: string;
    topic?: string;
    chapterName?: string;
    sourcePage?: number;
    verificationStatus?: string;
    answer?: {
      correctAnswer?: string;
      explanation?: string;
      solutionSteps?: string[];
      markingPoints?: string[];
      verificationStatus?: string;
      origin?: string;
    };
  };
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE kb_questions SET text = ?, options_json = ?, marks = ?, difficulty = ?, topic = ?, chapter_name = ?, source_page = ?, verification_status = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(
      body.text?.trim() || existing.text,
      body.options ? JSON.stringify(body.options) : existing.options_json,
      body.marks ?? existing.marks,
      body.difficulty || existing.difficulty,
      body.topic || existing.topic,
      body.chapterName || existing.chapter_name,
      body.sourcePage ?? existing.source_page,
      body.verificationStatus || existing.verification_status,
      now,
      id,
    )
    .run();

  if (body.answer) {
    const aRow = await c.env.DB.prepare(`SELECT * FROM kb_answers WHERE question_id = ?`).bind(id).first<Record<string, unknown>>();
    if (aRow) {
      await c.env.DB.prepare(
        `UPDATE kb_answers SET correct_answer = ?, explanation = ?, solution_steps_json = ?, marking_points_json = ?, verification_status = ?, origin = ?, updated_at = ? WHERE question_id = ?`,
      )
        .bind(
          body.answer.correctAnswer ?? aRow.correct_answer,
          body.answer.explanation ?? aRow.explanation,
          body.answer.solutionSteps ? JSON.stringify(body.answer.solutionSteps) : aRow.solution_steps_json,
          body.answer.markingPoints ? JSON.stringify(body.answer.markingPoints) : aRow.marking_points_json,
          body.answer.verificationStatus || aRow.verification_status,
          body.answer.origin || aRow.origin,
          now,
          id,
        )
        .run();
    }
  }
  const qNext = await c.env.DB.prepare(`SELECT * FROM kb_questions WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  const aNext = await c.env.DB.prepare(`SELECT * FROM kb_answers WHERE question_id = ?`).bind(id).first<Record<string, unknown>>();
  return c.json({ question: mapQuestionRow(qNext!), answer: aNext ? mapAnswerRow(aNext) : undefined });
});

app.patch('/api/kb/pages/:bookId/:pageNum', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  if (!isKbAdmin(c)) return c.json({ error: 'Administrator permission required.' }, 403);
  const bookId = c.req.param('bookId');
  const pageNum = Number(c.req.param('pageNum'));
  const existing = await c.env.DB.prepare(`SELECT * FROM kb_pages WHERE book_id = ? AND page_number = ?`)
    .bind(bookId, pageNum)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Page not found.' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as { correctedText?: string; needsReview?: boolean };
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE kb_pages SET corrected_text = ?, method = 'manual', confidence = 1, needs_review = ?, failed = 0, error = NULL, processed_at = ? WHERE book_id = ? AND page_number = ?`,
  )
    .bind(body.correctedText ?? '', body.needsReview ? 1 : 0, now, bookId, pageNum)
    .run();
  const updated = await c.env.DB.prepare(`SELECT * FROM kb_pages WHERE book_id = ? AND page_number = ?`)
    .bind(bookId, pageNum)
    .first<Record<string, unknown>>();
  return c.json({ page: mapPageRow(updated!) });
});

// ===========================================================================
// 11. REAL A4 VECTOR PDF EXPORT (HarfBuzz Nastaliq + BiDi + pdf-lib)
// ===========================================================================
app.post('/api/export/pdf', async (c) => {
  const err = await requireAuthUser(c);
  if (err) return err;
  const limited = checkLimit(c, pdfRateBuckets, 'pdf', 15, 60_000);
  if (limited) return limited;

  const body = (await c.req.json().catch(() => null)) as WorkerPdfPayload | null;
  if (!body || !Array.isArray(body.sections) || body.sections.length > 30) {
    return c.json({ error: 'Invalid paper data for PDF export.' }, 400);
  }
  if (body.sections.some((s) => !s || !Array.isArray(s.questions) || s.questions.length > 150)) {
    return c.json({ error: 'Section contains invalid or excessive question count (max 150).' }, 400);
  }
  if (body.schoolLogoDataUrl && body.schoolLogoDataUrl.length > 3_200_000) {
    return c.json({ error: 'School logo exceeds maximum allowed size.' }, 400);
  }
  try {
    const fonts = await loadUrduFontsForWorker(c.env);
    const pdfBytes = await renderPaperPdfWorker(body, fonts);
    const safeName =
      (body.title || 'paper-buddy-exam')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'paper-buddy-exam';
    const suffix = body.mode === 'answer_key' ? '-answer-key' : body.mode === 'both' ? '-with-key' : '';
    return new Response(new Uint8Array(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeName}${suffix}.pdf"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (pdfErr) {
    return c.json({ error: pdfErr instanceof Error ? pdfErr.message : 'PDF rendering failed.' }, 500);
  }
});

// Unknown API routes -> JSON 404
app.all('/api/*', (c) => c.json({ error: 'API endpoint not found.' }, 404));

// Non-API routes -> serve Vite SPA build via Cloudflare Static Assets binding
app.all('*', (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Paper Buddy Cloudflare Worker is running. Static assets binding (ASSETS) not mounted.', 200);
});

export default app;
