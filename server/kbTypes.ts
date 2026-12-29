export type KbSourceProvider = 'literaria' | 'archive_org' | 'manual_url' | 'upload';

export type KbBookStatus =
  | 'discovered'
  | 'downloaded'
  | 'processing'
  | 'ready'
  | 'failed'
  | 'verified';

export type KbExtractionMethod = 'pdf_text' | 'ocr_gemini' | 'archive_text' | 'manual';

export type KbQuestionType =
  | 'mcq'
  | 'short'
  | 'long'
  | 'fill_blank'
  | 'true_false'
  | 'numerical'
  | 'exercise'
  | 'definition'
  | 'vocabulary'
  | 'grammar'
  | 'translation'
  | 'comprehension'
  | 'diagram'
  | 'solved_example';

export type KbDifficulty = 'Easy' | 'Medium' | 'Hard';
export type KbQuestionOrigin = 'original' | 'ai_generated';
export type KbAnswerOrigin = 'textbook_verified' | 'ai_suggested';
export type KbVerificationStatus = 'unverified' | 'needs_review' | 'verified' | 'rejected';

export interface KbBookRecord {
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
  pdfStoredName?: string;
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

export interface KbChapterRecord {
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
  status: 'extracted' | 'questions_ready' | 'verified' | 'failed';
  createdAt: string;
  updatedAt: string;
}

export interface KbPageRecord {
  pageNumber: number;
  extractedText: string;
  correctedText?: string;
  method: KbExtractionMethod;
  confidence: number;
  needsReview: boolean;
  failed?: boolean;
  error?: string;
  charCount: number;
  processedAt: string;
}

export interface KbQuestionRecord {
  id: string;
  className: string;
  board: string;
  subject: string;
  bookId: string;
  bookTitle: string;
  edition: string;
  medium: 'English' | 'Urdu' | 'Bilingual';
  chapterId: string;
  chapterName: string;
  topic: string;
  type: KbQuestionType;
  text: string;
  options?: string[];
  marks: number;
  difficulty: KbDifficulty;
  sourcePage: number;
  originalNumber?: string;
  origin: KbQuestionOrigin;
  verificationStatus: KbVerificationStatus;
  answerId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KbAnswerRecord {
  id: string;
  questionId: string;
  bookId: string;
  correctAnswer: string;
  explanation: string;
  solutionSteps?: string[];
  markingPoints?: string[];
  origin: KbAnswerOrigin;
  sourcePage?: number;
  verificationStatus: KbVerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface KbJobLogEntry {
  at: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  bookId?: string;
}

export interface KbImportJob {
  id: string;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed';
  mode: 'all' | 'resume' | 'retry_failed' | 'single' | 'ai_questions';
  bookIds: string[];
  currentBookId?: string;
  currentStep?: string;
  completedBookIds: string[];
  failedBookIds: string[];
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  logs: KbJobLogEntry[];
}

export interface KbSourceScanInfo {
  provider: KbSourceProvider;
  url: string;
  scannedAt: string;
  reachable: boolean;
  discoveredCount: number;
  note: string;
}

export interface KbCatalogFile {
  books: KbBookRecord[];
  sourceScans: KbSourceScanInfo[];
}

export interface KbStats {
  booksDiscovered: number;
  booksDownloaded: number;
  booksProcessed: number;
  booksVerified: number;
  booksFailed: number;
  booksReadyForAi: number;
  chaptersExtracted: number;
  totalPagesProcessed: number;
  ocrPagesProcessed: number;
  failedPages: number;
  originalQuestions: number;
  aiGeneratedQuestions: number;
  totalQuestions: number;
  answersIndexed: number;
  verifiedTextbookAnswers: number;
  aiSuggestedAnswers: number;
  verifiedQuestions: number;
  needsReviewQuestions: number;
  byClass: Array<{ className: string; books: number; ready: number; questions: number }>;
  bySubject: Array<{ subject: string; books: number; ready: number; questions: number }>;
  byStatus: Record<KbBookStatus, number>;
  byProvider: Record<KbSourceProvider, number>;
  sourceScans: KbSourceScanInfo[];
  activeJob: KbImportJob | null;
}

export interface KbQuestionFilter {
  className?: string;
  board?: string;
  subject?: string;
  bookId?: string;
  chapterId?: string;
  chapterNames?: string[];
  type?: string;
  types?: string[];
  difficulty?: string;
  origin?: KbQuestionOrigin | 'all';
  verificationStatus?: KbVerificationStatus | 'all';
  includeAiGenerated?: boolean;
  includeRejected?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}
