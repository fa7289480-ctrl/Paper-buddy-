export type PaperMedium = 'English' | 'Urdu';
export type ExamBoard = 'Punjab' | 'Federal' | 'Sindh' | 'KPK' | 'Balochistan' | 'Other';
export type PaperDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Mixed';
export type PaperType =
  | 'Weekly Test'
  | 'Monthly Test'
  | 'Chapter Test'
  | 'Midterm Examination'
  | 'Final Examination'
  | 'Annual Examination'
  | 'Practice Paper';

export type QuestionType =
  | 'mcq'
  | 'short'
  | 'long'
  | 'fill_blank'
  | 'true_false'
  | 'numerical';

export interface PaperQuestion {
  id: string;
  type: QuestionType;
  text: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  chapter?: string;
  difficulty?: Exclude<PaperDifficulty, 'Mixed'>;
  marks: number;
  sourceOrigin?: 'original' | 'ai_kb' | 'ai_gap';
  sourcePage?: number;
  bookTitle?: string;
  originalNumber?: string;
  verificationStatus?: string;
  answerOrigin?: 'textbook_verified' | 'ai_suggested';
}

export interface PaperSection {
  id: string;
  title: string;
  instructions: string;
  type: QuestionType;
  compulsoryCount?: number;
  optionalCount?: number;
  questions: PaperQuestion[];
}

export interface ExamPaper {
  id: string;
  title: string;
  schoolName: string;
  schoolTagline: string;
  schoolLogoDataUrl?: string;
  examTitle: string;
  paperType?: PaperType;
  session?: string;
  className: string;
  subject: string;
  board: ExamBoard;
  medium: PaperMedium;
  bookTitle?: string;
  chapters: string[];
  pagesRange: string;
  duration: string;
  difficulty: PaperDifficulty;
  date: string;
  includeStudentInfo: boolean;
  sections: PaperSection[];
  createdAt: string;
  updatedAt: string;
  sourceLabel?: string;
}

export interface QuestionTypeConfig {
  enabled: boolean;
  count: number;
  marksEach: number;
  compulsoryCount?: number;
  optionalCount?: number;
}

export interface PaperGeneratorConfig {
  title: string;
  examTitle: string;
  paperType?: PaperType;
  session?: string;
  className: string;
  subject: string;
  board: ExamBoard;
  medium: PaperMedium;
  bookId?: string;
  bookTitle?: string;
  chapters: string[];
  pagesRange: string;
  duration: string;
  difficulty: PaperDifficulty;
  chapterDistribution?: 'even' | 'weighted';
  questionTypes: Record<QuestionType, QuestionTypeConfig>;
}

export interface QuestionBankItem {
  id: string;
  type: QuestionType;
  text: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  className: string;
  subject: string;
  board: ExamBoard;
  book?: string;
  chapter: string;
  difficulty: Exclude<PaperDifficulty, 'Mixed'>;
  marks: number;
  sourceNote?: string;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  action: 'paper_created' | 'paper_updated' | 'paper_duplicated' | 'paper_deleted' | 'question_added' | 'paper_exported';
  title: string;
  detail: string;
  timestamp: string;
}

export interface BookChapter {
  number: number;
  title: string;
  pages: string;
}

export interface BookEntry {
  id: string;
  title: string;
  className: string;
  subject: string;
  board: ExamBoard;
  medium: PaperMedium;
  publisherNote: string;
  coverClassName: string;
  coverGradient?: string;
  totalPages: number;
  chapters: BookChapter[];
}

export interface PaperTemplate {
  id: string;
  name: string;
  category: PaperType;
  description: string;
  defaultMarks: number;
  duration: string;
  difficulty: PaperDifficulty;
  summaryLines: string[];
  questionTypes: Record<QuestionType, QuestionTypeConfig>;
}

export interface SchoolSettings {
  teacherName: string;
  schoolName: string;
  schoolTagline: string;
  schoolLogoDataUrl?: string;
  defaultClass: string;
  defaultSubject: string;
  defaultMedium: PaperMedium;
  defaultBoard: ExamBoard;
  defaultDuration: string;
  includeStudentInfo: boolean;
}
