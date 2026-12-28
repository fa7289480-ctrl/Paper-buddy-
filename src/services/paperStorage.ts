import {
  DEFAULT_SCHOOL_SETTINGS,
  QUESTION_TYPE_LABELS,
  SEEDED_PAPERS,
  SEEDED_QUESTIONS,
} from '../data/educationData.ts';
import type {
  ActivityItem,
  ExamPaper,
  PaperDifficulty,
  PaperGeneratorConfig,
  PaperQuestion,
  PaperSection,
  QuestionBankItem,
  QuestionType,
  SchoolSettings,
} from '../types/paper.ts';

const PAPERS_KEY = 'pb_saved_papers_v1';
const SCHOOL_KEY = 'pb_school_settings_v1';
const QUESTION_BANK_KEY = 'pb_question_bank_v1';
const ACTIVITY_KEY = 'pb_activity_log_v1';

function scopedKey(base: string, ownerId?: string | null): string {
  return ownerId ? `${base}:${ownerId}` : base;
}

export function calculatePaperTotalMarks(paper: ExamPaper): number {
  return paper.sections.reduce((sum, sec) => {
    const qSum = sec.questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
    return sum + qSum;
  }, 0);
}

// ---------- Activity Log ----------

export function loadActivityLog(ownerId?: string | null): ActivityItem[] {
  if (!ownerId) return [];
  const key = scopedKey(ACTIVITY_KEY, ownerId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const seed: ActivityItem[] = [
        {
          id: 'act_seed_1',
          action: 'paper_created',
          title: 'Class 9 Physics — Chapter Test',
          detail: 'Seeded sample paper ready for editing',
          timestamp: '2026-12-22T11:15:00.000Z',
        },
        {
          id: 'act_seed_2',
          action: 'paper_created',
          title: 'Class 9 Mathematics — Midterm Paper',
          detail: 'Seeded sample paper with answer key notes',
          timestamp: '2026-12-20T09:30:00.000Z',
        },
      ];
      window.localStorage.setItem(key, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function logActivity(
  action: ActivityItem['action'],
  title: string,
  detail: string,
  ownerId?: string | null,
): ActivityItem[] {
  const item: ActivityItem = {
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    action,
    title,
    detail,
    timestamp: new Date().toISOString(),
  };
  const next = [item, ...loadActivityLog(ownerId)].slice(0, 25);
  try {
    window.localStorage.setItem(scopedKey(ACTIVITY_KEY, ownerId), JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

// ---------- Saved Papers ----------

export function loadSavedPapers(ownerId?: string | null): ExamPaper[] {
  if (!ownerId) return [];
  const key = scopedKey(PAPERS_KEY, ownerId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      window.localStorage.setItem(key, JSON.stringify(SEEDED_PAPERS));
      return SEEDED_PAPERS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEEDED_PAPERS;
  } catch {
    return SEEDED_PAPERS;
  }
}

export function persistPapers(papers: ExamPaper[], ownerId?: string | null): boolean {
  try {
    window.localStorage.setItem(scopedKey(PAPERS_KEY, ownerId), JSON.stringify(papers));
    return true;
  } catch {
    return false;
  }
}

export function savePaper(paper: ExamPaper, ownerId?: string | null): ExamPaper[] {
  const existing = loadSavedPapers(ownerId);
  const updated: ExamPaper = { ...paper, updatedAt: new Date().toISOString() };
  const idx = existing.findIndex((p) => p.id === paper.id);
  const next = idx >= 0 ? existing.map((p) => (p.id === paper.id ? updated : p)) : [updated, ...existing];
  if (!persistPapers(next, ownerId)) {
    throw new Error('Could not save paper. Browser storage may be full or unavailable.');
  }
  logActivity(
    idx >= 0 ? 'paper_updated' : 'paper_created',
    updated.title,
    `${updated.className} ${updated.subject} · ${calculatePaperTotalMarks(updated)} marks`,
    ownerId,
  );
  return next;
}

export function deletePaperById(id: string, ownerId?: string | null): ExamPaper[] {
  const existing = loadSavedPapers(ownerId);
  const target = existing.find((p) => p.id === id);
  const next = existing.filter((p) => p.id !== id);
  persistPapers(next, ownerId);
  if (target) {
    logActivity('paper_deleted', target.title, 'Removed from My Papers', ownerId);
  }
  return next;
}

export function duplicatePaperById(id: string, ownerId?: string | null): { papers: ExamPaper[]; copy?: ExamPaper } {
  const existing = loadSavedPapers(ownerId);
  const target = existing.find((p) => p.id === id);
  if (!target) return { papers: existing };
  const now = new Date().toISOString();
  const copy: ExamPaper = {
    ...structuredClone(target),
    id: `paper_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: `${target.title} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  const next = [copy, ...existing];
  persistPapers(next, ownerId);
  logActivity('paper_duplicated', copy.title, `${copy.className} ${copy.subject}`, ownerId);
  return { papers: next, copy };
}

// ---------- Question Bank ----------

export function loadQuestionBank(ownerId?: string | null): QuestionBankItem[] {
  if (!ownerId) return [];
  const key = scopedKey(QUESTION_BANK_KEY, ownerId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      window.localStorage.setItem(key, JSON.stringify(SEEDED_QUESTIONS));
      return SEEDED_QUESTIONS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEEDED_QUESTIONS;
  } catch {
    return SEEDED_QUESTIONS;
  }
}

export function persistQuestionBank(items: QuestionBankItem[], ownerId?: string | null): void {
  try {
    window.localStorage.setItem(scopedKey(QUESTION_BANK_KEY, ownerId), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function saveQuestionBankItem(item: QuestionBankItem, ownerId?: string | null): QuestionBankItem[] {
  const existing = loadQuestionBank(ownerId);
  const idx = existing.findIndex((q) => q.id === item.id);
  const next = idx >= 0 ? existing.map((q) => (q.id === item.id ? item : q)) : [item, ...existing];
  persistQuestionBank(next, ownerId);
  if (idx < 0) {
    logActivity('question_added', `${item.className} ${item.subject}`, `Added ${QUESTION_TYPE_LABELS[item.type]} to Question Bank`, ownerId);
  }
  return next;
}

export function deleteQuestionBankItem(id: string, ownerId?: string | null): QuestionBankItem[] {
  const next = loadQuestionBank(ownerId).filter((q) => q.id !== id);
  persistQuestionBank(next, ownerId);
  return next;
}

// ---------- School & Teacher Settings ----------

export function loadSchoolSettings(ownerId?: string | null): SchoolSettings {
  if (!ownerId) return DEFAULT_SCHOOL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(scopedKey(SCHOOL_KEY, ownerId));
    if (!raw) return DEFAULT_SCHOOL_SETTINGS;
    return { ...DEFAULT_SCHOOL_SETTINGS, ...(JSON.parse(raw) as Partial<SchoolSettings>) };
  } catch {
    return DEFAULT_SCHOOL_SETTINGS;
  }
}

export function saveSchoolSettings(settings: SchoolSettings, ownerId?: string | null): void {
  try {
    window.localStorage.setItem(scopedKey(SCHOOL_KEY, ownerId), JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

// ---------- Sample / Local Paper Generator ----------

function pickDifficultyForIndex(
  configured: PaperDifficulty,
  index: number,
): Exclude<PaperDifficulty, 'Mixed'> {
  if (configured !== 'Mixed') return configured;
  const cycle: Array<Exclude<PaperDifficulty, 'Mixed'>> = ['Easy', 'Medium', 'Hard'];
  return cycle[index % cycle.length];
}

export function makeReplacementQuestion(
  type: QuestionType,
  className: string,
  subject: string,
  board: string,
  medium: 'English' | 'Urdu',
  chapter: string,
  difficulty: Exclude<PaperDifficulty, 'Mixed'>,
  marks: number,
  seedIndex = 0,
): PaperQuestion {
  const isUrdu = medium === 'Urdu';
  const topic = chapter || subject;
  const uid = `q_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const stems = {
    mcq: [
      `Which statement best describes the core idea of "${topic}" in ${subject}?`,
      `Identify the correct relationship introduced in "${topic}" (${difficulty} level):`,
      `Choose the option that accurately applies the rule from "${topic}":`,
    ],
    short: [
      `Define the primary concept of "${topic}" and provide one relevant example.`,
      `Differentiate between two key terms studied under "${topic}".`,
      `Briefly explain the significance of "${topic}" in ${className} ${subject}.`,
    ],
    long: [
      `Explain the core principles, derivation, and practical uses of "${topic}" in detail.`,
      `Discuss the main concepts of "${topic}" with structured headings and examples.`,
      `Analyze how "${topic}" connects to everyday applications in ${subject}.`,
    ],
    fill_blank: [
      `In "${topic}", ____________ serves as a foundational principle.`,
      `The standard rule of "${topic}" states that ____________.`,
    ],
    true_false: [
      `The core rule of "${topic}" applies uniformly across standard ${board} syllabus problems. (True / False)`,
      `Statements derived from "${topic}" require no supporting evidence or units. (True / False)`,
    ],
    numerical: [
      `Solve a standard ${difficulty.toLowerCase()}-level problem from "${topic}". Show given data, formula, and SI units.`,
      `Calculate the unknown value using the principal formula introduced in "${topic}".`,
    ],
  };

  if (type === 'mcq') {
    const prompt = isUrdu
      ? `${topic} کے متعلق درج ذیل میں سے درست جواب منتخب کریں (نیا متبادل ${seedIndex + 1}):`
      : stems.mcq[seedIndex % stems.mcq.length];
    return {
      id: uid,
      type,
      text: prompt,
      options: isUrdu
        ? ['پہلا متبادل', 'دوسرا متبادل', 'تیسرا متبادل', 'چوتھا متبادل']
        : ['Option A (edit text)', 'Option B (edit text)', 'Option C (edit text)', 'Option D (edit text)'],
      correctAnswer: isUrdu ? 'پہلا متبادل' : 'Option A (edit text)',
      answerNotes: isUrdu ? 'رہنمائی نوٹ درج کریں۔' : `Verify correct option against ${topic}.`,
      chapter: topic,
      difficulty,
      marks,
    };
  }
  if (type === 'short') {
    return {
      id: uid,
      type,
      text: isUrdu
        ? `${topic} میں اہم اصطلاح کی مختصر تعریف کریں اور ایک مثال دیں۔`
        : stems.short[seedIndex % stems.short.length],
      answerNotes: isUrdu ? 'مختصر معیاری جواب یہاں لکھیں۔' : `Sample key: concisely define the main term from ${topic} and add one example.`,
      markingPoints: ['Clear definition (50%)', 'Accurate example / formula (50%)'],
      chapter: topic,
      difficulty,
      marks,
    };
  }
  if (type === 'long') {
    return {
      id: uid,
      type,
      text: isUrdu
        ? `${topic} کے بنیادی اصولوں اور استعمالات پر تفصیلی نوٹ لکھیں۔`
        : stems.long[seedIndex % stems.long.length],
      answerNotes: isUrdu ? 'تفصیلی نکات اور نمبر تقسیم درج کریں۔' : `Outline key headings, formula/diagram, and practical examples from ${topic}.`,
      markingPoints: ['Introduction & concept (2 marks)', 'Detailed explanation / steps (4 marks)', 'Example & conclusion (2 marks)'],
      chapter: topic,
      difficulty,
      marks,
    };
  }
  if (type === 'fill_blank') {
    return {
      id: uid,
      type,
      text: isUrdu
        ? `${topic} کے مطابق __________ ایک بنیادی تصور ہے۔`
        : stems.fill_blank[seedIndex % stems.fill_blank.length],
      correctAnswer: isUrdu ? 'درست لفظ' : 'key term',
      answerNotes: isUrdu ? 'درست خالی جگہ کا جواب' : `Expected term from ${topic}.`,
      chapter: topic,
      difficulty,
      marks,
    };
  }
  if (type === 'true_false') {
    return {
      id: uid,
      type,
      text: isUrdu
        ? `کیا "${topic}" سے متعلق بیان نمبر ${seedIndex + 1} درست ہے؟ (درست / غلط)`
        : stems.true_false[seedIndex % stems.true_false.length],
      correctAnswer: seedIndex % 2 === 0 ? (isUrdu ? 'درست' : 'True') : isUrdu ? 'غلط' : 'False',
      answerNotes: isUrdu ? 'درست یا غلط کی مختصر وجہ لکھیں۔' : `Review statement accuracy with ${topic}.`,
      chapter: topic,
      difficulty,
      marks,
    };
  }
  return {
    id: uid,
    type: 'numerical',
    text: isUrdu
      ? `${topic} سے متعلق عددی سوال حل کریں اور مناسب اکائی لکھیں۔`
      : stems.numerical[seedIndex % stems.numerical.length],
    answerNotes: isUrdu ? 'دیا گیا ڈیٹا، فارمولا، حل اور اکائی درج کریں۔' : `Given data → formula → substitution → answer with SI units.`,
    markingPoints: ['Given data & formula (1 mark)', 'Step-by-step substitution (2 marks)', 'Final answer with units (2 marks)'],
    chapter: topic,
    difficulty,
    marks,
  };
}

export function generateSamplePaper(config: PaperGeneratorConfig, school: SchoolSettings): ExamPaper {
  const bank = loadQuestionBank();
  const sections: PaperSection[] = [];
  const order: QuestionType[] = ['mcq', 'fill_blank', 'true_false', 'short', 'long', 'numerical'];
  const partRoman = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  const isUrdu = config.medium === 'Urdu';
  const activeChapters = config.chapters.length > 0 ? config.chapters : [`${config.subject} Core Syllabus`];

  let pulledFromBank = 0;

  order.forEach((type) => {
    const typeCfg = config.questionTypes[type];
    if (!typeCfg.enabled || typeCfg.count <= 0) return;

    const matchingBank = bank.filter(
      (q) =>
        q.type === type &&
        q.subject === config.subject &&
        q.className === config.className &&
        (config.chapters.length === 0 || config.chapters.includes(q.chapter)),
    );

    const usedIds = new Set<string>();
    const questions: PaperQuestion[] = [];

    for (let idx = 0; idx < typeCfg.count; idx++) {
      const topic = activeChapters[idx % activeChapters.length];
      const diff = pickDifficultyForIndex(config.difficulty, idx);

      // Prefer matching saved Question Bank items first (only when English matches or generic)
      const candidate = !isUrdu
        ? matchingBank.find(
            (b) => !usedIds.has(b.id) && (config.difficulty === 'Mixed' || b.difficulty === diff),
          ) || matchingBank.find((b) => !usedIds.has(b.id))
        : undefined;

      if (candidate) {
        usedIds.add(candidate.id);
        pulledFromBank++;
        questions.push({
          id: `q_${type}_${Date.now()}_${idx}`,
          type: candidate.type,
          text: candidate.text,
          options: candidate.options ? [...candidate.options] : undefined,
          correctAnswer: candidate.correctAnswer,
          answerNotes: candidate.answerNotes,
          markingPoints: candidate.markingPoints ? [...candidate.markingPoints] : undefined,
          chapter: candidate.chapter,
          difficulty: candidate.difficulty,
          marks: typeCfg.marksEach,
        });
      } else {
        questions.push(
          makeReplacementQuestion(
            type,
            config.className,
            config.subject,
            config.board,
            config.medium,
            topic,
            diff,
            typeCfg.marksEach,
            idx,
          ),
        );
      }
    }

    const partLabel = partRoman[sections.length] || String(sections.length + 1);
    const optCount = typeCfg.optionalCount || 0;
    const compCount = typeCfg.compulsoryCount || Math.max(0, typeCfg.count - optCount);

    let defaultInstructions =
      type === 'mcq'
        ? isUrdu
          ? 'درست جواب کا انتخاب کریں۔ کاٹنے یا دوبارہ لکھنے کی اجازت نہیں۔'
          : 'Choose the correct option for each question. Cutting or overwriting is not allowed.'
        : type === 'numerical'
          ? isUrdu
            ? 'مکمل طریقہ کار، فارمولا اور اکائیوں کے ساتھ حل کریں۔'
            : 'Show given data, formula, step-by-step calculation, and SI units.'
          : isUrdu
            ? 'تمام سوالات کے جوابات خوش خط تحریر کریں۔'
            : 'Attempt all questions carefully and write neatly.';

    if (optCount > 0 && compCount > 0 && !isUrdu) {
      defaultInstructions = `Attempt any ${compCount} out of ${typeCfg.count} questions (${optCount} optional choice).`;
    }

    sections.push({
      id: `sec_${type}_${Date.now()}`,
      title: isUrdu
        ? `حصہ ${partLabel} (${QUESTION_TYPE_LABELS[type]})`
        : `Part-${partLabel} (${QUESTION_TYPE_LABELS[type]})`,
      instructions: defaultInstructions,
      type,
      compulsoryCount: compCount,
      optionalCount: optCount,
      questions,
    });
  });

  const now = new Date().toISOString();
  const paper: ExamPaper = {
    id: `paper_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: config.title.trim() || `${config.className} ${config.subject} — ${config.examTitle}`,
    schoolName: school.schoolName,
    schoolTagline: school.schoolTagline,
    schoolLogoDataUrl: school.schoolLogoDataUrl,
    examTitle: config.examTitle || config.paperType || 'Monthly Assessment',
    paperType: config.paperType || 'Monthly Test',
    session: config.session || '2026–27',
    className: config.className,
    subject: config.subject,
    board: config.board,
    medium: config.medium,
    bookTitle: config.bookTitle,
    chapters: activeChapters,
    pagesRange: config.pagesRange,
    duration: config.duration,
    difficulty: config.difficulty,
    date: new Date().toISOString().slice(0, 10),
    includeStudentInfo: school.includeStudentInfo,
    sections,
    createdAt: now,
    updatedAt: now,
    sourceLabel:
      pulledFromBank > 0
        ? `Simulated local generator (${pulledFromBank} from Question Bank, rest editable sample templates).`
        : 'Simulated local generator — sample template questions ready for teacher editing.',
  };

  logActivity(
    'paper_created',
    paper.title,
    `Generated locally · ${calculatePaperTotalMarks(paper)} marks`,
  );

  return paper;
}
