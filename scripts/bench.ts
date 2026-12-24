/**
 * Measure what the design documents claim: feed verification time at the size limits and
 * the weight of the built desk. Run with `npm run bench` (builds production first).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { timesFrom } from '../src/kit/cli.ts';
import { generateKeyPair } from '../src/kit/crypto.ts';
import { appendEntry, createFeed, verifyFeed } from '../src/kit/feed.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SIZES = [10, 100, 500];
const RUNS = 20;

const times = timesFrom(new Date(), 180);
const { privateKey } = await generateKeyPair();
let feed = await createFeed({ id: 'bench', name: 'Bench' }, privateKey, times);

console.info('Feed verification (signature, hash chain, replay)');
console.info('entries  file size  median      p95');
for (const size of SIZES) {
  while (feed.entries.length < size) {
    const next = await appendEntry(
      feed,
      {
        type: 'publish',
        noticeId: `notice-${feed.entries.length}`,
        title: 'Closing date',
        statement: 'Applications close on 26 March 2027.',
        kind: 'deadline',
        value: { date: '2027-03-26' },
      },
      privateKey,
      times,
    );
    if (!next.success) throw new Error(next.error);
    feed = next.data;
  }
  const bytes = Buffer.byteLength(`${JSON.stringify(feed, null, 2)}\n`);
  const samples: number[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    const input: unknown = structuredClone(feed);
    const start = performance.now();
    const checked = await verifyFeed(input);
    samples.push(performance.now() - start);
    if (!checked.success) throw new Error(checked.error);
  }
  samples.sort((a, b) => a - b);
  const at = (q: number) => `${(samples[Math.floor(q * (RUNS - 1))] ?? 0).toFixed(1)} ms`;
  console.info(
    `${String(size).padEnd(9)}${`${(bytes / 1024).toFixed(0)} KB`.padEnd(11)}${at(0.5).padEnd(12)}${at(0.95)}`,
  );
}

console.info('\nDesk page weight, production build, gzip');
for (const file of ['app.js', 'styles.css', 'index.html', 'errata-kit.js']) {
  const raw = await readFile(path.join(ROOT, 'dist/production/desk', file));
  console.info(`${file.padEnd(16)}${(gzipSync(raw).byteLength / 1024).toFixed(1)} KB`);
}
