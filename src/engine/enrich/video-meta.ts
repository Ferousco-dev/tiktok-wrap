import type { ActivityEvent } from '../types';
import type { VideoMeta } from '../analytics/stats';

export interface VideoMetaProvider {
  name: string;
  lookup(videoId: string, signal?: AbortSignal): Promise<VideoMeta | null>;
}

export interface LookupOptions {
  limit?: number;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, found: number) => void;
}

export interface LookupResult {
  meta: Map<string, VideoMeta>;
  attempted: number;
  found: number;
  failed: number;
}

export function oEmbedProvider(fetchImpl: typeof fetch = fetch): VideoMetaProvider {
  return {
    name: 'tiktok-oembed',
    async lookup(videoId, signal) {
      const target = `https://www.tiktok.com/@_/video/${videoId}`;
      const res = await fetchImpl(`https://www.tiktok.com/oembed?url=${encodeURIComponent(target)}`, { signal });
      if (!res.ok) return null;
      const body = (await res.json()) as Record<string, unknown>;
      const str = (k: string) => (typeof body[k] === 'string' && (body[k] as string).trim() ? (body[k] as string).trim() : undefined);

      const meta: VideoMeta = {};
      const creator = str('author_unique_id') ?? str('author_url')?.match(/@([\w.]+)/)?.[1];
      if (creator) meta.creator = creator.toLowerCase();
      const creatorName = str('author_name');
      if (creatorName) meta.creatorName = creatorName;
      const title = str('title');
      if (title) meta.title = title;
      const thumbnail = str('thumbnail_url');
      if (thumbnail?.startsWith('https://')) meta.thumbnail = thumbnail;
      return Object.keys(meta).length ? meta : null;
    },
  };
}

export function pickLookupCandidates(events: readonly ActivityEvent[], limit: number): string[] {
  const watchCounts = new Map<string, number>();
  const liked = new Set<string>();
  for (const e of events) {
    if (!e.videoId || e.creator) continue;
    if (e.kind === 'watch') watchCounts.set(e.videoId, (watchCounts.get(e.videoId) ?? 0) + 1);
    if (e.kind === 'like' || e.kind === 'favorite' || e.kind === 'share' || e.kind === 'repost') liked.add(e.videoId);
  }

  const ranked = [...watchCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  const picked = new Set<string>(ranked.filter((id) => (watchCounts.get(id) ?? 0) > 1));
  for (const id of [...liked].sort()) picked.add(id);

  const remaining = ranked.filter((id) => !picked.has(id));
  const room = Math.max(0, limit - picked.size);
  const step = remaining.length / (room || 1);
  for (let i = 0; i < room && i * step < remaining.length; i++) picked.add(remaining[Math.floor(i * step)]!);

  return [...picked].slice(0, limit);
}

export async function lookupVideoMeta(
  provider: VideoMetaProvider,
  videoIds: readonly string[],
  opts: LookupOptions = {},
): Promise<LookupResult> {
  const ids = videoIds.slice(0, opts.limit ?? 400);
  const meta = new Map<string, VideoMeta>();
  let next = 0;
  let done = 0;
  let failed = 0;

  const worker = async () => {
    while (next < ids.length && !opts.signal?.aborted) {
      const id = ids[next++]!;
      try {
        const m = await provider.lookup(id, opts.signal);
        if (m) meta.set(id, m);
      } catch {
        failed++;
      }
      done++;
      opts.onProgress?.(done, ids.length, meta.size);
    }
  };

  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 6, ids.length) }, worker));
  return { meta, attempted: done, found: meta.size, failed };
}
