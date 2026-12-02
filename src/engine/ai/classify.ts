import { AI_LIMITS } from '../../config/wrapped';
import { textKey, UNCLASSIFIED, type Count } from '../analytics/stats';
import type { LlmClient, Schema } from './gemini';

export interface ClassifyResult {
  labels: Map<string, string>;
  sent: number;
  labelled: number;
}

const SYSTEM = `You label short pieces of text from one person's TikTok activity (search terms, video titles, hashtags) with a content category.
Pick exactly one category from the allowed list for each item. Use "${UNCLASSIFIED}" when the text is too vague, is a name you can't place, or fits nothing.
Judge by meaning, slang and cultural context (including Nigerian and wider African references), not by single words.
Return every item index exactly once.`;

function schemaFor(categories: readonly string[]): Schema {
  return {
    type: 'OBJECT',
    properties: {
      labels: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            i: { type: 'INTEGER' },
            c: { type: 'STRING', enum: [...categories, UNCLASSIFIED] },
          },
          required: ['i', 'c'],
        },
      },
    },
    required: ['labels'],
  };
}

export async function classifyTexts(
  client: LlmClient,
  texts: readonly Count<string>[],
  categories: readonly string[],
  signal?: AbortSignal,
): Promise<ClassifyResult> {
  const items = texts.slice(0, AI_LIMITS.maxTextsToClassify).map((t) => t.key.slice(0, 150));
  if (!items.length) return { labels: new Map(), sent: 0, labelled: 0 };

  const res = await client.generateJson<{ labels?: { i: number; c: string }[] }>({
    system: SYSTEM,
    prompt: `Allowed categories: ${JSON.stringify([...categories, UNCLASSIFIED])}\n\nItems:\n${JSON.stringify(items.map((t, i) => ({ i, t })))}`,
    schema: schemaFor(categories),
    temperature: 0,
    signal,
  });

  const allowed = new Set([...categories, UNCLASSIFIED]);
  const labels = new Map<string, string>();
  for (const { i, c } of res.labels ?? []) {
    const text = items[i];
    if (text !== undefined && allowed.has(c)) labels.set(textKey(text), c);
  }
  return { labels, sent: items.length, labelled: labels.size };
}
