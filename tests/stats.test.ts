import { describe, expect, it } from 'vitest';
import { availableYears, computeStats, defaultYear, textKey } from '../src/engine/analytics/stats';
import { addDays, daysBetween, lastDayOfMonth, makeLocalizer } from '../src/engine/analytics/time';
import { parseArchive } from '../src/engine/parse/archive';
import type { ActivityEvent } from '../src/engine/types';
import { buildSampleZip } from './fixtures/generate';

const utc = (s: string) => Date.parse(`${s}Z`);
const watch = (iso: string, id: string, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({
  kind: 'watch',
  ts: utc(iso),
  videoId: id,
  link: `https://www.tiktokv.com/share/video/${id}/`,
  src: 0,
  ...extra,
});
const ev = (kind: ActivityEvent['kind'], iso: string, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({ kind, ts: utc(iso), src: 0, ...extra });

describe('time', () => {
  it('converts UTC to local time zones, including half-hour offsets', () => {
    const t = utc('2026-01-31T23:30:00');
    expect(makeLocalizer('Africa/Lagos')(t)).toMatchObject({ dateKey: '2026-02-01', hour: 0, weekday: 6 });
    expect(makeLocalizer('Asia/Kolkata')(t)).toMatchObject({ dateKey: '2026-02-01', hour: 5 });
    expect(makeLocalizer('America/New_York')(t)).toMatchObject({ dateKey: '2026-01-31', hour: 18 });
  });

  it('does calendar maths', () => {
    expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29');
  });
});

describe('computeStats', () => {
  const events: ActivityEvent[] = [
    watch('2026-01-05T22:10:00', '1'),
    watch('2026-01-05T22:20:00', '1'),
    watch('2026-01-06T22:30:00', '2'),
    watch('2026-01-07T09:00:00', '3'),
    watch('2026-02-10T22:00:00', '1'),
    watch('2026-02-11T22:00:00', '4', { creator: 'devjoy' }),
    watch('2026-03-01T13:00:00', '5', { creator: 'devjoy' }),
    watch('2025-12-31T10:00:00', '9'),
    ev('like', '2026-01-05T22:15:00', { videoId: '1', creator: 'devjoy' }),
    ev('search', '2026-01-05T23:00:00', { term: 'Burna Boy' }),
    ev('search', '2026-02-05T08:00:00', { term: 'burna  boy' }),
    ev('search', '2026-02-06T08:00:00', { term: 'jollof' }),
    ev('share', '2026-01-06T12:00:00', { videoId: '2', method: 'whatsapp' }),
    ev('comment', '2026-01-06T12:00:00', { text: 'lol' }),
  ];
  const stats = computeStats({ events, timeZone: 'UTC', year: 2026 });

  it('scopes to the year', () => {
    expect(stats.totals.watch).toBe(7);
    expect(stats.scope).toMatchObject({ from: '2026-01-05', to: '2026-03-01' });
  });

  it('separates recorded entries from unique videos', () => {
    expect(stats.totals.uniqueVideos).toBe(5);
    expect(stats.repeats.repeatedVideos).toBe(1);
    expect(stats.repeats.top[0]).toMatchObject({ videoId: '1', count: 3 });
  });

  it('finds rhythm and streaks', () => {
    expect(stats.rhythm.peakHour).toBe(22);
    expect(stats.rhythm.nightShare).toBeCloseTo(5 / 7);
    expect(stats.days.longestStreak).toEqual({ days: 3, start: '2026-01-05', end: '2026-01-07' });
    expect(stats.days.busiest).toEqual({ date: '2026-01-05', count: 2 });
  });

  it('finds remarkable days, skipping ones that are only a single event', () => {
    expect(stats.remarkableDays).toEqual([{ kind: 'biggest-day', date: '2026-01-05', count: 2 }]);

    const busy = computeStats({
      events: [
        ...events,
        ev('search', '2026-04-01T02:00:00', { term: 'jollof' }),
        ev('search', '2026-04-01T02:30:00', { term: 'jollof' }),
        ev('search', '2026-04-01T03:00:00', { term: 'suya' }),
      ],
      timeZone: 'UTC',
      year: 2026,
    });
    expect(busy.remarkableDays).toContainEqual({ kind: 'search-day', date: '2026-04-01', count: 3, detail: 'jollof' });
    expect(busy.remarkableDays).toContainEqual({ kind: 'late-night', date: '2026-04-01', count: 3 });
  });

  it('marks partial months and picks peaks from full ones', () => {
    expect(stats.months.map((m) => [m.key, m.watch, m.partial])).toEqual([
      ['2026-01', 4, true],
      ['2026-02', 2, false],
      ['2026-03', 1, true],
    ]);
    expect(stats.monthHighlights.peak?.key).toBe('2026-01');
    expect(stats.monthHighlights.quietest?.key).toBe('2026-02');
  });

  it('groups search terms case- and space-insensitively', () => {
    expect(stats.searches.top[0]).toMatchObject({ term: 'Burna Boy', count: 2 });
    expect(stats.searches.unique).toBe(2);
  });

  it('only names creators the data names and tracks loyalty', () => {
    expect(stats.creators).toMatchObject({ basis: 'watch', identified: 2, base: 7 });
    expect(stats.creators.top[0]).toMatchObject({ creator: 'devjoy', watch: 2, like: 1, firstSeen: '2026-01-05', activeMonths: 3 });
  });

  it('clusters unbroken scroll sessions within 10-minute gaps', () => {
    const sessionEvents: ActivityEvent[] = [
      watch('2026-05-01T23:00:00', '1'),
      watch('2026-05-01T23:04:00', '2'),
      watch('2026-05-01T23:09:00', '3'),
      watch('2026-05-01T23:15:00', '4'),
      watch('2026-05-01T23:20:00', '5'),
      watch('2026-05-01T23:28:00', '6'),
      // 25-minute break ends session 1
      watch('2026-05-01T23:53:00', '7'),
    ];
    const s = computeStats({ events: sessionEvents, timeZone: 'UTC', year: 2026 });
    expect(s.sessions).toEqual({
      total: 1,
      avgVideos: 6,
      avgSpanMinutes: 28,
      longest: { date: '2026-05-01', startHour: 23, videoCount: 6, spanMinutes: 28 },
    });
  });

  it('distinguishes 7-day search rabbit holes from multi-month staples', () => {
    const searchEvents: ActivityEvent[] = [
      ev('search', '2026-06-10T01:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-06-10T01:15:00', { term: 'Mechanical Keyboards' }),
      ev('search', '2026-06-11T02:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-06-12T22:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-01-10T12:00:00', { term: 'jollof recipe' }),
      ev('search', '2026-03-10T12:00:00', { term: 'jollof recipe' }),
      ev('search', '2026-05-10T12:00:00', { term: 'jollof recipe' }),
      ev('search', '2026-08-10T12:00:00', { term: 'jollof recipe' }),
    ];
    const s = computeStats({ events: searchEvents, timeZone: 'UTC', year: 2026 });
    expect(s.searches.rabbitHoles).toEqual([
      { term: 'mechanical keyboards', count: 4, peakWindowCount: 4, from: '2026-06-10', to: '2026-06-12', spanDays: 3 },
    ]);
    expect(s.searches.staples.map((x) => x.term)).toEqual(['jollof recipe']);
  });

  it('extracts comment emoji fingerprints and repost ratios', () => {
    const socialEvents: ActivityEvent[] = [
      watch('2026-02-01T10:00:00', '1'),
      watch('2026-02-01T10:02:00', '2'),
      ev('repost', '2026-02-01T10:03:00', { videoId: '2' }),
      ev('comment', '2026-02-01T10:04:00', { text: 'crying 😭😭💀' }),
      ev('comment', '2026-02-01T10:05:00', { text: 'real 😭🙏' }),
    ];
    const s = computeStats({ events: socialEvents, timeZone: 'UTC', year: 2026 });
    expect(s.social.reposts).toBe(1);
    expect(s.social.repostsPer100Watch).toBe(50);
    expect(s.social.topEmojis).toEqual([
      { key: '😭', count: 3 },
      { key: '💀', count: 1 },
      { key: '🙏', count: 1 },
    ]);
  });

  it('computes year-over-year deltas when prior year has enough data', () => {
    const multiYear: ActivityEvent[] = [
      ...Array.from({ length: 25 }, (_, i) => watch(`2025-06-${String((i % 20) + 1).padStart(2, '0')}T21:00:00`, `p${i}`)),
      ...Array.from({ length: 50 }, (_, i) => watch(`2026-06-${String((i % 25) + 1).padStart(2, '0')}T23:00:00`, `c${i}`)),
    ];
    const s = computeStats({ events: multiYear, timeZone: 'UTC', year: 2026 });
    expect(s.yearOverYear).toEqual({
      priorYear: 2025,
      priorWatch: 25,
      watchDeltaPct: 100,
      priorActiveDays: 20,
      priorPeakHour: 21,
    });
  });

  it('computes categories only from provided labels', () => {
    expect(stats.categories).toBeNull();
    const labels = new Map([[textKey('Burna Boy'), 'Music'], [textKey('jollof'), 'Food']]);
    const withLabels = computeStats({ events, timeZone: 'UTC', year: 2026, labels });
    expect(withLabels.categories?.breakdown.map((c) => [c.category, c.count])).toEqual([
      ['Music', 2],
      ['Food', 1],
    ]);
  });

  it('respects the time zone', () => {
    const lagos = computeStats({ events, timeZone: 'Africa/Lagos', year: 2026 });
    expect(lagos.rhythm.peakHour).toBe(23);
  });

  it('is deterministic', () => {
    const parsed = parseArchive(buildSampleZip({ watchCount: 2000 }), 'x.zip');
    const a = computeStats({ events: parsed.events, timeZone: 'Africa/Lagos', year: 2026 });
    const b = computeStats({ events: parseArchive(buildSampleZip({ watchCount: 2000 }), 'x.zip').events, timeZone: 'Africa/Lagos', year: 2026 });
    expect(a).toEqual(b);
  });

  it('picks a sensible default year', () => {
    const years = availableYears(events, 'UTC');
    expect(years.map((y) => y.year)).toEqual([2026, 2025]);
    expect(defaultYear(years)).toBe(2026);
    expect(defaultYear([{ year: 2027, watch: 3, total: 3 }, { year: 2026, watch: 900, total: 900 }])).toBe(2026);
  });

  it('clusters unbroken watch sessions within 10-minute gaps', () => {
    const bingeEvents: ActivityEvent[] = [
      watch('2026-05-10T01:00:00', '1'),
      watch('2026-05-10T01:03:00', '2'),
      watch('2026-05-10T01:08:00', '3'),
      watch('2026-05-10T01:15:00', '4'),
      watch('2026-05-10T01:22:00', '5'),
      watch('2026-05-10T01:30:00', '6'),
      // > 10 min gap breaks the session; isolated 2-video run below threshold (5) is ignored
      watch('2026-05-10T02:00:00', '7'),
      watch('2026-05-10T02:02:00', '8'),
    ];
    const s = computeStats({ events: bingeEvents, timeZone: 'UTC', year: 2026 });
    expect(s.sessions).toEqual({
      total: 1,
      avgVideos: 6,
      avgSpanMinutes: 30,
      longest: { date: '2026-05-10', startHour: 1, videoCount: 6, spanMinutes: 30 },
    });
  });

  it('distinguishes 7-day search rabbit holes from multi-month staples', () => {
    const searchEvents: ActivityEvent[] = [
      ev('search', '2026-03-01T23:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-03-02T00:15:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-03-03T22:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-03-04T21:00:00', { term: 'mechanical keyboards' }),
      ev('search', '2026-01-10T12:00:00', { term: 'jollof recipe' }),
      ev('search', '2026-03-10T12:00:00', { term: 'jollof recipe' }),
      ev('search', '2026-06-10T12:00:00', { term: 'jollof recipe' }),
    ];
    const s = computeStats({ events: searchEvents, timeZone: 'UTC', year: 2026 });
    expect(s.searches.rabbitHoles).toEqual([
      { term: 'mechanical keyboards', count: 4, peakWindowCount: 4, from: '2026-03-01', to: '2026-03-04', spanDays: 4 },
    ]);
    expect(s.searches.staples.map((t) => t.term)).toEqual(['jollof recipe']);
  });

  it('tracks creator loyalty, comment emojis and year-over-year deltas', () => {
    const prior = Array.from({ length: 25 }, (_, i) => watch(`2025-06-${String((i % 20) + 1).padStart(2, '0')}T21:00:00`, `p${i}`));
    const current = [
      ...Array.from({ length: 50 }, (_, i) =>
        watch(`2026-${String((i % 4) + 1).padStart(2, '0')}-10T23:00:00`, `c${i}`, { creator: 'loyalcreator' }),
      ),
      ev('repost', '2026-02-15T18:00:00', { videoId: 'c1', creator: 'loyalcreator' }),
      ev('comment', '2026-02-15T18:05:00', { text: 'so real 😭😭😭💀' }),
      ev('comment', '2026-02-16T18:05:00', { text: '💀🙏' }),
    ];
    const s = computeStats({ events: [...prior, ...current], timeZone: 'UTC', year: 2026 });
    expect(s.creators.top[0]).toMatchObject({
      creator: 'loyalcreator',
      watch: 50,
      repost: 1,
      firstSeen: '2026-01-10',
      activeMonths: 4,
    });
    expect(s.social.topEmojis).toEqual([
      { key: '😭', count: 3 },
      { key: '💀', count: 2 },
      { key: '🙏', count: 1 },
    ]);
    expect(s.yearOverYear).toEqual({
      priorYear: 2025,
      priorWatch: 25,
      watchDeltaPct: 100,
      priorActiveDays: 20,
      priorPeakHour: 21,
    });
  });
});
