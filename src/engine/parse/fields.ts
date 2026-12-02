import type { ActivityEvent, EventKind } from '../types';

const ALIASES = {
  date: ['date', 'time', 'timestamp', 'create time', 'createtime', 'created at', 'watch time', 'watchtime'],
  link: ['link', 'video link', 'videolink', 'url', 'video url', 'landing page link', 'effect link', 'effectlink', 'sound link', 'soundlink', 'share link', 'sharelink'],
  title: ['title', 'post title', 'video title', 'caption', 'description'],
  term: ['search term', 'searchterm', 'term', 'query', 'keyword'],
  text: ['comment', 'comments', 'text', 'content'],
  method: ['method', 'share method'],
  sharedContent: ['shared content', 'sharedcontent'],
  username: ['username', 'user name', 'unique id', 'uniqueid', 'name'],
  hashtag: ['hashtag name', 'hashtagname', 'hashtag', 'name'],
} as const;

function keyNorm(k: string): string {
  return k
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-]+/g, ' ')
    .toLowerCase()
    .trim();
}

export type Rec = Record<string, unknown>;

function pick(rec: Map<string, unknown>, names: readonly string[]): string | undefined {
  for (const n of names) {
    const v = rec.get(n);
    if (typeof v === 'string') {
      const t = v.trim();
      if (t && t.toLowerCase() !== 'n/a' && t.toLowerCase() !== 'null') return t;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      return String(v);
    }
  }
  return undefined;
}

export function parseTikTokDate(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (/^\d{9,13}$/.test(s)) {
    const n = Number(s);
    return s.length <= 10 ? n * 1000 : n;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2}| UTC)?$/.exec(s);
  if (m) {
    const [, y, mo, d, h, mi, sec, zone] = m;
    if (zone && zone !== 'Z' && zone !== ' UTC') {
      const t = Date.parse(s.replace(' ', 'T'));
      return Number.isNaN(t) ? undefined : t;
    }
    const t = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, sec ? +sec : 0);
    const back = new Date(t);
    if (back.getUTCMonth() !== +mo! - 1 || back.getUTCDate() !== +d!) return undefined;
    return t;
  }
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m2) return Date.UTC(+m2[1]!, +m2[2]! - 1, +m2[3]!);
  return undefined;
}

const VIDEO_ID_RE = /\/(?:video|v|photo)\/(\d{6,25})/;
const CREATOR_RE = /tiktok\.com\/@([A-Za-z0-9._]{1,40})(?:[/?#]|$)/;

export function videoIdFromLink(link: string | undefined): string | undefined {
  if (!link) return undefined;
  const m = VIDEO_ID_RE.exec(link);
  return m?.[1];
}

export function creatorFromLink(link: string | undefined): string | undefined {
  if (!link) return undefined;
  return CREATOR_RE.exec(link)?.[1]?.toLowerCase();
}

export function safeLink(link: string | undefined): string | undefined {
  if (!link) return undefined;
  try {
    const u = new URL(link);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

const DATE_REQUIRED: ReadonlySet<EventKind> = new Set([
  'watch',
  'like',
  'repost',
  'search',
  'share',
  'comment',
  'live',
]);

export type ExtractOutcome =
  | { ok: true; event: Omit<ActivityEvent, 'src'> }
  | { ok: false; reason: string };

export function extractRecord(kind: EventKind, raw: unknown): ExtractOutcome {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    if (typeof raw === 'string' && kind === 'hashtag') {
      return { ok: true, event: { kind, hashtag: raw.replace(/^#/, '') } };
    }
    return { ok: false, reason: 'not-an-object' };
  }
  const rec = new Map<string, unknown>();
  for (const [k, v] of Object.entries(raw as Rec)) rec.set(keyNorm(k), v);

  const dateRaw = pick(rec, ALIASES.date);
  const ts = parseTikTokDate(dateRaw);
  if (DATE_REQUIRED.has(kind)) {
    if (!dateRaw) return { ok: false, reason: 'missing-date' };
    if (ts === undefined) return { ok: false, reason: 'invalid-date' };
  }

  const ev: Omit<ActivityEvent, 'src'> = { kind };
  if (ts !== undefined) ev.ts = ts;

  let rawLink = pick(rec, ALIASES.link);
  if (kind === 'share' && !rawLink) rawLink = pick(rec, ALIASES.sharedContent);
  const link = safeLink(rawLink);
  if (link) {
    ev.link = link;
    const id = videoIdFromLink(link);
    if (id) ev.videoId = id;
    const c = creatorFromLink(link);
    if (c) ev.creator = c;
  }

  switch (kind) {
    case 'search': {
      const term = pick(rec, ALIASES.term);
      if (!term) return { ok: false, reason: 'missing-search-term' };
      ev.term = term;
      break;
    }
    case 'comment': {
      const text = pick(rec, ALIASES.text);
      if (text) ev.text = text;
      break;
    }
    case 'share': {
      const method = pick(rec, ALIASES.method);
      if (method) ev.method = method;
      break;
    }
    case 'follow':
    case 'follower': {
      const u = pick(rec, ALIASES.username);
      if (!u) return { ok: false, reason: 'missing-username' };
      ev.username = u.replace(/^@/, '');
      break;
    }
    case 'hashtag': {
      const h = pick(rec, ALIASES.hashtag);
      if (!h) return { ok: false, reason: 'missing-hashtag' };
      ev.hashtag = h.replace(/^#/, '');
      break;
    }
    default:
      break;
  }

  const title = pick(rec, ALIASES.title);
  if (title && kind !== 'comment') ev.title = title;

  return { ok: true, event: ev };
}
