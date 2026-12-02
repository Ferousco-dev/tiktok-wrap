export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  weekday: number;
  dateKey: string;
  monthKey: string;
}

export type Localizer = (ts: number) => LocalParts;
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
// Every UTC offset in use is a multiple of 15 minutes, so local parts are constant within a bucket.
const BUCKET_MS = 15 * 60 * 1000;
const DAY_MS = 86_400_000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function makeLocalizer(timeZone: string): Localizer {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const cache = new Map<number, LocalParts>();

  return (ts) => {
    const bucket = Math.floor(ts / BUCKET_MS);
    const hit = cache.get(bucket);
    if (hit) return hit;

    const parts: Record<string, string> = {};
    for (const p of fmt.formatToParts(new Date(bucket * BUCKET_MS))) parts[p.type] = p.value;
    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);
    const monthKey = `${year}-${pad(month)}`;
    const result: LocalParts = {
      year,
      month,
      day,
      hour: Number(parts.hour) % 24,
      weekday: WEEKDAYS[parts.weekday ?? ''] ?? 0,
      monthKey,
      dateKey: `${monthKey}-${pad(day)}`,
    };
    cache.set(bucket, result);
    return result;
  };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtc(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d ?? 1);
}

export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
}

export function hourLabel(h: number): string {
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

export function addDays(dateKey: string, n: number): string {
  return new Date(toUtc(dateKey) + n * DAY_MS).toISOString().slice(0, 10);
}

export function lastDayOfMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
}
