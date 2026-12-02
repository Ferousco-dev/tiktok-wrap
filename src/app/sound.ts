export type SoundName = 'tap' | 'whoosh' | 'tick' | 'reveal';

export interface SoundPlayer {
  play(name: SoundName): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  setVolume(volume: number): void;
  ready(): Promise<void>;
}

export interface SoundOptions {
  enabled?: boolean;
  volume?: number;
  createContext?: () => AudioContext | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => number;
  samples?: Partial<Record<SoundName, string>>;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_SAMPLES: Partial<Record<SoundName, string>> = {
  whoosh: '/sounds/whoosh.ogg',
  reveal: '/sounds/reveal.ogg',
};

const STORAGE_KEY = 'scrollback-sound';
const TICK_GAP_MS = 45;

function defaultContext(): AudioContext | null {
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

function defaultStorage(): SoundOptions['storage'] {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function envelope(ctx: AudioContext, out: AudioNode, at: number, peak: number, attack: number, decay: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  gain.connect(out);
  return gain;
}

function tone(ctx: AudioContext, out: AudioNode, at: number, type: OscillatorType, from: number, to: number, peak: number, decay: number) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + decay);
  osc.connect(envelope(ctx, out, at, peak, 0.004, decay));
  osc.start(at);
  osc.stop(at + decay + 0.05);
}

const noiseCache = new WeakMap<AudioContext, AudioBuffer>();

function noise(ctx: AudioContext, seconds: number): AudioBuffer {
  const hit = noiseCache.get(ctx);
  if (hit) return hit;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  noiseCache.set(ctx, buffer);
  return buffer;
}

const VOICES: Record<SoundName, (ctx: AudioContext, out: AudioNode, at: number) => void> = {
  tap: (ctx, out, at) => tone(ctx, out, at, 'sine', 900, 620, 0.35, 0.06),

  tick: (ctx, out, at) => tone(ctx, out, at, 'triangle', 1500, 1300, 0.12, 0.02),

  whoosh: (ctx, out, at) => {
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx, 0.3);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(350, at);
    filter.frequency.exponentialRampToValueAtTime(2600, at + 0.22);
    src.connect(filter);
    filter.connect(envelope(ctx, out, at, 1, 0.06, 0.2));
    src.start(at);
    src.stop(at + 0.3);
  },

  reveal: (ctx, out, at) => {
    [1046.5, 1318.5, 1568].forEach((freq, i) => {
      const t = at + i * 0.09;
      tone(ctx, out, t, 'sine', freq, freq, 0.22, 0.9);
      tone(ctx, out, t, 'sine', freq * 2, freq * 2, 0.04, 0.5);
    });
  },
};

export function createSoundPlayer(options: SoundOptions = {}): SoundPlayer {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const createContext = options.createContext ?? defaultContext;
  const now = options.now ?? (() => performance.now());

  const stored = storage?.getItem(STORAGE_KEY);
  let enabled = stored === null || stored === undefined ? (options.enabled ?? false) : stored === 'on';
  let volume = clamp(options.volume ?? 0.6);
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let lastTick = -Infinity;
  const samples = options.samples ?? DEFAULT_SAMPLES;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  const buffers = new Map<SoundName, AudioBuffer>();
  let loading: Promise<void> | null = null;

  const loadSamples = (audio: AudioContext) => {
    loading ??= Promise.all(
      (Object.entries(samples) as [SoundName, string][]).map(async ([name, url]) => {
        try {
          const res = await fetchImpl?.(url);
          if (!res?.ok) return;
          buffers.set(name, await audio.decodeAudioData(await res.arrayBuffer()));
        } catch {}
      }),
    ).then(() => {});
    return loading;
  };

  const playBuffer = (audio: AudioContext, out: AudioNode, buffer: AudioBuffer) => {
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.start(audio.currentTime + 0.005);
  };

  const ensure = (): AudioContext | null => {
    if (!ctx) {
      try {
        ctx = createContext();
      } catch {
        ctx = null;
      }
      if (!ctx) return null;
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
      void loadSamples(ctx);
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  };

  return {
    play(name) {
      if (!enabled) return;
      if (name === 'tick') {
        const t = now();
        if (t - lastTick < TICK_GAP_MS) return;
        lastTick = t;
      }
      const audio = ensure();
      if (!audio || !master) return;
      try {
        const buffer = buffers.get(name);
        if (buffer) playBuffer(audio, master, buffer);
        else VOICES[name](audio, master, audio.currentTime + 0.005);
      } catch {}
    },

    ready: () => {
      const audio = ensure();
      return audio ? loadSamples(audio) : Promise.resolve();
    },

    setEnabled(next) {
      enabled = next;
      storage?.setItem(STORAGE_KEY, next ? 'on' : 'off');
      if (next) ensure();
    },

    isEnabled: () => enabled,

    setVolume(next) {
      volume = clamp(next);
      if (master) master.gain.value = volume;
    },
  };
}

function clamp(v: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}
