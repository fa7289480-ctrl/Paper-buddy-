export type AppView =
  | 'dashboard'
  | 'chat'
  | 'paper_generator'
  | 'paper_editor'
  | 'my_papers'
  | 'library'
  | 'knowledge_base'
  | 'question_bank'
  | 'answer_key'
  | 'quality_checker'
  | 'templates'
  | 'tools'
  | 'images'
  | 'files'
  | 'explore'
  | 'settings'
  | 'help';

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: 'user' | 'admin';
  createdAt: string;
  updatedAt: string;
}

export interface UserSettings {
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

export interface AttachmentRef {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'pdf' | 'image' | 'text' | 'docx' | 'csv' | 'xlsx';
}

export interface ChatMessage {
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
  streaming?: boolean;
}

export interface Conversation {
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

export interface UploadedFileMeta {
  id: string;
  userId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'pdf' | 'image' | 'text' | 'docx' | 'csv' | 'xlsx';
  summaryPreview?: string;
  createdAt: string;
}

export interface GeneratedImageMeta {
  id: string;
  userId: string;
  prompt: string;
  aspectRatio: string;
  stylePreset: string;
  model: string;
  mimeType: string;
  createdAt: string;
}

export interface UsageSummary {
  totalTokensIn: number;
  totalTokensOut: number;
  totalTokens: number;
  chatRequests: number;
  fileAnalyses: number;
  imageRequests: number;
  conversations: number;
  filesStored: number;
  imagesStored: number;
  recentRecords: Array<{
    id: string;
    type: string;
    model: string;
    tokensIn: number;
    tokensOut: number;
    estimated: boolean;
    createdAt: string;
  }>;
}

export interface AIToolItem {
  id: string;
  name: string;
  description: string;
  capability: string;
  category: 'Generate' | 'Manage' | 'Review' | 'Export';
  targetView: AppView;
  preset?:
    | 'full_paper'
    | 'mcq_only'
    | 'short_only'
    | 'long_only'
    | 'chapter_test'
    | 'export';
  starterPrompt: string;
}

export const AI_TOOLS: AIToolItem[] = [
  {
    id: 'ai_paper_generator',
    name: 'AI Paper Generator',
    description: 'Guided 4-step builder for board-style examination papers with chapters, marks, and difficulty.',
    capability: 'Local Template Engine',
    category: 'Generate',
    targetView: 'paper_generator',
    preset: 'full_paper',
    starterPrompt: '',
  },
  {
    id: 'mcq_generator',
    name: 'MCQ Generator',
    description: 'Build objective multiple-choice sections with four options, answer keys, and automatic numbering.',
    capability: 'Local Template Engine',
    category: 'Generate',
    targetView: 'paper_generator',
    preset: 'mcq_only',
    starterPrompt: '',
  },
  {
    id: 'short_q_generator',
    name: 'Short Question Generator',
    description: 'Compose structured short-answer question sets mapped to selected chapters and mark weightage.',
    capability: 'Local Template Engine',
    category: 'Generate',
    targetView: 'paper_generator',
    preset: 'short_only',
    starterPrompt: '',
  },
  {
    id: 'long_q_generator',
    name: 'Long Question Generator',
    description: 'Generate detailed subjective and essay-style questions with optional choice formatting.',
    capability: 'Local Template Engine',
    category: 'Generate',
    targetView: 'paper_generator',
    preset: 'long_only',
    starterPrompt: '',
  },
  {
    id: 'question_bank_tool',
    name: 'Question Bank',
    description: 'Search, filter, create, edit, duplicate, and add curated questions directly into active papers.',
    capability: 'Local Storage Library',
    category: 'Manage',
    targetView: 'question_bank',
    starterPrompt: '',
  },
  {
    id: 'book_explorer',
    name: 'Book & Chapter Explorer',
    description: 'Browse PCTB and FBISE curriculum outlines by class, subject, chapter, and page range.',
    capability: 'Outline Catalog',
    category: 'Manage',
    targetView: 'library',
    starterPrompt: '',
  },
  {
    id: 'paper_editor_tool',
    name: 'Paper Editor',
    description: 'Edit school header, logo, instructions, question order, and live marks on an authentic A4 canvas.',
    capability: 'Live A4 Canvas',
    category: 'Manage',
    targetView: 'paper_editor',
    starterPrompt: '',
  },
  {
    id: 'answer_key_tool',
    name: 'Answer Key Generator',
    description: 'Prepare a separate teacher copy with MCQ keys, short answer notes, and marking schemes.',
    capability: 'Teacher Copy Workspace',
    category: 'Review',
    targetView: 'answer_key',
    starterPrompt: '',
  },
  {
    id: 'paper_templates_tool',
    name: 'Paper Templates',
    description: 'Start fast with Weekly, Monthly, Chapter, Midterm, Final, Annual, and Practice paper blueprints.',
    capability: '7 Ready Blueprints',
    category: 'Manage',
    targetView: 'templates',
    starterPrompt: '',
  },
  {
    id: 'pdf_docx_export',
    name: 'PDF & Document Export',
    description: 'Download student papers and separate answer keys as formatted A4 PDF or editable Word DOCX files.',
    capability: 'Client-side Export',
    category: 'Export',
    targetView: 'my_papers',
    preset: 'export',
    starterPrompt: '',
  },
  {
    id: 'chapter_test_tool',
    name: 'Chapter-wise Test Generator',
    description: 'Launch a focused 25-mark single-chapter evaluation mixing MCQs, short answers, and numericals.',
    capability: 'Local Template Engine',
    category: 'Generate',
    targetView: 'paper_generator',
    preset: 'chapter_test',
    starterPrompt: '',
  },
  {
    id: 'quality_checker_tool',
    name: 'Paper Quality Checker',
    description: 'Inspect marks totals, duplicate questions, missing options, numbering, and syllabus coverage.',
    capability: 'Automated Diagnostics',
    category: 'Review',
    targetView: 'quality_checker',
    starterPrompt: '',
  },
];

export const SUGGESTED_PROMPTS = [
  {
    title: 'Class 9 Math Paper',
    subtitle: 'Full midterm structure with marks',
    prompt: 'Create a 50-mark Class 9 Mathematics (Punjab Board) midterm paper covering Matrices and Determinants and Real & Complex Numbers, with MCQs, short questions, and long questions.',
    toolId: 'ai_paper_generator',
    action: 'chat' as const,
  },
  {
    title: '30 MCQs from Chapter 2',
    subtitle: 'Kinematics with answer key',
    prompt: 'Generate 15 conceptual MCQs for Class 9 Physics Chapter 2 (Kinematics) with 4 options each and a separate teacher answer key at the end.',
    toolId: 'mcq_generator',
    action: 'chat' as const,
  },
  {
    title: '50-Mark Science Test',
    subtitle: 'Balanced objective & subjective',
    prompt: 'Draft a 50-mark Class 8 General Science monthly test including 10 MCQs, 10 short questions, and 2 long questions with marking points.',
    toolId: 'chapter_test_tool',
    action: 'chat' as const,
  },
  {
    title: 'Urdu Exam Paper',
    subtitle: 'Formatted for Urdu medium',
    prompt: 'Class 9 Urdu (لازمی) کا 40 نمبر کا ماہانہ ٹیسٹ تیار کریں جس میں معروضی سوالات، مختصر سوالات اور خلاصہ شامل ہوں۔',
    toolId: 'short_q_generator',
    action: 'chat' as const,
  },
  {
    title: 'Increase Difficulty',
    subtitle: 'Replace Q5 with harder concept',
    prompt: 'Suggest 3 harder analytical alternatives for a Class 9 Physics short question about uniform velocity and explain the marking points.',
    toolId: 'quality_checker_tool',
    action: 'chat' as const,
  },
  {
    title: 'Generate Answer Key',
    subtitle: 'Marking scheme & solutions',
    prompt: 'Create a detailed teacher marking scheme for a 60-mark Class 10 Chemistry exam covering Acids, Bases and Salts, including mark breakdown per step.',
    toolId: 'answer_key_tool',
    action: 'chat' as const,
  },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
