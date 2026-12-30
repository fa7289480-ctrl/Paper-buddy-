import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ConversationRecord,
  DatabaseSchema,
  GeneratedImageRecord,
  MessageRecord,
  PasswordResetRecord,
  SafeUser,
  SessionRecord,
  UploadedFileRecord,
  UsageRecord,
  UserRecord,
  UserSettingsRecord,
} from './types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const IMAGES_DIR = path.resolve(DATA_DIR, 'images');
const DB_FILE = path.resolve(DATA_DIR, 'paperbuddy-db.json');

const EMPTY_DB: DatabaseSchema = {
  users: [],
  settings: [],
  conversations: [],
  messages: [],
  files: [],
  generatedImages: [],
  usageRecords: [],
  passwordResets: [],
  sessions: [],
};

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

let memoryDb: DatabaseSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function loadDb(): DatabaseSchema {
  if (memoryDb) return memoryDb;
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    memoryDb = structuredClone(EMPTY_DB);
    fs.writeFileSync(DB_FILE, JSON.stringify(memoryDb, null, 2), 'utf-8');
    return memoryDb;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    memoryDb = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      settings: Array.isArray(parsed.settings) ? parsed.settings : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      files: Array.isArray(parsed.files) ? parsed.files : [],
      generatedImages: Array.isArray(parsed.generatedImages) ? parsed.generatedImages : [],
      usageRecords: Array.isArray(parsed.usageRecords) ? parsed.usageRecords : [],
      passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch (err) {
    console.error('Failed to read database file; backing up corrupt file before recovery:', err);
    try {
      const backupPath = path.resolve(DATA_DIR, `paperbuddy-db.corrupt-${Date.now()}.json`);
      fs.copyFileSync(DB_FILE, backupPath);
      console.error(`Corrupt database backed up to: ${backupPath}`);
    } catch (backupErr) {
      console.error('Could not back up corrupt database file:', backupErr);
    }
    memoryDb = structuredClone(EMPTY_DB);
  }
  return memoryDb;
}

function persistDb(): Promise<void> {
  ensureDirs();
  const snapshot = JSON.stringify(loadDb(), null, 2);
  writeQueue = writeQueue.then(async () => {
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpFile, snapshot, 'utf-8');
    await fs.promises.rename(tmpFile, DB_FILE);
  });
  return writeQueue;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function defaultSettings(userId: string): UserSettingsRecord {
  return {
    userId,
    theme: 'light',
    language: 'English',
    defaultModel: 'gemini-helium',
    thinkingLevel: 'medium',
    systemPrompt: '',
    autoTitle: true,
    sendOnEnter: true,
    saveHistory: true,
    fontSize: 'default',
    updatedAt: new Date().toISOString(),
  };
}

export const db = {
  // Users
  findUserByEmail(email: string): UserRecord | undefined {
    const normalized = email.trim().toLowerCase();
    return loadDb().users.find((u) => u.email.toLowerCase() === normalized);
  },

  findUserById(id: string): UserRecord | undefined {
    return loadDb().users.find((u) => u.id === id);
  },

  async createUser(input: { name: string; email: string; passwordHash: string }): Promise<UserRecord> {
    const data = loadDb();
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: newId('usr'),
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash: input.passwordHash,
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
    data.users.push(user);
    data.settings.push(defaultSettings(user.id));
    await persistDb();
    return user;
  },

  async updateUser(userId: string, patch: Partial<Pick<UserRecord, 'name' | 'passwordHash' | 'avatarUrl'>>): Promise<UserRecord | undefined> {
    const data = loadDb();
    const user = data.users.find((u) => u.id === userId);
    if (!user) return undefined;
    if (patch.name !== undefined) user.name = patch.name.trim();
    if (patch.passwordHash !== undefined) user.passwordHash = patch.passwordHash;
    if (patch.avatarUrl !== undefined) user.avatarUrl = patch.avatarUrl;
    user.updatedAt = new Date().toISOString();
    await persistDb();
    return user;
  },

  async revokeSession(sessionId: string, userId: string): Promise<void> {
    const session = loadDb().sessions.find(
      (entry) => entry.id === sessionId && entry.userId === userId && !entry.revokedAt,
    );
    if (!session) return;
    session.revokedAt = new Date().toISOString();
    await persistDb();
  },

  async revokeAllSessions(userId: string): Promise<void> {
    const now = new Date().toISOString();
    let changed = false;
    for (const session of loadDb().sessions) {
      if (session.userId === userId && !session.revokedAt) {
        session.revokedAt = now;
        changed = true;
      }
    }
    if (changed) await persistDb();
  },

  async deleteUserAndData(userId: string): Promise<void> {
    const data = loadDb();
    // Clean up uploaded files and generated images on disk
    for (const f of data.files.filter((x) => x.userId === userId)) {
      removeFileSafely(UPLOADS_DIR, f.storedName);
    }
    for (const img of data.generatedImages.filter((x) => x.userId === userId)) {
      removeFileSafely(IMAGES_DIR, img.storedName);
    }
    data.users = data.users.filter((u) => u.id !== userId);
    data.settings = data.settings.filter((s) => s.userId !== userId);
    data.conversations = data.conversations.filter((c) => c.userId !== userId);
    data.messages = data.messages.filter((m) => m.userId !== userId);
    data.files = data.files.filter((f) => f.userId !== userId);
    data.generatedImages = data.generatedImages.filter((g) => g.userId !== userId);
    data.usageRecords = data.usageRecords.filter((u) => u.userId !== userId);
    data.passwordResets = data.passwordResets.filter((p) => p.userId !== userId);
    data.sessions = data.sessions.filter((s) => s.userId !== userId);
    await persistDb();
  },

  async createSession(input: Omit<SessionRecord, 'createdAt' | 'revokedAt'>): Promise<SessionRecord> {
    const data = loadDb();
    if (!data.users.some((user) => user.id === input.userId)) {
      throw new Error('Cannot create a session for a missing account.');
    }
    const now = new Date();
    const expiresAt = Date.parse(input.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
      throw new Error('Cannot create an expired or invalid session.');
    }
    if (!/^[a-f0-9]{64}$/i.test(input.tokenHash)) {
      throw new Error('Session token hash must be a SHA-256 hex digest.');
    }
    data.sessions = data.sessions.filter((session) => new Date(session.expiresAt).getTime() > now.getTime());
    if (data.sessions.some((session) => session.id === input.id)) {
      throw new Error('Cannot create a session with a duplicate identifier.');
    }
    const session: SessionRecord = {
      ...input,
      createdAt: now.toISOString(),
    };
    data.sessions.push(session);
    await persistDb();
    return session;
  },

  hasActiveSession(tokenHash: string, userId: string, expiresAt: string): boolean {
    const now = Date.now();
    const expiresAtMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now) return false;
    return loadDb().sessions.some(
      (session) =>
        session.tokenHash === tokenHash &&
        session.userId === userId &&
        session.expiresAt === expiresAt &&
        !session.revokedAt &&
        Date.parse(session.expiresAt) > now,
    );
  },

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const data = loadDb();
    const now = new Date().toISOString();
    let changed = false;
    for (const session of data.sessions) {
      if (session.tokenHash === tokenHash && !session.revokedAt) {
        session.revokedAt = now;
        changed = true;
      }
    }
    if (changed) await persistDb();
  },

  // Settings
  getSettings(userId: string): UserSettingsRecord {
    const existing = loadDb().settings.find((s) => s.userId === userId);
    return existing ?? defaultSettings(userId);
  },

  async upsertSettings(userId: string, patch: Partial<Omit<UserSettingsRecord, 'userId' | 'updatedAt'>>): Promise<UserSettingsRecord> {
    const data = loadDb();
    let existing = data.settings.find((s) => s.userId === userId);
    if (!existing) {
      existing = defaultSettings(userId);
      data.settings.push(existing);
    }
    Object.assign(existing, patch, { updatedAt: new Date().toISOString() });
    await persistDb();
    return existing;
  },

  // Password Resets
  async createPasswordReset(userId: string, tokenHash: string, expiresAt: string): Promise<PasswordResetRecord> {
    const data = loadDb();
    // Invalidate older unused tokens for this user
    for (const t of data.passwordResets) {
      if (t.userId === userId && !t.used) t.used = true;
    }
    const record: PasswordResetRecord = {
      id: newId('rst'),
      userId,
      tokenHash,
      expiresAt,
      used: false,
      createdAt: new Date().toISOString(),
    };
    data.passwordResets.push(record);
    await persistDb();
    return record;
  },

  async consumePasswordResetToken(tokenHash: string, passwordHash: string): Promise<boolean> {
    const data = loadDb();
    const now = new Date();
    const reset = data.passwordResets.find(
      (record) => record.tokenHash === tokenHash && !record.used && new Date(record.expiresAt).getTime() > now.getTime(),
    );
    if (!reset) return false;
    const user = data.users.find((record) => record.id === reset.userId);
    if (!user) return false;
    const nowIso = now.toISOString();
    user.passwordHash = passwordHash;
    user.updatedAt = nowIso;
    for (const record of data.passwordResets) {
      if (record.userId === user.id && !record.used) record.used = true;
    }
    for (const session of data.sessions) {
      if (session.userId === user.id && !session.revokedAt) session.revokedAt = nowIso;
    }
    await persistDb();
    return true;
  },

  // Conversations
  listConversations(userId: string, search?: string): ConversationRecord[] {
    const q = search?.trim().toLowerCase() ?? '';
    return loadDb()
      .conversations.filter((c) => {
        if (c.userId !== userId) return false;
        if (!q) return true;
        return c.title.toLowerCase().includes(q) || c.lastMessagePreview.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  },

  getConversation(userId: string, conversationId: string): ConversationRecord | undefined {
    return loadDb().conversations.find((c) => c.id === conversationId && c.userId === userId);
  },

  getConversationByShareToken(shareToken: string): { conversation: ConversationRecord; messages: MessageRecord[] } | undefined {
    const data = loadDb();
    const conv = data.conversations.find((c) => c.shareToken && c.shareToken === shareToken);
    if (!conv) return undefined;
    const msgs = data.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return { conversation: conv, messages: msgs };
  },

  async createConversation(input: {
    userId: string;
    title: string;
    model: string;
    toolId?: string;
    branchedFromId?: string;
  }): Promise<ConversationRecord> {
    const data = loadDb();
    const now = new Date().toISOString();
    const conv: ConversationRecord = {
      id: newId('cnv'),
      userId: input.userId,
      title: input.title.trim() || 'New chat',
      pinned: false,
      model: input.model,
      toolId: input.toolId,
      branchedFromId: input.branchedFromId,
      messageCount: 0,
      lastMessagePreview: '',
      createdAt: now,
      updatedAt: now,
    };
    data.conversations.push(conv);
    await persistDb();
    return conv;
  },

  async updateConversation(
    userId: string,
    conversationId: string,
    patch: Partial<Pick<ConversationRecord, 'title' | 'pinned' | 'model' | 'shareToken' | 'lastMessagePreview' | 'messageCount'>>,
  ): Promise<ConversationRecord | undefined> {
    const conv = loadDb().conversations.find((c) => c.id === conversationId && c.userId === userId);
    if (!conv) return undefined;
    Object.assign(conv, patch, { updatedAt: new Date().toISOString() });
    await persistDb();
    return conv;
  },

  async deleteConversation(userId: string, conversationId: string): Promise<boolean> {
    const data = loadDb();
    const exists = data.conversations.some((c) => c.id === conversationId && c.userId === userId);
    if (!exists) return false;
    data.conversations = data.conversations.filter((c) => !(c.id === conversationId && c.userId === userId));
    data.messages = data.messages.filter((m) => !(m.conversationId === conversationId && m.userId === userId));
    await persistDb();
    return true;
  },

  async clearAllConversations(userId: string): Promise<void> {
    const data = loadDb();
    data.conversations = data.conversations.filter((c) => c.userId !== userId);
    data.messages = data.messages.filter((m) => m.userId !== userId);
    await persistDb();
  },

  // Messages
  listMessages(userId: string, conversationId: string): MessageRecord[] {
    return loadDb()
      .messages.filter((m) => m.userId === userId && m.conversationId === conversationId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  },

  getMessage(userId: string, messageId: string): MessageRecord | undefined {
    return loadDb().messages.find((m) => m.userId === userId && m.id === messageId);
  },

  async addMessage(input: Omit<MessageRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<MessageRecord> {
    const data = loadDb();
    const now = new Date().toISOString();
    const msg: MessageRecord = {
      ...input,
      id: newId('msg'),
      createdAt: now,
      updatedAt: now,
    };
    data.messages.push(msg);
    const conv = data.conversations.find((c) => c.id === input.conversationId && c.userId === input.userId);
    if (conv) {
      conv.messageCount = data.messages.filter((m) => m.conversationId === conv.id).length;
      if (input.content.trim()) {
        conv.lastMessagePreview = input.content.replace(/\s+/g, ' ').trim().slice(0, 120);
      }
      conv.updatedAt = now;
    }
    await persistDb();
    return msg;
  },

  async updateMessage(
    userId: string,
    messageId: string,
    patch: Partial<Pick<MessageRecord, 'content' | 'tokensIn' | 'tokensOut' | 'tokensEstimated' | 'error' | 'model'>>,
  ): Promise<MessageRecord | undefined> {
    const msg = loadDb().messages.find((m) => m.userId === userId && m.id === messageId);
    if (!msg) return undefined;
    Object.assign(msg, patch, { updatedAt: new Date().toISOString() });
    await persistDb();
    return msg;
  },

  async deleteMessagesFrom(userId: string, conversationId: string, fromMessageId: string, inclusive: boolean): Promise<number> {
    const data = loadDb();
    const convMsgs = data.messages
      .filter((m) => m.userId === userId && m.conversationId === conversationId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const idx = convMsgs.findIndex((m) => m.id === fromMessageId);
    if (idx === -1) return 0;
    const toRemove = new Set(convMsgs.slice(inclusive ? idx : idx + 1).map((m) => m.id));
    data.messages = data.messages.filter((m) => !toRemove.has(m.id));
    const conv = data.conversations.find((c) => c.id === conversationId && c.userId === userId);
    if (conv) {
      const remaining = convMsgs.slice(0, inclusive ? idx : idx + 1);
      conv.messageCount = remaining.length;
      const last = remaining[remaining.length - 1];
      conv.lastMessagePreview = last ? last.content.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      conv.updatedAt = new Date().toISOString();
    }
    await persistDb();
    return toRemove.size;
  },

  async branchConversation(userId: string, sourceConversationId: string, upToMessageId: string): Promise<ConversationRecord | undefined> {
    const data = loadDb();
    const source = data.conversations.find((c) => c.id === sourceConversationId && c.userId === userId);
    if (!source) return undefined;
    const msgs = data.messages
      .filter((m) => m.userId === userId && m.conversationId === sourceConversationId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const idx = msgs.findIndex((m) => m.id === upToMessageId);
    if (idx === -1) return undefined;
    const now = new Date().toISOString();
    const branch: ConversationRecord = {
      id: newId('cnv'),
      userId,
      title: `${source.title} (Branch)`.slice(0, 80),
      pinned: false,
      model: source.model,
      toolId: source.toolId,
      branchedFromId: source.id,
      messageCount: idx + 1,
      lastMessagePreview: msgs[idx].content.replace(/\s+/g, ' ').trim().slice(0, 120),
      createdAt: now,
      updatedAt: now,
    };
    data.conversations.push(branch);
    for (let i = 0; i <= idx; i++) {
      const src = msgs[i];
      data.messages.push({
        ...src,
        id: newId('msg'),
        conversationId: branch.id,
        createdAt: new Date(Date.now() + i).toISOString(),
        updatedAt: now,
      });
    }
    await persistDb();
    return branch;
  },

  // Files
  listFiles(userId: string): UploadedFileRecord[] {
    return loadDb()
      .files.filter((f) => f.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  getFile(userId: string, fileId: string): UploadedFileRecord | undefined {
    return loadDb().files.find((f) => f.userId === userId && f.id === fileId);
  },

  async createFile(input: Omit<UploadedFileRecord, 'id' | 'createdAt'>): Promise<UploadedFileRecord> {
    const data = loadDb();
    const record: UploadedFileRecord = {
      ...input,
      id: newId('fil'),
      createdAt: new Date().toISOString(),
    };
    data.files.push(record);
    await persistDb();
    return record;
  },

  async deleteFile(userId: string, fileId: string): Promise<boolean> {
    const data = loadDb();
    const file = data.files.find((f) => f.userId === userId && f.id === fileId);
    if (!file) return false;
    removeFileSafely(UPLOADS_DIR, file.storedName);
    data.files = data.files.filter((f) => !(f.userId === userId && f.id === fileId));
    await persistDb();
    return true;
  },

  // Generated Images
  listImages(userId: string): GeneratedImageRecord[] {
    return loadDb()
      .generatedImages.filter((g) => g.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  getImage(userId: string, imageId: string): GeneratedImageRecord | undefined {
    return loadDb().generatedImages.find((g) => g.userId === userId && g.id === imageId);
  },

  async createImage(input: Omit<GeneratedImageRecord, 'id' | 'createdAt'>): Promise<GeneratedImageRecord> {
    const data = loadDb();
    const record: GeneratedImageRecord = {
      ...input,
      id: newId('img'),
      createdAt: new Date().toISOString(),
    };
    data.generatedImages.push(record);
    await persistDb();
    return record;
  },

  async deleteImage(userId: string, imageId: string): Promise<boolean> {
    const data = loadDb();
    const img = data.generatedImages.find((g) => g.userId === userId && g.id === imageId);
    if (!img) return false;
    removeFileSafely(IMAGES_DIR, img.storedName);
    data.generatedImages = data.generatedImages.filter((g) => !(g.userId === userId && g.id === imageId));
    await persistDb();
    return true;
  },

  // Usage Records
  async recordUsage(input: Omit<UsageRecord, 'id' | 'createdAt'>): Promise<UsageRecord> {
    const data = loadDb();
    const record: UsageRecord = {
      ...input,
      id: newId('use'),
      createdAt: new Date().toISOString(),
    };
    data.usageRecords.push(record);
    if (data.usageRecords.length > 5000) {
      data.usageRecords = data.usageRecords.slice(-5000);
    }
    await persistDb();
    return record;
  },

  getUsageSummary(userId: string) {
    const data = loadDb();
    const records = data.usageRecords.filter((r) => r.userId === userId);
    const totalTokensIn = records.reduce((acc, r) => acc + r.tokensIn, 0);
    const totalTokensOut = records.reduce((acc, r) => acc + r.tokensOut, 0);
    const chatRequests = records.filter((r) => r.type === 'chat' || r.type === 'tool').length;
    const fileAnalyses = records.filter((r) => r.type === 'file_analysis').length;
    const imageRequests = records.filter((r) => r.type === 'image').length;
    const conversations = data.conversations.filter((c) => c.userId === userId).length;
    const filesStored = data.files.filter((f) => f.userId === userId).length;
    const imagesStored = data.generatedImages.filter((g) => g.userId === userId).length;
    return {
      totalTokensIn,
      totalTokensOut,
      totalTokens: totalTokensIn + totalTokensOut,
      chatRequests,
      fileAnalyses,
      imageRequests,
      conversations,
      filesStored,
      imagesStored,
      recentRecords: records.slice(-20).reverse(),
    };
  },
};

export function resolveSafeChildPath(baseDir: string, storedName: string): string {
  const safeName = path.basename(storedName);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

function removeFileSafely(baseDir: string, storedName: string): void {
  try {
    const target = resolveSafeChildPath(baseDir, storedName);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch (err) {
    console.error('Failed to remove file on disk:', err);
  }
}
