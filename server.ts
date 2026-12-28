import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  createRateLimiter,
  createSessionToken,
  createResetToken,
  extractBearerToken,
  hashPassword,
  hashResetToken,
  requireAuth,
  verifySessionToken,
  revokeSessionToken,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
} from './server/auth.ts';
import {
  db,
  IMAGES_DIR,
  newId,
  resolveSafeChildPath,
  toSafeUser,
  UPLOADS_DIR,
} from './server/db.ts';
import {
  classifyUploadedFile,
  extractFileContent,
  MAX_UPLOAD_BYTES,
  scanUploadedBytes,
  verifyFileMagicBytes,
} from './server/files.ts';
import {
  AVAILABLE_MODELS,
  BASE_SYSTEM_INSTRUCTION,
  buildConversationInput,
  DEFAULT_TEXT_MODEL,
  enhanceQuestionWithGemini,
  formatGeminiError,
  generateConversationTitle,
  generateExamPaperWithGemini,
  generateImageWithGemini,
  sanitizeModelId,
  streamChatResponse,
} from './server/gemini.ts';
import { findHeadlessChromium, renderPaperPdfBuffer, type PdfPaperPayload } from './server/pdfRenderer.ts';
import { KB_PDFS_DIR, kbStore, resolveSafeKbPath, slugBookId } from './server/kbStore.ts';
import {
  assertSafeRemoteUrl,
  generateAiQuestionsForBook,
  hasPdfMagicBytes,
  importCatalogFromHtml,
  isImportJobRunning,
  normalizeDownloadUrl,
  processSingleBook,
  requestPauseImportJob,
  scanArchiveOrgPctbCatalog,
  scanRemoteCatalogUrl,
  startImportJob,
} from './server/kbImporter.ts';
import { generateKbGroundedPaper, retrieveKbContextForChat } from './server/kbPaperGenerator.ts';
import type { KbBookStatus, KbQuestionOrigin, KbSourceProvider, KbVerificationStatus } from './server/kbTypes.ts';
import type { AttachmentRef, UploadedFileRecord } from './server/types.ts';
import { MalwareScanError } from './shared/malwareScan.ts';
import { ifNoneMatchMatches } from './shared/etag.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

// Tool system instructions for dedicated AI Tools
const TOOL_INSTRUCTIONS: Record<string, string> = {
  chat: BASE_SYSTEM_INSTRUCTION,
  pdf_analyzer:
    `${BASE_SYSTEM_INSTRUCTION}\nFocus on deep PDF and document analysis: cite specific sections, page cues, key metrics, and exact facts found in the uploaded document.`,
  summarizer:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as an executive document summarizer. Provide: 1) TL;DR (2-3 sentences), 2) Key Takeaways (bulleted), 3) Action Items or Decisions, and 4) Notable Numbers/Dates.`,
  writer:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as a crisp, engaging editorial writer. Adapt tone, structure, and pacing to the user's audience. Avoid filler and clichés.`,
  code_assistant:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as a senior software engineer. Provide clean, well-typed, production-ready code with clear explanations, edge cases, and fenced Markdown code blocks specifying the language.`,
  translator:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as a natural, culturally accurate translator. Preserve tone, idioms, and formatting. Offer brief notes when subtle phrasing choices matter.`,
  study_assistant:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as an encouraging study partner. Break complex concepts down clearly with intuitive analogies, structured notes, and quick practice questions when helpful.`,
  qa:
    `${BASE_SYSTEM_INSTRUCTION}\nAnswer questions directly, accurately, and concisely first, then provide supporting context or steps if useful.`,
  brainstorm:
    `${BASE_SYSTEM_INSTRUCTION}\nAct as a creative strategist. Generate diverse, practical, non-generic ideas organized into clear themes with quick pros/next steps.`,
};

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Rate limiters (in-memory per process; replace with Redis store for multi-instance production)
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'auth' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'ai' });
const uploadLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'upload' });
const pdfLimiter = createRateLimiter({ windowMs: 60_000, max: 15, keyPrefix: 'pdf' });

function sendCacheableJson(req: Request, res: Response, body: unknown): void {
  const serialized = JSON.stringify(body);
  const etag = `"${crypto.createHash('sha256').update(serialized).digest('hex')}"`;
  const currentVary = String(res.getHeader('Vary') || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('Vary', [...new Set([...currentVary, 'Authorization', 'Origin'])].join(', '));

  const ifNoneMatch = req.headers['if-none-match'];
  if (ifNoneMatchMatches(typeof ifNoneMatch === 'string' ? ifNoneMatch : undefined, etag)) {
    res.status(304).end();
    return;
  }
  res.type('application/json').send(serialized);
}

// Health endpoint (minimal metadata only)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env['GEMINI_API_KEY']?.trim()),
    pdfBrowserAvailable: Boolean(findHeadlessChromium()),
    smtpConfigured: Boolean(process.env['SMTP_HOST']?.trim()),
  });
});

// Model catalog
app.get('/api/models', (_req: Request, res: Response) => {
  res.json({
    models: AVAILABLE_MODELS,
    defaultTextModel: DEFAULT_TEXT_MODEL,
    geminiConfigured: Boolean(process.env['GEMINI_API_KEY']?.trim()),
  });
});

// Validation schemas
const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  password: z.string().min(1, 'Password is required.').max(128),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
});

const resetSchema = z.object({
  token: z.string().trim().min(10, 'Reset token is required.').max(200),
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const settingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  language: z.string().trim().min(2).max(40).optional(),
  defaultModel: z.string().trim().min(2).max(80).optional(),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).optional(),
  systemPrompt: z.string().max(1500).optional(),
  autoTitle: z.boolean().optional(),
  sendOnEnter: z.boolean().optional(),
  saveHistory: z.boolean().optional(),
  fontSize: z.enum(['compact', 'default', 'comfortable']).optional(),
});

// --- AUTH ROUTES ---
app.post('/api/auth/signup', authLimiter, async (req: Request, res: Response) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup data.' });
    return;
  }
  const existing = db.findUserByEmail(parsed.data.email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const passwordHash = hashPassword(parsed.data.password);
  const user = await db.createUser({
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash,
  });
  const session = createSessionToken({ id: user.id, email: user.email });
  await db.createSession({
    id: session.sessionId,
    userId: user.id,
    expiresAt: session.expiresAt,
    createdAt: new Date().toISOString(),
  });
  const token = await signSessionToken({ id: user.id, email: user.email });
  const settings = db.getSettings(user.id);
  res.status(201).json({ token: session.token, user: toSafeUser(user), settings });
});

app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login data.' });
    return;
  }
  const user = db.findUserByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const session = createSessionToken({ id: user.id, email: user.email });
  await db.createSession({
    id: session.sessionId,
    userId: user.id,
    expiresAt: session.expiresAt,
    createdAt: new Date().toISOString(),
  });
  const token = await signSessionToken({ id: user.id, email: user.email });
  const settings = db.getSettings(user.id);
  res.json({ token: session.token, user: toSafeUser(user), settings });
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) await db.revokeSession(payload.jti, payload.sub);
  }
  if (token) await revokeSessionToken(token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  const settings = db.getSettings(req.user!.id);
  res.json({ user: req.user, settings });
});

app.post('/api/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email.' });
    return;
  }
  const user = db.findUserByEmail(parsed.data.email);
  if (!user) {
    // Generic message prevents account enumeration
    res.json({
      ok: true,
      message: 'If an account matches that email, a password reset token has been generated.',
    });
    return;
  }
  const { tokenHash, expiresAt } = createResetToken();
  await db.createPasswordReset(user.id, tokenHash, expiresAt);
  if (!process.env['SMTP_HOST']?.trim()) {
    console.warn(
      '[Paper Buddy Auth] Password reset requested, but SMTP_HOST is not configured. Reset token was NOT returned in API response.',
    );
  }
  res.json({
    ok: true,
    message: process.env['SMTP_HOST']?.trim()
      ? 'If an account matches that email, password reset instructions have been sent.'
      : 'Email delivery is not configured on this server yet. Contact the administrator to complete a password reset.',
    expiresAt: undefined,
  });
});

app.post('/api/auth/reset-password', authLimiter, async (req: Request, res: Response) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }
  const tokenHash = hashResetToken(parsed.data.token);
  const consumed = await db.consumePasswordResetToken(tokenHash, hashPassword(parsed.data.newPassword));
  if (!consumed) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }
  await db.updateUser(reset.userId, { passwordHash: hashPassword(parsed.data.newPassword) });
  await db.revokeAllSessions(reset.userId);
  await db.markPasswordResetUsed(reset.id);
  res.json({ ok: true, message: 'Password updated. All previous sessions have been revoked. Please sign in again.' });
  res.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' });
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    currentPassword: z.string().min(1).max(128).optional(),
    newPassword: z.string().min(8).max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }
  const fullUser = db.findUserById(req.user!.id);
  if (!fullUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  let nextPasswordHash: string | undefined;
  if (parsed.data.newPassword) {
    if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, fullUser.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    nextPasswordHash = hashPassword(parsed.data.newPassword);
  }
  const updated = await db.updateUser(req.user!.id, {
    name: parsed.data.name,
    passwordHash: nextPasswordHash,
  });
  if (nextPasswordHash) {
    await db.revokeAllSessions(req.user!.id);
    const session = createSessionToken({ id: req.user!.id, email: req.user!.email });
    await db.createSession({
      id: session.sessionId,
      userId: req.user!.id,
      expiresAt: session.expiresAt,
      createdAt: new Date().toISOString(),
    });
    res.json({ user: updated ? toSafeUser(updated) : req.user, token: session.token });
    return;
  }
  res.json({ user: updated ? toSafeUser(updated) : req.user });
});

app.delete('/api/auth/account', requireAuth, async (req: AuthRequest, res: Response) => {
  await db.deleteUserAndData(req.user!.id);
  res.json({ ok: true });
});

// --- SETTINGS & USAGE ---
app.get('/api/settings', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ settings: db.getSettings(req.user!.id) });
});

app.patch('/api/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
    return;
  }
  const patch = { ...parsed.data };
  if (patch.defaultModel) {
    patch.defaultModel = sanitizeModelId(patch.defaultModel);
  }
  const settings = await db.upsertSettings(req.user!.id, patch);
  res.json({ settings });
});

app.get('/api/usage', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ usage: db.getUsageSummary(req.user!.id) });
});

app.get('/api/export', requireAuth, (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const conversations = db.listConversations(userId).map((c) => ({
    ...c,
    messages: db.listMessages(userId, c.id),
  }));
  const payload = {
    exportedAt: new Date().toISOString(),
    user: req.user,
    settings: db.getSettings(userId),
    conversations,
    files: db.listFiles(userId).map(({ storedName: _s, ...rest }) => rest),
    usage: db.getUsageSummary(userId),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="paper-buddy-export.json"');
  res.send(JSON.stringify(payload, null, 2));
});

// --- CONVERSATIONS ---
app.get('/api/conversations', requireAuth, (req: AuthRequest, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
  res.json({ conversations: db.listConversations(req.user!.id, q) });
});

app.post('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    title: z.string().trim().max(120).optional(),
    model: z.string().trim().max(80).optional(),
    toolId: z.string().trim().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversation data.' });
    return;
  }
  const settings = db.getSettings(req.user!.id);
  const conversation = await db.createConversation({
    userId: req.user!.id,
    title: parsed.data.title || 'New chat',
    model: sanitizeModelId(parsed.data.model || settings.defaultModel),
    toolId: parsed.data.toolId,
  });
  res.status(201).json({ conversation });
});

app.get('/api/conversations/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const id = String(req.params['id']);
  const conversation = db.getConversation(req.user!.id, id);
  if (!conversation) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db.listMessages(req.user!.id, id);
  res.json({ conversation, messages });
});

app.patch('/api/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id']);
  const schema = z.object({
    title: z.string().trim().min(1).max(120).optional(),
    pinned: z.boolean().optional(),
    model: z.string().trim().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
    return;
  }
  const updated = await db.updateConversation(req.user!.id, id, {
    title: parsed.data.title,
    pinned: parsed.data.pinned,
    model: parsed.data.model ? sanitizeModelId(parsed.data.model) : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ conversation: updated });
});

app.delete('/api/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const deleted = await db.deleteConversation(req.user!.id, String(req.params['id']));
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  await db.clearAllConversations(req.user!.id);
  res.json({ ok: true });
});

app.post('/api/conversations/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id']);
  const conv = db.getConversation(req.user!.id, id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const shareToken = conv.shareToken || crypto.randomBytes(12).toString('base64url');
  const updated = await db.updateConversation(req.user!.id, id, { shareToken });
  res.json({ shareToken: updated?.shareToken });
});

app.delete('/api/conversations/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  const updated = await db.updateConversation(req.user!.id, String(req.params['id']), { shareToken: undefined });
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/conversations/:id/branch', requireAuth, async (req: AuthRequest, res: Response) => {
  const schema = z.object({ messageId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'messageId is required.' });
    return;
  }
  const branch = await db.branchConversation(req.user!.id, String(req.params['id']), parsed.data.messageId);
  if (!branch) {
    res.status(404).json({ error: 'Could not branch conversation from that message.' });
    return;
  }
  const messages = db.listMessages(req.user!.id, branch.id);
  res.status(201).json({ conversation: branch, messages });
});

app.get('/api/shared/:token', (req: Request, res: Response) => {
  const data = db.getConversationByShareToken(String(req.params['token']));
  if (!data) {
    res.status(404).json({ error: 'Shared conversation not found or link expired.' });
    return;
  }
  res.json({
    title: data.conversation.title,
    model: data.conversation.model,
    updatedAt: data.conversation.updatedAt,
    messages: data.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
    })),
  });
});

// --- FILE UPLOADS ---
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(path.basename(file.originalname)).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, `${newId('obj')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

app.get('/api/files', requireAuth, (req: AuthRequest, res: Response) => {
  const files = db.listFiles(req.user!.id).map(({ storedName: _s, extractedText: _e, ...meta }) => meta);
  res.json({ files });
});

app.post('/api/files/upload', requireAuth, uploadLimiter, (req: AuthRequest, res: Response, next: NextFunction) => {
  upload.single('file')(req, res, async (err) => {
    if (err) {
      const message =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'File exceeds the 10 MB upload limit.'
          : 'File upload failed.';
      res.status(400).json({ error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'No file provided.' });
      return;
    }
    const classification = classifyUploadedFile(req.file.originalname, req.file.mimetype);
    if (!classification) {
      // Delete rejected file immediately
      fs.unlink(req.file.path, () => {});
      res.status(400).json({
        error: 'Unsupported file type. Supported: PDF, TXT, MD, JSON, DOCX, CSV, XLSX, PNG, JPG, WEBP, GIF.',
      });
      return;
    }
    const ext = path.extname(classification.safeOriginalName).toLowerCase();
    const signatureOk = await verifyFileMagicBytes(req.file.path, ext);
    if (!signatureOk) {
      fs.unlink(req.file.path, () => {});
      res.status(400).json({
        error: 'The uploaded file content does not match its extension.',
      });
      return;
    }
    let bytes: Buffer;
    try {
      bytes = await fs.promises.readFile(req.file.path);
    } catch (readErr) {
      fs.unlink(req.file.path, () => {});
      next(readErr);
      return;
    }
    try {
      await scanUploadedBytes(bytes, classification.safeOriginalName, classification.mimeType);
    } catch (scanErr) {
      fs.unlink(req.file.path, () => {});
      if (scanErr instanceof MalwareScanError) {
        res.status(scanErr.status).json({ error: scanErr.message });
        return;
      }
      next(scanErr);
      return;
    }
    try {
      const { extractedText, summaryPreview } = await extractFileContent(req.file.path, classification.kind);
      const record = await db.createFile({
        userId: req.user!.id,
        originalName: classification.safeOriginalName,
        storedName: req.file.filename,
        mimeType: classification.mimeType,
        sizeBytes: req.file.size,
        kind: classification.kind,
        extractedText,
        summaryPreview,
      });
      const { storedName: _s, extractedText: _e, ...safeMeta } = record;
      res.status(201).json({ file: safeMeta });
    } catch (extractErr) {
      fs.unlink(req.file.path, () => {});
      console.error('File extraction error:', extractErr);
      res.status(422).json({
        error: 'Could not read the contents of this file. Please ensure it is valid and unencrypted.',
      });
    }
  });
});

app.get('/api/files/:id/content', requireAuth, (req: AuthRequest, res: Response) => {
  const file = db.getFile(req.user!.id, String(req.params['id']));
  if (!file) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  try {
    const safePath = resolveSafeChildPath(UPLOADS_DIR, file.storedName);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File missing on server.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.originalName.replace(/"/g, '')}"`);
    res.sendFile(safePath);
  } catch {
    res.status(400).json({ error: 'Invalid file reference.' });
  }
});

app.delete('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const deleted = await db.deleteFile(req.user!.id, String(req.params['id']));
  if (!deleted) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.json({ ok: true });
});

// --- STREAMING CHAT HELPER ---
function sendSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function buildSystemInstruction(userPrompt: string, toolId?: string, language?: string): string {
  const toolPrompt = (toolId && TOOL_INSTRUCTIONS[toolId]) || BASE_SYSTEM_INSTRUCTION;
  const parts = [toolPrompt];
  if (language && language !== 'English') {
    parts.push(`Respond in ${language} unless the user explicitly asks for another language.`);
  }
  if (userPrompt.trim()) {
    parts.push(`User custom preferences:\n${userPrompt.trim()}`);
  }
  return parts.join('\n\n');
}

async function runStreamingTurn(options: {
  req: AuthRequest;
  res: Response;
  conversationId: string;
  history: ReturnType<typeof db.listMessages>;
  userContent: string;
  attachedFiles: UploadedFileRecord[];
  model: string;
  toolId?: string;
  isFirstTurn: boolean;
  userMessageId: string;
}): Promise<void> {
  const { req, res, conversationId, history, userContent, attachedFiles, model, toolId, isFirstTurn, userMessageId } =
    options;
  const userId = req.user!.id;
  const settings = db.getSettings(userId);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  sendSse(res, 'meta', {
    conversationId,
    userMessageId,
    model,
    toolId,
  });

  try {
    const inputSteps = await buildConversationInput(
      history,
      userContent,
      attachedFiles,
      (fileId) => db.getFile(userId, fileId),
    );
    const kbContext = retrieveKbContextForChat(userContent);
    const systemInstruction = `${buildSystemInstruction(settings.systemPrompt, toolId, settings.language)}${kbContext}`;

    const result = await streamChatResponse({
      model,
      systemInstruction,
      thinkingLevel: settings.thinkingLevel,
      inputSteps,
      signal: abortController.signal,
      onDelta: (delta) => {
        if (!abortController.signal.aborted) {
          sendSse(res, 'delta', { text: delta });
        }
      },
    });

    const assistantMsg = await db.addMessage({
      conversationId,
      userId,
      role: 'assistant',
      content: result.text || (abortController.signal.aborted ? '(Generation stopped)' : ''),
      model,
      toolId,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      tokensEstimated: result.estimated,
    });

    await db.recordUsage({
      userId,
      type: attachedFiles.length > 0 ? 'file_analysis' : toolId && toolId !== 'chat' ? 'tool' : 'chat',
      model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      estimated: result.estimated,
    });

    let generatedTitle: string | undefined;
    if (isFirstTurn && settings.autoTitle && userContent.trim()) {
      generatedTitle = await generateConversationTitle(userContent);
      await db.updateConversation(userId, conversationId, { title: generatedTitle });
    }

    if (!abortController.signal.aborted) {
      sendSse(res, 'done', {
        message: assistantMsg,
        title: generatedTitle,
        conversation: db.getConversation(userId, conversationId),
      });
    }
  } catch (err) {
    const formatted = formatGeminiError(err);
    const errorMsg = await db.addMessage({
      conversationId,
      userId,
      role: 'assistant',
      content: '',
      model,
      toolId,
      error: formatted.message,
    });
    if (!abortController.signal.aborted) {
      sendSse(res, 'error', {
        error: formatted.message,
        status: formatted.status,
        message: errorMsg,
      });
    }
  } finally {
    res.end();
  }
}

app.post('/api/chat/stream', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    conversationId: z.string().optional(),
    message: z.string().max(32_000),
    model: z.string().max(80).optional(),
    toolId: z.string().max(40).optional(),
    fileIds: z.array(z.string()).max(6).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request.' });
    return;
  }
  const userId = req.user!.id;
  const settings = db.getSettings(userId);
  const fileIds = parsed.data.fileIds ?? [];
  const attachedFiles = fileIds
    .map((id) => db.getFile(userId, id))
    .filter((f): f is UploadedFileRecord => Boolean(f));

  if (!parsed.data.message.trim() && attachedFiles.length === 0) {
    res.status(400).json({ error: 'Please enter a message or attach a file.' });
    return;
  }

  const model = sanitizeModelId(parsed.data.model || settings.defaultModel);
  let conversation = parsed.data.conversationId
    ? db.getConversation(userId, parsed.data.conversationId)
    : undefined;

  if (!conversation) {
    conversation = await db.createConversation({
      userId,
      title: (parsed.data.message.trim().slice(0, 48) || attachedFiles[0]?.originalName || 'New chat'),
      model,
      toolId: parsed.data.toolId,
    });
  }

  const priorHistory = db.listMessages(userId, conversation.id);
  const attachments: AttachmentRef[] = attachedFiles.map((f) => ({
    id: f.id,
    originalName: f.originalName,
    mimeType: f.mimeType,
    sizeBytes: f.sizeBytes,
    kind: f.kind,
  }));

  const userMsg = await db.addMessage({
    conversationId: conversation.id,
    userId,
    role: 'user',
    content: parsed.data.message.trim() || `Analyze ${attachedFiles.map((f) => f.originalName).join(', ')}`,
    model,
    toolId: parsed.data.toolId,
    attachments: attachments.length ? attachments : undefined,
  });

  await runStreamingTurn({
    req,
    res,
    conversationId: conversation.id,
    history: priorHistory,
    userContent: userMsg.content,
    attachedFiles,
    model,
    toolId: parsed.data.toolId || conversation.toolId,
    isFirstTurn: priorHistory.length === 0,
    userMessageId: userMsg.id,
  });
});

app.post('/api/chat/regenerate', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    conversationId: z.string().min(1),
    assistantMessageId: z.string().min(1),
    model: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid regenerate request.' });
    return;
  }
  const userId = req.user!.id;
  const conv = db.getConversation(userId, parsed.data.conversationId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const allMsgs = db.listMessages(userId, conv.id);
  const targetIdx = allMsgs.findIndex((m) => m.id === parsed.data.assistantMessageId);
  if (targetIdx === -1) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  // Find preceding user message
  let userIdx = targetIdx - 1;
  while (userIdx >= 0 && allMsgs[userIdx].role !== 'user') userIdx--;
  if (userIdx < 0) {
    res.status(400).json({ error: 'No preceding user prompt found.' });
    return;
  }
  const userMsg = allMsgs[userIdx];
  const priorHistory = allMsgs.slice(0, userIdx);
  await db.deleteMessagesFrom(userId, conv.id, allMsgs[targetIdx].id, true);

  const attachedFiles = (userMsg.attachments ?? [])
    .map((a) => db.getFile(userId, a.id))
    .filter((f): f is UploadedFileRecord => Boolean(f));

  await runStreamingTurn({
    req,
    res,
    conversationId: conv.id,
    history: priorHistory,
    userContent: userMsg.content,
    attachedFiles,
    model: sanitizeModelId(parsed.data.model || conv.model),
    toolId: userMsg.toolId || conv.toolId,
    isFirstTurn: false,
    userMessageId: userMsg.id,
  });
});

app.post('/api/chat/edit', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    conversationId: z.string().min(1),
    messageId: z.string().min(1),
    content: z.string().trim().min(1).max(32_000),
    model: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid edit request.' });
    return;
  }
  const userId = req.user!.id;
  const conv = db.getConversation(userId, parsed.data.conversationId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const allMsgs = db.listMessages(userId, conv.id);
  const targetIdx = allMsgs.findIndex((m) => m.id === parsed.data.messageId && m.role === 'user');
  if (targetIdx === -1) {
    res.status(404).json({ error: 'User message not found.' });
    return;
  }
  const priorHistory = allMsgs.slice(0, targetIdx);
  await db.updateMessage(userId, parsed.data.messageId, { content: parsed.data.content });
  await db.deleteMessagesFrom(userId, conv.id, parsed.data.messageId, false);

  const target = allMsgs[targetIdx];
  const attachedFiles = (target.attachments ?? [])
    .map((a) => db.getFile(userId, a.id))
    .filter((f): f is UploadedFileRecord => Boolean(f));

  await runStreamingTurn({
    req,
    res,
    conversationId: conv.id,
    history: priorHistory,
    userContent: parsed.data.content,
    attachedFiles,
    model: sanitizeModelId(parsed.data.model || conv.model),
    toolId: target.toolId || conv.toolId,
    isFirstTurn: false,
    userMessageId: target.id,
  });
});

// --- IMAGE GENERATION ---
app.get('/api/images', requireAuth, (req: AuthRequest, res: Response) => {
  const images = db.listImages(req.user!.id).map(({ storedName: _s, ...meta }) => meta);
  res.json({ images });
});

app.post('/api/images/generate', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    prompt: z.string().trim().min(3, 'Please describe the image you want to create.').max(2000),
    aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']).default('1:1'),
    stylePreset: z.string().trim().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid image prompt.' });
    return;
  }
  try {
    const result = await generateImageWithGemini({
      prompt: parsed.data.prompt,
      aspectRatio: parsed.data.aspectRatio,
      stylePreset: parsed.data.stylePreset,
    });
    const ext = result.mimeType.includes('jpeg') ? '.jpg' : result.mimeType.includes('webp') ? '.webp' : '.png';
    const storedName = `${newId('gen')}${ext}`;
    const safePath = resolveSafeChildPath(IMAGES_DIR, storedName);
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
    await fs.promises.writeFile(safePath, Buffer.from(result.data, 'base64'));

    const record = await db.createImage({
      userId: req.user!.id,
      prompt: parsed.data.prompt,
      aspectRatio: parsed.data.aspectRatio,
      stylePreset: parsed.data.stylePreset || 'none',
      model: result.model,
      mimeType: result.mimeType,
      storedName,
    });
    await db.recordUsage({
      userId: req.user!.id,
      type: 'image',
      model: result.model,
      tokensIn: Math.ceil(parsed.data.prompt.length / 4),
      tokensOut: 0,
      estimated: true,
    });
    const { storedName: _s, ...meta } = record;
    res.status(201).json({
      image: meta,
      dataUrl: `data:${result.mimeType};base64,${result.data}`,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.get('/api/images/:id/file', requireAuth, (req: AuthRequest, res: Response) => {
  const img = db.getImage(req.user!.id, String(req.params['id']));
  if (!img) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  try {
    const safePath = resolveSafeChildPath(IMAGES_DIR, img.storedName);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Image file missing.' });
      return;
    }
    res.setHeader('Content-Type', img.mimeType);
    res.sendFile(safePath);
  } catch {
    res.status(400).json({ error: 'Invalid image path.' });
  }
});

app.delete('/api/images/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const deleted = await db.deleteImage(req.user!.id, String(req.params['id']));
  if (!deleted) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  res.json({ ok: true });
});

// --- REAL AI PAPER GENERATION & ENHANCEMENT ---
const generatePaperSchema = z.object({
  className: z.string().trim().min(1).max(40),
  subject: z.string().trim().min(1).max(60),
  board: z.string().trim().min(1).max(40),
  medium: z.enum(['English', 'Urdu']),
  examTitle: z.string().trim().min(1).max(160),
  bookId: z.string().trim().max(120).optional(),
  bookTitle: z.string().trim().max(160).optional(),
  chapters: z.array(z.string().trim().min(1).max(160)).min(1).max(25),
  pagesRange: z.string().trim().max(40).optional(),
  duration: z.string().trim().min(1).max(60),
  difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Mixed']),
  model: z.string().trim().max(80).optional(),
  useKnowledgeBase: z.boolean().optional(),
  includeAiGenerated: z.boolean().optional(),
  questionTypes: z
    .array(
      z.object({
        type: z.enum(['mcq', 'short', 'long', 'fill_blank', 'true_false', 'numerical']),
        count: z.number().int().min(1).max(50),
        marksEach: z.number().min(0.5).max(50),
        optionalCount: z.number().int().min(0).max(25).optional(),
      }),
    )
    .min(1)
    .max(6),
});

app.post('/api/papers/generate', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const parsed = generatePaperSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper blueprint.' });
    return;
  }
  try {
    if (parsed.data.useKnowledgeBase !== false) {
      const kbCheck = kbStore.listQuestions({
        className: parsed.data.className,
        subject: parsed.data.subject,
        board: parsed.data.board,
        bookId: parsed.data.bookId || undefined,
        includeAiGenerated: parsed.data.includeAiGenerated !== false,
        limit: 1,
      });
      if (kbCheck.total > 0 || parsed.data.useKnowledgeBase === true) {
        const grounded = await generateKbGroundedPaper(parsed.data);
        if (grounded.tokensIn > 0 || grounded.tokensOut > 0) {
          await db.recordUsage({
            userId: req.user!.id,
            type: 'tool',
            model: grounded.model,
            tokensIn: grounded.tokensIn,
            tokensOut: grounded.tokensOut,
            estimated: true,
          });
        }
        res.json({
          sections: grounded.sections,
          model: grounded.model,
          kbMetadata: grounded.kbMetadata,
        });
        return;
      }
    }

    const result = await generateExamPaperWithGemini(parsed.data);
    await db.recordUsage({
      userId: req.user!.id,
      type: 'tool',
      model: result.model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      estimated: result.estimated,
    });
    res.json({
      sections: result.sections,
      model: result.model,
      kbMetadata: {
        usedKnowledgeBase: false,
        kbMatchedCount: 0,
        originalTextbookCount: 0,
        aiKbCount: 0,
        aiGapFilledCount: 0,
        syllabusCoverage: [],
        missingTypesFilledByAi: [],
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const enhanceQuestionSchema = z.object({
  mode: z.enum(['regenerate', 'answer_key', 'classify']),
  className: z.string().trim().min(1).max(40),
  subject: z.string().trim().min(1).max(60),
  board: z.string().trim().min(1).max(40),
  medium: z.enum(['English', 'Urdu']),
  chapter: z.string().trim().max(160).optional(),
  type: z.string().trim().min(1).max(30),
  marks: z.number().min(0.5).max(50),
  currentText: z.string().trim().min(1).max(2000),
  options: z.array(z.string().max(400)).max(6).optional(),
  model: z.string().trim().max(80).optional(),
});

app.post('/api/papers/enhance-question', requireAuth, aiLimiter, async (req: AuthRequest, res: Response) => {
  const parsed = enhanceQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question enhancement request.' });
    return;
  }
  try {
    const result = await enhanceQuestionWithGemini(parsed.data);
    await db.recordUsage({
      userId: req.user!.id,
      type: 'tool',
      model: result.model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      estimated: true,
    });
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// --- REAL VECTOR A4 PDF EXPORT (FULL URDU NASTALIQ + ENGLISH SHAPING) ---
const pdfExportSchema = z.object({
  title: z.string().max(200),
  schoolName: z.string().max(200),
  schoolTagline: z.string().max(200).optional(),
  schoolLogoDataUrl: z.string().max(3_200_000).optional(),
  examTitle: z.string().max(200),
  className: z.string().max(60),
  subject: z.string().max(80),
  board: z.string().max(60),
  medium: z.enum(['English', 'Urdu']),
  duration: z.string().max(60),
  date: z.string().max(40),
  includeStudentInfo: z.boolean().optional(),
  sourceLabel: z.string().max(240).optional(),
  mode: z.enum(['paper', 'answer_key', 'both']).default('paper'),
  sections: z
    .array(
      z.object({
        title: z.string().max(200),
        instructions: z.string().max(600).optional(),
        type: z.string().max(40),
        questions: z.array(
          z.object({
            type: z.string().max(40),
            text: z.string().max(4000),
            options: z.array(z.string().max(600)).max(8).optional(),
            correctAnswer: z.string().max(600).optional(),
            answerNotes: z.string().max(3000).optional(),
            markingPoints: z.array(z.string().max(400)).max(20).optional(),
            marks: z.number().min(0).max(200),
          }),
        ).max(150),
      }),
    )
    .max(30),
});

// --- PCTB PRELOADED KNOWLEDGE BASE API ---
function requireKbAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role === 'admin') {
  const allowRaw = process.env['ADMIN_EMAILS']?.trim();
  if (!allowRaw) {
    res.status(403).json({ error: 'Administrator permission is required to modify the shared knowledge base.' });
    return;
  }
  const allowed = new Set(allowRaw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  if (req.user.role === 'admin' || allowed.has(req.user.email.toLowerCase())) {
    next();
    return;
  }
  res.status(403).json({ error: 'Administrator permission is required to modify the shared knowledge base.' });
}

const kbPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024 },
});

app.get('/api/kb/stats', requireAuth, (_req: AuthRequest, res: Response) => {
  sendCacheableJson(_req, res, kbStore.getStats());
});

app.get('/api/kb/availability', requireAuth, (req: AuthRequest, res: Response) => {
  const className = typeof req.query['className'] === 'string' ? req.query['className'] : undefined;
  const subject = typeof req.query['subject'] === 'string' ? req.query['subject'] : undefined;
  const board = typeof req.query['board'] === 'string' ? req.query['board'] : undefined;
  const bookId = typeof req.query['bookId'] === 'string' ? req.query['bookId'] : undefined;
  const { total, questions } = kbStore.listQuestions({ className, subject, board, bookId, limit: 500 });
  const originalCount = questions.filter((q) => q.origin === 'original').length;
  const aiCount = questions.filter((q) => q.origin === 'ai_generated').length;
  const books = kbStore.listBooks({ className, subject, board }).filter((b) => b.readyForAi || b.originalQuestionsCount > 0 || b.aiQuestionsCount > 0);
  const chapters = books.flatMap((b) => kbStore.listChapters(b.id)).map((c) => ({ id: c.id, number: c.number, title: c.title, bookId: c.bookId }));
  sendCacheableJson(req, res, {
    totalQuestions: total,
    originalCount,
    aiCount,
    readyBooks: books.map((b) => ({ id: b.id, title: b.title, className: b.className, subject: b.subject, medium: b.medium })),
    chapters,
  });
});

app.get('/api/kb/books', requireAuth, (req: AuthRequest, res: Response) => {
  const books = kbStore.listBooks({
    className: typeof req.query['className'] === 'string' ? req.query['className'] : undefined,
    subject: typeof req.query['subject'] === 'string' ? req.query['subject'] : undefined,
    board: typeof req.query['board'] === 'string' ? req.query['board'] : undefined,
    medium: typeof req.query['medium'] === 'string' ? req.query['medium'] : undefined,
    status: typeof req.query['status'] === 'string' ? (req.query['status'] as KbBookStatus) : undefined,
    provider: typeof req.query['provider'] === 'string' ? (req.query['provider'] as KbSourceProvider) : undefined,
    search: typeof req.query['q'] === 'string' ? req.query['q'] : undefined,
  });
  sendCacheableJson(req, res, { books });
});

app.get('/api/kb/books/:id', requireAuth, (req: AuthRequest, res: Response) => {
  const book = kbStore.getBook(String(req.params['id']));
  if (!book) {
    res.status(404).json({ error: 'Textbook not found.' });
    return;
  }
  const chapters = kbStore.listChapters(book.id);
  res.json({ book, chapters });
});

app.get('/api/kb/books/:id/chapters', requireAuth, (req: AuthRequest, res: Response) => {
  const chapters = kbStore.listChapters(String(req.params['id']));
  res.json({ chapters });
});

app.get('/api/kb/books/:id/pages', requireAuth, (req: AuthRequest, res: Response) => {
  const bookId = String(req.params['id']);
  let pages = kbStore.getBookPages(bookId);
  if (req.query['needsReview'] === 'true') {
    pages = pages.filter((p) => p.needsReview || p.failed);
  }
  res.json({ pages });
});

app.get('/api/kb/questions', requireAuth, (req: AuthRequest, res: Response) => {
  const result = kbStore.listQuestions({
    className: typeof req.query['className'] === 'string' ? req.query['className'] : undefined,
    subject: typeof req.query['subject'] === 'string' ? req.query['subject'] : undefined,
    board: typeof req.query['board'] === 'string' ? req.query['board'] : undefined,
    bookId: typeof req.query['bookId'] === 'string' ? req.query['bookId'] : undefined,
    chapterId: typeof req.query['chapterId'] === 'string' ? req.query['chapterId'] : undefined,
    type: typeof req.query['type'] === 'string' ? req.query['type'] : undefined,
    difficulty: typeof req.query['difficulty'] === 'string' ? req.query['difficulty'] : undefined,
    origin: typeof req.query['origin'] === 'string' ? (req.query['origin'] as KbQuestionOrigin | 'all') : undefined,
    verificationStatus: typeof req.query['verificationStatus'] === 'string' ? (req.query['verificationStatus'] as KbVerificationStatus | 'all') : undefined,
    search: typeof req.query['q'] === 'string' ? req.query['q'] : undefined,
    limit: req.query['limit'] ? Number(req.query['limit']) : 80,
    offset: req.query['offset'] ? Number(req.query['offset']) : 0,
  });
  res.json(result);
});

app.get('/api/kb/answers/:questionId', requireAuth, (req: AuthRequest, res: Response) => {
  const answer = kbStore.getAnswerByQuestionId(String(req.params['questionId']));
  if (!answer) {
    res.status(404).json({ error: 'Answer record not found.' });
    return;
  }
  res.json({ answer });
});

app.get('/api/kb/jobs', requireAuth, (_req: AuthRequest, res: Response) => {
  res.json({ jobs: kbStore.listJobs(), running: isImportJobRunning() });
});

app.post('/api/kb/catalog/scan', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    provider: z.enum(['archive_org', 'literaria', 'manual_url']).default('archive_org'),
    url: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid catalog scan request.' });
    return;
  }
  try {
    if (parsed.data.provider === 'archive_org') {
      const result = await scanArchiveOrgPctbCatalog();
      res.json(result);
      return;
    }
    const targetUrl = parsed.data.url || 'https://literaria.edu.pk/pctb-e-books/';
    assertSafeRemoteUrl(targetUrl);
    const result = await scanRemoteCatalogUrl(targetUrl, parsed.data.provider);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Catalog scan failed.' });
  }
});

app.post('/api/kb/catalog/import-html', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    html: z.string().min(20).max(2_500_000),
    baseUrl: z.string().url().default('https://literaria.edu.pk/pctb-e-books/'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid catalog HTML and base URL.' });
    return;
  }
  try {
    assertSafeRemoteUrl(parsed.data.baseUrl);
    const result = await importCatalogFromHtml(parsed.data.html, parsed.data.baseUrl);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'HTML catalog import failed.' });
  }
});

app.post('/api/kb/books/add-url', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    title: z.string().trim().min(2).max(160),
    className: z.string().trim().min(1).max(40),
    subject: z.string().trim().min(1).max(80),
    board: z.string().trim().min(1).max(40).default('Punjab'),
    medium: z.enum(['English', 'Urdu', 'Bilingual']).default('English'),
    edition: z.string().trim().max(100).default('Teacher Added'),
    session: z.string().trim().max(60).default('2026–27'),
    url: z.string().trim().url().max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid textbook URL payload.' });
    return;
  }
  try {
    const dlUrl = normalizeDownloadUrl(parsed.data.url);
    const now = new Date().toISOString();
    const book = await kbStore.upsertBook({
      id: slugBookId('manual_url', dlUrl),
      sourceProvider: 'manual_url',
      className: parsed.data.className,
      board: parsed.data.board,
      subject: parsed.data.subject,
      title: parsed.data.title,
      edition: parsed.data.edition,
      medium: parsed.data.medium,
      session: parsed.data.session,
      sourceUrl: parsed.data.url,
      downloadUrl: dlUrl,
      status: 'discovered',
      totalPages: 0,
      processedPages: 0,
      ocrPages: 0,
      failedPages: 0,
      failedPageNumbers: [],
      chaptersCount: 0,
      originalQuestionsCount: 0,
      aiQuestionsCount: 0,
      answersCount: 0,
      readyForAi: false,
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json({ book });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not add URL.' });
  }
});

app.post('/api/kb/books/upload-pdf', requireAuth, requireKbAdmin, uploadLimiter, kbPdfUpload.single('file'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No PDF file provided.' });
    return;
  }
  const schema = z.object({
    title: z.string().trim().min(2).max(160),
    className: z.string().trim().min(1).max(40),
    subject: z.string().trim().min(1).max(80),
    board: z.string().trim().min(1).max(40).default('Punjab'),
    medium: z.enum(['English', 'Urdu', 'Bilingual']).default('English'),
    edition: z.string().trim().max(100).default('Uploaded Textbook PDF'),
    session: z.string().trim().max(60).default('2026–27'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid textbook metadata.' });
    return;
  }
  if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
    return;
  }
  try {
    await scanUploadedBytes(file.buffer, path.basename(file.originalname), 'application/pdf');
  } catch (scanErr) {
    if (scanErr instanceof MalwareScanError) {
      res.status(scanErr.status).json({ error: scanErr.message });
      return;
    }
    next(scanErr);
    return;
  }
  const bookId = slugBookId('upload', `${file.originalname}:${Date.now()}`);
  const storedName = `${bookId}.pdf`;
  fs.mkdirSync(KB_PDFS_DIR, { recursive: true });
  const target = resolveSafeKbPath(KB_PDFS_DIR, storedName);
  await fs.promises.writeFile(target, file.buffer);
  if (!hasPdfMagicBytes(target)) {
    fs.unlinkSync(target);
    res.status(400).json({ error: 'Invalid PDF signature.' });
    return;
  }
  const now = new Date().toISOString();
  const book = await kbStore.upsertBook({
    id: bookId,
    sourceProvider: 'upload',
    className: parsed.data.className,
    board: parsed.data.board,
    subject: parsed.data.subject,
    title: parsed.data.title,
    edition: parsed.data.edition,
    medium: parsed.data.medium,
    session: parsed.data.session,
    sourceUrl: `upload://${path.basename(file.originalname)}`,
    downloadUrl: `upload://${storedName}`,
    fileSizeBytes: file.size,
    pdfStoredName: storedName,
    status: 'downloaded',
    totalPages: 0,
    processedPages: 0,
    ocrPages: 0,
    failedPages: 0,
    failedPageNumbers: [],
    chaptersCount: 0,
    originalQuestionsCount: 0,
    aiQuestionsCount: 0,
    answersCount: 0,
    readyForAi: false,
    createdAt: now,
    updatedAt: now,
  });
  res.status(201).json({ book });
});

app.post('/api/kb/import/start', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    bookIds: z.array(z.string()).max(250).optional(),
    maxPages: z.number().int().min(1).max(400).default(40),
    maxChaptersPerBook: z.number().int().min(1).max(30).default(4),
    generateAiQuestions: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid import job options.' });
    return;
  }
  const targetIds =
    parsed.data.bookIds && parsed.data.bookIds.length > 0
      ? parsed.data.bookIds
      : kbStore
          .listBooks()
          .filter((b) => b.status === 'discovered' || b.status === 'downloaded')
          .map((b) => b.id);
  if (targetIds.length === 0) {
    res.json({ message: 'No pending books to import.', job: kbStore.getActiveJob() });
    return;
  }
  const job = await startImportJob({
    mode: parsed.data.bookIds?.length === 1 ? 'single' : 'all',
    bookIds: targetIds,
    maxPages: parsed.data.maxPages,
    maxChaptersPerBook: parsed.data.maxChaptersPerBook,
    generateAiQuestions: parsed.data.generateAiQuestions,
  });
  res.json({ job });
});

app.post('/api/kb/import/resume', requireAuth, requireKbAdmin, async (_req: AuthRequest, res: Response) => {
  const remaining = kbStore
    .listBooks()
    .filter((b) => b.status === 'discovered' || b.status === 'downloaded' || b.status === 'processing')
    .map((b) => b.id);
  if (remaining.length === 0) {
    res.json({ message: 'No pending books left to resume.', job: kbStore.getActiveJob() });
    return;
  }
  const job = await startImportJob({ mode: 'resume', bookIds: remaining, maxPages: 40, maxChaptersPerBook: 4, generateAiQuestions: true });
  res.json({ job });
});

app.post('/api/kb/import/pause', requireAuth, requireKbAdmin, (_req: AuthRequest, res: Response) => {
  requestPauseImportJob();
  res.json({ ok: true, message: 'Pause requested; the runner will stop after the current book completes.' });
});

app.post('/api/kb/import/retry-failed', requireAuth, requireKbAdmin, async (_req: AuthRequest, res: Response) => {
  const failed = kbStore.listBooks({ status: 'failed' }).map((b) => b.id);
  if (failed.length === 0) {
    res.json({ message: 'No failed books to retry.', job: kbStore.getActiveJob() });
    return;
  }
  const job = await startImportJob({ mode: 'retry_failed', bookIds: failed, maxPages: 40, maxChaptersPerBook: 4, generateAiQuestions: true });
  res.json({ job });
});

app.post('/api/kb/books/:id/reprocess', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const bookId = String(req.params['id']);
  const book = kbStore.getBook(bookId);
  if (!book) {
    res.status(404).json({ error: 'Textbook not found.' });
    return;
  }
  const schema = z.object({
    maxPages: z.number().int().min(1).max(400).default(50),
    maxChaptersPerBook: z.number().int().min(1).max(30).default(5),
    generateAiQuestions: z.boolean().default(true),
    cleanOcrWithGemini: z.boolean().default(false),
    sync: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reprocess options.' });
    return;
  }
  if (parsed.data.sync) {
    try {
      const updated = await processSingleBook(bookId, {
        maxPages: parsed.data.maxPages,
        maxChaptersToExtract: parsed.data.maxChaptersPerBook,
        generateAiQuestions: parsed.data.generateAiQuestions,
        cleanOcrWithGemini: parsed.data.cleanOcrWithGemini,
      });
      res.json({ book: updated });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Book processing failed.' });
    }
    return;
  }
  const job = await startImportJob({
    mode: 'single',
    bookIds: [bookId],
    maxPages: parsed.data.maxPages,
    maxChaptersPerBook: parsed.data.maxChaptersPerBook,
    generateAiQuestions: parsed.data.generateAiQuestions,
  });
  res.json({ job });
});

app.post('/api/kb/books/:id/generate-ai-questions', requireAuth, requireKbAdmin, aiLimiter, async (req: AuthRequest, res: Response) => {
  const bookId = String(req.params['id']);
  const book = kbStore.getBook(bookId);
  if (!book) {
    res.status(404).json({ error: 'Textbook not found.' });
    return;
  }
  try {
    const result = await generateAiQuestionsForBook(bookId, { mcq: 5, short: 4, long: 1 });
    res.json({ ...result, book: kbStore.getBook(bookId) });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/kb/books/:id/approve', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const updated = await kbStore.approveBookContent(String(req.params['id']), req.user!.email);
  if (!updated) {
    res.status(404).json({ error: 'Textbook not found.' });
    return;
  }
  res.json({ book: updated });
});

app.patch('/api/kb/questions/:id', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    text: z.string().trim().min(3).max(4000).optional(),
    options: z.array(z.string().max(600)).max(8).optional(),
    marks: z.number().min(0.5).max(100).optional(),
    difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(),
    topic: z.string().trim().max(200).optional(),
    chapterName: z.string().trim().max(200).optional(),
    sourcePage: z.number().int().min(1).max(2000).optional(),
    verificationStatus: z.enum(['unverified', 'needs_review', 'verified', 'rejected']).optional(),
    answer: z
      .object({
        correctAnswer: z.string().max(2000).optional(),
        explanation: z.string().max(4000).optional(),
        solutionSteps: z.array(z.string().max(600)).max(20).optional(),
        markingPoints: z.array(z.string().max(400)).max(20).optional(),
        verificationStatus: z.enum(['unverified', 'needs_review', 'verified', 'rejected']).optional(),
        origin: z.enum(['textbook_verified', 'ai_suggested']).optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }
  const { answer, ...qPatch } = parsed.data;
  const result = await kbStore.updateQuestion(String(req.params['id']), qPatch, answer);
  if (!result) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }
  res.json(result);
});

app.patch('/api/kb/pages/:bookId/:pageNum', requireAuth, requireKbAdmin, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    correctedText: z.string().max(50_000),
    needsReview: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid page OCR correction payload.' });
    return;
  }
  const updated = await kbStore.updateBookPage(String(req.params['bookId']), Number(req.params['pageNum']), {
    correctedText: parsed.data.correctedText,
    method: 'manual',
    confidence: 1,
    needsReview: parsed.data.needsReview,
    failed: false,
    error: undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Page not found.' });
    return;
  }
  res.json({ page: updated });
});

app.post('/api/export/pdf', requireAuth, pdfLimiter, async (req: AuthRequest, res: Response) => {
  const parsed = pdfExportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper data for PDF export.' });
    return;
  }
  if (!findHeadlessChromium()) {
    res.status(501).json({ error: 'Server PDF rendering engine is unavailable in this environment.' });
    return;
  }
  try {
    const buffer = await renderPaperPdfBuffer(parsed.data as PdfPaperPayload);
    const safeName =
      (parsed.data.title || 'paper-buddy-exam')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'paper-buddy-exam';
    const suffix = parsed.data.mode === 'answer_key' ? '-answer-key' : parsed.data.mode === 'both' ? '-with-key' : '';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}${suffix}.pdf"`);
    res.send(buffer);
  } catch (err) {
    console.error('PDF export error:', err);
    res.status(500).json({ error: 'Could not render PDF document on server.' });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

async function startServer(): Promise<void> {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Paper Buddy server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Paper Buddy server:', err);
  process.exit(1);
});
