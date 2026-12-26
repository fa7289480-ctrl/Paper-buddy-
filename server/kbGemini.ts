import { getAiClient, estimateTokens, sanitizeModelId } from './gemini.ts';
import type {
  KbAnswerOrigin,
  KbBookRecord,
  KbChapterRecord,
  KbDifficulty,
  KbQuestionRecord,
  KbQuestionType,
  KbAnswerRecord,
} from './kbTypes.ts';
import { kbId } from './kbStore.ts';

const VALID_Q_TYPES: KbQuestionType[] = [
  'mcq',
  'short',
  'long',
  'fill_blank',
  'true_false',
  'numerical',
  'exercise',
  'definition',
  'vocabulary',
  'grammar',
  'translation',
  'comprehension',
  'diagram',
  'solved_example',
];

function normalizeQType(t: string): KbQuestionType {
  const clean = t.toLowerCase().trim() as KbQuestionType;
  if (VALID_Q_TYPES.includes(clean)) return clean;
  if (clean.includes('mcq') || clean.includes('multiple')) return 'mcq';
  if (clean.includes('fill') || clean.includes('blank')) return 'fill_blank';
  if (clean.includes('true') || clean.includes('false')) return 'true_false';
  if (clean.includes('numer') || clean.includes('problem')) return 'numerical';
  if (clean.includes('def')) return 'definition';
  if (clean.includes('vocab')) return 'vocabulary';
  if (clean.includes('gram')) return 'grammar';
  if (clean.includes('translat')) return 'translation';
  if (clean.includes('comp')) return 'comprehension';
  if (clean.includes('diag')) return 'diagram';
  if (clean.includes('example') || clean.includes('solved')) return 'solved_example';
  if (clean.includes('long') || clean.includes('essay') || clean.includes('detail')) return 'long';
  if (clean.includes('exercise')) return 'exercise';
  return 'short';
}

function normalizeDifficulty(d?: string): KbDifficulty {
  const lower = (d || '').toLowerCase();
  if (lower.includes('easy')) return 'Easy';
  if (lower.includes('hard')) return 'Hard';
  return 'Medium';
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('timeout');
      if (isRetryable && attempt < maxRetries) {
        attempt++;
        await sleep(1800 * attempt);
        continue;
      }
      throw err;
    }
  }
}

/**
 * Gemini multimodal OCR for a small PDF chunk (<= 10 MB) or scanned image page.
 * Handles English, Urdu, Arabic, and math equations cleanly.
 */
export async function ocrDocumentWithGemini(options: {
  base64Data: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  medium: 'English' | 'Urdu' | 'Bilingual';
  hint?: string;
}): Promise<{ text: string; confidence: number }> {
  const ai = getAiClient();
  const prompt = [
    `Transcribe ALL readable textbook content from this ${options.mimeType === 'application/pdf' ? 'PDF document' : 'page image'} accurately.`,
    `Language / medium expected: ${options.medium} (preserve Urdu Unicode script, Arabic verses/terms, English text, headings, question numbering, MCQ options, and mathematical equations accurately).`,
    options.hint ? `Context: ${options.hint}` : '',
    `Do NOT summarize, skip exercises, or invent text. Return strictly JSON with "text" and "confidence" (0.0 to 1.0).`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: [
        options.mimeType === 'application/pdf'
          ? { type: 'document', mime_type: 'application/pdf', data: options.base64Data }
          : { type: 'image', mime_type: options.mimeType, data: options.base64Data },
        { type: 'text', text: prompt },
      ],
      system_instruction:
        'You are a high-accuracy OCR engine for Pakistani textbooks (English, Urdu, Arabic, and Mathematics). Output valid JSON only.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            confidence: { type: 'number' },
          },
          required: ['text', 'confidence'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  if (!raw) throw new Error('Gemini OCR returned empty output.');
  const parsed = JSON.parse(raw) as { text?: string; confidence?: number };
  return {
    text: (parsed.text ?? '').trim(),
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.75))),
  };
}

/**
 * Clean garbled OCR text from an archive.org `_text.pdf` or scanned page without inventing content.
 */
export async function cleanOcrTextWithGemini(rawText: string, medium: string): Promise<{ text: string; confidence: number }> {
  const ai = getAiClient();
  const prompt = [
    `Clean obvious OCR spacing/character errors in this ${medium} textbook excerpt while preserving exact meaning, headings, numbering, options, equations, and page markers like [PAGE X].`,
    `Do NOT add new questions, do NOT invent missing facts, and do NOT summarize.`,
    `Return valid JSON with "text" and "confidence" (0..1).`,
    ``,
    rawText.slice(0, 14000),
  ].join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Return valid JSON only. Preserve textbook wording faithfully.',
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            confidence: { type: 'number' },
          },
          required: ['text', 'confidence'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  if (!raw) return { text: rawText, confidence: 0.65 };
  const parsed = JSON.parse(raw) as { text?: string; confidence?: number };
  return {
    text: (parsed.text ?? rawText).trim(),
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.75))),
  };
}

/**
 * Detect textbook chapters & page ranges from extracted page-tagged text.
 */
export async function extractChaptersFromPagesWithGemini(
  book: KbBookRecord,
  pageSnippets: Array<{ pageNumber: number; text: string }>,
): Promise<Array<{ number: number; title: string; startPage: number; endPage: number; summary: string; keyTopics: string[] }>> {
  const ai = getAiClient();
  const corpus = pageSnippets
    .map((p) => `[PAGE ${p.pageNumber}]\n${p.text.slice(0, 900)}`)
    .join('\n\n')
    .slice(0, 32000);

  const prompt = [
    `Identify the real chapters / units present in the following extracted text of the PCTB textbook:`,
    `Book: ${book.title} (${book.className}, ${book.subject}, ${book.medium} medium, Board: ${book.board}).`,
    `Use ONLY chapters/units actually supported by the provided page text and table of contents. Do NOT invent chapters not shown in the text.`,
    `If only partial pages are present, return only the chapters covered by those pages with accurate startPage and endPage.`,
    `Return valid JSON.`,
    ``,
    corpus,
  ].join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Extract genuine textbook chapter structure strictly from the supplied text. Output JSON only.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            chapters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  number: { type: 'integer' },
                  title: { type: 'string' },
                  startPage: { type: 'integer' },
                  endPage: { type: 'integer' },
                  summary: { type: 'string' },
                  keyTopics: { type: 'array', items: { type: 'string' } },
                },
                required: ['number', 'title', 'startPage', 'endPage', 'summary', 'keyTopics'],
              },
            },
          },
          required: ['chapters'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw) as {
    chapters?: Array<{
      number: number;
      title: string;
      startPage: number;
      endPage: number;
      summary: string;
      keyTopics: string[];
    }>;
  };
  return Array.isArray(parsed.chapters) ? parsed.chapters : [];
}

/**
 * Extract ALL ORIGINAL textbook questions/exercises strictly from actual chapter text.
 * Never fabricates questions or textbook answers.
 */
export async function extractOriginalQuestionsFromChapter(
  book: KbBookRecord,
  chapter: KbChapterRecord,
): Promise<Array<{ question: KbQuestionRecord; answer?: KbAnswerRecord }>> {
  const ai = getAiClient();
  const textSlice = chapter.extractedText.slice(0, 26000);
  if (textSlice.trim().length < 80) return [];

  const prompt = [
    `Extract ALL original questions, exercises, MCQs, short questions, long questions, fill-in-the-blanks, true/false items, numericals, definitions, vocabulary, grammar, translation, comprehension, diagram prompts, and solved examples ACTUALLY PRESENT in the textbook chapter text below.`,
    `Book: ${book.title} | Class: ${book.className} | Subject: ${book.subject} | Board: ${book.board} | Medium: ${book.medium}`,
    `Chapter ${chapter.number}: ${chapter.title} (Pages ${chapter.startPage}–${chapter.endPage})`,
    ``,
    `STRICT ACCURACY RULES:`,
    `1. ONLY extract questions/exercises that genuinely appear in the text below. DO NOT invent new questions here.`,
    `2. Preserve original wording, language (${book.medium === 'Urdu' ? 'Urdu Unicode' : 'English'}), and original numbering in "originalNumber".`,
    `3. Set "sourcePage" to the exact [PAGE X] marker where the question appears.`,
    `4. For "answerOrigin": set "textbook_verified" ONLY if the answer/solution is explicitly written in the supplied textbook text (e.g. Answer Key or Solved Example). Otherwise set "ai_suggested" or leave "correctAnswer" empty.`,
    `5. Assign reasonable exam "marks" (MCQ/Fill/T-F: 1, Short/Def/Vocab: 2, Numerical/Long/Translation: 4-8).`,
    `6. For MCQs, include all 4 options exactly as shown.`,
    ``,
    textSlice,
  ].join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are a careful curriculum digitizer. Extract ONLY original textbook questions and exercises actually present in the supplied text. Never invent fake textbook questions or fake page numbers. Output valid JSON only.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string' },
                  originalNumber: { type: 'string' },
                  topic: { type: 'string' },
                  text: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  marks: { type: 'number' },
                  difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
                  sourcePage: { type: 'integer' },
                  correctAnswer: { type: 'string' },
                  explanation: { type: 'string' },
                  solutionSteps: { type: 'array', items: { type: 'string' } },
                  markingPoints: { type: 'array', items: { type: 'string' } },
                  answerInTextbook: { type: 'boolean' },
                },
                required: ['type', 'text', 'marks', 'difficulty', 'sourcePage'],
              },
            },
          },
          required: ['items'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw) as {
    items?: Array<{
      type: string;
      originalNumber?: string;
      topic?: string;
      text: string;
      options?: string[];
      marks: number;
      difficulty: string;
      sourcePage: number;
      correctAnswer?: string;
      explanation?: string;
      solutionSteps?: string[];
      markingPoints?: string[];
      answerInTextbook?: boolean;
    }>;
  };

  const now = new Date().toISOString();
  const results: Array<{ question: KbQuestionRecord; answer?: KbAnswerRecord }> = [];

  for (const item of parsed.items ?? []) {
    if (!item.text || item.text.trim().length < 6) continue;
    const qId = kbId('kbq');
    const sourcePage = Math.max(chapter.startPage, Math.min(chapter.endPage, Number(item.sourcePage) || chapter.startPage));
    const hasAnswer = Boolean((item.correctAnswer && item.correctAnswer.trim()) || (item.explanation && item.explanation.trim()));
    const answerOrigin: KbAnswerOrigin = item.answerInTextbook ? 'textbook_verified' : 'ai_suggested';
    let answer: KbAnswerRecord | undefined;
    if (hasAnswer) {
      answer = {
        id: kbId('kba'),
        questionId: qId,
        bookId: book.id,
        correctAnswer: (item.correctAnswer ?? '').trim(),
        explanation: (item.explanation ?? '').trim(),
        solutionSteps: Array.isArray(item.solutionSteps) ? item.solutionSteps.filter(Boolean) : undefined,
        markingPoints: Array.isArray(item.markingPoints) ? item.markingPoints.filter(Boolean) : undefined,
        origin: answerOrigin,
        sourcePage: item.answerInTextbook ? sourcePage : undefined,
        verificationStatus: item.answerInTextbook ? 'verified' : 'needs_review',
        createdAt: now,
        updatedAt: now,
      };
    }

    const question: KbQuestionRecord = {
      id: qId,
      className: book.className,
      board: book.board,
      subject: book.subject,
      bookId: book.id,
      bookTitle: book.title,
      edition: book.edition,
      medium: book.medium,
      chapterId: chapter.id,
      chapterName: chapter.title,
      topic: (item.topic || chapter.title).trim(),
      type: normalizeQType(item.type),
      text: item.text.trim(),
      options: Array.isArray(item.options) && item.options.length > 0 ? item.options.map((o) => o.trim()).filter(Boolean) : undefined,
      marks: Math.max(0.5, Number(item.marks) || 1),
      difficulty: normalizeDifficulty(item.difficulty),
      sourcePage,
      originalNumber: item.originalNumber?.trim() || undefined,
      origin: 'original',
      verificationStatus: 'needs_review',
      answerId: answer?.id,
      createdAt: now,
      updatedAt: now,
    };

    results.push({ question, answer });
  }
  return results;
}

/**
 * Generate additional AI practice questions STRICTLY based on extracted chapter text.
 * Always stored separately with origin='ai_generated' and answer origin='ai_suggested'.
 */
export async function generateAiPracticeQuestionsForChapter(
  book: KbBookRecord,
  chapter: KbChapterRecord,
  counts: { mcq?: number; short?: number; long?: number } = { mcq: 5, short: 4, long: 1 },
): Promise<Array<{ question: KbQuestionRecord; answer: KbAnswerRecord }>> {
  const ai = getAiClient();
  const textSlice = chapter.extractedText.slice(0, 22000);
  if (textSlice.trim().length < 80) return [];

  const mcqCount = Math.min(12, Math.max(0, counts.mcq ?? 5));
  const shortCount = Math.min(10, Math.max(0, counts.short ?? 4));
  const longCount = Math.min(4, Math.max(0, counts.long ?? 1));

  const prompt = [
    `Generate ADDITIONAL AI practice questions STRICTLY grounded in the extracted textbook chapter text below (do NOT use outside facts or invent page numbers).`,
    `Book: ${book.title} | Class: ${book.className} | Subject: ${book.subject} | Medium: ${book.medium}`,
    `Chapter ${chapter.number}: ${chapter.title} (Pages ${chapter.startPage}–${chapter.endPage})`,
    ``,
    `Generate:`,
    `- ${mcqCount} conceptual MCQs (each with exactly 4 distinct options, 1 mark)`,
    `- ${shortCount} short questions (2 marks each)`,
    `- ${longCount} long/analytical question(s) (6–8 marks each)`,
    ``,
    `Language: ${book.medium === 'Urdu' ? 'Natural Urdu Unicode script' : 'Clear examination English'}.`,
    `Every question MUST include "sourcePage" referencing the [PAGE X] marker supporting the concept, plus complete "correctAnswer", "explanation", and "markingPoints".`,
    ``,
    textSlice,
  ].join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are an expert Pakistani curriculum assessment author. Generate grounded AI practice questions strictly from the supplied chapter text. Output valid JSON only.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['mcq', 'short', 'long', 'numerical', 'fill_blank', 'true_false'] },
                  topic: { type: 'string' },
                  text: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  marks: { type: 'number' },
                  difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
                  sourcePage: { type: 'integer' },
                  correctAnswer: { type: 'string' },
                  explanation: { type: 'string' },
                  solutionSteps: { type: 'array', items: { type: 'string' } },
                  markingPoints: { type: 'array', items: { type: 'string' } },
                },
                required: ['type', 'text', 'marks', 'difficulty', 'correctAnswer', 'explanation'],
              },
            },
          },
          required: ['questions'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw) as {
    questions?: Array<{
      type: string;
      topic?: string;
      text: string;
      options?: string[];
      marks: number;
      difficulty: string;
      sourcePage?: number;
      correctAnswer: string;
      explanation: string;
      solutionSteps?: string[];
      markingPoints?: string[];
    }>;
  };

  const now = new Date().toISOString();
  const out: Array<{ question: KbQuestionRecord; answer: KbAnswerRecord }> = [];
  for (const item of parsed.questions ?? []) {
    if (!item.text || item.text.trim().length < 8) continue;
    const qId = kbId('kbq');
    const aId = kbId('kba');
    const sourcePage = Math.max(chapter.startPage, Math.min(chapter.endPage, Number(item.sourcePage) || chapter.startPage));
    const question: KbQuestionRecord = {
      id: qId,
      className: book.className,
      board: book.board,
      subject: book.subject,
      bookId: book.id,
      bookTitle: book.title,
      edition: book.edition,
      medium: book.medium,
      chapterId: chapter.id,
      chapterName: chapter.title,
      topic: (item.topic || chapter.title).trim(),
      type: normalizeQType(item.type),
      text: item.text.trim(),
      options: Array.isArray(item.options) && item.options.length > 0 ? item.options.map((o) => o.trim()).filter(Boolean) : undefined,
      marks: Math.max(0.5, Number(item.marks) || (item.type === 'mcq' ? 1 : item.type === 'long' ? 8 : 2)),
      difficulty: normalizeDifficulty(item.difficulty),
      sourcePage,
      origin: 'ai_generated',
      verificationStatus: 'needs_review',
      answerId: aId,
      createdAt: now,
      updatedAt: now,
    };
    const answer: KbAnswerRecord = {
      id: aId,
      questionId: qId,
      bookId: book.id,
      correctAnswer: (item.correctAnswer ?? '').trim(),
      explanation: (item.explanation ?? '').trim(),
      solutionSteps: Array.isArray(item.solutionSteps) ? item.solutionSteps.filter(Boolean) : undefined,
      markingPoints: Array.isArray(item.markingPoints) ? item.markingPoints.filter(Boolean) : undefined,
      origin: 'ai_suggested',
      sourcePage,
      verificationStatus: 'needs_review',
      createdAt: now,
      updatedAt: now,
    };
    out.push({ question, answer });
  }
  return out;
}

/**
 * Generate gap-fill questions ONLY for missing question counts not already covered by DB retrieval,
 * grounded strictly in retrieved chapter excerpts when available.
 */
export async function generateGapQuestionsWithGemini(options: {
  className: string;
  subject: string;
  board: string;
  medium: 'English' | 'Urdu';
  chapters: string[];
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Mixed';
  missingSpecs: Array<{ type: 'mcq' | 'short' | 'long' | 'fill_blank' | 'true_false' | 'numerical'; count: number; marksEach: number }>;
  existingTexts: string[];
  chapterExcerptText?: string;
  model?: string;
}): Promise<{
  questionsByType: Record<
    string,
    Array<{
      text: string;
      options?: string[];
      correctAnswer?: string;
      answerNotes?: string;
      markingPoints?: string[];
      chapter?: string;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      marks: number;
    }>
  >;
  model: string;
  tokensIn: number;
  tokensOut: number;
}> {
  const ai = getAiClient();
  const model = sanitizeModelId(options.model);
  const specText = options.missingSpecs
    .map((s) => `- Type "${s.type}": EXACTLY ${s.count} question(s), ${s.marksEach} mark(s) each.`)
    .join('\n');

  const prompt = [
    `Generate ONLY the missing questions required to complete a Pakistani school exam paper.`,
    `Class: ${options.className} | Subject: ${options.subject} | Board: ${options.board} | Medium: ${options.medium}`,
    `Chapters: ${options.chapters.join(', ')}`,
    `Difficulty: ${options.difficulty}`,
    ``,
    `Required missing questions:`,
    specText,
    ``,
    options.existingTexts.length
      ? `DO NOT duplicate or paraphrase any of these already-selected questions:\n${options.existingTexts
          .slice(0, 30)
          .map((t, i) => `${i + 1}. ${t.slice(0, 160)}`)
          .join('\n')}`
      : '',
    options.chapterExcerptText
      ? `\nGrounded textbook chapter content (base your questions strictly on this material where relevant):\n${options.chapterExcerptText.slice(0, 12000)}`
      : '',
    ``,
    `Return valid JSON with "items" array containing { type, text, options, correctAnswer, answerNotes, markingPoints, chapter, difficulty, marks }.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await callGeminiWithRetry(() =>
    ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        options.medium === 'Urdu'
          ? 'صرف درست JSON آؤٹ پٹ دیں۔ سوالات اور جوابات معیاری اردو میں ہوں اور پہلے سے منتخب سوالات نہ دہرائیں۔'
          : 'Output strictly valid JSON. Do not duplicate existing questions. Never invent fake textbook page numbers.',
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['mcq', 'short', 'long', 'fill_blank', 'true_false', 'numerical'] },
                  text: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  correctAnswer: { type: 'string' },
                  answerNotes: { type: 'string' },
                  markingPoints: { type: 'array', items: { type: 'string' } },
                  chapter: { type: 'string' },
                  difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
                  marks: { type: 'number' },
                },
                required: ['type', 'text', 'difficulty', 'marks'],
              },
            },
          },
          required: ['items'],
        },
      },
      store: false,
    }),
  );

  const raw = (interaction.output_text ?? '').trim();
  const parsed = raw ? (JSON.parse(raw) as { items?: Array<Record<string, unknown>> }) : { items: [] };
  const questionsByType: Record<string, Array<{
    text: string;
    options?: string[];
    correctAnswer?: string;
    answerNotes?: string;
    markingPoints?: string[];
    chapter?: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    marks: number;
  }>> = {};

  for (const rawItem of parsed.items ?? []) {
    const t = String(rawItem['type'] || 'short');
    if (!questionsByType[t]) questionsByType[t] = [];
    questionsByType[t].push({
      text: String(rawItem['text'] || '').trim(),
      options: Array.isArray(rawItem['options']) ? rawItem['options'].map(String) : undefined,
      correctAnswer: rawItem['correctAnswer'] ? String(rawItem['correctAnswer']) : undefined,
      answerNotes: rawItem['answerNotes'] ? String(rawItem['answerNotes']) : undefined,
      markingPoints: Array.isArray(rawItem['markingPoints']) ? rawItem['markingPoints'].map(String) : undefined,
      chapter: rawItem['chapter'] ? String(rawItem['chapter']) : undefined,
      difficulty: normalizeDifficulty(String(rawItem['difficulty'] || 'Medium')),
      marks: Number(rawItem['marks'] || 1),
    });
  }

  return {
    questionsByType,
    model,
    tokensIn: estimateTokens(prompt),
    tokensOut: estimateTokens(raw),
  };
}
