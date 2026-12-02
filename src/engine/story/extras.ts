import type { WrappedStats } from '../analytics/stats';
import { hourLabel, monthLabel } from '../analytics/time';
import { MIN } from './build';
import type { ChapterId } from './ids';

const SWIPE_METERS = 0.15;

const LANDMARKS: readonly { minMeters: number; label: string }[] = [
  { minMeters: 42_195, label: 'longer than a full marathon (42.2 km)' },
  { minMeters: 21_097, label: 'longer than a half marathon (21.1 km)' },
  { minMeters: 8_849, label: 'past the summit of Mt. Everest (8,849 m)' },
  { minMeters: 5_000, label: 'longer than a 5K run' },
  { minMeters: 828, label: 'taller than the Burj Khalifa (828 m)' },
  { minMeters: 330, label: 'taller than the Eiffel Tower (330 m)' },
  { minMeters: 93, label: 'taller than the Statue of Liberty (93 m)' },
];

export interface ScrollDistance {
  meters: number;
  kilometers: number;
  landmark: string | null;
}

export interface MilestoneBadge {
  id: string;
  label: string;
  detail: string;
}

export interface TriviaQuestion {
  id: 'peak-hour' | 'top-search' | 'peak-month';
  chapter: ChapterId;
  prompt: string;
  options: string[];
  answerIndex: number;
  reveal: string;
}

const n = (x: number) => x.toLocaleString('en-US');

export function computeScrollDistance(watchEntries: number): ScrollDistance {
  const meters = Math.round(Math.max(0, watchEntries) * SWIPE_METERS);
  const kilometers = Math.round((meters / 1000) * 100) / 100;
  const landmark = LANDMARKS.find((l) => meters >= l.minMeters)?.label ?? null;
  return { meters, kilometers, landmark };
}

export function computeMilestones(stats: WrappedStats): MilestoneBadge[] {
  const badges: MilestoneBadge[] = [];
  const { totals, days, sessions, rhythm, likes, searches } = stats;

  if (totals.watch >= 10_000) {
    badges.push({ id: '10k-club', label: '10K Club', detail: `${n(totals.watch)} videos in watch history` });
  }
  if (days.longestStreak && days.longestStreak.days >= 30) {
    badges.push({ id: 'streak-30', label: '30-Day Streak', detail: `${n(days.longestStreak.days)} active days in a row` });
  } else if (days.longestStreak && days.longestStreak.days >= 14) {
    badges.push({ id: 'streak-14', label: 'Two-Week Streak', detail: `${n(days.longestStreak.days)} active days in a row` });
  }
  if (sessions.longest && sessions.longest.videoCount >= 100) {
    badges.push({
      id: 'marathon-session',
      label: 'Marathon Scroller',
      detail: `${n(sessions.longest.videoCount)} videos in one unbroken session`,
    });
  }
  if (totals.watch >= 50 && rhythm.nightShare >= 0.4) {
    badges.push({
      id: 'night-shift',
      label: 'Night Shift',
      detail: `${Math.round(rhythm.nightShare * 100)}% of activity between 10 PM and 5 AM`,
    });
  }
  if (totals.watch >= 200 && likes.per100Watch !== null && likes.per100Watch > 0 && likes.per100Watch <= 2) {
    badges.push({ id: 'selective-liker', label: 'Tough Crowd', detail: `Only ${likes.per100Watch} likes per 100 videos` });
  } else if (totals.watch >= 200 && (likes.per100Watch ?? 0) >= 35) {
    badges.push({ id: 'generous-liker', label: 'Generous Heart', detail: `${likes.per100Watch} likes per 100 videos` });
  }
  if (totals.favorite >= 50 && totals.favorite > totals.share * 2) {
    badges.push({ id: 'vault-keeper', label: 'Vault Keeper', detail: `${n(totals.favorite)} videos bookmarked for later` });
  }
  if (searches.rabbitHoles.length >= 2) {
    badges.push({
      id: 'rabbit-hole-diver',
      label: 'Rabbit-Hole Diver',
      detail: `${n(searches.rabbitHoles.length)} intense search bursts`,
    });
  }
  return badges;
}

export function buildTrivia(stats: WrappedStats): TriviaQuestion[] {
  const questions: TriviaQuestion[] = [];
  const rhythmEvents = stats.rhythm.hours.reduce((a, b) => a + b, 0);

  if (stats.rhythm.peakHour !== null && rhythmEvents >= MIN.rhythmEvents) {
    const answerHour = stats.rhythm.peakHour;
    const d1 = (answerHour + 6) % 24;
    const d2 = (answerHour + 15) % 24;
    const hours = [answerHour, d1, d2].sort((a, b) => a - b);
    questions.push({
      id: 'peak-hour',
      chapter: 'peak-hour',
      prompt: 'Which hour owned most of your TikTok activity?',
      options: hours.map(hourLabel),
      answerIndex: hours.indexOf(answerHour),
      reveal: `${hourLabel(answerHour)} accounted for ${Math.round(stats.rhythm.peakHourShare * 100)}% of your activity.`,
    });
  }

  const topSearches = stats.searches.top;
  if (topSearches.length >= 4 && topSearches[0]!.count > topSearches[2]!.count) {
    const answer = topSearches[0]!.term;
    const opts = [answer, topSearches[2]!.term, topSearches[3]!.term].sort((a, b) => a.localeCompare(b));
    questions.push({
      id: 'top-search',
      chapter: 'searches',
      prompt: `Which of these did you search the most (${n(topSearches[0]!.count)} times)?`,
      options: opts,
      answerIndex: opts.indexOf(answer),
      reveal: `You searched "${answer}" ${n(topSearches[0]!.count)} times.`,
    });
  }

  const fullMonths = stats.months.filter((m) => !m.partial);
  const peak = stats.monthHighlights.peak;
  if (peak && fullMonths.length >= 3) {
    const metric = (m: (typeof stats.months)[number]) => (stats.totals.watch > 0 ? m.watch : m.total);
    const others = stats.months
      .filter((m) => m.key !== peak.key && metric(m) < metric(peak))
      .sort((a, b) => metric(a) - metric(b) || a.key.localeCompare(b.key));
    if (others.length >= 2) {
      const picked = [peak, others[0]!, others[Math.floor(others.length / 2)] === others[0] ? others[1]! : others[Math.floor(others.length / 2)]!].sort(
        (a, b) => a.key.localeCompare(b.key),
      );
      const shortMonth = (k: string) => monthLabel(k);
      questions.push({
        id: 'peak-month',
        chapter: 'active-month',
        prompt: 'Which month was your busiest on TikTok?',
        options: picked.map((m) => shortMonth(m.key)),
        answerIndex: picked.findIndex((m) => m.key === peak.key),
        reveal: `${shortMonth(peak.key)} topped the year with ${n(metric(peak))} entries.`,
      });
    }
  }

  return questions;
}
