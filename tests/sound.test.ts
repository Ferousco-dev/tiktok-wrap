import { describe, expect, it } from 'vitest';
import { createSoundPlayer } from '../src/app/sound';

function fakeContext() {
  const created: string[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (kind: string) => {
    created.push(kind);
    return { connect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), type: '', buffer: null };
  };
  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: async () => {},
    decodeAudioData: async () => ({ duration: 1 }),
    createGain: () => node('gain'),
    createOscillator: () => node('osc'),
    createBiquadFilter: () => node('filter'),
    createBufferSource: () => node('source'),
    createBuffer: (_c: number, length: number) => {
      created.push('buffer');
      return { getChannelData: () => new Float32Array(length) };
    },
  };
  return { ctx: ctx as unknown as AudioContext, created };
}

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('sound', () => {
  it('is off by default and makes no audio context until enabled', () => {
    let made = 0;
    const sound = createSoundPlayer({ storage: null, createContext: () => (made++, fakeContext().ctx) });
    sound.play('tap');
    expect(sound.isEnabled()).toBe(false);
    expect(made).toBe(0);
  });

  it('plays each sound once enabled', () => {
    const { ctx, created } = fakeContext();
    const sound = createSoundPlayer({ storage: null, createContext: () => ctx });
    sound.setEnabled(true);
    for (const name of ['tap', 'whoosh', 'tick', 'reveal'] as const) sound.play(name);
    expect(created.filter((k) => k === 'osc').length).toBe(1 + 1 + 6);
    expect(created).toContain('filter');
  });

  it('throttles rapid ticks while a number counts up', () => {
    const { ctx, created } = fakeContext();
    let t = 0;
    const sound = createSoundPlayer({ storage: null, createContext: () => ctx, enabled: true, now: () => t });
    for (let i = 0; i < 10; i++) {
      sound.play('tick');
      t += 10;
    }
    expect(created.filter((k) => k === 'osc').length).toBe(2);
  });

  it('remembers the choice across visits', () => {
    const storage = memoryStorage();
    createSoundPlayer({ storage, createContext: () => null }).setEnabled(true);
    expect(createSoundPlayer({ storage, createContext: () => null }).isEnabled()).toBe(true);
  });

  it('stays silent and safe where audio is unavailable', () => {
    const sound = createSoundPlayer({ storage: null, enabled: true, createContext: () => null });
    expect(() => sound.play('reveal')).not.toThrow();
  });

  it('plays a real file for whoosh and reveal when one is available', async () => {
    const { ctx, created } = fakeContext();
    const fetchImpl = async (url: string) => (url.endsWith('whoosh.ogg') ? new Response(new Uint8Array([1, 2, 3])) : new Response(null, { status: 404 }));
    const sound = createSoundPlayer({ storage: null, enabled: true, createContext: () => ctx, fetchImpl: fetchImpl as typeof fetch });
    await sound.ready();
    created.length = 0;

    sound.play('whoosh');
    expect(created).toEqual(['source']);

    created.length = 0;
    sound.play('reveal');
    expect(created.filter((k) => k === 'osc').length).toBe(6);
  });

  it('never fetches files for tap and tick', async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => (urls.push(url), new Response(null, { status: 404 }));
    const sound = createSoundPlayer({ storage: null, enabled: true, createContext: () => fakeContext().ctx, fetchImpl: fetchImpl as typeof fetch });
    await sound.ready();
    expect(urls.sort()).toEqual(['/sounds/reveal.ogg', '/sounds/whoosh.ogg']);
  });
});
