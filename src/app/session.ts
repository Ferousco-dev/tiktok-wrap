import { defaultTimeZone } from '../engine/analytics/time';
import { clearLocalCache } from '../engine/ai/cache';
import { buildWrapped, type PipelineOptions, type WrappedResult } from '../engine/pipeline';
import { ArchiveError, type ParseResult, type ProgressEvent, type ProgressFn } from '../engine/types';

export type SessionError = { code: ArchiveError['code'] | 'unknown'; message: string };

export type SessionState =
  | { status: 'idle' }
  | { status: 'processing'; fileName: string; steps: ProgressEvent[] }
  | { status: 'ready'; result: WrappedResult; year: number | null; timeZone: string; updating: boolean }
  | { status: 'error'; error: SessionError };

export interface SessionDeps {
  parse: (file: File, onProgress: ProgressFn, signal: AbortSignal) => Promise<ParseResult>;
  build?: typeof buildWrapped;
  pipeline?: Pick<PipelineOptions, 'llm' | 'videoMeta' | 'categories'>;
  timeZone?: string;
  clearCache?: () => void;
}

export interface ScrollbackSession {
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  load(file: File): Promise<void>;
  setYear(year: number | null): Promise<void>;
  setTimeZone(timeZone: string): Promise<void>;
  cancel(): void;
  reset(options?: { clearCache?: boolean }): void;
}

const ABORTED = Symbol('aborted');

export function toSessionError(e: unknown): SessionError {
  if (e instanceof ArchiveError) return { code: e.code, message: e.message };
  return { code: 'unknown', message: 'Something went wrong while building your recap. Try again, or try a fresh download from TikTok.' };
}

export function createSession(deps: SessionDeps): ScrollbackSession {
  const build = deps.build ?? buildWrapped;
  const listeners = new Set<() => void>();
  let state: SessionState = { status: 'idle' };
  let parsed: ParseResult | null = null;
  let controller: AbortController | null = null;
  let timeZone = deps.timeZone ?? defaultTimeZone();

  const set = (next: SessionState) => {
    state = next;
    for (const l of listeners) l();
  };

  const begin = () => {
    controller?.abort(ABORTED);
    controller = new AbortController();
    return controller.signal;
  };

  const run = async (signal: AbortSignal, year: number | null | undefined, onProgress: ProgressFn) => {
    const result = await build(parsed!, { ...deps.pipeline, timeZone, year, signal, onProgress });
    if (signal.aborted) return;
    set({ status: 'ready', result, year: result.stats.scope.year, timeZone, updating: false });
  };

  const fail = (signal: AbortSignal, e: unknown) => {
    if (signal.aborted) return;
    set({ status: 'error', error: toSessionError(e) });
  };

  const rebuild = async (year: number | null | undefined) => {
    if (!parsed || state.status !== 'ready') return;
    const signal = begin();
    set({ ...state, updating: true });
    try {
      await run(signal, year, () => {});
    } catch (e) {
      fail(signal, e);
    }
  };

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async load(file) {
      const signal = begin();
      parsed = null;
      const steps: ProgressEvent[] = [];
      const onProgress: ProgressFn = (step) => {
        if (signal.aborted) return;
        steps.push(step);
        set({ status: 'processing', fileName: file.name, steps: [...steps] });
      };
      set({ status: 'processing', fileName: file.name, steps: [] });
      try {
        parsed = await deps.parse(file, onProgress, signal);
        if (signal.aborted) return;
        await run(signal, undefined, onProgress);
      } catch (e) {
        fail(signal, e);
      }
    },

    setYear: (year) => rebuild(year),

    async setTimeZone(next) {
      timeZone = next;
      if (state.status === 'ready') await rebuild(state.year);
    },

    cancel() {
      controller?.abort(ABORTED);
      controller = null;
      if (state.status === 'processing') set({ status: 'idle' });
      else if (state.status === 'ready' && state.updating) set({ ...state, updating: false });
    },

    reset(options = {}) {
      controller?.abort(ABORTED);
      controller = null;
      parsed = null;
      if (options.clearCache) (deps.clearCache ?? clearLocalCache)();
      set({ status: 'idle' });
    },
  };
}
