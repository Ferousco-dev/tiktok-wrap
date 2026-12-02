import { PERSONALITIES } from '../../config/wrapped';
import { CHAPTER_IDS, type Caption, type ChapterId } from '../story/ids';
import { allowedNumbers, inventedNumbers, type Facts } from './facts';
import type { LlmClient, Schema } from './gemini';

export interface Personality {
  id: string;
  name: string;
  tagline: string;
  reasons: string[];
}

export interface AgeGuess {
  estimate: number;
  low: number;
  high: number;
  confidence: 'low' | 'medium' | 'high';
  reasons: string[];
}

export interface AlgorithmTaste {
  headline: string;
  traits: string[];
  signals: string[];
}

export interface Interpretation {
  personality: Personality | null;
  age: AgeGuess | null;
  taste: AlgorithmTaste | null;
  captions: Partial<Record<ChapterId, Caption>>;
  dropped: { field: string; reason: string }[];
}

const SYSTEM = `You write the copy for Scrollback, a year in review of one person's TikTok activity, in the spirit of Spotify Wrapped.
Voice: witty, sincere and quietly playful. Speak to the person as "you". No hashtags or emojis.

Rules:
- Every line must trace back to FACTS. Use only numbers that appear there; never calculate or invent one.
- Watch history records when a video started, not how long it played, so never mention total watch time or screen time. If referencing FACTS.sessions.longestSession, frame it as videos started in one unbroken session or the spanMinutes between first and last video, never hours watched. A repeated entry is not proof of a rewatch.
- Creator counts come from FACTS.topCreators.source: say "liked" for likes and "watched" for watch history.
- Entertainment, not psychology. Nothing about health, sexuality, money troubles, religion as belief, drugs, alcohol or violence.
- Match spelling and references to the region implied by FACTS.period.timeZone.

Write:
- captions: one per chapter in CHAPTERS, in order. Headline up to 9 words, body up to 30.
- personality: the best fit from the allowed list, a witty tagline (not the name) and 2-4 reasons naming facts.
- age: a light-hearted guess with a range of at most 10 years, a confidence level and 2-4 reasons.
- taste: "Your algorithm thinks you're ..." with 3-4 traits and the facts behind them.`;

function schemaFor(chapters: readonly ChapterId[]): Schema {
  return {
    type: 'OBJECT',
    properties: {
      personality: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING', enum: PERSONALITIES.map((p) => p.id) },
          tagline: { type: 'STRING' },
          reasons: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['id', 'tagline', 'reasons'],
      },
      age: {
        type: 'OBJECT',
        properties: {
          estimate: { type: 'INTEGER' },
          low: { type: 'INTEGER' },
          high: { type: 'INTEGER' },
          confidence: { type: 'STRING', enum: ['low', 'medium', 'high'] },
          reasons: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['estimate', 'low', 'high', 'confidence', 'reasons'],
      },
      taste: {
        type: 'OBJECT',
        properties: {
          headline: { type: 'STRING' },
          traits: { type: 'ARRAY', items: { type: 'STRING' } },
          signals: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['headline', 'traits', 'signals'],
      },
      captions: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            chapter: { type: 'STRING', enum: [...chapters] },
            headline: { type: 'STRING' },
            body: { type: 'STRING' },
          },
          required: ['chapter', 'headline', 'body'],
        },
      },
    },
    required: ['personality', 'age', 'taste', 'captions'],
  };
}

interface RawInterpretation {
  personality?: { id?: string; tagline?: string; reasons?: string[] };
  age?: { estimate?: number; low?: number; high?: number; confidence?: AgeGuess['confidence']; reasons?: string[] };
  taste?: { headline?: string; traits?: string[]; signals?: string[] };
  captions?: { chapter?: string; headline?: string; body?: string }[];
}

const cleanList = (xs: unknown): string[] =>
  Array.isArray(xs) ? xs.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()) : [];

export async function interpret(
  client: LlmClient,
  facts: Facts,
  chapters: readonly ChapterId[] = CHAPTER_IDS,
  signal?: AbortSignal,
): Promise<Interpretation> {
  const raw = await client.generateJson<RawInterpretation>({
    system: SYSTEM,
    prompt: [
      `Allowed personalities:\n${JSON.stringify(PERSONALITIES)}`,
      `CHAPTERS:\n${JSON.stringify(chapters)}`,
      `FACTS:\n${JSON.stringify(facts)}`,
    ].join('\n\n'),
    schema: schemaFor(chapters),
    temperature: 0.8,
    signal,
  });
  return validateInterpretation(raw, facts);
}

export function validateInterpretation(raw: RawInterpretation, facts: Facts): Interpretation {
  const allowed = allowedNumbers(facts);
  const dropped: Interpretation['dropped'] = [];
  const honest = (field: string, text: string) => {
    const bad = inventedNumbers(text, allowed);
    if (bad.length) dropped.push({ field, reason: `numbers not in facts: ${bad.join(', ')}` });
    return bad.length === 0;
  };

  let personality: Personality | null = null;
  const def = PERSONALITIES.find((p) => p.id === raw.personality?.id);
  if (def) {
    const reasons = cleanList(raw.personality?.reasons).filter((r, i) => honest(`personality.reasons[${i}]`, r));
    const rawTagline = raw.personality?.tagline?.trim() ?? '';
    const tagline = rawTagline.toLowerCase() === def.name.toLowerCase() || !honest('personality.tagline', rawTagline) ? '' : rawTagline;
    if (reasons.length) personality = { id: def.id, name: def.name, tagline, reasons };
  } else {
    dropped.push({ field: 'personality', reason: 'missing or unknown id' });
  }

  let age: AgeGuess | null = null;
  const a = raw.age;
  if (a && Number.isInteger(a.estimate) && Number.isInteger(a.low) && Number.isInteger(a.high)) {
    const ok = a.low! >= 13 && a.high! <= 80 && a.low! <= a.estimate! && a.estimate! <= a.high! && a.high! - a.low! <= 12;
    const ageNumbers = new Set([...allowed, String(a.estimate), String(a.low), String(a.high)]);
    const reasons = cleanList(a.reasons).filter((r) => !inventedNumbers(r, ageNumbers).length);
    if (ok && reasons.length) {
      age = { estimate: a.estimate!, low: a.low!, high: a.high!, confidence: a.confidence ?? 'low', reasons };
    } else {
      dropped.push({ field: 'age', reason: 'implausible range or no reasons' });
    }
  }

  let taste: AlgorithmTaste | null = null;
  const headline = raw.taste?.headline?.trim();
  if (headline && honest('taste.headline', headline)) {
    taste = { headline, traits: cleanList(raw.taste?.traits), signals: cleanList(raw.taste?.signals) };
  }

  const captions: Interpretation['captions'] = {};
  for (const c of raw.captions ?? []) {
    const id = CHAPTER_IDS.find((x) => x === c.chapter);
    if (!id || captions[id] || !c.headline?.trim()) continue;
    const caption: Caption = { headline: c.headline.trim(), body: c.body?.trim() ?? '' };
    if (honest(`captions.${id}`, `${caption.headline} ${caption.body}`)) captions[id] = caption;
  }

  return { personality, age, taste, captions, dropped };
}
