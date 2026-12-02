import { describe, expect, it, vi } from 'vitest';
import { createSession, type SessionState } from '../src/app/session';
import { readConfig } from '../src/config/env';
import { computeStats } from '../src/engine/analytics/stats';
import { parseArchive } from '../src/engine/parse/archive';
import { buildStory } from '../src/engine/story/build';
import { ArchiveError, type ParseResult } from '../src/engine/types';
import { buildSampleZip } from './fixtures/generate';

const parsed = parseArchive(buildSampleZip({ watchCount: 2000 }), 'sample.zip');
const file = new File([new Uint8Array([1])], 'sample.zip');

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('session', () => {
  it('goes idle → processing → ready and reports real steps', async () => {
    const session = createSession({
      timeZone: 'UTC',
      parse: async (_f, onProgress) => {
        onProgress({ stage: 'reading', detail: 'Read 1 KB' });
        return parsed;
      },
    });
    const seen: SessionState['status'][] = [];
    session.subscribe(() => seen.push(session.getState().status));

    expect(session.getState().status).toBe('idle');
    await session.load(file);

    const state = session.getState();
    expect(state.status).toBe('ready');
    expect(seen[0]).toBe('processing');
    if (state.status !== 'ready') return;
    expect(state.year).toBe(2026);
    expect(state.result.chapters.every((c) => c.caption.headline.length > 0)).toBe(true);
  });

  it('switches year without parsing again', async () => {
    const parse = vi.fn(async () => parsed);
    const session = createSession({ timeZone: 'UTC', parse });
    await session.load(file);
    await session.setYear(null);
    const state = session.getState();
    expect(parse).toHaveBeenCalledTimes(1);
    expect(state.status === 'ready' && state.year).toBe(null);
  });

  it('turns archive errors into a readable error state', async () => {
    const session = createSession({
      parse: async () => {
        throw new ArchiveError('not-a-zip', 'That doesn’t look like a ZIP file.');
      },
    });
    await session.load(file);
    expect(session.getState()).toEqual({ status: 'error', error: { code: 'not-a-zip', message: 'That doesn’t look like a ZIP file.' } });
  });

  it('hides unexpected error details', async () => {
    const session = createSession({
      parse: async () => {
        throw new TypeError('x is undefined at line 42');
      },
    });
    await session.load(file);
    const state = session.getState();
    expect(state.status === 'error' && state.error.code).toBe('unknown');
    expect(JSON.stringify(state)).not.toContain('line 42');
  });

  it('cancel drops a load that is still running', async () => {
    const gate = deferred<ParseResult>();
    const session = createSession({ parse: () => gate.promise });
    const loading = session.load(file);
    session.cancel();
    gate.resolve(parsed);
    await loading;
    expect(session.getState().status).toBe('idle');
  });

  it('a second upload wins over the first', async () => {
    const first = deferred<ParseResult>();
    const second = parseArchive(buildSampleZip({ watchCount: 300, seed: 7 }), 'b.zip');
    const parse = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(second);
    const session = createSession({ timeZone: 'UTC', parse });
    const a = session.load(file);
    await session.load(file);
    first.resolve(parsed);
    await a;
    const state = session.getState();
    expect(state.status === 'ready' && state.result.stats.totals.watch).toBe(300);
  });

  it('reset clears the recap and optionally the AI cache', async () => {
    const clearCache = vi.fn();
    const session = createSession({ timeZone: 'UTC', parse: async () => parsed, clearCache });
    await session.load(file);
    session.reset({ clearCache: true });
    expect(session.getState()).toEqual({ status: 'idle' });
    expect(clearCache).toHaveBeenCalledOnce();
  });
});

describe('fallback captions', () => {
  it('gives every slide readable text without AI', () => {
    const stats = computeStats({ events: parsed.events, timeZone: 'Africa/Lagos', year: 2026 });
    const chapters = buildStory(stats, null);
    for (const c of chapters) {
      expect(c.captionSource).toBe('fallback');
      expect(c.caption.headline.trim()).not.toBe('');
      expect(`${c.caption.headline} ${c.caption.body}`).not.toMatch(/undefined|NaN|null|\[object/);
    }
    expect(chapters.find((c) => c.id === 'searches')?.caption.body).toMatch(/different searches in total\.$/);
  });
});

describe('readConfig', () => {
  it('runs without any keys and says why', () => {
    const config = readConfig({});
    expect(config).toMatchObject({ gemini: null, tiktok: null, lookupVideos: false });
    expect(config.warnings[0]).toMatch(/VITE_GEMINI_API_KEY/);
  });

  it('reads Gemini and TikTok settings', () => {
    const config = readConfig({
      VITE_GEMINI_API_KEY: ' test-key ',
      VITE_TIKTOK_CLIENT_KEY: 'client',
      VITE_TIKTOK_REDIRECT_URI: 'http://localhost:5173/callback',
      VITE_LOOKUP_VIDEOS: 'true',
    });
    expect(config.gemini).toEqual({ apiKey: 'test-key', model: 'gemini-3.5-flash-lite' });
    expect(config.tiktok).toEqual({ clientKey: 'client', redirectUri: 'http://localhost:5173/callback' });
    expect(config.lookupVideos).toBe(true);
    expect(config.warnings).toEqual([]);
  });

  it('keeps TikTok login off when the redirect is missing or invalid', () => {
    expect(readConfig({ VITE_TIKTOK_CLIENT_KEY: 'c' }).tiktok).toBeNull();
    expect(readConfig({ VITE_TIKTOK_CLIENT_KEY: 'c', VITE_TIKTOK_REDIRECT_URI: 'callback' }).tiktok).toBeNull();
  });
});
