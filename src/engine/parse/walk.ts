import type { ActivityEvent, EventKind, SkippedItem, SourceReport } from '../types';
import { classifyPath, isSensitiveSegment, normalizeSegment } from './classify-path';
import { extractRecord } from './fields';

export interface Collector {
  events: ActivityEvent[];
  sources: SourceReport[];
  skipped: SkippedItem[];
  profileUsername?: string;
}

export function newCollector(): Collector {
  return { events: [], sources: [], skipped: [] };
}

const MAX_DEPTH = 12;

export function ingestRecords(
  c: Collector,
  kind: EventKind,
  file: string,
  path: string,
  records: readonly unknown[],
): void {
  const src = c.sources.length;
  const report: SourceReport = { kind, file, path, accepted: 0, rejected: 0, rejectReasons: {} };
  c.sources.push(report);
  for (const raw of records) {
    const out = extractRecord(kind, raw);
    if (out.ok) {
      c.events.push({ ...out.event, src });
      report.accepted++;
    } else {
      report.rejected++;
      report.rejectReasons[out.reason] = (report.rejectReasons[out.reason] ?? 0) + 1;
    }
  }
}

function isRecordArray(v: unknown): v is unknown[] {
  return Array.isArray(v) && v.length > 0 && v.some((x) => (x !== null && typeof x === 'object') || typeof x === 'string');
}

function findProfileUsername(node: Record<string, unknown>): string | undefined {
  for (const [k, v] of Object.entries(node)) {
    const nk = normalizeSegment(k);
    if ((nk === 'user name' || nk === 'username') && typeof v === 'string' && v.trim()) return v.trim();
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = findProfileUsername(v as Record<string, unknown>);
      if (inner) return inner;
    }
  }
  return undefined;
}

function isLiveRoomMap(node: Record<string, unknown>, path: string[]): boolean {
  if (classifyPath(path) !== 'live') return false;
  const entries = Object.entries(node);
  return entries.length > 0 && entries.every(([k, v]) => /^\d+$/.test(k) && v !== null && typeof v === 'object' && !Array.isArray(v));
}

export function walkJson(c: Collector, file: string, root: unknown): void {
  const visit = (node: unknown, path: string[], depth: number): void => {
    if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      if (!isRecordArray(node)) return;
      const kind = classifyPath(path);
      const pathStr = path.join(' › ');
      if (kind === 'ignored') return;
      if (kind === null) {
        c.skipped.push({ file, path: pathStr, reason: 'unrecognized' });
        return;
      }
      ingestRecords(c, kind, file, pathStr, node);
      return;
    }

    if (isLiveRoomMap(node as Record<string, unknown>, path)) {
      ingestRecords(c, 'live', file, path.join(' › '), Object.values(node as Record<string, unknown>));
      return;
    }

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const nextPath = [...path, key];
      if (isSensitiveSegment(key)) {
        c.skipped.push({ file, path: nextPath.join(' › '), reason: 'sensitive' });
        continue;
      }
      const nk = normalizeSegment(key);
      if (nk === 'profile' || nk === 'profile information' || nk === 'profile map') {
        if (value && typeof value === 'object' && !c.profileUsername) {
          const u = findProfileUsername(value as Record<string, unknown>);
          if (u) c.profileUsername = u;
        }
        continue;
      }
      visit(value, nextPath, depth + 1);
    }
  };
  visit(root, [], 0);
}

export function parseTxt(c: Collector, file: string, content: string): void {
  const pathSegs = file.split('/').filter(Boolean);
  if (pathSegs.some(isSensitiveSegment)) {
    c.skipped.push({ file, reason: 'sensitive' });
    return;
  }
  const kind = classifyPath(pathSegs);
  if (kind === 'ignored') return;
  if (kind === null) {
    c.skipped.push({ file, reason: 'unrecognized' });
    return;
  }
  const records: Record<string, string>[] = [];
  let cur: Record<string, string> | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (cur && Object.keys(cur).length) records.push(cur);
      cur = null;
      continue;
    }
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (cur && key in cur) {
      records.push(cur);
      cur = null;
    }
    cur ??= {};
    cur[key] = value;
  }
  if (cur && Object.keys(cur).length) records.push(cur);
  if (records.length) ingestRecords(c, kind, file, pathSegs.join(' › '), records);
}
