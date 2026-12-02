import { AI_LIMITS } from '../../config/wrapped';
import { collectSignals, uniqueTexts, type VideoMeta, type WrappedStats } from '../analytics/stats';
import { hourLabel, monthLabel, WEEKDAY_NAMES } from '../analytics/time';
import type { ActivityEvent } from '../types';

const pct = (x: number) => Math.round(x * 100);
const month = (k: string | null | undefined) => (k ? monthLabel(k) : null);

export function buildFacts(stats: WrappedStats, events: readonly ActivityEvent[], videoMeta?: ReadonlyMap<string, VideoMeta>) {
  const { totals, rhythm, days, sessions, monthHighlights, searches, likes, social, creators, categories, eras, repeats, scope, yearOverYear } = stats;

  return {
    period: { year: scope.year, from: scope.from, to: scope.to, timeZone: scope.timeZone },
    totals: {
      watchHistoryEntries: totals.watch,
      uniqueVideos: totals.uniqueVideos,
      daysWithActivity: totals.activeDays,
      likes: totals.like,
      favourites: totals.favorite,
      reposts: totals.repost,
      searches: totals.search,
      uniqueSearches: totals.uniqueSearches,
      comments: totals.comment,
      shares: totals.share,
      newFollowing: totals.follow,
      ownPosts: totals.post,
      favouriteSounds: totals.sound,
      favouriteEffects: totals.effect,
      liveWatched: totals.live,
    },
    rhythm: {
      peakHour: rhythm.peakHour === null ? null : hourLabel(rhythm.peakHour),
      peakHourSharePercent: pct(rhythm.peakHourShare),
      peakWeekday: rhythm.peakWeekday === null ? null : WEEKDAY_NAMES[rhythm.peakWeekday],
      nightSharePercent: pct(rhythm.nightShare),
      dayPartsPercent: Object.fromEntries(
        Object.entries(rhythm.dayParts).map(([k, v]) => [k, pct(v / (Object.values(rhythm.dayParts).reduce((a, b) => a + b, 0) || 1))]),
      ),
    },
    days: {
      busiestDay: days.busiest,
      longestStreakDays: days.longestStreak?.days ?? null,
      averageEntriesPerActiveDay: days.avgPerActiveDay,
    },
    sessions: {
      totalSessions: sessions.total,
      averageVideosPerSession: sessions.avgVideos,
      longestSession: sessions.longest
        ? {
            date: sessions.longest.date,
            startHour: hourLabel(sessions.longest.startHour),
            videosInSession: sessions.longest.videoCount,
            spanMinutes: sessions.longest.spanMinutes,
          }
        : null,
    },
    remarkableDays: stats.remarkableDays.map((d) => ({ kind: d.kind, date: d.date, count: d.count, detail: d.detail ?? null })),
    months: {
      mostActive: month(monthHighlights.peak?.key),
      leastActive: month(monthHighlights.quietest?.key),
      biggestIncrease: monthHighlights.biggestJump
        ? { from: month(monthHighlights.biggestJump.from), to: month(monthHighlights.biggestJump.to), entries: monthHighlights.biggestJump.delta }
        : null,
    },
    yearOverYear: yearOverYear
      ? {
          priorYear: yearOverYear.priorYear,
          priorWatchEntries: yearOverYear.priorWatch,
          watchChangePercent: yearOverYear.watchDeltaPct,
          priorActiveDays: yearOverYear.priorActiveDays,
        }
      : null,
    searches: {
      top: searches.top.slice(0, 12).map((t) => ({ term: t.term, times: t.count, activeMonths: t.activeMonths, category: t.category ?? null })),
      rabbitHoles: searches.rabbitHoles.slice(0, 4).map((r) => ({
        term: r.term,
        timesInBurst: r.peakWindowCount,
        spanDays: r.spanDays,
        from: r.from,
      })),
      lateNightSearchPercent: pct(searches.nightShare),
      mostSearchedMonth: month(searches.peakMonth),
    },
    contentCategories: categories?.breakdown.slice(0, 8).map((c) => ({ category: c.category, percent: pct(c.share), examples: c.examples })) ?? null,
    likedCategories: likes.categories?.slice(0, 5).map((c) => ({ category: c.category, percent: pct(c.share) })) ?? null,
    interestsOverTime: eras?.map((e) => ({ period: e.label, topCategory: e.top })) ?? null,
    topCreators:
      creators.basis === 'none'
        ? null
        : {
            source: creators.basis === 'watch' ? 'watch history' : 'likes',
            creators: creators.top.slice(0, 5).map((c) => ({
              creator: c.name ?? `@${c.creator}`,
              times: creators.basis === 'watch' ? c.watch : c.like,
              activeMonths: c.activeMonths,
              firstSeen: c.firstSeen ?? null,
            })),
          },
    mostRepeatedVideos: repeats.top.slice(0, 5).map((v) => ({ title: v.title ?? null, creator: v.creator ?? null, appearances: v.count })),
    interactions: {
      likesPer100Watched: likes.per100Watch,
      sharesPer100Watched: social.sharesPer100Watch,
      commentsPer100Watched: social.commentsPer100Watch,
      repostsPer100Watched: social.repostsPer100Watch,
      favouriteShareMethod: social.shareMethods[0]?.key ?? null,
      topCommentEmojis: social.topEmojis.map((e) => ({ emoji: e.key, times: e.count })),
    },
    sampleOfWhatTheyEngagedWith: uniqueTexts(collectSignals(events, videoMeta))
      .slice(0, AI_LIMITS.maxSamplesInPrompt)
      .map((t) => t.key.slice(0, 120)),
  };
}

export type Facts = ReturnType<typeof buildFacts>;

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;

function normalizeNumber(raw: string): string {
  return String(Number(raw.replace(/,/g, '')));
}

export function allowedNumbers(facts: unknown): Set<string> {
  const allowed = new Set<string>();
  for (let i = 0; i <= 10; i++) allowed.add(String(i));
  for (const m of JSON.stringify(facts).matchAll(NUMBER_RE)) allowed.add(normalizeNumber(m[0]));
  return allowed;
}

export function inventedNumbers(text: string, allowed: Set<string>): string[] {
  return [...text.matchAll(NUMBER_RE)].map((m) => m[0]).filter((n) => !allowed.has(normalizeNumber(n)));
}
