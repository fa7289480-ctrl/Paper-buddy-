export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  avatarUrl?: string;
  role: 'user' | 'admin';
  createdAt: string;
  updatedAt: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: 'user' | 'admin';
  createdAt: string;
  updatedAt: string;
}

export interface UserSettingsRecord {
  userId: string;
  theme: 'light' | 'dark' | 'system';
  language: string;
  defaultModel: string;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  systemPrompt: string;
  autoTitle: boolean;
  sendOnEnter: boolean;
  saveHistory: boolean;
  fontSize: 'compact' | 'default' | 'comfortable';
  updatedAt: string;
}

export interface AttachmentRef {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'pdf' | 'image' | 'text' | 'docx' | 'csv' | 'xlsx';
  previewDataUrl?: string;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model?: string;
  toolId?: string;
  attachments?: AttachmentRef[];
  tokensIn?: number;
  tokensOut?: number;
  tokensEstimated?: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  pinned: boolean;
  model: string;
  toolId?: string;
  branchedFromId?: string;
  shareToken?: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedFileRecord {
  id: string;
  userId: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'pdf' | 'image' | 'text' | 'docx' | 'csv' | 'xlsx';
  extractedText?: string;
  summaryPreview?: string;
  createdAt: string;
}

export interface GeneratedImageRecord {
  id: string;
  userId: string;
  prompt: string;
  aspectRatio: string;
  stylePreset: string;
  model: string;
  mimeType: string;
  storedName: string;
  createdAt: string;
}

export interface UsageRecord {
  id: string;
  userId: string;
  type: 'chat' | 'image' | 'file_analysis' | 'tool';
  model: string;
  tokensIn: number;
  tokensOut: number;
  estimated: boolean;
  createdAt: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  used: boolean;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  settings: UserSettingsRecord[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  files: UploadedFileRecord[];
  generatedImages: GeneratedImageRecord[];
  usageRecords: UsageRecord[];
  passwordResets: PasswordResetRecord[];
  sessions: SessionRecord[];
}

export interface ModelDescriptor {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  category: 'text' | 'image';
  tier: 'standard' | 'advanced';
  supportsThinking: boolean;
  supportsVision: boolean;
  supportsPdf: boolean;
}
