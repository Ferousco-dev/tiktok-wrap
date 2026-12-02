import { unzipSync, type UnzipFileInfo } from 'fflate';
import { ArchiveError, type ActivityEvent, type ArchiveWarning, type ParseResult, type ProgressFn, type SkippedItem } from '../types';
import { isSensitiveSegment } from './classify-path';
import { newCollector, parseTxt, walkJson } from './walk';

export const LIMITS = {
  maxInputBytes: 1024 * 1024 * 1024,
  maxEntries: 5000,
  maxEntryBytes: 700 * 1024 * 1024,
  maxTotalBytes: 1200 * 1024 * 1024,
  maxRatio: 150,
  ratioCheckMinBytes: 20 * 1024 * 1024,
} as const;

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const ZIP_EMPTY_MAGIC = [0x50, 0x4b, 0x05, 0x06];
const JSON_OPEN_BRACE = 0x7b;
const LEADING_NOISE = new Set([0x20, 0x0a, 0x0d, 0x09, 0xef, 0xbb, 0xbf]);
const DAY_MS = 86_400_000;

function startsWith(buf: Uint8Array, magic: number[]): boolean {
  return magic.every((b, i) => buf[i] === b);
}

export function isUnsafeEntryName(name: string): boolean {
  return (
    name.includes('\0') ||
    name.startsWith('/') ||
    /^[a-zA-Z]:/.test(name) ||
    name.split(/[\\/]/).some((seg) => seg === '..')
  );
}

function isMacJunk(name: string): boolean {
  return name.startsWith('__MACOSX/') || name.split('/').some((s) => s.startsWith('._') || s === '.DS_Store');
}

export function parseArchive(bytes: Uint8Array, fileName: string, progress?: ProgressFn): ParseResult {
  if (bytes.byteLength > LIMITS.maxInputBytes) {
    throw new ArchiveError('too-large', 'This file is larger than 1 GB. TikTok activity exports are usually far smaller.');
  }
  progress?.({ stage: 'reading', detail: `Read ${formatBytes(bytes.byteLength)} from ${fileName}` });

  const c = newCollector();
  const files: string[] = [];

  if (bytes.find((b) => !LEADING_NOISE.has(b)) === JSON_OPEN_BRACE) {
    files.push(fileName);
    progress?.({ stage: 'detecting', detail: 'Reading JSON export' });
    walkJson(c, fileName, parseJson(bytes, fileName));
    return finish(c, files, 'json', progress);
  }

  if (!startsWith(bytes, ZIP_MAGIC) && !startsWith(bytes, ZIP_EMPTY_MAGIC)) {
    throw new ArchiveError('not-a-zip', 'That doesn’t look like a ZIP file. Upload the archive exactly as TikTok sent it.');
  }

  let entryCount = 0;
  let keptBytes = 0;
  const skipped: SkippedItem[] = [];

  const filter = (f: UnzipFileInfo): boolean => {
    entryCount++;
    if (entryCount > LIMITS.maxEntries) {
      throw new ArchiveError('too-many-files', 'This archive contains an unusually large number of files.');
    }
    const name = f.name;
    if (name.endsWith('/')) return false;
    files.push(name);
    if (isUnsafeEntryName(name)) {
      skipped.push({ file: name, reason: 'unsafe-path' });
      return false;
    }
    if (isMacJunk(name)) return false;
    if (!/\.(json|txt)$/i.test(name)) {
      skipped.push({ file: name, reason: 'unsupported-file' });
      return false;
    }
    if (name.split('/').some(isSensitiveSegment)) {
      skipped.push({ file: name, reason: 'sensitive' });
      return false;
    }
    if (f.originalSize > LIMITS.maxEntryBytes) {
      skipped.push({ file: name, reason: 'too-large' });
      return false;
    }
    if (f.originalSize > LIMITS.ratioCheckMinBytes && f.size > 0 && f.originalSize / f.size > LIMITS.maxRatio) {
      throw new ArchiveError('zip-bomb', 'This archive expands to an implausible size and was rejected for safety.');
    }
    keptBytes += f.originalSize;
    if (keptBytes > LIMITS.maxTotalBytes) {
      throw new ArchiveError('zip-bomb', 'This archive expands to more data than we can safely process.');
    }
    return true;
  };

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter });
  } catch (e) {
    if (e instanceof ArchiveError) throw e;
    throw new ArchiveError('not-a-zip', 'The ZIP file could not be opened. It may be incomplete or corrupted — try downloading it again.');
  }
  progress?.({ stage: 'extracting', detail: `Extracted ${Object.keys(entries).length} of ${files.length} files` });

  const actual = Object.values(entries).reduce((n, b) => n + b.byteLength, 0);
  if (actual > LIMITS.maxTotalBytes) {
    throw new ArchiveError('zip-bomb', 'This archive expands to more data than we can safely process.');
  }

  const names = Object.keys(entries).sort();
  const jsonNames = names.filter((n) => /\.json$/i.test(n));
  const txtNames = names.filter((n) => /\.txt$/i.test(n));

  const useTxt = jsonNames.length === 0;
  if (!useTxt) for (const n of txtNames) skipped.push({ file: n, reason: 'duplicate-format' });

  progress?.({ stage: 'detecting', detail: useTxt ? `Reading ${txtNames.length} text files` : `Reading ${jsonNames.length} JSON file(s)` });

  let firstJsonError: ArchiveError | null = null;
  for (const n of useTxt ? txtNames : jsonNames) {
    const data = entries[n]!;
    delete entries[n];
    if (useTxt) {
      parseTxt(c, n, decode(data));
      continue;
    }
    try {
      walkJson(c, n, parseJson(data, n));
    } catch (e) {
      if (!(e instanceof ArchiveError)) throw e;
      firstJsonError ??= e;
      skipped.push({ file: n, reason: 'unreadable' });
    }
  }
  if (firstJsonError && !c.events.length) throw firstJsonError;
  c.skipped.push(...skipped);
  return finish(c, files, jsonNames.length && txtNames.length ? 'mixed' : useTxt ? (txtNames.length ? 'txt' : 'none') : 'json', progress);
}

function decode(data: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(data);
}

function parseJson(data: Uint8Array, name: string): unknown {
  try {
    return JSON.parse(decode(data).replace(/^﻿/, ''));
  } catch {
    throw new ArchiveError('bad-json', `${name} is not valid JSON. The export may be incomplete.`);
  }
}

function finish(
  c: ReturnType<typeof newCollector>,
  files: string[],
  format: ParseResult['format'],
  progress?: ProgressFn,
): ParseResult {
  const counts = new Map<string, number>();
  for (const e of c.events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  if (!c.events.length) {
    throw new ArchiveError(
      'no-activity',
      'We couldn’t find any activity in this archive. Make sure you requested the JSON format and included “Your Activity”.',
    );
  }
  progress?.({
    stage: 'normalizing',
    detail: [...counts].map(([k, n]) => `${n.toLocaleString('en-US')} ${k}`).join(' · '),
  });
  const indexed = c.events.map((e, i) => [e, i] as const);
  indexed.sort(([a, ai], [b, bi]) => (a.ts ?? Infinity) - (b.ts ?? Infinity) || ai - bi);
  const events = indexed.map(([e]) => e);
  const result: ParseResult = {
    events,
    sources: c.sources,
    skipped: c.skipped,
    warnings: detectWarnings(events),
    format,
    files,
  };
  if (c.profileUsername) result.profileUsername = c.profileUsername;
  return result;
}

function span(events: readonly ActivityEvent[]): number {
  let min = Infinity;
  let max = -Infinity;
  for (const { ts } of events) {
    if (ts === undefined) continue;
    if (ts < min) min = ts;
    if (ts > max) max = ts;
  }
  return max > min ? max - min : 0;
}

export function detectWarnings(events: readonly ActivityEvent[]): ArchiveWarning[] {
  const of = (kind: ActivityEvent['kind']) => events.filter((e) => e.kind === kind);
  const watch = of('watch');
  const likes = of('like');
  const warnings: ArchiveWarning[] = [];
  if (!watch.length) warnings.push('no-watch-history');
  if (!of('search').length) warnings.push('no-searches');
  if (!likes.length) warnings.push('no-likes');
  if (watch.length && likes.length && span(likes) - span(watch) > 90 * DAY_MS) warnings.push('short-watch-history');
  return warnings;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
