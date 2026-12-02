import {
  UNCLASSIFIED,
  type CategoryStat,
  type CreatorStat,
  type Era,
  type MonthStat,
  type RabbitHoleStat,
  type RemarkableDay,
  type ScrollSession,
  type SearchTermStat,
  type VideoStat,
  type WrappedStats,
  type YearOverYear,
} from '../analytics/stats';
import type { AgeGuess, AlgorithmTaste, Interpretation, Personality } from '../ai/interpret';
import { computeScrollDistance } from './extras';
import { fallbackCaption } from './fallback';
import { CHAPTER_IDS, type Caption, type ChapterId } from './ids';

export interface ChapterDataMap {
  intro: { year: number | null; from: string | null; to: string | null; watchEntries: number; yearOverYear: YearOverYear | null };
  numbers: {
    watchEntries: number;
    uniqueVideos: number;
    activeDays: number;
    likes: number;
    favorites: number;
    reposts: number;
    searches: number;
    comments: number;
    shares: number;
    liveWatched: number;
    favoriteSounds: number;
    longestStreak: WrappedStats['days']['longestStreak'];
    avgPerActiveDay: number;
    sessions: WrappedStats['sessions'];
  };
  'peak-hour': {
    peakHour: number;
    peakHourShare: number;
    peakWeekday: number | null;
    hours: number[];
    weekdays: number[];
    dayParts: WrappedStats['rhythm']['dayParts'];
    nightShare: number;
    longestSession: ScrollSession | null;
    basis: 'watch' | 'all';
  };
  personality: Personality;
  'top-creators': { creators: CreatorStat[]; identified: number; base: number; basis: 'watch' | 'like' | 'none'; videos: VideoStat[] };
  categories: { breakdown: CategoryStat[]; signals: number; classified: number; top: CategoryStat };
  rewatched: { videos: VideoStat[]; repeatedVideos: number };
  searches: {
    top: SearchTermStat[];
    rabbitHoles: RabbitHoleStat[];
    staples: SearchTermStat[];
    total: number;
    unique: number;
    peakMonth: string | null;
    nightShare: number;
  };
  'interest-eras': { eras: Era[] };
  likes: { total: number; per100Watch: number | null; peakMonth: string | null; categories: CategoryStat[] | null; topCreators: { key: string; count: number }[] };
  social: WrappedStats['social'];
  'active-month': {
    months: MonthStat[];
    peak: MonthStat;
    quietest: MonthStat | null;
    biggestJump: WrappedStats['monthHighlights']['biggestJump'];
    busiestDay: WrappedStats['days']['busiest'];
    longestStreak: WrappedStats['days']['longestStreak'];
    remarkableDays: RemarkableDay[];
  };
  'algorithm-taste': AlgorithmTaste;
  'age-guess': AgeGuess;
  'final-card': FinalCard;
}

export interface FinalCard {
  year: number | null;
  personality: string | null;
  peakHour: number | null;
  topCategory: string | null;
  watchEntries: number;
  topCreator: string | null;
  peakMonth: string | null;
  ageRange: [number, number] | null;
  longestStreakDays: number | null;
  longestSessionVideos: number | null;
  scrollDistanceMeters: number;
}

export type Chapter = {
  [K in ChapterId]: { id: K; data: ChapterDataMap[K]; caption: Caption; captionSource: 'ai' | 'fallback'; sources: string[] };
}[ChapterId];

export const MIN = {
  rhythmEvents: 50,
  creators: 3,
  featuredVideos: 3,
  classifiedSignals: 20,
  repeatedVideos: 3,
  searches: 10,
  likes: 10,
  socialActions: 5,
  fullMonths: 2,
} as const;

export const AI_CHAPTERS: readonly ChapterId[] = ['personality', 'algorithm-taste', 'age-guess'];

export function plannedChapters(stats: WrappedStats): ChapterId[] {
  const fromData = new Set<ChapterId>(buildStory(stats, null).map((c) => c.id));
  return CHAPTER_IDS.filter((id) => fromData.has(id) || AI_CHAPTERS.includes(id));
}

export function buildStory(stats: WrappedStats, ai: Interpretation | null): Chapter[] {
  const chapters: Chapter[] = [];
  const push = <K extends ChapterId>(id: K, data: ChapterDataMap[K], sources: string[]) => {
    const aiCaption = ai?.captions[id];
    chapters.push({
      id,
      data,
      caption: aiCaption ?? fallbackCaption(id, data),
      captionSource: aiCaption ? 'ai' : 'fallback',
      sources,
    } as Chapter);
  };

  const { totals, rhythm, days, sessions, remarkableDays, creators, categories, repeats, searches, likes, social, months, monthHighlights, eras, scope, yearOverYear } = stats;
  const rhythmEvents = rhythm.hours.reduce((a, b) => a + b, 0);
  const topCategory = categories?.breakdown.find((c) => c.category !== UNCLASSIFIED) ?? null;

  push('intro', { year: scope.year, from: scope.from, to: scope.to, watchEntries: totals.watch, yearOverYear }, ['scope', 'totals.watch']);

  if (totals.watch || totals.like || totals.favorite || totals.repost) {
    push(
      'numbers',
      {
        watchEntries: totals.watch,
        uniqueVideos: totals.uniqueVideos,
        activeDays: totals.activeDays,
        likes: totals.like,
        favorites: totals.favorite,
        reposts: totals.repost,
        searches: totals.search,
        comments: totals.comment,
        shares: totals.share,
        liveWatched: totals.live,
        favoriteSounds: totals.sound,
        longestStreak: days.longestStreak,
        avgPerActiveDay: days.avgPerActiveDay,
        sessions,
      },
      ['totals', 'days', 'sessions'],
    );
  }

  if (rhythm.peakHour !== null && rhythmEvents >= MIN.rhythmEvents) {
    push(
      'peak-hour',
      {
        peakHour: rhythm.peakHour,
        peakHourShare: rhythm.peakHourShare,
        peakWeekday: rhythm.peakWeekday,
        hours: rhythm.hours,
        weekdays: rhythm.weekdays,
        dayParts: rhythm.dayParts,
        nightShare: rhythm.nightShare,
        longestSession: sessions.longest,
        basis: rhythm.basis,
      },
      ['rhythm', 'sessions'],
    );
  }

  if (ai?.personality) push('personality', ai.personality, ['ai.personality', 'rhythm', 'categories', 'social']);

  const knownCreators = creators.top.length >= MIN.creators;
  if (knownCreators || stats.featuredVideos.length >= MIN.featuredVideos) {
    push(
      'top-creators',
      {
        creators: knownCreators ? creators.top : [],
        identified: creators.identified,
        base: creators.base,
        basis: creators.basis,
        videos: stats.featuredVideos,
      },
      knownCreators ? ['creators', 'featuredVideos'] : ['featuredVideos'],
    );
  }

  if (categories && topCategory && categories.classified >= MIN.classifiedSignals) {
    push('categories', { breakdown: categories.breakdown, signals: categories.signals, classified: categories.classified, top: topCategory }, [
      'categories',
      'ai.labels',
    ]);
  }

  if (repeats.repeatedVideos >= MIN.repeatedVideos) {
    push('rewatched', { videos: repeats.top, repeatedVideos: repeats.repeatedVideos }, ['repeats']);
  }

  if (searches.total >= MIN.searches) {
    push(
      'searches',
      {
        top: searches.top,
        rabbitHoles: searches.rabbitHoles,
        staples: searches.staples,
        total: searches.total,
        unique: searches.unique,
        peakMonth: searches.peakMonth,
        nightShare: searches.nightShare,
      },
      ['searches'],
    );
  }

  if (eras) push('interest-eras', { eras }, ['eras', 'ai.labels']);

  if (likes.total >= MIN.likes) {
    push(
      'likes',
      { total: likes.total, per100Watch: likes.per100Watch, peakMonth: likes.peakMonth, categories: likes.categories, topCreators: likes.topCreators },
      ['likes'],
    );
  }

  if (social.comments + social.shares + social.reposts >= MIN.socialActions) push('social', social, ['social']);

  const fullMonths = months.filter((m) => !m.partial).length;
  if (monthHighlights.peak && fullMonths >= MIN.fullMonths) {
    push(
      'active-month',
      {
        months,
        peak: monthHighlights.peak,
        quietest: monthHighlights.quietest,
        biggestJump: monthHighlights.biggestJump,
        busiestDay: days.busiest,
        longestStreak: days.longestStreak,
        remarkableDays,
      },
      ['months', 'monthHighlights', 'days', 'remarkableDays'],
    );
  }

  if (ai?.taste) push('algorithm-taste', ai.taste, ['ai.taste']);
  if (ai?.age) push('age-guess', ai.age, ['ai.age']);

  push('final-card', buildFinalCard(stats, ai), ['finalCard']);
  return chapters;
}

export function buildFinalCard(stats: WrappedStats, ai: Interpretation | null): FinalCard {
  const top = stats.categories?.breakdown.find((c) => c.category !== UNCLASSIFIED);
  const creator = stats.creators.top[0];
  return {
    year: stats.scope.year,
    personality: ai?.personality?.name ?? null,
    peakHour: stats.rhythm.peakHour,
    topCategory: top?.category ?? null,
    watchEntries: stats.totals.watch,
    topCreator: creator ? creator.name ?? `@${creator.creator}` : null,
    peakMonth: stats.monthHighlights.peak?.key ?? null,
    ageRange: ai?.age ? [ai.age.low, ai.age.high] : null,
    longestStreakDays: stats.days.longestStreak?.days ?? null,
    longestSessionVideos: stats.sessions.longest?.videoCount ?? null,
    scrollDistanceMeters: computeScrollDistance(stats.totals.watch).meters,
  };
}
