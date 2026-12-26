import { GoogleGenAI } from '@google/genai';
import type { MessageRecord, ModelDescriptor, UploadedFileRecord } from './types.ts';
import { readFileAsBase64 } from './files.ts';

export const AVAILABLE_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    shortLabel: 'Helium',
    description: 'Fast, capable default model for everyday chat, writing, coding, and document analysis.',
    category: 'text',
    tier: 'standard',
    supportsThinking: true,
    supportsVision: true,
    supportsPdf: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    shortLabel: 'Flash Lite',
    description: 'Ultra-lightweight model built for instant responses, summaries, and quick Q&A.',
    category: 'text',
    tier: 'standard',
    supportsThinking: true,
    supportsVision: true,
    supportsPdf: true,
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    shortLabel: 'Neon',
    description: 'High-intelligence reasoning model for advanced engineering, math, and analysis (paid API key).',
    category: 'text',
    tier: 'advanced',
    supportsThinking: true,
    supportsVision: true,
    supportsPdf: true,
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    shortLabel: 'Carbon',
    description: 'Maximum depth reasoning for architecture, debugging, and research (paid API key).',
    category: 'text',
    tier: 'advanced',
    supportsThinking: true,
    supportsVision: true,
    supportsPdf: true,
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Gemini Flash Image',
    shortLabel: 'Image',
    description: 'Direct image generation model with custom aspect ratios (paid API key).',
    category: 'image',
    tier: 'advanced',
    supportsThinking: false,
    supportsVision: false,
    supportsPdf: false,
  },
];

export const TEXT_MODEL_IDS = new Set(AVAILABLE_MODELS.filter((m) => m.category === 'text').map((m) => m.id));
export const DEFAULT_TEXT_MODEL = 'gemini-helium';
export const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new GeminiConfigError(
      'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to enable AI responses.',
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export class GeminiConfigError extends Error {
  statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  if (error instanceof GeminiConfigError) {
    return { status: error.statusCode, message: error.message };
  }
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'The Gemini API key was rejected or lacks permission. Please verify it in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Gemini quota or rate limit reached. Try switching to Gemini Helium or add a billing-enabled key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'The selected Gemini model is unavailable right now. Please try Gemini Helium instead.',
    };
  }
  return {
    status: 502,
    message: raw.length > 260 ? `${raw.slice(0, 260)}...` : raw || 'Gemini request failed.',
  };
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function sanitizeModelId(modelId?: string): string {
  if (modelId && TEXT_MODEL_IDS.has(modelId)) return modelId;
  return DEFAULT_TEXT_MODEL;
}

function resolveThinkingLevel(model: string, requested?: string): 'minimal' | 'low' | 'medium' | 'high' | undefined {
  if (!requested) return undefined;
  if (model === 'gemini-helium' || model === 'gemini-3.5-flash-lite') {
    if (requested === 'minimal' || requested === 'low' || requested === 'medium' || requested === 'high') {
      return requested;
    }
  }
  if (model === 'gemini-4-neon' || model === 'gemini-4-carbon') {
    if (requested === 'low' || requested === 'medium' || requested === 'high') {
      return requested;
    }
    return 'medium';
  }
  return undefined;
}

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

type InteractionStepInput =
  | { type: 'user_input'; content: InteractionContentBlock[] }
  | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> };

export const BASE_SYSTEM_INSTRUCTION =
  'You are Paper Buddy, an expert examination paper creation assistant for Pakistani school teachers (Punjab, Federal/FBISE, Sindh, KPK, Balochistan, and custom school curricula). Help teachers write syllabus-aligned MCQs, short questions, long questions, numerical problems, answer keys, and marking schemes in clean English or natural Urdu. Never invent fake official board notifications or textbook page numbers. Format responses cleanly in Markdown.';

export async function buildTurnContentBlocks(
  text: string,
  attachedFiles: UploadedFileRecord[],
): Promise<InteractionContentBlock[]> {
  const blocks: InteractionContentBlock[] = [];
  for (const file of attachedFiles) {
    if (file.kind === 'image') {
      const data = await readFileAsBase64(file.storedName);
      blocks.push({ type: 'image', mime_type: file.mimeType, data });
    } else if (file.kind === 'pdf') {
      const data = await readFileAsBase64(file.storedName);
      blocks.push({ type: 'document', mime_type: 'application/pdf', data });
    } else if (file.extractedText) {
      blocks.push({
        type: 'text',
        text: `Attached file "${file.originalName}" (${file.kind.toUpperCase()}):\n\`\`\`\n${file.extractedText}\n\`\`\``,
      });
    }
  }
  blocks.push({
    type: 'text',
    text: text.trim() || 'Please analyze the attached file(s) and summarize the key points.',
  });
  return blocks;
}

export async function buildConversationInput(
  history: MessageRecord[],
  latestText: string,
  latestFiles: UploadedFileRecord[],
  lookupFile: (fileId: string) => UploadedFileRecord | undefined,
): Promise<InteractionStepInput[]> {
  const steps: InteractionStepInput[] = [];
  // Keep last 24 messages for crisp context window & fast latency
  const recent = history.slice(-24);
  for (const msg of recent) {
    if (msg.role === 'user') {
      const content: InteractionContentBlock[] = [];
      if (msg.attachments?.length) {
        for (const att of msg.attachments) {
          const fileRec = lookupFile(att.id);
          if (fileRec?.extractedText) {
            content.push({
              type: 'text',
              text: `[Previously attached "${fileRec.originalName}":\n${fileRec.extractedText.slice(0, 6000)}\n]`,
            });
          } else if (fileRec) {
            content.push({
              type: 'text',
              text: `[Previously attached ${fileRec.kind} file: "${fileRec.originalName}"]`,
            });
          }
        }
      }
      content.push({ type: 'text', text: msg.content || ' ' });
      steps.push({ type: 'user_input', content });
    } else if (msg.role === 'assistant' && msg.content.trim()) {
      steps.push({ type: 'model_output', content: [{ type: 'text', text: msg.content }] });
    }
  }
  const latestContent = await buildTurnContentBlocks(latestText, latestFiles);
  steps.push({ type: 'user_input', content: latestContent });
  return steps;
}

export async function streamChatResponse(options: {
  model: string;
  systemInstruction: string;
  thinkingLevel?: string;
  inputSteps: InteractionStepInput[];
  signal?: AbortSignal;
  onDelta: (deltaText: string) => void;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; estimated: boolean }> {
  const ai = getAiClient();
  const model = sanitizeModelId(options.model);
  const thinkingLevel = resolveThinkingLevel(model, options.thinkingLevel);

  const requestPayload: Record<string, unknown> = {
    model,
    input: options.inputSteps,
    system_instruction: options.systemInstruction || BASE_SYSTEM_INSTRUCTION,
    stream: true,
    store: false,
  };
  if (thinkingLevel) {
    requestPayload['generation_config'] = { thinking_level: thinkingLevel };
  }

  const stream = await (ai.interactions.create as (args: unknown) => Promise<AsyncIterable<Record<string, unknown>>>)(
    requestPayload,
  );

  let fullText = '';
  let tokensIn = 0;
  let tokensOut = 0;
  let estimated = true;

  for await (const event of stream) {
    if (options.signal?.aborted) {
      break;
    }
    const eventType = event['event_type'];
    if (eventType === 'step.delta') {
      const delta = event['delta'] as { type?: string; text?: string } | undefined;
      if (delta?.type === 'text' && delta.text) {
        fullText += delta.text;
        options.onDelta(delta.text);
      }
    } else if (eventType === 'interaction.completed') {
      const interaction = event['interaction'] as { usage?: Record<string, number> } | undefined;
      const usage = interaction?.usage;
      if (usage) {
        const inputCount = usage['total_input_tokens'] ?? usage['input_tokens'] ?? 0;
        const outputCount = usage['total_output_tokens'] ?? usage['output_tokens'] ?? 0;
        if (inputCount > 0 || outputCount > 0) {
          tokensIn = inputCount;
          tokensOut = outputCount;
          estimated = false;
        }
      }
    }
  }

  if (estimated) {
    const promptChars = JSON.stringify(options.inputSteps).length;
    tokensIn = Math.max(1, Math.ceil(promptChars / 4));
    tokensOut = estimateTokens(fullText);
  }

  return { text: fullText, tokensIn, tokensOut, estimated };
}

export async function generateConversationTitle(userPrompt: string): Promise<string> {
  try {
    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `Write a short 3 to 5 word title summarizing this chat prompt. Output only the plain title with no quotes or trailing punctuation:\n\n${userPrompt.slice(0, 400)}`,
      system_instruction: 'Return a concise 3-5 word title only.',
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const clean = (interaction.output_text ?? '')
      .replace(/["'`*_#]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    return clean || userPrompt.slice(0, 48).trim() || 'New chat';
  } catch {
    return userPrompt.replace(/\s+/g, ' ').slice(0, 48).trim() || 'New chat';
  }
}

export async function generateImageWithGemini(options: {
  prompt: string;
  aspectRatio: string;
  stylePreset?: string;
}): Promise<{ data: string; mimeType: string; model: string }> {
  const ai = getAiClient();
  const validRatios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);
  const aspectRatio = validRatios.has(options.aspectRatio) ? options.aspectRatio : '1:1';
  const styleSuffix =
    options.stylePreset && options.stylePreset !== 'none' ? `\nVisual style: ${options.stylePreset}.` : '';
  const fullPrompt = `${options.prompt.trim()}${styleSuffix}`;

  const interaction = await ai.interactions.create({
    model: DEFAULT_IMAGE_MODEL,
    input: fullPrompt,
    response_format: {
      type: 'image',
      aspect_ratio: aspectRatio,
    },
    store: false,
  });

  const outputImage = interaction.output_image;
  if (!outputImage?.data) {
    throw new Error('The image model did not return image data. Please try a different prompt.');
  }
  return {
    data: outputImage.data,
    mimeType: outputImage.mime_type || 'image/png',
    model: DEFAULT_IMAGE_MODEL,
  };
}

export interface GeneratePaperRequest {
  className: string;
  subject: string;
  board: string;
  medium: 'English' | 'Urdu';
  examTitle: string;
  bookTitle?: string;
  chapters: string[];
  pagesRange?: string;
  duration: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Mixed';
  questionTypes: Array<{
    type: 'mcq' | 'short' | 'long' | 'fill_blank' | 'true_false' | 'numerical';
    count: number;
    marksEach: number;
    optionalCount?: number;
  }>;
  model?: string;
}

export interface GeneratedSectionPayload {
  type: 'mcq' | 'short' | 'long' | 'fill_blank' | 'true_false' | 'numerical';
  title: string;
  instructions: string;
  questions: Array<{
    text: string;
    options?: string[];
    correctAnswer?: string;
    answerNotes?: string;
    markingPoints?: string[];
    chapter?: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    marks: number;
  }>;
}

export async function generateExamPaperWithGemini(
  req: GeneratePaperRequest,
): Promise<{ sections: GeneratedSectionPayload[]; model: string; tokensIn: number; tokensOut: number; estimated: boolean }> {
  const ai = getAiClient();
  const model = sanitizeModelId(req.model);
  const isUrdu = req.medium === 'Urdu';

  const sectionSpec = req.questionTypes
    .map(
      (qt) =>
        `- Type "${qt.type}": EXACTLY ${qt.count} questions, ${qt.marksEach} mark(s) each${
          qt.optionalCount ? ` (${qt.optionalCount} optional choice)` : ''
        }.`,
    )
    .join('\n');

  const prompt = [
    `Create an authentic examination paper for Pakistani school students with the following blueprint:`,
    `Board Profile: ${req.board} (note: do NOT claim official board endorsement; generate syllabus-aligned questions)`,
    `Class: ${req.className}`,
    `Subject: ${req.subject}`,
    `Exam Title: ${req.examTitle}`,
    `Medium / Language: ${isUrdu ? 'Urdu (use natural, accurate Urdu Unicode script; proper Urdu punctuation and Nastaliq-friendly wording; use English only for scientific symbols/SI units if needed)' : 'English (clear academic examination English)'}`,
    req.bookTitle ? `Textbook Reference: ${req.bookTitle}` : '',
    `Chapters / Topics: ${req.chapters.join(', ')}`,
    req.pagesRange ? `Approximate Page Scope: ${req.pagesRange} (do NOT invent specific page numbers inside questions)` : '',
    `Duration: ${req.duration}`,
    `Difficulty: ${req.difficulty}`,
    ``,
    `Required Sections:`,
    sectionSpec,
    ``,
    `Strict Quality Rules:`,
    `1. Do NOT repeat or paraphrase the same question twice.`,
    `2. Every MCQ MUST include exactly 4 plausible, distinct options and exact matching "correctAnswer".`,
    `3. Every fill_blank and true_false question MUST include "correctAnswer".`,
    `4. Every short, long, and numerical question MUST include concise "answerNotes" (solution/key) and "markingPoints" summing accurately to "marks".`,
    `5. Keep every question strictly inside the requested chapters/topics and class level.`,
    `6. Do NOT invent fake page references or fake past-paper citations.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model,
    input: prompt,
    system_instruction: isUrdu
      ? 'آپ ایک ماہر پاکستانی تعلیمی امتحانی پرچہ نویس ہیں۔ صرف درست JSON آؤٹ پٹ دیں جس میں تمام سوالات اور جوابی کلید معیاری اردو میں ہوں۔'
      : 'You are an expert Pakistani school examination setter. Return strictly valid JSON containing syllabus-aligned questions, accurate marks, and complete teacher answer keys.',
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  enum: ['mcq', 'short', 'long', 'fill_blank', 'true_false', 'numerical'],
                },
                title: { type: 'string' },
                instructions: { type: 'string' },
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      text: { type: 'string' },
                      options: { type: 'array', items: { type: 'string' } },
                      correctAnswer: { type: 'string' },
                      answerNotes: { type: 'string' },
                      markingPoints: { type: 'array', items: { type: 'string' } },
                      chapter: { type: 'string' },
                      difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
                      marks: { type: 'number' },
                    },
                    required: ['text', 'difficulty', 'marks'],
                  },
                },
              },
              required: ['type', 'title', 'instructions', 'questions'],
            },
          },
        },
        required: ['sections'],
      },
    },
    store: false,
  });

  const rawJson = (interaction.output_text ?? '').trim();
  if (!rawJson) {
    throw new Error('AI did not return examination paper JSON. Please try again.');
  }
  const parsed = JSON.parse(rawJson) as { sections?: GeneratedSectionPayload[] };
  if (!Array.isArray(parsed.sections) || parsed.sections.length === 0) {
    throw new Error('AI returned an empty paper structure. Please retry.');
  }

  const tokensIn = estimateTokens(prompt);
  const tokensOut = estimateTokens(rawJson);
  return { sections: parsed.sections, model, tokensIn, tokensOut, estimated: true };
}

export async function enhanceQuestionWithGemini(options: {
  mode: 'regenerate' | 'answer_key' | 'classify';
  className: string;
  subject: string;
  board: string;
  medium: 'English' | 'Urdu';
  chapter?: string;
  type: string;
  marks: number;
  currentText: string;
  options?: string[];
  model?: string;
}): Promise<{
  text?: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  bloomLevel?: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
}> {
  const ai = getAiClient();
  const model = sanitizeModelId(options.model);
  const isUrdu = options.medium === 'Urdu';

  const taskPrompt =
    options.mode === 'regenerate'
      ? `Generate ONE fresh, distinct replacement ${options.type} question for ${options.className} ${options.subject} (${options.board}, chapter: ${options.chapter || options.subject}, marks: ${options.marks}, language: ${isUrdu ? 'Urdu' : 'English'}). Avoid repeating: "${options.currentText}". Include options (4 choices if MCQ), correctAnswer, answerNotes, markingPoints summing to ${options.marks}, difficulty, and bloomLevel.`
      : options.mode === 'answer_key'
        ? `Write a clear teacher answer key and marking scheme for this ${options.className} ${options.subject} (${options.marks} marks, language: ${isUrdu ? 'Urdu' : 'English'}) question:\n"${options.currentText}"${options.options?.length ? `\nOptions: ${options.options.join(' | ')}` : ''}`
        : `Classify this ${options.className} ${options.subject} question accurately by difficulty (Easy/Medium/Hard) and Bloom's taxonomy level (Remember/Understand/Apply/Analyze/Evaluate/Create), and verify answerNotes:\n"${options.currentText}"`;

  const interaction = await ai.interactions.create({
    model,
    input: taskPrompt,
    system_instruction: 'Return strictly valid JSON only for educational assessment metadata.',
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctAnswer: { type: 'string' },
          answerNotes: { type: 'string' },
          markingPoints: { type: 'array', items: { type: 'string' } },
          difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
          bloomLevel: { type: 'string' },
        },
      },
    },
    store: false,
  });

  const rawJson = (interaction.output_text ?? '').trim();
  if (!rawJson) throw new Error('Empty AI response.');
  const result = JSON.parse(rawJson) as {
    text?: string;
    options?: string[];
    correctAnswer?: string;
    answerNotes?: string;
    markingPoints?: string[];
    difficulty?: 'Easy' | 'Medium' | 'Hard';
    bloomLevel?: string;
  };
  return {
    ...result,
    model,
    tokensIn: estimateTokens(taskPrompt),
    tokensOut: estimateTokens(rawJson),
  };
}

