import { mkdirSync, writeFileSync } from 'node:fs';
import { buildSampleZip } from '../tests/fixtures/generate';

mkdirSync('archives', { recursive: true });
for (const shape of ['legacy', 'current'] as const) {
  const path = `archives/sample-${shape}.zip`;
  writeFileSync(path, buildSampleZip({ shape, watchCount: 6000 }));
  console.log(`Wrote ${path}`);
}
