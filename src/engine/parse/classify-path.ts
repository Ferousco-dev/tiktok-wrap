import type { EventKind } from '../types';

const SENSITIVE: RegExp[] = [
  /direct ?messages?/,
  /\bchat/,
  /login/,
  /\bdevice/,
  /\bip\b|ip address/,
  /purchase|payment|wallet|coin|gift|transaction|order/,
  /\bads?\b|advertis|off[- ]?tiktok|ad interest/,
  /location/,
  /contact/,
  /customer support/,
  /block(ed)? ?list/,
  /\bshop\b|tiktok shop/,
  /autofill|address book|phone|email/,
  /instant messag/,
];

export function isSensitiveSegment(segment: string): boolean {
  const s = normalizeSegment(segment);
  return SENSITIVE.some((re) => re.test(s));
}

export function normalizeSegment(segment: string): string {
  return segment
    .replace(/\.(json|txt)$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-/]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

type Rule = { re: RegExp; kind: EventKind | null };

const RULES: Rule[] = [
  { re: /^(video )?(browsing|watch|watching) history$|^browsing history$/, kind: 'watch' },
  { re: /^item favorite list$/, kind: 'like' },
  { re: /^like list$|^liked videos?$|^likes?$/, kind: 'like' },
  { re: /^favou?rite video list$|^favou?rite videos?$/, kind: 'favorite' },
  { re: /^repost(ed)?( videos?)?( list)?$|^reposts?$/, kind: 'repost' },
  { re: /^search list$|^search(es)?( history)?$/, kind: 'search' },
  { re: /^share history( list)?$|^shares?$/, kind: 'share' },
  { re: /^comments? list$|^comments?$/, kind: 'comment' },
  { re: /^following( list)?$/, kind: 'follow' },
  { re: /^fans list$|^followers?( list)?$|^follower list$/, kind: 'follower' },
  { re: /^(favou?rite )?hashtags?( list)?$/, kind: 'hashtag' },
  { re: /^favou?rite sounds?( list)?$/, kind: 'sound' },
  { re: /^favou?rite effects?( list)?$/, kind: 'effect' },
  { re: /^watch live( history| list| map)?$/, kind: 'live' },
  { re: /^videos?$|^posts?$|^your posts$/, kind: 'post' },
  { re: /^video list$|^list$|^map$/, kind: null },
];

const IGNORED: RegExp[] = [
  /favou?rite collections?/,
  /recently deleted/,
  /settings?/,
  /profile/,
  /status/,
  /go live|live (settings?|moderators?)/,
  /poll/,
  /sticker/,
  /most recent location/,
];

export function classifyPath(path: string[]): EventKind | 'ignored' | null {
  const segs = path.map(normalizeSegment).filter((s) => s && !/^\d+$/.test(s));
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i]!;
    if (IGNORED.some((re) => re.test(s))) return 'ignored';
    for (const rule of RULES) {
      if (rule.re.test(s)) {
        if (rule.kind === null) break;
        return rule.kind;
      }
    }
  }
  return null;
}
