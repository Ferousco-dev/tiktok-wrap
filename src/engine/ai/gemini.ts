import { AI_LIMITS } from '../../config/wrapped';

export type Schema = {
  type: 'OBJECT' | 'ARRAY' | 'STRING' | 'INTEGER' | 'NUMBER' | 'BOOLEAN';
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: string[];
  description?: string;
  nullable?: boolean;
};

export interface GeminiOptions {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface GenerateRequest {
  system: string;
  prompt: string;
  schema: Schema;
  temperature?: number;
  signal?: AbortSignal;
}

export interface LlmClient {
  generateJson<T>(req: GenerateRequest): Promise<T>;
}

export class GeminiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'GeminiError';
  }
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

export function createGeminiClient(opts: GeminiOptions): LlmClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxRetries = opts.maxRetries ?? AI_LIMITS.maxRetries;
  const retryDelayMs = opts.retryDelayMs ?? 1000;

  async function call<T>(req: GenerateRequest): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new GeminiError('Gemini request timed out')), timeoutMs);
    req.signal?.addEventListener('abort', () => controller.abort(req.signal!.reason));

    try {
      const res = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(opts.model)}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
          generationConfig: {
            temperature: req.temperature ?? 0.4,
            responseMimeType: 'application/json',
            responseSchema: req.schema,
          },
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new GeminiError(`Gemini ${res.status}: ${detail.slice(0, 300)}`, res.status);
      }

      const body = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
        promptFeedback?: { blockReason?: string };
      };
      if (body.promptFeedback?.blockReason) throw new GeminiError(`Gemini blocked the prompt: ${body.promptFeedback.blockReason}`);

      const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (!text) throw new GeminiError(`Gemini returned no content (${body.candidates?.[0]?.finishReason ?? 'unknown'})`);
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new GeminiError('Gemini returned malformed JSON');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async generateJson<T>(req: GenerateRequest): Promise<T> {
      for (let attempt = 0; ; attempt++) {
        try {
          return await call<T>(req);
        } catch (e) {
          const status = e instanceof GeminiError ? e.status : undefined;
          const retryable = status === undefined ? !req.signal?.aborted && !(e instanceof GeminiError) : RETRYABLE.has(status);
          if (!retryable || attempt >= maxRetries) throw e;
          await sleep(2 ** attempt * retryDelayMs, req.signal);
        }
      }
    },
  };
}
