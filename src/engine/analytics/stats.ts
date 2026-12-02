import { EVENT_KINDS, type ActivityEvent, type EventKind } from '../types';
import { addDays, dayPart, daysBetween, lastDayOfMonth, makeLocalizer, monthLabel, type DayPart, type Localizer } from './time';

export const UNCLASSIFIED = 'Unclassified';

const TOP_N = 10;
const TOP_SEARCHES = 15;
const TOP_EMOJIS = 5;
const FEATURED_VIDEOS = 9;
const ERA_COUNT = 4;
const ERA_MIN_CLASSIFIED = 10;
const ERA_MIN_SPAN_MS = 60 * 86_400_000;
const SESSION_GAP_MS = 10 * 60_000;
const SESSION_MIN_VIDEOS = 5;
const RABBIT_HOLE_WINDOW_MS = 7 * 86_400_000;
const RABBIT_HOLE_MIN_COUNT = 4;
const YOY_MIN_EVENTS = 20;

const GRAPHEMES = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

export interface VideoMeta {
  creator?: string;
  creatorName?: string;
  title?: string;
  thumbnail?: string;
}

export interface StatsInput {
  events: readonly ActivityEvent[];
  timeZone: string;
  year: number | null;
  videoMeta?: ReadonlyMap<string, VideoMeta>;
  labels?: ReadonlyMap<string, string>;
}

export interface Count<T> {
  key: T;
  count: number;
}

export interface MonthStat {
  key: string;
  label: string;
  watch: number;
  like: number;
  search: number;
  comment: number;
  share: number;
  total: number;
  partial: boolean;
}

export interface VideoStat {
  key: string;
  count: number;
  link?: string;
  videoId?: string;
  embedUrl?: string;
  creator?: string;
  title?: string;
  thumbnail?: string;
}

export interface CreatorStat {
  creator: string;
  name?: string;
  watch: number;
  like: number;
  share: number;
  repost: number;
  shareOfIdentified: number;
  firstSeen?: string;
  activeMonths: number;
}

export interface CategoryStat {
  category: string;
  count: number;
  share: number;
  examples: string[];
}

export interface Era {
  from: string;
  to: string;
  label: string;
  top: string;
  topCount: number;
  classified: number;
}

export interface SearchTermStat {
  term: string;
  count: number;
  first: number;
  last: number;
  activeMonths: number;
  category?: string;
}

export interface RabbitHoleStat {
  term: string;
  count: number;
  peakWindowCount: number;
  from: string;
  to: string;
  spanDays: number;
  category?: string;
}

export interface ScrollSession {
  date: string;
  startHour: number;
  videoCount: number;
  spanMinutes: number;
}

export interface YearOverYear {
  priorYear: number;
  priorWatch: number;
  watchDeltaPct: number | null;
  priorActiveDays: number;
  priorPeakHour: number | null;
}

export interface RemarkableDay {
  kind: 'biggest-day' | 'discovery-day' | 'search-day' | 'like-day' | 'late-night';
  date: string;
  count: number;
  detail?: string;
}

export type Signal = {
  text: string;
  ts?: number;
  source: 'watch' | 'like' | 'favorite' | 'repost' | 'search' | 'hashtag';
};

export interface WrappedStats {
  scope: {
    year: number | null;
    timeZone: string;
    from: string | null;
    to: string | null;
    watchFrom: string | null;
    watchTo: string | null;
    coverageDays: number;
  };
  totals: Record<EventKind, number> & {
    uniqueVideos: number;
    watchWithoutLink: number;
    activeDays: number;
    uniqueSearches: number;
  };
  rhythm: {
    basis: 'watch' | 'all';
    hours: number[];
    weekdays: number[];
    dayParts: Record<DayPart, number>;
    peakHour: number | null;
    peakHourShare: number;
    peakWeekday: number | null;
    nightShare: number;
  };
  days: {
    busiest: { date: string; count: number } | null;
    longestStreak: { days: number; start: string; end: string } | null;
    avgPerActiveDay: number;
    medianPerActiveDay: number;
    consistencyCv: number;
  };
  sessions: {
    total: number;
    avgVideos: number;
    avgSpanMinutes: number;
    longest: ScrollSession | null;
  };
  remarkableDays: RemarkableDay[];
  months: MonthStat[];
  monthHighlights: {
    peak: MonthStat | null;
    quietest: MonthStat | null;
    biggestJump: { from: string; to: string; delta: number; pct: number | null } | null;
  };
  repeats: { repeatedVideos: number; top: VideoStat[] };
  featuredVideos: VideoStat[];
  searches: {
    total: number;
    unique: number;
    top: SearchTermStat[];
    rabbitHoles: RabbitHoleStat[];
    staples: SearchTermStat[];
    peakMonth: string | null;
    nightShare: number;
  };
  likes: {
    total: number;
    per100Watch: number | null;
    peakMonth: string | null;
    topCreators: Count<string>[];
    categories: CategoryStat[] | null;
  };
  social: {
    comments: number;
    shares: number;
    reposts: number;
    sharesPer100Watch: number | null;
    commentsPer100Watch: number | null;
    repostsPer100Watch: number | null;
    commentPeakMonth: string | null;
    shareMethods: Count<string>[];
    mostShared: VideoStat | null;
    avgCommentLength: number | null;
    topEmojis: Count<string>[];
  };
  creators: {
    basis: 'watch' | 'like' | 'none';
    identified: number;
    base: number;
    top: CreatorStat[];
  };
  categories: { signals: number; classified: number; breakdown: CategoryStat[] } | null;
  eras: Era[] | null;
  yearOverYear: YearOverYear | null;
}

interface Ctx {
  timeZone: string;
  year: number | null;
  local: Localizer;
  events: ActivityEvent[];
  dated: ActivityEvent[];
  kind: Record<EventKind, ActivityEvent[]>;
  videoMeta: ReadonlyMap<string, VideoMeta> | undefined;
  labels: ReadonlyMap<string, string> | undefined;
}

export function textKey(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function videoKey(e: ActivityEvent): string | undefined {
  return e.videoId ?? e.link;
}

export function embedUrl(videoId: string): string {
  return `https://www.tiktok.com/player/v1/${videoId}`;
}

const UNDATED_KINDS: ReadonlySet<EventKind> = new Set(['hashtag', 'favorite', 'sound', 'effect']);

export function scopeEvents(
  events: readonly ActivityEvent[],
  timeZone: string,
  year: number | null,
  local: Localizer = makeLocalizer(timeZone),
): ActivityEvent[] {
  return events.filter((e) => (e.ts === undefined ? UNDATED_KINDS.has(e.kind) : year === null || local(e.ts).year === year));
}

export function availableYears(events: readonly ActivityEvent[], timeZone: string): { year: number; watch: number; total: number }[] {
  const local = makeLocalizer(timeZone);
  const byYear = new Map<number, { watch: number; total: number }>();
  for (const e of events) {
    if (e.ts === undefined) continue;
    const year = local(e.ts).year;
    const entry = byYear.get(year) ?? { watch: 0, total: 0 };
    entry.total++;
    if (e.kind === 'watch') entry.watch++;
    byYear.set(year, entry);
  }
  return [...byYear].map(([year, s]) => ({ year, ...s })).sort((a, b) => b.year - a.year);
}

export function defaultYear(years: readonly { year: number; watch: number; total: number }[]): number | null {
  if (!years.length) return null;
  const weight = (y: { watch: number; total: number }) => y.watch || y.total;
  const max = Math.max(...years.map(weight));
  return years.find((y) => weight(y) >= max * 0.25)?.year ?? years[0]!.year;
}

export function collectSignals(events: readonly ActivityEvent[], videoMeta?: ReadonlyMap<string, VideoMeta>): Signal[] {
  const signals: Signal[] = [];
  for (const e of events) {
    const text =
      e.kind === 'search'
        ? e.term
        : e.kind === 'hashtag'
          ? e.hashtag && `#${e.hashtag}`
          : e.kind === 'watch' || e.kind === 'like' || e.kind === 'favorite' || e.kind === 'repost'
            ? (e.title ?? (e.videoId ? videoMeta?.get(e.videoId)?.title : undefined))
            : undefined;
    if (text) signals.push({ text, ts: e.ts, source: e.kind as Signal['source'] });
  }
  return signals;
}

export function uniqueTexts(signals: readonly Signal[]): Count<string>[] {
  const counts = new Map<string, number>();
  const display = new Map<string, string>();
  for (const s of signals) {
    const key = textKey(s.text);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!display.has(key)) display.set(key, s.text.trim());
  }
  return [...counts]
    .map(([key, count]) => ({ key: display.get(key)!, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function computeStats(input: StatsInput): WrappedStats {
  const local = makeLocalizer(input.timeZone);
  const events = scopeEvents(input.events, input.timeZone, input.year, local);
  const kind = Object.fromEntries(EVENT_KINDS.map((k) => [k, [] as ActivityEvent[]])) as Record<EventKind, ActivityEvent[]>;
  for (const e of events) kind[e.kind].push(e);

  const ctx: Ctx = {
    timeZone: input.timeZone,
    year: input.year,
    local,
    events,
    dated: events.filter((e) => e.ts !== undefined),
    kind,
    videoMeta: input.videoMeta,
    labels: input.labels,
  };

  const totals = totalsOf(ctx);
  const rhythmEvents = kind.watch.length ? kind.watch : ctx.dated;
  const days = daysOf(ctx, rhythmEvents);
  const months = monthsOf(ctx);
  const signals = collectSignals(events, ctx.videoMeta);

  return {
    scope: scopeOf(ctx, days.coverageDays),
    totals,
    rhythm: rhythmOf(ctx, rhythmEvents),
    days: days.stats,
    sessions: sessionsOf(ctx),
    remarkableDays: remarkableDaysOf(ctx),
    months,
    monthHighlights: monthHighlightsOf(months, kind.watch.length > 0),
    repeats: repeatsOf(ctx),
    featuredVideos: featuredVideosOf(ctx),
    searches: searchesOf(ctx, totals.uniqueSearches),
    likes: likesOf(ctx),
    social: socialOf(ctx),
    creators: creatorsOf(ctx),
    categories: ctx.labels ? categoriesOf(signals, ctx.labels) : null,
    eras: ctx.labels ? erasOf(signals, ctx.labels, local) : null,
    yearOverYear: yearOverYearOf(input.events, input.timeZone, input.year, local, totals.watch),
  };
}

function scopeOf(ctx: Ctx, coverageDays: number): WrappedStats['scope'] {
  const dates = ctx.dated.map((e) => ctx.local(e.ts!).dateKey).sort();
  const watchDates = ctx.kind.watch.map((e) => ctx.local(e.ts!).dateKey).sort();
  return {
    year: ctx.year,
    timeZone: ctx.timeZone,
    from: dates[0] ?? null,
    to: dates.at(-1) ?? null,
    watchFrom: watchDates[0] ?? null,
    watchTo: watchDates.at(-1) ?? null,
    coverageDays,
  };
}

function totalsOf(ctx: Ctx): WrappedStats['totals'] {
  const counts = Object.fromEntries(EVENT_KINDS.map((k) => [k, ctx.kind[k].length])) as Record<EventKind, number>;
  return {
    ...counts,
    uniqueVideos: new Set(ctx.kind.watch.map(videoKey).filter(Boolean)).size,
    watchWithoutLink: ctx.kind.watch.filter((e) => !videoKey(e)).length,
    activeDays: new Set(ctx.dated.map((e) => ctx.local(e.ts!).dateKey)).size,
    uniqueSearches: new Set(ctx.kind.search.map((e) => textKey(e.term!))).size,
  };
}

function rhythmOf(ctx: Ctx, events: readonly ActivityEvent[]): WrappedStats['rhythm'] {
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  const dayParts: Record<DayPart, number> = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  for (const e of events) {
    const p = ctx.local(e.ts!);
    hours[p.hour]!++;
    weekdays[p.weekday]!++;
    dayParts[dayPart(p.hour)]++;
  }
  const total = events.length || 1;
  const peakHour = argmax(hours);
  return {
    basis: ctx.kind.watch.length ? 'watch' : 'all',
    hours,
    weekdays,
    dayParts,
    peakHour,
    peakHourShare: peakHour === null ? 0 : hours[peakHour]! / total,
    peakWeekday: argmax(weekdays),
    nightShare: dayParts.night / total,
  };
}

function daysOf(ctx: Ctx, events: readonly ActivityEvent[]): { stats: WrappedStats['days']; coverageDays: number } {
  const perDay = countBy(events.map((e) => ctx.local(e.ts!).dateKey));
  const keys = [...perDay.keys()].sort();
  const first = keys[0];
  const last = keys.at(-1);
  const coverageDays = first && last ? daysBetween(first, last) + 1 : 0;

  const series = Array.from({ length: coverageDays }, (_, i) => perDay.get(addDays(first!, i)) ?? 0);
  const mean = series.reduce((a, b) => a + b, 0) / (series.length || 1);
  const sd = Math.sqrt(series.reduce((a, b) => a + (b - mean) ** 2, 0) / (series.length || 1));
  const busiest = topCounts(perDay, 1)[0];
  const sortedCounts = [...perDay.values()].sort((a, b) => a - b);

  return {
    coverageDays,
    stats: {
      busiest: busiest ? { date: busiest.key, count: busiest.count } : null,
      longestStreak: longestStreak(keys),
      avgPerActiveDay: keys.length ? round1(events.length / keys.length) : 0,
      medianPerActiveDay: median(sortedCounts),
      consistencyCv: mean ? Math.round((sd / mean) * 100) / 100 : 0,
    },
  };
}

function longestStreak(sortedDays: readonly string[]): WrappedStats['days']['longestStreak'] {
  let best: WrappedStats['days']['longestStreak'] = null;
  let start = 0;
  for (let i = 0; i < sortedDays.length; i++) {
    const next = sortedDays[i + 1];
    if (next && daysBetween(sortedDays[i]!, next) === 1) continue;
    const days = i - start + 1;
    if (!best || days > best.days) best = { days, start: sortedDays[start]!, end: sortedDays[i]! };
    start = i + 1;
  }
  return best;
}

function sessionsOf(ctx: Ctx): WrappedStats['sessions'] {
  const watches = ctx.kind.watch.filter((e): e is ActivityEvent & { ts: number } => e.ts !== undefined).sort((a, b) => a.ts - b.ts);
  if (watches.length < SESSION_MIN_VIDEOS) return { total: 0, avgVideos: 0, avgSpanMinutes: 0, longest: null };

  const sessions: ScrollSession[] = [];
  let startIdx = 0;
  for (let i = 0; i < watches.length; i++) {
    const next = watches[i + 1];
    if (next && next.ts - watches[i]!.ts <= SESSION_GAP_MS) continue;
    const count = i - startIdx + 1;
    if (count >= SESSION_MIN_VIDEOS) {
      const first = watches[startIdx]!;
      const last = watches[i]!;
      const loc = ctx.local(first.ts);
      sessions.push({
        date: loc.dateKey,
        startHour: loc.hour,
        videoCount: count,
        spanMinutes: Math.max(1, Math.round((last.ts - first.ts) / 60_000)),
      });
    }
    startIdx = i + 1;
  }

  if (!sessions.length) return { total: 0, avgVideos: 0, avgSpanMinutes: 0, longest: null };
  const totalVideos = sessions.reduce((s, x) => s + x.videoCount, 0);
  const totalSpan = sessions.reduce((s, x) => s + x.spanMinutes, 0);
  const longest = [...sessions].sort((a, b) => b.videoCount - a.videoCount || b.spanMinutes - a.spanMinutes)[0] ?? null;
  return {
    total: sessions.length,
    avgVideos: round1(totalVideos / sessions.length),
    avgSpanMinutes: round1(totalSpan / sessions.length),
    longest,
  };
}

function remarkableDaysOf(ctx: Ctx): RemarkableDay[] {
  const busiestBy = (events: readonly ActivityEvent[]) => topCounts(countBy(events.map((e) => ctx.local(e.ts!).dateKey)), 1)[0];
  const days: RemarkableDay[] = [];
  const add = (kind: RemarkableDay['kind'], top: Count<string> | undefined, detail?: string) => {
    if (top && top.count > 1) days.push(compact<RemarkableDay>({ kind, date: top.key, count: top.count, detail }));
  };

  add('biggest-day', busiestBy(ctx.kind.watch));

  const seen = new Set<string>();
  const firstViews = ctx.kind.watch.filter((e) => {
    const key = videoKey(e);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  add('discovery-day', busiestBy(firstViews));

  const searchDay = busiestBy(ctx.kind.search);
  const searchDayTerms = searchDay
    ? ctx.kind.search.filter((e) => ctx.local(e.ts!).dateKey === searchDay.key).map((e) => e.term!)
    : [];
  add('search-day', searchDay, topCounts(countBy(searchDayTerms), 1)[0]?.key);

  add('like-day', busiestBy(ctx.kind.like));
  add('late-night', busiestBy(ctx.dated.filter((e) => ctx.local(e.ts!).hour < 5)));
  return days;
}

function monthsOf(ctx: Ctx): MonthStat[] {
  if (!ctx.dated.length) return [];
  const keys = ctx.dated.map((e) => ctx.local(e.ts!).monthKey).sort();
  const months = new Map<string, MonthStat>();
  for (let key = keys[0]!; key <= keys.at(-1)!; key = nextMonth(key)) {
    months.set(key, { key, label: monthLabel(key), watch: 0, like: 0, search: 0, comment: 0, share: 0, total: 0, partial: false });
  }
  for (const e of ctx.dated) {
    const m = months.get(ctx.local(e.ts!).monthKey)!;
    m.total++;
    if (e.kind === 'watch' || e.kind === 'like' || e.kind === 'search' || e.kind === 'comment' || e.kind === 'share') m[e.kind]++;
  }

  const reference = ctx.kind.watch.length ? ctx.kind.watch : ctx.dated;
  const days = reference.map((e) => ctx.local(e.ts!).dateKey).sort();
  const firstDay = days[0]!;
  const lastDay = days.at(-1)!;
  for (const m of months.values()) m.partial = `${m.key}-01` < firstDay || lastDayOfMonth(m.key) > lastDay;
  return [...months.values()];
}

function monthHighlightsOf(months: readonly MonthStat[], hasWatch: boolean): WrappedStats['monthHighlights'] {
  const metric = (m: MonthStat) => (hasWatch ? m.watch : m.total);
  let peak: MonthStat | null = null;
  let quietest: MonthStat | null = null;
  let biggestJump: WrappedStats['monthHighlights']['biggestJump'] = null;

  months.forEach((m, i) => {
    if (!peak || metric(m) > metric(peak)) peak = m;
    if (!m.partial && metric(m) > 0 && (!quietest || metric(m) < metric(quietest))) quietest = m;
    const prev = months[i - 1];
    if (!prev) return;
    const delta = metric(m) - metric(prev);
    if (delta > 0 && (!biggestJump || delta > biggestJump.delta)) {
      biggestJump = { from: prev.key, to: m.key, delta, pct: metric(prev) ? Math.round((delta / metric(prev)) * 100) : null };
    }
  });
  return { peak, quietest, biggestJump };
}

function groupVideos(events: readonly ActivityEvent[]): Map<string, { count: number; sample: ActivityEvent }> {
  const groups = new Map<string, { count: number; sample: ActivityEvent }>();
  for (const e of events) {
    const key = videoKey(e);
    if (!key) continue;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { count: 1, sample: e });
  }
  return groups;
}

function videoStat(ctx: Ctx, key: string, count: number, e: ActivityEvent): VideoStat {
  const meta = e.videoId ? ctx.videoMeta?.get(e.videoId) : undefined;
  return compact({
    key,
    count,
    link: e.link,
    videoId: e.videoId,
    embedUrl: e.videoId ? embedUrl(e.videoId) : undefined,
    creator: e.creator ?? meta?.creator,
    title: e.title ?? meta?.title,
    thumbnail: meta?.thumbnail,
  });
}

function repeatsOf(ctx: Ctx): WrappedStats['repeats'] {
  const repeated = [...groupVideos(ctx.kind.watch)]
    .filter(([, g]) => g.count > 1)
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
  return {
    repeatedVideos: repeated.length,
    top: repeated.slice(0, TOP_N).map(([key, g]) => videoStat(ctx, key, g.count, g.sample)),
  };
}

function featuredVideosOf(ctx: Ctx): VideoStat[] {
  const picked = new Map<string, VideoStat>();
  for (const k of ['favorite', 'repost', 'share', 'like', 'watch'] as const) {
    const ranked = [...groupVideos(ctx.kind[k])].sort((a, b) => b[1].count - a[1].count || (b[1].sample.ts ?? 0) - (a[1].sample.ts ?? 0));
    for (const [key, g] of ranked) {
      if (picked.size >= FEATURED_VIDEOS) return [...picked.values()];
      if (!picked.has(key) && g.sample.videoId) picked.set(key, videoStat(ctx, key, g.count, g.sample));
    }
  }
  return [...picked.values()];
}

function bestBurst(sortedTs: readonly number[]): { count: number; fromTs: number; toTs: number } {
  let best = { count: 0, fromTs: sortedTs[0] ?? 0, toTs: sortedTs[0] ?? 0 };
  let left = 0;
  for (let right = 0; right < sortedTs.length; right++) {
    while (sortedTs[right]! - sortedTs[left]! > RABBIT_HOLE_WINDOW_MS) left++;
    const count = right - left + 1;
    if (count > best.count || (count === best.count && sortedTs[right]! - sortedTs[left]! < best.toTs - best.fromTs)) {
      best = { count, fromTs: sortedTs[left]!, toTs: sortedTs[right]! };
    }
  }
  return best;
}

function searchesOf(ctx: Ctx, unique: number): WrappedStats['searches'] {
  const groups = new Map<
    string,
    { spellings: Map<string, number>; count: number; first: number; last: number; months: Set<string>; times: number[] }
  >();
  for (const e of ctx.kind.search) {
    const key = textKey(e.term!);
    const g = groups.get(key) ?? { spellings: new Map(), count: 0, first: e.ts!, last: e.ts!, months: new Set(), times: [] as number[] };
    g.count++;
    g.spellings.set(e.term!, (g.spellings.get(e.term!) ?? 0) + 1);
    g.first = Math.min(g.first, e.ts!);
    g.last = Math.max(g.last, e.ts!);
    g.months.add(ctx.local(e.ts!).monthKey);
    g.times.push(e.ts!);
    groups.set(key, g);
  }

  const all = [...groups]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .map(([key, g]) => ({
      key,
      times: g.times.sort((a, b) => a - b),
      stat: compact<SearchTermStat>({
        term: topCounts(g.spellings, 1)[0]!.key,
        count: g.count,
        first: g.first,
        last: g.last,
        activeMonths: g.months.size,
        category: ctx.labels?.get(key),
      }),
    }));

  const rabbitHoles: RabbitHoleStat[] = [];
  for (const { stat, times } of all) {
    if (stat.count < RABBIT_HOLE_MIN_COUNT) continue;
    const burst = bestBurst(times);
    const totalSpanDays = daysBetween(ctx.local(stat.first).dateKey, ctx.local(stat.last).dateKey) + 1;
    if (burst.count >= RABBIT_HOLE_MIN_COUNT && (totalSpanDays <= 14 || burst.count / stat.count >= 0.7)) {
      const from = ctx.local(burst.fromTs).dateKey;
      const to = ctx.local(burst.toTs).dateKey;
      rabbitHoles.push(
        compact<RabbitHoleStat>({
          term: stat.term,
          count: stat.count,
          peakWindowCount: burst.count,
          from,
          to,
          spanDays: daysBetween(from, to) + 1,
          category: stat.category,
        }),
      );
    }
  }
  rabbitHoles.sort((a, b) => b.peakWindowCount - a.peakWindowCount || a.spanDays - b.spanDays || a.term.localeCompare(b.term));

  const staples = all.map((x) => x.stat).filter((s) => s.activeMonths >= 3).slice(0, 5);
  const searches = ctx.kind.search;
  return {
    total: searches.length,
    unique,
    top: all.slice(0, TOP_SEARCHES).map((x) => x.stat),
    rabbitHoles: rabbitHoles.slice(0, 5),
    staples,
    peakMonth: peakMonth(ctx, searches),
    nightShare: searches.length ? searches.filter((e) => dayPart(ctx.local(e.ts!).hour) === 'night').length / searches.length : 0,
  };
}

function extractEmojis(texts: readonly (string | undefined)[]): Count<string>[] {
  const counts = new Map<string, number>();
  for (const t of texts) {
    if (!t) continue;
    const parts = GRAPHEMES ? Array.from(GRAPHEMES.segment(t), (s) => s.segment) : [...t];
    for (const seg of parts) {
      if (EMOJI_RE.test(seg)) counts.set(seg, (counts.get(seg) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, TOP_EMOJIS);
}

function likesOf(ctx: Ctx): WrappedStats['likes'] {
  const likes = ctx.kind.like;
  const likeSignals = collectSignals([...likes, ...ctx.kind.favorite], ctx.videoMeta);
  return {
    total: likes.length,
    per100Watch: per100(likes.length, ctx.kind.watch.length),
    peakMonth: peakMonth(ctx, likes),
    topCreators: topCounts(creatorCounts(ctx, likes)),
    categories: ctx.labels && likeSignals.length ? categoriesOf(likeSignals, ctx.labels).breakdown : null,
  };
}

function socialOf(ctx: Ctx): WrappedStats['social'] {
  const { comment: comments, share: shares, repost: reposts, watch } = ctx.kind;
  const topShared = [...groupVideos(shares)].sort((a, b) => b[1].count - a[1].count)[0];
  const lengths = comments.map((e) => e.text?.length ?? 0).filter((n) => n > 0);
  return {
    comments: comments.length,
    shares: shares.length,
    reposts: reposts.length,
    sharesPer100Watch: per100(shares.length, watch.length),
    commentsPer100Watch: per100(comments.length, watch.length),
    repostsPer100Watch: per100(reposts.length, watch.length),
    commentPeakMonth: peakMonth(ctx, comments),
    shareMethods: topCounts(countBy(shares.flatMap((e) => (e.method ? [e.method] : []))), 5),
    mostShared: topShared && topShared[1].count > 1 ? videoStat(ctx, topShared[0], topShared[1].count, topShared[1].sample) : null,
    avgCommentLength: lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : null,
    topEmojis: extractEmojis(comments.map((e) => e.text)),
  };
}

function creatorOf(ctx: Ctx, e: ActivityEvent): string | undefined {
  return e.creator ?? (e.videoId ? ctx.videoMeta?.get(e.videoId)?.creator : undefined);
}

function creatorCounts(ctx: Ctx, events: readonly ActivityEvent[]): Map<string, number> {
  return countBy(events.flatMap((e) => {
    const c = creatorOf(ctx, e);
    return c ? [c] : [];
  }));
}

function creatorsOf(ctx: Ctx): WrappedStats['creators'] {
  const watch = creatorCounts(ctx, ctx.kind.watch);
  const like = creatorCounts(ctx, ctx.kind.like);
  const share = creatorCounts(ctx, ctx.kind.share);
  const repost = creatorCounts(ctx, ctx.kind.repost);
  const basis = watch.size ? 'watch' : like.size ? 'like' : 'none';
  if (basis === 'none') return { basis, identified: 0, base: 0, top: [] };

  const primary = basis === 'watch' ? watch : like;
  const identified = [...primary.values()].reduce((a, b) => a + b, 0);
  const names = new Map<string, string>();
  for (const m of ctx.videoMeta?.values() ?? []) if (m.creator && m.creatorName) names.set(m.creator, m.creatorName);

  const firstSeen = new Map<string, string>();
  const monthsByCreator = new Map<string, Set<string>>();
  for (const e of ctx.dated) {
    const c = creatorOf(ctx, e);
    if (!c) continue;
    const loc = ctx.local(e.ts!);
    const prev = firstSeen.get(c);
    if (!prev || loc.dateKey < prev) firstSeen.set(c, loc.dateKey);
    const ms = monthsByCreator.get(c) ?? new Set<string>();
    ms.add(loc.monthKey);
    monthsByCreator.set(c, ms);
  }

  return {
    basis,
    identified,
    base: ctx.kind[basis].length,
    top: topCounts(primary).map(({ key, count }) =>
      compact<CreatorStat>({
        creator: key,
        name: names.get(key),
        watch: watch.get(key) ?? 0,
        like: like.get(key) ?? 0,
        share: share.get(key) ?? 0,
        repost: repost.get(key) ?? 0,
        shareOfIdentified: count / identified,
        firstSeen: firstSeen.get(key),
        activeMonths: monthsByCreator.get(key)?.size ?? 0,
      }),
    ),
  };
}

function categoriesOf(signals: readonly Signal[], labels: ReadonlyMap<string, string>): NonNullable<WrappedStats['categories']> {
  const counts = new Map<string, number>();
  const examples = new Map<string, Map<string, number>>();
  for (const s of signals) {
    const category = labels.get(textKey(s.text)) ?? UNCLASSIFIED;
    counts.set(category, (counts.get(category) ?? 0) + 1);
    const ex = examples.get(category) ?? new Map<string, number>();
    const text = s.text.trim();
    ex.set(text, (ex.get(text) ?? 0) + 1);
    examples.set(category, ex);
  }
  const total = signals.length || 1;
  const breakdown = [...counts]
    .map(([category, count]) => ({ category, count, share: count / total, examples: topCounts(examples.get(category)!, 3).map((c) => c.key) }))
    .sort((a, b) => Number(a.category === UNCLASSIFIED) - Number(b.category === UNCLASSIFIED) || b.count - a.count || a.category.localeCompare(b.category));
  return {
    signals: signals.length,
    classified: signals.length - (counts.get(UNCLASSIFIED) ?? 0),
    breakdown,
  };
}

function erasOf(signals: readonly Signal[], labels: ReadonlyMap<string, string>, local: Localizer): Era[] | null {
  const dated = signals
    .filter((s) => s.ts !== undefined && (labels.get(textKey(s.text)) ?? UNCLASSIFIED) !== UNCLASSIFIED)
    .sort((a, b) => a.ts! - b.ts!);
  if (dated.length < ERA_MIN_CLASSIFIED * ERA_COUNT) return null;

  const min = dated[0]!.ts!;
  const max = dated.at(-1)!.ts!;
  if (max - min < ERA_MIN_SPAN_MS) return null;

  const width = (max - min) / ERA_COUNT;
  const eras: Era[] = [];
  for (let i = 0; i < ERA_COUNT; i++) {
    const lo = min + width * i;
    const hi = i === ERA_COUNT - 1 ? max + 1 : lo + width;
    const inEra = dated.filter((s) => s.ts! >= lo && s.ts! < hi);
    if (inEra.length < ERA_MIN_CLASSIFIED) return null;
    const top = topCounts(countBy(inEra.map((s) => labels.get(textKey(s.text))!)), 1)[0]!;
    const from = local(lo).monthKey;
    const to = local(hi - 1).monthKey;
    eras.push({ from, to, label: eraLabel(from, to), top: top.key, topCount: top.count, classified: inEra.length });
  }
  return eras;
}

function eraLabel(from: string, to: string): string {
  const month = (k: string) => monthLabel(k).split(' ')[0]!;
  return from === to ? monthLabel(from) : `${month(from)}–${month(to)}`;
}

function yearOverYearOf(
  allEvents: readonly ActivityEvent[],
  timeZone: string,
  year: number | null,
  local: Localizer,
  currentWatch: number,
): YearOverYear | null {
  if (year === null) return null;
  const priorYear = year - 1;
  const priorDated = scopeEvents(allEvents, timeZone, priorYear, local).filter((e): e is ActivityEvent & { ts: number } => e.ts !== undefined);
  if (priorDated.length < YOY_MIN_EVENTS) return null;

  const priorWatchEvents = priorDated.filter((e) => e.kind === 'watch');
  if (currentWatch > 0 && priorWatchEvents.length < YOY_MIN_EVENTS) return null;

  const priorWatch = priorWatchEvents.length;
  const rhythmBase = priorWatchEvents.length ? priorWatchEvents : priorDated;
  const hours = new Array<number>(24).fill(0);
  for (const e of rhythmBase) hours[local(e.ts).hour]!++;

  return {
    priorYear,
    priorWatch,
    watchDeltaPct: priorWatch > 0 && currentWatch > 0 ? Math.round(((currentWatch - priorWatch) / priorWatch) * 100) : null,
    priorActiveDays: new Set(priorDated.map((e) => local(e.ts).dateKey)).size,
    priorPeakHour: argmax(hours),
  };
}

function peakMonth(ctx: Ctx, events: readonly ActivityEvent[]): string | null {
  return topCounts(countBy(events.map((e) => ctx.local(e.ts!).monthKey)), 1)[0]?.key ?? null;
}

function nextMonth(key: string): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

function countBy<T>(items: Iterable<T>): Map<T, number> {
  const m = new Map<T, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return m;
}

function topCounts<T>(m: ReadonlyMap<T, number>, n = TOP_N): Count<T>[] {
  return [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, n);
}

function argmax(values: readonly number[]): number | null {
  let best: number | null = null;
  values.forEach((v, i) => {
    if (v > 0 && (best === null || v > values[best]!)) best = i;
  });
  return best;
}

function per100(n: number, base: number): number | null {
  return base > 0 ? round1((n / base) * 100) : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function median(sorted: readonly number[]): number {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function compact<T extends object>(obj: { [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}
