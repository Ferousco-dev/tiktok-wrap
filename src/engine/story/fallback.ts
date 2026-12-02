import { UNCLASSIFIED } from '../analytics/stats';
import { hourLabel, monthLabel, WEEKDAY_NAMES } from '../analytics/time';
import type { ChapterDataMap } from './build';
import type { Caption, ChapterId } from './ids';

const n = (x: number) => x.toLocaleString('en-US');
const plural = (count: number, word: string, many = `${word}s`) => `${n(count)} ${count === 1 ? word : many}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

function shortDate(key: string | null): string {
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

type Writers = { [K in ChapterId]: (data: ChapterDataMap[K]) => Caption };

const WRITERS: Writers = {
  intro: (d) => ({
    headline: d.year ? `Your ${d.year} on TikTok` : 'Your TikTok, rewound',
    body: d.from && d.to ? `${plural(d.watchEntries, 'video')} in your watch history, from ${shortDate(d.from)} to ${shortDate(d.to)}.` : `${plural(d.watchEntries, 'video')} in your watch history.`,
  }),
  numbers: (d) => ({
    headline: plural(d.uniqueVideos, 'different video'),
    body: `${plural(d.activeDays, 'active day')}, ${plural(d.likes, 'like')} and ${plural(d.searches, 'search', 'searches')}.`,
  }),
  'peak-hour': (d) => ({
    headline: `${hourLabel(d.peakHour)} was your hour`,
    body: d.peakWeekday === null ? `${pct(d.peakHourShare)} of your activity landed in that hour.` : `${WEEKDAY_NAMES[d.peakWeekday]}s were your busiest days.`,
  }),
  personality: (d) => ({ headline: `You're ${d.name}`, body: d.tagline || d.reasons[0] || '' }),
  'top-creators': (d) => {
    const top = d.creators[0];
    if (!top) return { headline: 'The videos you kept', body: 'The ones you saved, shared and liked the most.' };
    const count = d.basis === 'like' ? top.like : top.watch;
    const verb = d.basis === 'like' ? 'liked' : 'watched';
    return { headline: `${top.name ?? `@${top.creator}`} topped your feed`, body: `You ${verb} ${plural(count, 'video')} from them.` };
  },
  categories: (d) => ({
    headline: `${d.top.category} took the top spot`,
    body: `${pct(d.top.share)} of what we could sort was ${d.top.category.toLowerCase()}.`,
  }),
  rewatched: (d) => ({
    headline: `${plural(d.repeatedVideos, 'video')} came back around`,
    body: d.videos[0] ? `The top one shows up ${plural(d.videos[0].count, 'time')} in your history.` : '',
  }),
  searches: (d) => {
    const top = d.top[0];
    return {
      headline: top ? `You searched "${top.term}" ${plural(top.count, 'time')}` : 'What you went looking for',
      body: `${plural(d.unique, 'different search', 'different searches')} in total.`,
    };
  },
  'interest-eras': (d) => ({
    headline: 'Your year in chapters',
    body: d.eras.filter((e) => e.top !== UNCLASSIFIED).map((e) => `${e.label}: ${e.top}`).join(', then '),
  }),
  likes: (d) => ({
    headline: `${plural(d.total, 'like')} given`,
    body: d.per100Watch !== null ? `About ${n(d.per100Watch)} for every 100 videos you watched.` : d.peakMonth ? `Most of them in ${monthLabel(d.peakMonth)}.` : '',
  }),
  social: (d) => ({
    headline: d.reposts > 0 && d.comments + d.shares === 0 ? `${plural(d.reposts, 'repost')} shared to your feed` : `${plural(d.comments, 'comment')}, ${plural(d.shares, 'share')}`,
    body: d.shareMethods[0] ? `Your favourite way to share: ${d.shareMethods[0].key.replace(/_/g, ' ')}.` : d.topEmojis[0] ? `Most-used emoji in comments: ${d.topEmojis[0].key}.` : 'You joined the conversation.',
  }),
  'active-month': (d) => ({
    headline: `${monthLabel(d.peak.key).split(' ')[0]} was your month`,
    body: d.biggestJump ? `Your biggest jump came going into ${monthLabel(d.biggestJump.to).split(' ')[0]}.` : `${plural(d.peak.watch || d.peak.total, 'entry', 'entries')} that month.`,
  }),
  'algorithm-taste': (d) => ({ headline: d.headline, body: d.signals.slice(0, 2).join('. ') }),
  'age-guess': (d) => ({ headline: `We'd guess ${d.low} to ${d.high}`, body: d.reasons[0] ?? '' }),
  'final-card': (d) => ({ headline: d.year ? `That was your ${d.year}` : 'That was your TikTok', body: 'Save it, post it, run it back.' }),
};

export function fallbackCaption<K extends ChapterId>(id: K, data: ChapterDataMap[K]): Caption {
  return (WRITERS[id] as (d: ChapterDataMap[K]) => Caption)(data);
}
