import { CONTENT_CATEGORIES } from '../config/wrapped';
import { classifyTexts } from './ai/classify';
import { buildFacts } from './ai/facts';
import type { LlmClient } from './ai/gemini';
import { interpret, type Interpretation } from './ai/interpret';
import {
  availableYears,
  collectSignals,
  computeStats,
  defaultYear,
  scopeEvents,
  uniqueTexts,
  type VideoMeta,
  type WrappedStats,
} from './analytics/stats';
import { defaultTimeZone } from './analytics/time';
import { lookupVideoMeta, pickLookupCandidates, type VideoMetaProvider } from './enrich/video-meta';
import { buildStory, plannedChapters, type Chapter } from './story/build';
import { buildTrivia, computeMilestones, computeScrollDistance, type MilestoneBadge, type ScrollDistance, type TriviaQuestion } from './story/extras';
import type { ParseResult, ProgressFn } from './types';

export interface PipelineOptions {
  timeZone?: string;
  year?: number | null;
  llm?: LlmClient | null;
  categories?: readonly string[];
  videoMeta?: { provider: VideoMetaProvider; limit?: number; cache?: Map<string, VideoMeta> } | null;
  signal?: AbortSignal;
  onProgress?: ProgressFn;
}

export interface WrappedResult {
  archive: Omit<ParseResult, 'events'> & { eventCount: number };
  years: ReturnType<typeof availableYears>;
  stats: WrappedStats;
  ai: Interpretation | null;
  aiError: string | null;
  classification: { sent: number; labelled: number } | null;
  lookup: { attempted: number; found: number; failed: number } | null;
  chapters: Chapter[];
  milestones: MilestoneBadge[];
  trivia: TriviaQuestion[];
  scrollDistance: ScrollDistance;
}

export async function buildWrapped(parsed: ParseResult, opts: PipelineOptions = {}): Promise<WrappedResult> {
  const progress = opts.onProgress ?? (() => {});
  const timeZone = opts.timeZone ?? defaultTimeZone();
  const years = availableYears(parsed.events, timeZone);
  const year = opts.year === undefined ? defaultYear(years) : opts.year;
  const scoped = scopeEvents(parsed.events, timeZone, year);

  const { videoMeta, lookup } = await enrich(scoped, opts, progress);

  let labels: Map<string, string> | undefined;
  let classification: WrappedResult['classification'] = null;
  let aiError: string | null = null;

  if (opts.llm) {
    const texts = uniqueTexts(collectSignals(scoped, videoMeta));
    progress({ stage: 'classifying', detail: `Sorting ${texts.length.toLocaleString('en-US')} searches, titles and hashtags into interests` });
    try {
      const res = await classifyTexts(opts.llm, texts, opts.categories ?? CONTENT_CATEGORIES, opts.signal);
      labels = res.labels;
      classification = { sent: res.sent, labelled: res.labelled };
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      aiError = errorMessage(e);
    }
  }

  progress({ stage: 'analysing', detail: year === null ? 'Analysing all of your activity' : `Analysing ${year}` });
  const stats = computeStats({ events: parsed.events, timeZone, year, videoMeta, labels });

  let ai: Interpretation | null = null;
  if (opts.llm && !aiError) {
    progress({ stage: 'interpreting', detail: 'Building your personality' });
    try {
      ai = await interpret(opts.llm, buildFacts(stats, scoped, videoMeta), plannedChapters(stats), opts.signal);
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      aiError = errorMessage(e);
    }
  }

  progress({ stage: 'stories', detail: 'Preparing your stories' });
  const chapters = buildStory(stats, ai);
  const milestones = computeMilestones(stats);
  const trivia = buildTrivia(stats);
  const scrollDistance = computeScrollDistance(stats.totals.watch);
  progress({ stage: 'done', detail: `${chapters.length} chapters ready` });

  const { events, ...archive } = parsed;
  return {
    archive: { ...archive, eventCount: events.length },
    years,
    stats,
    ai,
    aiError,
    classification,
    lookup,
    chapters,
    milestones,
    trivia,
    scrollDistance,
  };
}

async function enrich(
  scoped: Parameters<typeof pickLookupCandidates>[0],
  opts: PipelineOptions,
  progress: ProgressFn,
): Promise<{ videoMeta: Map<string, VideoMeta> | undefined; lookup: WrappedResult['lookup'] }> {
  const videoMeta = opts.videoMeta?.cache;
  if (!opts.videoMeta) return { videoMeta, lookup: null };

  const meta = videoMeta ?? new Map<string, VideoMeta>();
  const ids = pickLookupCandidates(scoped, opts.videoMeta.limit ?? 400).filter((id) => !meta.has(id));
  progress({ stage: 'enriching', detail: `Looking up ${ids.length} videos` });
  const res = await lookupVideoMeta(opts.videoMeta.provider, ids, { limit: ids.length, signal: opts.signal });
  for (const [id, m] of res.meta) meta.set(id, m);
  progress({ stage: 'enriching', detail: `Found details for ${res.found} of ${res.attempted} videos` });
  return { videoMeta: meta, lookup: { attempted: res.attempted, found: res.found, failed: res.failed } };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
