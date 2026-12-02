import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_GEMINI_MODEL } from '../src/config/wrapped';
import { withCache, type CacheStore, type CallCounter } from '../src/engine/ai/cache';
import { createGeminiClient, type LlmClient } from '../src/engine/ai/gemini';
import { hourLabel, monthLabel, WEEKDAY_NAMES } from '../src/engine/analytics/time';
import { oEmbedProvider } from '../src/engine/enrich/video-meta';
import { parseArchive } from '../src/engine/parse/archive';
import { buildWrapped } from '../src/engine/pipeline';
import { ArchiveError, type ActivityEvent } from '../src/engine/types';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    year: { type: 'string' },
    tz: { type: 'string', default: Intl.DateTimeFormat().resolvedOptions().timeZone },
    ai: { type: 'boolean', default: false },
    lookup: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});

const file = positionals[0];
if (!file) {
  console.error('Usage: npm run inspect -- <archive.zip|user_data.json> [--year 2026] [--tz Africa/Lagos] [--ai] [--lookup] [--out result.json]');
  process.exit(1);
}

try {
  process.loadEnvFile('.env');
} catch {}

const CACHE_FILE = 'archives/.ai-cache.json';

function fileStore(path: string): CacheStore {
  const data: Record<string, string> = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return {
    get: (k) => data[k],
    set: (k, v) => {
      data[k] = v;
      mkdirSync('archives', { recursive: true });
      writeFileSync(path, JSON.stringify(data));
    },
  };
}

function gemini(counter: CallCounter): LlmClient | null {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.VITE_GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('\n--ai needs VITE_GEMINI_API_KEY in .env');
    return null;
  }
  const model = process.env.VITE_GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  return withCache(createGeminiClient({ apiKey, model }), fileStore(CACHE_FILE), model, counter);
}

const n = (x: number) => x.toLocaleString('en-US');
const day = (t?: number) => (t === undefined ? '—' : new Date(t).toISOString().slice(0, 10));

try {
  const parsed = parseArchive(new Uint8Array(readFileSync(file)), basename(file), (p) => console.log(`  [${p.stage}] ${p.detail}`));

  console.log(`\nFormat: ${parsed.format} · ${parsed.files.length} files${parsed.profileUsername ? ` · @${parsed.profileUsername}` : ''}`);
  console.log('\nData found');
  for (const s of parsed.sources) {
    const evs = parsed.events.filter((e) => parsed.sources[e.src] === s);
    const dated = evs.filter((e): e is ActivityEvent & { ts: number } => e.ts !== undefined);
    const fields = new Set(evs.flatMap((e) => Object.keys(e).filter((k) => k !== 'src' && k !== 'kind')));
    console.log(
      `  ${s.kind.padEnd(9)} ${n(s.accepted).padStart(8)} ok ${s.rejected ? `${n(s.rejected)} rejected ${JSON.stringify(s.rejectReasons)}` : ''}`,
    );
    console.log(`            ${s.path}`);
    console.log(`            ${day(dated[0]?.ts)} → ${day(dated.at(-1)?.ts)} · fields: ${[...fields].join(', ')}`);
  }

  const skipped = Object.groupBy(parsed.skipped, (s) => s.reason);
  console.log('\nNot read');
  for (const [reason, items] of Object.entries(skipped)) {
    console.log(`  ${reason} (${items!.length}): ${items!.slice(0, 6).map((i) => i.path ?? i.file).join(' | ')}${items!.length > 6 ? ' …' : ''}`);
  }

  if (parsed.warnings.length) console.log(`\nWarnings: ${parsed.warnings.join(', ')}`);

  const calls: CallCounter = { network: 0, cached: 0 };
  const result = await buildWrapped(parsed, {
    timeZone: values.tz,
    year: values.year === 'all' ? null : values.year ? Number(values.year) : undefined,
    llm: values.ai ? gemini(calls) : null,
    videoMeta: values.lookup ? { provider: oEmbedProvider(), limit: 100 } : null,
    onProgress: (p) => console.log(`  [${p.stage}] ${p.detail}`),
  });

  const { stats, ai } = result;
  console.log(`\nYears: ${result.years.map((y) => `${y.year} (${n(y.watch)} watch)`).join(', ')}`);
  console.log(`Scope: ${stats.scope.year ?? 'all time'} · ${stats.scope.from} → ${stats.scope.to} · ${stats.scope.timeZone}`);
  console.log(`Watch entries ${n(stats.totals.watch)} · unique ${n(stats.totals.uniqueVideos)} · active days ${stats.totals.activeDays}`);
  if (stats.rhythm.peakHour !== null) {
    console.log(`Peak hour ${hourLabel(stats.rhythm.peakHour)} · peak day ${WEEKDAY_NAMES[stats.rhythm.peakWeekday ?? 0]} · night ${Math.round(stats.rhythm.nightShare * 100)}%`);
  }
  if (stats.monthHighlights.peak) console.log(`Most active month ${monthLabel(stats.monthHighlights.peak.key)}`);
  if (stats.days.longestStreak) console.log(`Longest streak: ${stats.days.longestStreak.days} days (${stats.days.longestStreak.start} → ${stats.days.longestStreak.end})`);
  if (stats.sessions.longest) {
    console.log(`Longest session: ${stats.sessions.longest.videoCount} videos across ${stats.sessions.longest.spanMinutes}m on ${stats.sessions.longest.date}`);
  }
  console.log(`Top searches: ${stats.searches.top.slice(0, 5).map((t) => `${t.term} ×${t.count}`).join(', ')}`);
  if (stats.searches.rabbitHoles.length) {
    console.log(`Rabbit holes: ${stats.searches.rabbitHoles.map((r) => `${r.term} (${r.peakWindowCount} in ${r.spanDays}d)`).join(', ')}`);
  }
  if (result.milestones.length) console.log(`Milestones: ${result.milestones.map((m) => m.label).join(' · ')}`);
  if (stats.categories) console.log(`Categories: ${stats.categories.breakdown.slice(0, 6).map((c) => `${c.category} ${Math.round(c.share * 100)}%`).join(', ')}`);
  if (result.lookup) console.log(`Video lookup: ${result.lookup.found}/${result.lookup.attempted} found`);
  if (ai) {
    console.log(`\nPersonality: ${ai.personality?.name ?? '—'} — ${ai.personality?.tagline ?? ''}`);
    console.log(`Age guess: ${ai.age ? `${ai.age.low}–${ai.age.high} (${ai.age.confidence})` : '—'}`);
    console.log(`Taste: ${ai.taste?.headline ?? '—'}`);
    if (ai.dropped.length) console.log(`Dropped AI output: ${JSON.stringify(ai.dropped)}`);
  }
  if (result.aiError) console.log(`AI error: ${result.aiError}`);
  if (values.ai) console.log(`Gemini calls: ${calls.network} sent, ${calls.cached} from cache`);
  console.log(`\nChapters (${result.chapters.length}): ${result.chapters.map((c) => c.id).join(' → ')}`);

  if (values.out) {
    writeFileSync(values.out, JSON.stringify(result, null, 2));
    console.log(`Wrote ${values.out}`);
  }
} catch (e) {
  console.error(e instanceof ArchiveError ? `\n${e.code}: ${e.message}` : e);
  process.exit(1);
}
