import { kbStore } from './kbStore.ts';
import { generateGapQuestionsWithGemini } from './kbGemini.ts';
import type { GeneratedSectionPayload } from './gemini.ts';
import type { KbQuestionRecord } from './kbTypes.ts';

const TYPE_TITLES: Record<string, { title: string; instructions: string }> = {
  mcq: {
    title: 'Section A — Objective (MCQs)',
    instructions: 'Choose the correct option for each question.',
  },
  fill_blank: {
    title: 'Fill in the Blanks',
    instructions: 'Complete each statement accurately.',
  },
  true_false: {
    title: 'True / False',
    instructions: 'State whether each statement is True or False.',
  },
  short: {
    title: 'Section B — Short Answer Questions',
    instructions: 'Write concise, accurate answers.',
  },
  numerical: {
    title: 'Numerical Problems',
    instructions: 'Show complete formula, substitution, and SI units.',
  },
  long: {
    title: 'Section C — Long / Detailed Questions',
    instructions: 'Attempt the detailed questions with clear headings and diagrams where applicable.',
  },
};

export interface GroundedQuestionPayload {
  text: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  chapter?: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  marks: number;
  sourceOrigin?: 'original' | 'ai_kb' | 'ai_gap';
  sourcePage?: number;
  bookTitle?: string;
  originalNumber?: string;
  verificationStatus?: string;
  answerOrigin?: 'textbook_verified' | 'ai_suggested';
}

export interface GroundedSectionPayload extends Omit<GeneratedSectionPayload, 'questions'> {
  questions: GroundedQuestionPayload[];
}

export interface KbPaperGenerationMetadata {
  usedKnowledgeBase: boolean;
  matchedBookTitle?: string;
  matchedBookId?: string;
  kbMatchedCount: number;
  originalTextbookCount: number;
  aiKbCount: number;
  aiGapFilledCount: number;
  syllabusCoverage: string[];
  missingTypesFilledByAi: string[];
}

function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim().slice(0, 120);
}

function pickBalancedQuestions(
  candidates: KbQuestionRecord[],
  count: number,
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Mixed',
  usedKeys: Set<string>,
): KbQuestionRecord[] {
  // Prioritize verified original textbook questions first, then unverified original, then AI KB
  const sorted = [...candidates].sort((a, b) => {
    const score = (q: KbQuestionRecord) => {
      let s = 0;
      if (q.origin === 'original') s += 40;
      if (q.verificationStatus === 'verified') s += 20;
      if (difficulty !== 'Mixed' && q.difficulty === difficulty) s += 15;
      return s;
    };
    return score(b) - score(a);
  });

  const picked: KbQuestionRecord[] = [];
  if (difficulty === 'Mixed') {
    const buckets: Record<string, KbQuestionRecord[]> = {
      Easy: sorted.filter((q) => q.difficulty === 'Easy'),
      Medium: sorted.filter((q) => q.difficulty === 'Medium'),
      Hard: sorted.filter((q) => q.difficulty === 'Hard'),
    };
    const order = ['Medium', 'Easy', 'Hard'];
    let idx = 0;
    while (picked.length < count) {
      let addedAny = false;
      for (const diff of order) {
        if (picked.length >= count) break;
        const arr = buckets[diff];
        while (idx < arr.length) {
          const candidate = arr[idx];
          const key = normalizeKey(candidate.text);
          if (!usedKeys.has(key)) {
            usedKeys.add(key);
            picked.push(candidate);
            addedAny = true;
            break;
          }
          // skip duplicate
          arr.splice(idx, 1);
        }
      }
      idx++;
      if (!addedAny) break;
    }
  }

  for (const candidate of sorted) {
    if (picked.length >= count) break;
    const key = normalizeKey(candidate.text);
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    picked.push(candidate);
  }
  return picked;
}

export async function generateKbGroundedPaper(req: {
  className: string;
  subject: string;
  board: string;
  medium: 'English' | 'Urdu';
  examTitle: string;
  bookId?: string;
  chapters: string[];
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Mixed';
  includeAiGenerated?: boolean;
  model?: string;
  questionTypes: Array<{
    type: 'mcq' | 'short' | 'long' | 'fill_blank' | 'true_false' | 'numerical';
    count: number;
    marksEach: number;
    optionalCount?: number;
  }>;
}): Promise<{
  sections: GroundedSectionPayload[];
  model: string;
  tokensIn: number;
  tokensOut: number;
  kbMetadata: KbPaperGenerationMetadata;
}> {
  // Strictly filter by class, subject, board, and optional book/chapters (zero cross-class leakage!)
  const { questions: pool, answersByQuestionId } = kbStore.listQuestions({
    className: req.className,
    subject: req.subject,
    board: req.board,
    bookId: req.bookId || undefined,
    chapterNames: req.chapters.length > 0 && !req.chapters[0]?.toLowerCase().includes('core syllabus')
      ? req.chapters
      : undefined,
    includeAiGenerated: req.includeAiGenerated !== false,
    limit: 400,
  });

  // Also grab relevant chapter excerpts for grounding any gap-fill AI generation
  const matchedBook = req.bookId
    ? kbStore.getBook(req.bookId)
    : kbStore
        .listBooks({ className: req.className, subject: req.subject, board: req.board })
        .find((b) => b.readyForAi || b.originalQuestionsCount > 0);
  const bookChapters = matchedBook ? kbStore.listChapters(matchedBook.id) : [];
  const chapterExcerpt = bookChapters
    .filter((ch) => {
      if (!req.chapters.length) return true;
      const lower = ch.title.toLowerCase();
      return req.chapters.some((rc) => lower.includes(rc.toLowerCase()) || rc.toLowerCase().includes(lower));
    })
    .slice(0, 3)
    .map((ch) => `[Chapter ${ch.number}: ${ch.title}]\n${ch.extractedText.slice(0, 3500)}`)
    .join('\n\n');

  const usedKeys = new Set<string>();
  const selectedByType = new Map<string, GroundedQuestionPayload[]>();
  const missingSpecs: Array<{
    type: 'mcq' | 'short' | 'long' | 'fill_blank' | 'true_false' | 'numerical';
    count: number;
    marksEach: number;
  }> = [];

  let originalTextbookCount = 0;
  let aiKbCount = 0;
  let aiGapFilledCount = 0;
  const coveredChapters = new Set<string>();

  for (const spec of req.questionTypes) {
    const typeCandidates = pool.filter((q) => {
      if (q.type === spec.type) return true;
      // Allow textbook "definition" or "exercise" to satisfy short questions only if compatible
      if (spec.type === 'short' && (q.type === 'definition' || q.type === 'vocabulary' || q.type === 'grammar')) {
        return true;
      }
      return false;
    });

    const picked = pickBalancedQuestions(typeCandidates, spec.count, req.difficulty, usedKeys);
    const formatted: GroundedQuestionPayload[] = picked.map((q) => {
      const ans = answersByQuestionId[q.id];
      if (q.origin === 'original') originalTextbookCount++;
      else aiKbCount++;
      coveredChapters.add(q.chapterName);
      return {
        text: q.text,
        options: q.options,
        correctAnswer: ans?.correctAnswer || undefined,
        answerNotes: ans?.explanation || undefined,
        markingPoints: ans?.markingPoints,
        chapter: q.chapterName,
        difficulty: q.difficulty,
        marks: spec.marksEach,
        sourceOrigin: q.origin === 'original' ? 'original' : 'ai_kb',
        sourcePage: q.sourcePage,
        bookTitle: q.bookTitle,
        originalNumber: q.originalNumber,
        verificationStatus: q.verificationStatus,
        answerOrigin: ans?.origin,
      };
    });

    selectedByType.set(spec.type, formatted);
    const remaining = spec.count - formatted.length;
    if (remaining > 0) {
      missingSpecs.push({ type: spec.type, count: remaining, marksEach: spec.marksEach });
    }
  }

  let modelUsed = req.model || 'knowledge-base';
  let tokensIn = 0;
  let tokensOut = 0;

  if (missingSpecs.length > 0) {
    const existingTexts = [...selectedByType.values()].flat().map((q) => q.text);
    const gapResult = await generateGapQuestionsWithGemini({
      className: req.className,
      subject: req.subject,
      board: req.board,
      medium: req.medium,
      chapters: req.chapters,
      difficulty: req.difficulty,
      missingSpecs,
      existingTexts,
      chapterExcerptText: chapterExcerpt || undefined,
      model: req.model,
    });
    modelUsed = gapResult.model;
    tokensIn = gapResult.tokensIn;
    tokensOut = gapResult.tokensOut;

    for (const ms of missingSpecs) {
      const list = selectedByType.get(ms.type) ?? [];
      const generated = gapResult.questionsByType[ms.type] ?? [];
      for (const g of generated.slice(0, ms.count)) {
        if (!g.text) continue;
        aiGapFilledCount++;
        if (g.chapter) coveredChapters.add(g.chapter);
        list.push({
          text: g.text,
          options: g.options,
          correctAnswer: g.correctAnswer,
          answerNotes: g.answerNotes,
          markingPoints: g.markingPoints,
          chapter: g.chapter || req.chapters[0],
          difficulty: g.difficulty,
          marks: ms.marksEach,
          sourceOrigin: 'ai_gap',
          bookTitle: matchedBook?.title,
          verificationStatus: 'needs_review',
          answerOrigin: 'ai_suggested',
        });
      }
      selectedByType.set(ms.type, list);
    }
  }

  const sections: GroundedSectionPayload[] = req.questionTypes.map((spec) => {
    const meta = TYPE_TITLES[spec.type] ?? {
      title: spec.type.toUpperCase(),
      instructions: 'Attempt all questions carefully.',
    };
    return {
      type: spec.type,
      title: meta.title,
      instructions: spec.optionalCount
        ? `Attempt any ${Math.max(1, spec.count - spec.optionalCount)} out of ${spec.count} questions.`
        : meta.instructions,
      questions: selectedByType.get(spec.type) ?? [],
    };
  });

  return {
    sections,
    model: modelUsed,
    tokensIn,
    tokensOut,
    kbMetadata: {
      usedKnowledgeBase: originalTextbookCount + aiKbCount > 0,
      matchedBookTitle: matchedBook?.title,
      matchedBookId: matchedBook?.id,
      kbMatchedCount: originalTextbookCount + aiKbCount,
      originalTextbookCount,
      aiKbCount,
      aiGapFilledCount,
      syllabusCoverage: [...coveredChapters],
      missingTypesFilledByAi: missingSpecs.map((m) => `${m.type} (${m.count})`),
    },
  };
}

/**
 * Retrieve relevant verified/extracted KB context to ground AI Assistant chat answers
 * when the user asks about a class/subject currently indexed in the preloaded DB.
 */
export function retrieveKbContextForChat(userMessage: string): string {
  const lower = userMessage.toLowerCase();
  const classMatch = lower.match(/\b(?:class|grade)\s*(1[0-2]|[1-9])\b|\b(9th|10th|11th|12th)\b/);
  if (!classMatch) return '';
  const num = classMatch[1] || classMatch[2]?.replace(/th$/, '');
  if (!num) return '';
  const className = `Class ${num}`;

  const books = kbStore
    .listBooks({ className })
    .filter((b) => b.originalQuestionsCount > 0 || b.aiQuestionsCount > 0);
  if (books.length === 0) return '';

  const matchedBook = books.find((b) => {
    const subj = b.subject.toLowerCase().split(/\s+/)[0];
    return subj && subj.length >= 3 && lower.includes(subj);
  });
  if (!matchedBook) return '';

  const { questions, answersByQuestionId } = kbStore.listQuestions({
    bookId: matchedBook.id,
    limit: 12,
  });
  if (questions.length === 0) return '';

  const lines = questions.map((q, i) => {
    const ans = answersByQuestionId[q.id];
    const originTag = q.origin === 'original' ? 'Original Textbook' : 'AI Practice';
    return `${i + 1}. [${originTag} | ${q.chapterName} | p.${q.sourcePage} | ${q.type.toUpperCase()} | ${q.difficulty}] ${q.text}${
      q.options?.length ? ` Options: ${q.options.join(' / ')}` : ''
    }${ans?.correctAnswer ? ` | Answer (${ans.origin}): ${ans.correctAnswer}` : ''}`;
  });

  return `\n\n[Preloaded Paper Buddy Knowledge Base — ${matchedBook.title} (${matchedBook.className} ${matchedBook.subject}, ${matchedBook.medium} medium)]\nUse these retrieved textbook records when accurate, clearly distinguish "Original Textbook" vs "AI Practice" items, and cite exact source page numbers shown below (do NOT invent other page numbers):\n${lines.join('\n')}`;
}
