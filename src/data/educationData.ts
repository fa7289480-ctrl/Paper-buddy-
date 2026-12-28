import type {
  BookEntry,
  ExamPaper,
  ExamBoard,
  PaperGeneratorConfig,
  PaperTemplate,
  QuestionBankItem,
  QuestionType,
  SchoolSettings,
} from '../types/paper.ts';

export const CLASSES = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
  'O Level',
  'A Level',
];
export const SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'General Science',
  'Computer Science',
  'English',
  'Urdu',
  'Islamiat',
  'Pakistan Studies',
];

export const BOARDS: ExamBoard[] = ['Punjab', 'Federal', 'Sindh', 'KPK', 'Balochistan', 'Other'];

export const PAPER_TYPES: PaperTemplate['category'][] = [
  'Weekly Test',
  'Monthly Test',
  'Chapter Test',
  'Midterm Examination',
  'Final Examination',
  'Annual Examination',
  'Practice Paper',
];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'Multiple Choice',
  short: 'Short Answer',
  long: 'Long Answer',
  fill_blank: 'Fill in the Blank',
  true_false: 'True / False',
  numerical: 'Numerical Problem',
};

const QUESTION_TYPES: QuestionType[] = ['mcq', 'short', 'long', 'fill_blank', 'true_false', 'numerical'];

function templateQuestionTypes(
  config: Partial<Record<QuestionType, { count: number; marksEach: number }>>,
): PaperGeneratorConfig['questionTypes'] {
  return Object.fromEntries(
    QUESTION_TYPES.map((type) => {
      const item = config[type];
      const count = item?.count ?? 0;
      return [
        type,
        {
          enabled: Boolean(item),
          count,
          marksEach: item?.marksEach ?? 1,
          compulsoryCount: count,
          optionalCount: 0,
        },
      ];
    }),
  ) as PaperGeneratorConfig['questionTypes'];
}

export const PAPER_TEMPLATES: PaperTemplate[] = [
  {
    id: 'tpl_weekly',
    name: 'Weekly Test',
    category: 'Weekly Test',
    description: 'A short check-in on recently covered material.',
    defaultMarks: 20,
    duration: '30 Minutes',
    difficulty: 'Medium',
    summaryLines: ['Brief question set', 'Recent topics', 'Quick classroom assessment'],
    questionTypes: templateQuestionTypes({ mcq: { count: 5, marksEach: 1 }, short: { count: 5, marksEach: 3 } }),
  },
  {
    id: 'tpl_monthly',
    name: 'Monthly Test',
    category: 'Monthly Test',
    description: 'A balanced assessment for a month of classroom learning.',
    defaultMarks: 40,
    duration: '1 Hour',
    difficulty: 'Mixed',
    summaryLines: ['Objective and written questions', 'Balanced difficulty', 'Editable marks'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 10, marksEach: 1 },
      short: { count: 10, marksEach: 2 },
      long: { count: 1, marksEach: 10 },
    }),
  },
  {
    id: 'tpl_chapter',
    name: 'Chapter Test',
    category: 'Chapter Test',
    description: 'A focused test for one chapter or learning unit.',
    defaultMarks: 25,
    duration: '45 Minutes',
    difficulty: 'Mixed',
    summaryLines: ['Single chapter focus', 'Flexible question types', 'Teacher-editable outline'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 5, marksEach: 1 },
      short: { count: 5, marksEach: 2 },
      numerical: { count: 2, marksEach: 5 },
    }),
  },
  {
    id: 'tpl_midterm',
    name: 'Midterm Examination',
    category: 'Midterm Examination',
    description: 'A structured assessment covering selected units.',
    defaultMarks: 75,
    duration: '2 Hours',
    difficulty: 'Mixed',
    summaryLines: ['Multiple sections', 'Selected syllabus coverage', 'Answer-key friendly'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 15, marksEach: 1 },
      short: { count: 15, marksEach: 2 },
      long: { count: 3, marksEach: 10 },
    }),
  },
  {
    id: 'tpl_final',
    name: 'Final Examination',
    category: 'Final Examination',
    description: 'A comprehensive end-of-term assessment blueprint.',
    defaultMarks: 100,
    duration: '3 Hours',
    difficulty: 'Mixed',
    summaryLines: ['Broad course coverage', 'Objective and descriptive sections', 'Adjustable blueprint'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 20, marksEach: 1 },
      short: { count: 20, marksEach: 2 },
      long: { count: 4, marksEach: 10 },
    }),
  },
  {
    id: 'tpl_annual',
    name: 'Annual Examination',
    category: 'Annual Examination',
    description: 'An end-of-year paper blueprint with room for syllabus choices.',
    defaultMarks: 100,
    duration: '3 Hours',
    difficulty: 'Mixed',
    summaryLines: ['Year-end review', 'Editable chapter selection', 'Flexible mark distribution'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 20, marksEach: 1 },
      short: { count: 15, marksEach: 2 },
      long: { count: 4, marksEach: 10 },
      numerical: { count: 3, marksEach: 5 },
    }),
  },
  {
    id: 'tpl_practice',
    name: 'Practice Paper',
    category: 'Practice Paper',
    description: 'An editable revision paper for independent or classroom practice.',
    defaultMarks: 50,
    duration: '90 Minutes',
    difficulty: 'Mixed',
    summaryLines: ['Revision-oriented', 'All question styles available', 'Customize before printing'],
    questionTypes: templateQuestionTypes({
      mcq: { count: 10, marksEach: 1 },
      short: { count: 10, marksEach: 2 },
      long: { count: 2, marksEach: 10 },
    }),
  },
];

export const BOOK_CATALOG: BookEntry[] = [
  {
    id: 'outline_class9_mathematics',
    title: 'Class 9 Mathematics — Sample Outline',
    className: 'Class 9',
    subject: 'Mathematics',
    board: 'Other',
    medium: 'English',
    publisherNote: 'Original planning outline; confirm topics against your current official syllabus.',
    coverClassName: 'bg-black',
    coverGradient: 'from-emerald-600 to-green-800',
    totalPages: 120,
    chapters: [
      { number: 1, title: 'Number Systems and Operations', pages: '1–18' },
      { number: 2, title: 'Algebraic Expressions and Equations', pages: '19–42' },
      { number: 3, title: 'Geometry and Measurement', pages: '43–68' },
      { number: 4, title: 'Data, Graphs, and Probability', pages: '69–92' },
    ],
  },
  {
    id: 'outline_class9_physics',
    title: 'Class 9 Physics — Sample Outline',
    className: 'Class 9',
    subject: 'Physics',
    board: 'Other',
    medium: 'English',
    publisherNote: 'Original planning outline; confirm topics against your current official syllabus.',
    coverClassName: 'bg-black',
    coverGradient: 'from-teal-600 to-emerald-800',
    totalPages: 110,
    chapters: [
      { number: 1, title: 'Measurement and Scientific Notation', pages: '1–16' },
      { number: 2, title: 'Motion and Graphs', pages: '17–38' },
      { number: 3, title: 'Forces and Interactions', pages: '39–62' },
      { number: 4, title: 'Energy and Everyday Systems', pages: '63–88' },
    ],
  },
  {
    id: 'outline_class10_biology',
    title: 'Class 10 Biology — Sample Outline',
    className: 'Class 10',
    subject: 'Biology',
    board: 'Other',
    medium: 'English',
    publisherNote: 'Original planning outline; confirm topics against your current official syllabus.',
    coverClassName: 'bg-black',
    coverGradient: 'from-lime-600 to-green-800',
    totalPages: 115,
    chapters: [
      { number: 1, title: 'Cells and Organization', pages: '1–24' },
      { number: 2, title: 'Nutrition and Health', pages: '25–49' },
      { number: 3, title: 'Ecology and Environment', pages: '50–76' },
      { number: 4, title: 'Inheritance and Variation', pages: '77–98' },
    ],
  },
];

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  teacherName: '',
  schoolName: '',
  schoolTagline: '',
  defaultClass: 'Class 9',
  defaultSubject: 'Mathematics',
  defaultMedium: 'English',
  defaultBoard: 'Punjab',
  defaultDuration: '2 Hours',
  includeStudentInfo: true,
};

const SAMPLE_PAPER_DATE = '2026-12-20T09:30:00.000Z';

export const SEEDED_PAPERS: ExamPaper[] = [
  {
    id: 'paper_seed_math',
    title: 'Class 9 Mathematics — Sample Midterm',
    schoolName: '',
    schoolTagline: '',
    examTitle: 'Midterm Examination',
    paperType: 'Midterm Examination',
    session: '2026–27',
    className: 'Class 9',
    subject: 'Mathematics',
    board: 'Punjab',
    medium: 'English',
    chapters: ['Number Systems and Operations'],
    pagesRange: '1–18',
    duration: '1 Hour',
    difficulty: 'Medium',
    date: '2026-12-20',
    includeStudentInfo: true,
    sections: [
      {
        id: 'sec_seed_math_mcq',
        title: 'Part-I (Multiple Choice)',
        instructions: 'Choose the correct answer.',
        type: 'mcq',
        questions: [
          {
            id: 'q_seed_math_mcq',
            type: 'mcq',
            text: 'Which property describes adding the same number to both sides of an equation?',
            options: ['Identity', 'Balance', 'Commutative', 'Distributive'],
            correctAnswer: 'Balance',
            marks: 1,
          },
        ],
      },
    ],
    createdAt: SAMPLE_PAPER_DATE,
    updatedAt: SAMPLE_PAPER_DATE,
  },
  {
    id: 'paper_seed_physics',
    title: 'Class 9 Physics — Sample Chapter Test',
    schoolName: '',
    schoolTagline: '',
    examTitle: 'Chapter Test',
    paperType: 'Chapter Test',
    session: '2026–27',
    className: 'Class 9',
    subject: 'Physics',
    board: 'Punjab',
    medium: 'Urdu',
    chapters: ['Motion and Graphs'],
    pagesRange: '17–38',
    duration: '45 Minutes',
    difficulty: 'Easy',
    date: '2026-12-22',
    includeStudentInfo: true,
    sections: [
      {
        id: 'sec_seed_physics_short',
        title: 'حصہ اول (مختصر جواب)',
        instructions: 'سوالات کے مختصر جواب دیں۔',
        type: 'short',
        questions: [
          {
            id: 'q_seed_physics_short',
            type: 'short',
            text: 'رفتار اور سمت کے درمیان تعلق کو اپنے الفاظ میں بیان کریں۔',
            answerNotes: 'طالب علم حرکت کی سمت اور رفتار میں فرق بیان کرے۔',
            marks: 2,
          },
        ],
      },
    ],
    createdAt: '2026-12-22T11:15:00.000Z',
    updatedAt: '2026-12-22T11:15:00.000Z',
  },
];

export const SEEDED_QUESTIONS: QuestionBankItem[] = [
  {
    id: 'question_seed_math_1',
    type: 'short',
    text: 'Explain one way to check whether a proposed solution satisfies a linear equation.',
    answerNotes: 'Substitute the proposed value and verify both sides are equal.',
    className: 'Class 9',
    subject: 'Mathematics',
    board: 'Other',
    book: 'Sample outline',
    chapter: 'Algebraic Expressions and Equations',
    difficulty: 'Easy',
    marks: 2,
    sourceNote: 'Original sample question',
    createdAt: SAMPLE_PAPER_DATE,
  },
  {
    id: 'question_seed_physics_1',
    type: 'numerical',
    text: 'A student travels 120 metres in 20 seconds. Calculate the average speed.',
    correctAnswer: '6 m/s',
    answerNotes: 'Average speed = distance ÷ time = 120 ÷ 20 = 6 m/s.',
    markingPoints: ['Correct relationship (1 mark)', 'Answer with unit (1 mark)'],
    className: 'Class 9',
    subject: 'Physics',
    board: 'Other',
    book: 'Sample outline',
    chapter: 'Motion and Graphs',
    difficulty: 'Easy',
    marks: 2,
    sourceNote: 'Original sample question',
    createdAt: SAMPLE_PAPER_DATE,
  },
];
