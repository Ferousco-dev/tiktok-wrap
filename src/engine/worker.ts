import { parseArchive } from './parse/archive';
import { ArchiveError, type ParseResult, type ProgressEvent } from './types';

export type WorkerRequest = { file: File };
export type WorkerResponse =
  | { type: 'progress'; event: ProgressEvent }
  | { type: 'done'; result: ParseResult }
  | { type: 'error'; code: string; message: string };

const post = (msg: WorkerResponse) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  try {
    const bytes = new Uint8Array(await e.data.file.arrayBuffer());
    const result = parseArchive(bytes, e.data.file.name, (event) => post({ type: 'progress', event }));
    post({ type: 'done', result });
  } catch (err) {
    post({
      type: 'error',
      code: err instanceof ArchiveError ? err.code : 'unknown',
      message: err instanceof Error ? err.message : 'Something went wrong while reading the archive.',
    });
  }
};
