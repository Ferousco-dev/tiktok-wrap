export type EventKind =
  | 'watch'
  | 'like'
  | 'favorite'
  | 'repost'
  | 'search'
  | 'share'
  | 'comment'
  | 'follow'
  | 'follower'
  | 'post'
  | 'hashtag'
  | 'sound'
  | 'effect'
  | 'live';

export const EVENT_KINDS: readonly EventKind[] = [
  'watch',
  'like',
  'favorite',
  'repost',
  'search',
  'share',
  'comment',
  'follow',
  'follower',
  'post',
  'hashtag',
  'sound',
  'effect',
  'live',
];

export interface ActivityEvent {
  kind: EventKind;
  ts?: number;
  link?: string;
  videoId?: string;
  creator?: string;
  title?: string;
  term?: string;
  text?: string;
  method?: string;
  username?: string;
  hashtag?: string;
  src: number;
}

export interface SourceReport {
  kind: EventKind;
  file: string;
  path: string;
  accepted: number;
  rejected: number;
  rejectReasons: Record<string, number>;
}

export interface SkippedItem {
  file: string;
  path?: string;
  reason: 'sensitive' | 'unsupported-file' | 'unrecognized' | 'duplicate-format' | 'too-large' | 'unsafe-path' | 'unreadable';
}

export type ArchiveWarning = 'no-watch-history' | 'no-searches' | 'no-likes' | 'short-watch-history';

export interface ParseResult {
  events: ActivityEvent[];
  sources: SourceReport[];
  skipped: SkippedItem[];
  warnings: ArchiveWarning[];
  format: 'json' | 'txt' | 'mixed' | 'none';
  profileUsername?: string;
  files: string[];
}

export type ProgressStage =
  | 'reading'
  | 'extracting'
  | 'detecting'
  | 'normalizing'
  | 'enriching'
  | 'classifying'
  | 'analysing'
  | 'interpreting'
  | 'stories'
  | 'done';

export interface ProgressEvent {
  stage: ProgressStage;
  detail: string;
}

export type ProgressFn = (e: ProgressEvent) => void;

export class ArchiveError extends Error {
  constructor(
    public code:
      | 'not-a-zip'
      | 'too-large'
      | 'zip-bomb'
      | 'too-many-files'
      | 'no-activity'
      | 'bad-json'
      | 'unsupported',
    message: string,
  ) {
    super(message);
    this.name = 'ArchiveError';
  }
}
