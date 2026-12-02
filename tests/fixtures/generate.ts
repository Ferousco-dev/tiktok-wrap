import { strToU8, zipSync } from 'fflate';

export type ExportShape = 'legacy' | 'current';

export interface SampleOptions {
  seed?: number;
  year?: number;
  watchCount?: number;
  shape?: ExportShape;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEARCHES = [
  'react server components', 'burna boy live', 'jollof rice recipe', 'arsenal highlights', 'chatgpt prompts',
  'typescript tips', 'sabinus skit', 'how to learn python', 'afcon 2025', 'wizkid new song', 'gym routine beginners',
  'japa canada', 'nollywood movies', 'claude code', 'macbook setup', 'amapiano dance', 'football skills',
];
const CREATORS = ['techwithtimi', 'naijacomedy', 'afrobeatsdaily', 'chefnkem', 'goalzone', 'devjoy', 'studywithada'];
const TITLES = [
  'building a SaaS in 24 hours #coding', 'when your mum calls you by full name 😂 #comedy', 'new afrobeats mix #music',
  'perfect smoky jollof #food', 'saka goal from every angle #football', 'vim vs vscode #developer',
];

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

export function generateUserData(opts: SampleOptions = {}) {
  const rand = rng(opts.seed ?? 42);
  const year = opts.year ?? 2026;
  const watchCount = opts.watchCount ?? 3000;
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const start = Date.UTC(year, 0, 1);
  const span = Date.UTC(year, 11, 31) - start;

  const time = () => {
    const day = start + Math.floor(rand() * (span / 86_400_000)) * 86_400_000;
    const hour = rand() < 0.45 ? 21 + Math.floor(rand() * 4) : Math.floor(rand() * 24);
    return day + ((hour % 24) * 3600 + Math.floor(rand() * 3600)) * 1000;
  };
  const videoId = () => String(7_300_000_000_000_000_000n + BigInt(Math.floor(rand() * 400)));
  const shareLink = (id: string) => `https://www.tiktokv.com/share/video/${id}/`;

  const watch = Array.from({ length: watchCount }, () => ({ Date: fmt(time()), Link: shareLink(videoId()) }));
  const likes = Array.from({ length: Math.floor(watchCount / 8) }, () => {
    const id = videoId();
    return { Date: fmt(time()), Link: rand() < 0.5 ? `https://www.tiktok.com/@${pick(CREATORS)}/video/${id}` : shareLink(id) };
  });
  const searches = Array.from({ length: 220 }, () => ({ Date: fmt(time()), SearchTerm: pick(SEARCHES) }));
  const shares = Array.from({ length: 40 }, () => ({
    Date: fmt(time()),
    SharedContent: 'video',
    Link: shareLink(videoId()),
    Method: pick(['chat_merge', 'whatsapp', 'copy_link']),
  }));
  const comments = Array.from({ length: 30 }, () => ({ Date: fmt(time()), Comment: pick(['😂😂', 'this is me fr', 'need the recipe', 'goat']) }));
  const following = CREATORS.map((u) => ({ Date: fmt(time()), UserName: u }));
  const posts = Array.from({ length: 3 }, () => ({ Date: fmt(time()), Link: shareLink(videoId()), Title: pick(TITLES) }));

  return { watch, likes, searches, shares, comments, following, posts, year };
}

export function buildUserDataJson(opts: SampleOptions = {}) {
  const d = generateUserData(opts);
  const sensitive = {
    'Direct Messages': { 'Chat History': { ChatHistory: { 'Chat History with friend:': [{ Date: '2026-01-01 00:00:00', From: 'friend', Content: 'SECRET-DM' }] } } },
    'Login History': { LoginHistoryList: [{ Date: '2026-01-01 00:00:00', IP: '10.0.0.1', DeviceModel: 'SECRET-DEVICE' }] },
  };

  if (opts.shape === 'current') {
    return {
      Profile: { 'Profile Info': { ProfileMap: { userName: 'sample_user' } } },
      'Your Activity': {
        'Watch History': { VideoList: d.watch },
        'Like List': { ItemFavoriteList: d.likes.map((l) => ({ date: l.Date, link: l.Link })) },
        Searches: { SearchList: d.searches },
        'Share History': { ShareHistoryList: d.shares },
        Following: { Following: d.following },
        'Favorite Sounds': { FavoriteSoundList: [{ Date: '2026-02-02 10:00:00', Link: 'https://www.tiktok.com/music/x' }] },
        ...sensitive,
      },
      Comment: { Comments: { CommentsList: d.comments } },
      Post: { Posts: { VideoList: d.posts } },
    };
  }

  return {
    Activity: {
      'Video Browsing History': { VideoList: d.watch },
      'Like List': { ItemFavoriteList: d.likes },
      'Search History': { SearchList: d.searches },
      'Share History': { ShareHistoryList: d.shares },
      'Following List': { Following: d.following },
      'Favorite Sounds': { FavoriteSoundList: [{ Date: '2026-02-02 10:00:00', Link: 'https://www.tiktok.com/music/x' }] },
      ...sensitive,
    },
    Comment: { Comments: { CommentsList: d.comments } },
    Profile: { 'Profile Information': { ProfileMap: { userName: 'sample_user' } } },
    Video: { Videos: { VideoList: d.posts } },
  };
}

export function buildSampleZip(opts: SampleOptions = {}): Uint8Array {
  const json = JSON.stringify(buildUserDataJson(opts), null, 2);
  return zipSync({ 'TikTok_Data/user_data_tiktok.json': strToU8(json) });
}

export function buildTxtZip(opts: SampleOptions = {}): Uint8Array {
  const d = generateUserData(opts);
  const block = (rows: Record<string, string>[]) => rows.map((r) => Object.entries(r).map(([k, v]) => `${k}: ${v}`).join('\n')).join('\n\n');
  return zipSync({
    'TikTok_Data/Activity/Browsing History.txt': strToU8(block(d.watch)),
    'TikTok_Data/Activity/Like List.txt': strToU8(block(d.likes)),
    'TikTok_Data/Activity/Searches.txt': strToU8(block(d.searches)),
    'TikTok_Data/Direct Messages/Chat History.txt': strToU8('Date: 2026-01-01 00:00:00\nContent: SECRET-DM'),
    'TikTok_Data/Activity/Login History.txt': strToU8('Date: 2026-01-01 00:00:00\nIP: 10.0.0.1'),
  });
}
