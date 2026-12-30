import type { Env } from './env.ts';

export const DEFAULT_TEXT_MODEL = '@cf/zai-org/glm-4.7-flash';
export const DEFAULT_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export const CF_MODELS = [
  {
    id: '@cf/zai-org/glm-4.7-flash',
    label: 'GLM 4.7 Flash (Workers AI)',
    shortLabel: 'GLM 4.7',
    description: 'Fast Cloudflare Workers AI model for exam paper drafting, Urdu/English chat, and structured JSON generation.',
    category: 'text' as const,
    tier: 'standard' as const,
    supportsThinking: true,
    supportsVision: false,
    supportsPdf: false,
  },
  {
    id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    label: 'Llama 3.3 70B Fast (Workers AI)',
    shortLabel: 'Llama 3.3',
    description: 'Alternative Cloudflare Workers AI instruction model.',
    category: 'text' as const,
    tier: 'advanced' as const,
    supportsThinking: false,
    supportsVision: false,
    supportsPdf: false,
  },
  {
    id: '@cf/black-forest-labs/flux-1-schnell',
    label: 'FLUX.1 Schnell (Workers AI)',
    shortLabel: 'FLUX.1',
    description: 'Fast Cloudflare Workers AI text-to-image model for diagrams and classroom visuals.',
    category: 'image' as const,
    tier: 'standard' as const,
    supportsThinking: false,
    supportsVision: false,
    supportsPdf: false,
  },
];

export interface ChatTurnMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function sanitizeModelId(requested?: string, env?: Env): string {
  const allowed = new Set(CF_MODELS.filter((m) => m.category === 'text').map((m) => m.id));
  if (requested && allowed.has(requested)) return requested;
  const fallback = env?.DEFAULT_TEXT_MODEL || DEFAULT_TEXT_MODEL;
  return allowed.has(fallback) ? fallback : DEFAULT_TEXT_MODEL;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export async function runWorkersAiText(
  env: Env,
  model: string,
  messages: ChatTurnMessage[],
  options: { maxTokens?: number } = {},
): Promise<{ text: string; model: string; tokensIn: number; tokensOut: number }> {
  if (!env.AI) {
    throw new Error('Cloudflare Workers AI binding (env.AI) is not configured in this environment.');
  }
  const safeModel = sanitizeModelId(model, env);
  const res = (await env.AI.run(safeModel, {
    messages,
    max_tokens: options.maxTokens ?? 2048,
    stream: false,
  })) as { response?: string; result?: { response?: string }; choices?: Array<{ message?: { content?: string } }> };

  const text =
    (typeof res?.response === 'string' && res.response) ||
    (typeof res?.result?.response === 'string' && res.result.response) ||
    res?.choices?.[0]?.message?.content ||
    '';

  if (!text.trim()) {
    throw new Error('Workers AI returned an empty response.');
  }
  const promptChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  return {
    text,
    model: safeModel,
    tokensIn: Math.max(1, Math.ceil(promptChars / 4)),
    tokensOut: estimateTokens(text),
  };
}

/**
 * Converts a Cloudflare Workers AI SSE stream into Paper Buddy's SSE protocol
 * (event: meta / delta / done / error) and returns the assembled final text.
 */
export function createWorkersAiSseStream(
  env: Env,
  options: {
    model: string;
    messages: ChatTurnMessage[];
    deepThinking?: boolean;
    signal?: AbortSignal;
    meta: { conversationId: string; userMessageId: string; model: string; toolId?: string };
    onComplete: (fullText: string, tokensIn: number, tokensOut: number) => Promise<{ message: unknown; title?: string; conversation?: unknown }>;
  },
): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown) => {
    try {
      controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    } catch {
      // stream already closed by client disconnect
    }
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      send(controller, 'meta', options.meta);
      let fullText = '';
      let aborted = Boolean(options.signal?.aborted);
      try {
        if (aborted) return;
        if (!env.AI) {
          throw new Error('Cloudflare Workers AI binding (env.AI) is not configured in this environment.');
        }
        const safeModel = sanitizeModelId(options.model, env);
        const rawStream = await env.AI.run(safeModel, {
          messages: options.messages,
          stream: true,
          max_tokens: 4096,
          // GLM reasons silently before answering unless told not to, which delays the first word.
          ...(safeModel.includes('glm') && !options.deepThinking
            ? { chat_template_kwargs: { enable_thinking: false } }
            : {}),
        });

        if (rawStream instanceof ReadableStream) {
          const reader = rawStream.getReader();
          const onAbort = () => {
            aborted = true;
            reader.cancel().catch(() => {});
          };
          options.signal?.addEventListener('abort', onAbort, { once: true });
          const dec = new TextDecoder();
          let buffer = '';
          try {
            while (!aborted) {
              const { done, value } = await reader.read();
              if (done || aborted) break;
              buffer += dec.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() ?? '';
              for (const line of lines) {
                if (aborted) break;
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(payload) as {
                    response?: string;
                    choices?: Array<{ delta?: { content?: string } }>;
                  };
                  const delta = parsed.response ?? parsed.choices?.[0]?.delta?.content ?? '';
                  if (delta) {
                    fullText += delta;
                    send(controller, 'delta', { text: delta });
                  }
                } catch {
                  // ignore non-JSON keepalive frame
                }
              }
            }
          } finally {
            options.signal?.removeEventListener('abort', onAbort);
          }
        } else {
          const obj = rawStream as { response?: string; choices?: Array<{ message?: { content?: string } }> };
          const text = obj?.response ?? obj?.choices?.[0]?.message?.content ?? '';
          if (text && !aborted) {
            fullText = text;
            send(controller, 'delta', { text });
          }
        }

        const promptChars = options.messages.reduce((sum, m) => sum + m.content.length, 0);
        const tokensIn = Math.max(1, Math.ceil(promptChars / 4));
        const tokensOut = estimateTokens(fullText || 'stopped');
        const finalContent = fullText || (aborted ? '(Generation stopped)' : '');
        const donePayload = await options.onComplete(finalContent, tokensIn, tokensOut);
        if (!aborted) {
          send(controller, 'done', donePayload);
        }
      } catch (err) {
        if (!aborted) {
          const message = err instanceof Error ? err.message : 'Workers AI request failed.';
          send(controller, 'error', { error: message, status: 502 });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
    cancel() {
      // client cancelled readable stream
    },
  });
}

export function extractJsonFromAiText<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonSlice = firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;
  return JSON.parse(jsonSlice) as T;
}

export async function generateImageWithWorkersAi(
  env: Env,
  options: { prompt: string; aspectRatio: string; stylePreset?: string },
): Promise<{ bytes: Uint8Array; mimeType: string; model: string }> {
  if (!env.AI) {
    throw new Error('Cloudflare Workers AI binding (env.AI) is not configured. Cannot generate image.');
  }
  const model = env.DEFAULT_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const styleSuffix =
    options.stylePreset && options.stylePreset !== 'none' ? `, style: ${options.stylePreset}` : '';
  const result = (await env.AI.run(model, {
    prompt: `${options.prompt.trim()}${styleSuffix}`,
    num_steps: 4,
  })) as { image?: string } | Uint8Array | ArrayBuffer | ReadableStream;

  if (result instanceof Uint8Array) {
    return { bytes: result, mimeType: detectImageMime(result), model };
  }
  if (result instanceof ArrayBuffer) {
    const bytes = new Uint8Array(result);
    return { bytes, mimeType: detectImageMime(bytes), model };
  }
  if (result instanceof ReadableStream) {
    const buf = await new Response(result).arrayBuffer();
    const bytes = new Uint8Array(buf);
    return { bytes, mimeType: detectImageMime(bytes), model };
  }
  if (result && typeof result === 'object' && typeof result.image === 'string') {
    const binary = atob(result.image);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { bytes, mimeType: detectImageMime(bytes), model };
  }
  throw new Error('Workers AI image model did not return image bytes.');
}

function detectImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[8] === 0x57) return 'image/webp';
  return 'image/jpeg';
}
