import { describe, expect, it, vi } from 'vitest';
import { AI_LIMITS } from '../src/config/wrapped';
import { memoryStore, withCache } from '../src/engine/ai/cache';
import { classifyTexts } from '../src/engine/ai/classify';
import { buildFacts } from '../src/engine/ai/facts';
import { createGeminiClient, type GenerateRequest, type LlmClient } from '../src/engine/ai/gemini';
import { validateInterpretation } from '../src/engine/ai/interpret';
import { computeStats, UNCLASSIFIED } from '../src/engine/analytics/stats';
import { parseArchive } from '../src/engine/parse/archive';
import { buildWrapped } from '../src/engine/pipeline';
import { buildStory } from '../src/engine/story/build';
import { buildSampleZip } from './fixtures/generate';

const parsed = parseArchive(buildSampleZip({ watchCount: 3000 }), 'x.zip');

function fakeLlm(handler: (req: GenerateRequest) => unknown): LlmClient & { calls: GenerateRequest[] } {
  const calls: GenerateRequest[] = [];
  return {
    calls,
    async generateJson<T>(req: GenerateRequest) {
      calls.push(req);
      return handler(req) as T;
    },
  };
}

const itemsOf = (req: GenerateRequest) => JSON.parse(req.prompt.split('Items:\n')[1]!) as { i: number; t: string }[];

const SAMPLE_LABELS: [RegExp, string][] = [
  [/burna|wizkid|amapiano/, 'Music'],
  [/react|typescript|chatgpt|claude|macbook|python/, 'Technology'],
  [/jollof/, 'Food'],
];
const categorize = (text: string) => SAMPLE_LABELS.find(([re]) => re.test(text.toLowerCase()))?.[1] ?? 'Made Up';

const interpretation = {
  personality: { id: 'midnight-explorer', tagline: 'You do your best scrolling after dark.', reasons: ['Your peak hour was late at night.'] },
  age: { estimate: 24, low: 21, high: 27, confidence: 'medium', reasons: ['Searches about learning to code and Afrobeats.'] },
  taste: { headline: "Your algorithm thinks you're a developer and a night owl.", traits: ['developer'], signals: ['searches'] },
  captions: [
    { chapter: 'intro', headline: 'Your year was something else.', body: 'Here is what your TikTok year looked like.' },
    { chapter: 'numbers', headline: 'You watched 999,999 videos', body: 'Invented.' },
  ],
};

const llm = () =>
  fakeLlm((req) =>
    req.prompt.includes('Items:') ? { labels: itemsOf(req).map(({ i, t }) => ({ i, c: categorize(t) })) } : interpretation,
  );

describe('classifyTexts', () => {
  it('labels everything in one call and ignores categories outside the list', async () => {
    const client = llm();
    const res = await classifyTexts(client, [{ key: 'Burna Boy live', count: 3 }, { key: 'random thing', count: 1 }], ['Music', 'Technology']);
    expect(client.calls).toHaveLength(1);
    expect(res.labels.get('burna boy live')).toBe('Music');
    expect(res.labels.has('random thing')).toBe(false);
    expect(client.calls[0]!.schema.properties!.labels!.items!.properties!.c!.enum).toEqual(['Music', 'Technology', UNCLASSIFIED]);
  });

  it('caps how much text is sent', async () => {
    const client = llm();
    const texts = Array.from({ length: 5000 }, (_, i) => ({ key: `term ${i}`, count: 1 }));
    const res = await classifyTexts(client, texts, ['Music']);
    expect(res.sent).toBe(AI_LIMITS.maxTextsToClassify);
    expect(client.calls).toHaveLength(1);
  });

  it('makes no call when there is nothing to label', async () => {
    const client = llm();
    await classifyTexts(client, [], ['Music']);
    expect(client.calls).toHaveLength(0);
  });
});

describe('withCache', () => {
  it('answers repeat requests without calling the model again', async () => {
    const inner = llm();
    const counter = { network: 0, cached: 0 };
    const client = withCache(inner, memoryStore(), 'test-model', counter);
    await buildWrapped(parsed, { timeZone: 'UTC', llm: client });
    await buildWrapped(parsed, { timeZone: 'UTC', llm: client });
    expect(inner.calls).toHaveLength(2);
    expect(counter).toEqual({ network: 2, cached: 2 });
  });
});

describe('validateInterpretation', () => {
  const stats = computeStats({ events: parsed.events, timeZone: 'UTC', year: 2026 });
  const facts = buildFacts(stats, parsed.events);

  it('drops captions containing numbers the engine never produced', () => {
    const out = validateInterpretation(interpretation as never, facts);
    expect(out.captions.intro).toBeDefined();
    expect(out.captions.numbers).toBeUndefined();
    expect(out.dropped).toContainEqual({ field: 'captions.numbers', reason: 'numbers not in facts: 999,999' });
  });

  it('keeps captions that quote real numbers', () => {
    const out = validateInterpretation(
      { ...interpretation, captions: [{ chapter: 'numbers', headline: `${stats.totals.watch.toLocaleString('en-US')} entries`, body: '' }] } as never,
      facts,
    );
    expect(out.captions.numbers).toBeDefined();
  });

  it('blanks a tagline that only repeats the personality name', () => {
    const out = validateInterpretation({ ...interpretation, personality: { ...interpretation.personality, tagline: 'The Midnight Explorer' } } as never, facts);
    expect(out.personality).toMatchObject({ name: 'The Midnight Explorer', tagline: '' });
  });

  it('tells the model where creator counts come from', () => {
    expect(facts.topCreators).toMatchObject({ source: 'likes' });
  });

  it('rejects unknown personalities and implausible ages', () => {
    const out = validateInterpretation({ ...interpretation, personality: { id: 'nope', tagline: 'x', reasons: ['y'] }, age: { ...interpretation.age, low: 5 } } as never, facts);
    expect(out.personality).toBeNull();
    expect(out.age).toBeNull();
  });
});

describe('gemini client', () => {
  it('sends a structured-output request and retries on 429', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] })));
    const client = createGeminiClient({ apiKey: 'test-key', model: 'gemini-test', fetchImpl, retryDelayMs: 1 });
    const res = await client.generateJson({ system: 's', prompt: 'p', schema: { type: 'OBJECT' } });

    expect(res).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1]!;
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
    expect(init.headers['x-goog-api-key']).toBe('test-key');
    expect(JSON.parse(init.body).generationConfig).toMatchObject({ responseMimeType: 'application/json', responseSchema: { type: 'OBJECT' } });
  });

  it('does not retry client errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 403 }));
    const client = createGeminiClient({ apiKey: 'k', model: 'm', fetchImpl, retryDelayMs: 1 });
    await expect(client.generateJson({ system: '', prompt: '', schema: { type: 'OBJECT' } })).rejects.toThrow(/403/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('story', () => {
  it('only includes chapters the data supports', () => {
    const stats = computeStats({ events: parsed.events, timeZone: 'UTC', year: 2026 });
    const ids = buildStory(stats, null).map((c) => c.id);
    expect(ids[0]).toBe('intro');
    expect(ids.at(-1)).toBe('final-card');
    expect(ids).not.toContain('personality');
    expect(ids).not.toContain('age-guess');
    expect(ids).not.toContain('categories');
  });

  it('shows videos on the creators slide when creators are unknown', () => {
    const anonymous = parsed.events.map(({ creator: _creator, ...e }) => e);
    const stats = computeStats({ events: anonymous, timeZone: 'UTC', year: 2026 });
    const chapter = buildStory(stats, null).find((c) => c.id === 'top-creators');
    expect(chapter?.data).toMatchObject({ creators: [] });
    const videos = (chapter?.data as { videos: { embedUrl?: string; videoId?: string }[] }).videos;
    expect(videos.length).toBeGreaterThanOrEqual(3);
    expect(videos[0]!.embedUrl).toBe(`https://www.tiktok.com/player/v1/${videos[0]!.videoId}`);
  });

  it('builds the full story with AI in exactly two model calls', async () => {
    const client = llm();
    const result = await buildWrapped(parsed, { timeZone: 'Africa/Lagos', llm: client });
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1]!.prompt).toContain('"age-guess"');
    const ids = result.chapters.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['personality', 'categories', 'interest-eras', 'algorithm-taste', 'age-guess']));
    expect(result.stats.categories?.breakdown[0]?.category).not.toBe(UNCLASSIFIED);
    expect(result.chapters.find((c) => c.id === 'intro')?.caption?.headline).toBe('Your year was something else.');

    const final = result.chapters.find((c) => c.id === 'final-card')!;
    expect(final.data).toMatchObject({
      personality: 'The Midnight Explorer',
      ageRange: [21, 27],
      watchEntries: 3000,
      scrollDistanceMeters: 450,
    });
    expect(result.scrollDistance).toMatchObject({ meters: 450, kilometers: 0.45, landmark: 'taller than the Eiffel Tower (330 m)' });
    expect(result.trivia.length).toBeGreaterThanOrEqual(2);
    for (const q of result.trivia) {
      expect(q.options).toHaveLength(3);
      expect(q.answerIndex).toBeGreaterThanOrEqual(0);
      expect(q.answerIndex).toBeLessThan(3);
    }
  });

  it('still builds a story when the AI fails', async () => {
    const broken = fakeLlm(() => {
      throw new Error('quota');
    });
    const result = await buildWrapped(parsed, { timeZone: 'UTC', llm: broken });
    expect(result.ai).toBeNull();
    expect(result.aiError).toBe('quota');
    expect(result.chapters.length).toBeGreaterThan(3);
  });
});
