/**
 * Write the three demo publishers' signed feeds.
 *
 *   errata.json             what each publisher says today
 *   errata.week-later.json  the same log after corrections (the demo's time jump)
 *   errata.forged.json      an edited copy that must be refused
 *
 * Existing feeds are kept, because readers pin the signing key. Use --force to replace them.
 */
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readKey, timesFrom, writeJson, writeKey } from '../src/kit/cli.ts';
import { appendEntry, createFeed } from '../src/kit/feed.ts';
import type { Feed, EntryBody } from '../src/kit/types.ts';
import { PUBLISHERS, type DemoPublisher } from './demo-data.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ISSUED = new Date('2026-12-20T09:00:00.000Z');
const CORRECTED = new Date('2026-12-21T09:00:00.000Z');
const VALID_DAYS = 200;

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

async function extend(
  feed: Feed,
  bodies: Exclude<EntryBody, { type: 'rotate-key' }>[],
  key: Parameters<typeof appendEntry>[2],
  at: Date,
) {
  let current = feed;
  for (const body of bodies) {
    const next = await appendEntry(current, body, key, timesFrom(at, VALID_DAYS));
    if (!next.success) throw new Error(`[seed] ${feed.publisher.id}: ${next.error}`);
    current = next.data;
  }
  return current;
}

async function seed(publisher: DemoPublisher, force: boolean): Promise<void> {
  const folder = path.join(ROOT, 'sites/publisher/feeds', publisher.key);
  if (!force && (await exists(path.join(folder, 'errata.json')))) {
    console.info(`[seed] ${publisher.key}: feeds exist, kept`);
    return;
  }
  const keyFile = path.join(ROOT, '.keys', `${publisher.key}.json`);
  const key = (await exists(keyFile)) ? await readKey(keyFile) : await writeKey(keyFile);

  const empty = await createFeed(
    { id: publisher.id, name: publisher.name },
    key,
    timesFrom(ISSUED, VALID_DAYS),
  );
  const today = await extend(
    empty,
    publisher.notices.map((notice) => ({ type: 'publish', ...notice })),
    key,
    ISSUED,
  );
  const later = await extend(
    today,
    publisher.corrections.map((change) => ({ type: 'correct', ...change })),
    key,
    CORRECTED,
  );

  // The forged copy changes one value after signing, which verification must catch.
  const forged = structuredClone(today);
  const target = forged.entries[0];
  if (target?.type === 'publish') target.statement = `${target.statement} (edited by someone else)`;

  await writeJson(path.join(folder, 'errata.json'), today);
  await writeJson(path.join(folder, 'errata.week-later.json'), later);
  await writeJson(path.join(folder, 'errata.forged.json'), forged);
  console.info(
    `[seed] ${publisher.key}: wrote ${today.entries.length} notices and ${publisher.corrections.length} corrections`,
  );
}

for (const publisher of PUBLISHERS) await seed(publisher, process.argv.includes('--force'));
