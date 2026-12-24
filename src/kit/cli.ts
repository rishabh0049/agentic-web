/** errata: the publisher's command line. Run `npm run errata -- help`. */
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { generateKeyPair, keyFingerprint, type PrivateKeyJwk } from './crypto.ts';
import { feedCalendar } from './calendar.ts';
import { appendEntry, createFeed, refreshFeed, rotateKey, verifyFeed, type FeedTimes } from './feed.ts';
import { fail, ok, type Result } from './result.ts';
import type { Feed, NoticeContent, NoticeDraft, Severity } from './types.ts';

export const HELP = `errata: publish notices that can be corrected.

  keygen      --key FILE
  init        --feed FILE --key FILE --id ID --name NAME
  publish     --feed FILE --key FILE --notice ID --title T --statement S --kind K [value]
  correct     same as publish, plus --reason R [--severity info|important|urgent]
  retract     --feed FILE --key FILE --notice ID --reason R [--severity ...]
  rotate-key  --feed FILE --key OLD_FILE --new-key NEW_FILE
  sign        --feed FILE --key FILE   (renew the validity, change nothing else)
  verify      --feed FILE

Value by kind: --kind deadline --date YYYY-MM-DD | --kind lead-time --days N |
               --kind required-items --item A --item B | --kind text
Feeds are valid for --valid-days (default 180). Keep key files private and out of git.`;

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function writeJson(file: string, value: unknown, flag: 'w' | 'wx' = 'w'): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { flag });
}

/** Create a key file readable by its owner only. Never overwrites an existing key. */
export async function writeKey(file: string): Promise<PrivateKeyJwk> {
  const { privateKey } = await generateKeyPair();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(privateKey)}\n`, { flag: 'wx', mode: 0o600 });
  await chmod(file, 0o600);
  return privateKey;
}

export async function readKey(file: string): Promise<PrivateKeyJwk> {
  return (await readJson(file)) as PrivateKeyJwk;
}

export function timesFrom(now: Date, validDays: number): FeedTimes {
  return {
    issuedAt: now.toISOString(),
    validUntil: new Date(now.getTime() + validDays * 86_400_000).toISOString(),
  };
}

interface Options {
  feed?: string;
  key?: string;
  'new-key'?: string;
  id?: string;
  name?: string;
  notice?: string;
  title?: string;
  statement?: string;
  kind?: string;
  date?: string;
  days?: string;
  item?: string[];
  reason?: string;
  severity?: string;
  'valid-days'?: string;
}

function need(options: Options, name: keyof Options): string {
  const value = options[name];
  if (typeof value !== 'string' || value === '') throw new Error(`--${name} is required.`);
  return value;
}

function wholeNumber(value: string, name: string, least: number): number {
  const number = Number(value);
  if (!/^\d+$/.test(value.trim()) || number < least) {
    throw new Error(`--${name} must be a whole number of at least ${least}.`);
  }
  return number;
}

function content(options: Options): NoticeContent {
  const kind = need(options, 'kind');
  if (kind === 'deadline') return { kind, value: { date: need(options, 'date') } };
  if (kind === 'lead-time') return { kind, value: { days: wholeNumber(need(options, 'days'), 'days', 0) } };
  if (kind === 'required-items') return { kind, value: { items: options.item ?? [] } };
  if (kind === 'text') return { kind, value: {} };
  throw new Error(`Unknown --kind "${kind}".`);
}

export const calendarPath = (feedFile: string) => `${feedFile.replace(/\.json$/i, '')}.ics`;

/** Write a signed feed and the calendar made from it. */
async function writeFeed(file: string, feed: Feed, flag: 'w' | 'wx' = 'w'): Promise<void> {
  const checked = await verifyFeed(feed);
  if (!checked.success) throw new Error(checked.error);
  await writeJson(file, feed, flag);
  await writeFile(calendarPath(file), feedCalendar(checked.data));
}

async function loadVerified(file: string): Promise<Feed> {
  const feed = await readJson(file);
  const checked = await verifyFeed(feed);
  if (!checked.success) throw new Error(checked.error);
  return feed as Feed;
}

async function execute(command: string, options: Options, now: Date): Promise<string> {
  const times = timesFrom(now, wholeNumber(options['valid-days'] ?? '180', 'valid-days', 1));
  switch (command) {
    case 'keygen': {
      const key = await writeKey(need(options, 'key'));
      return `Key written. Fingerprint: ${await keyFingerprint(key)}`;
    }
    case 'init': {
      const publisher = { id: need(options, 'id'), name: need(options, 'name') };
      const feed = await createFeed(publisher, await readKey(need(options, 'key')), times);
      // Replacing a live feed would look like a rollback to everyone who has read it.
      await writeFeed(need(options, 'feed'), feed, 'wx');
      return 'Feed created. Host it as errata.json next to your site.';
    }
    case 'publish':
    case 'correct':
    case 'retract': {
      const file = need(options, 'feed');
      const feed = await loadVerified(file);
      const change = {
        reason: command === 'publish' ? '' : need(options, 'reason'),
        severity: (options.severity ?? 'important') as Severity,
      };
      const noticeId = need(options, 'notice');
      let body;
      if (command === 'retract') {
        body = { type: 'retract' as const, noticeId, ...change };
      } else {
        const draft: NoticeDraft = {
          noticeId,
          title: need(options, 'title'),
          statement: need(options, 'statement'),
          ...content(options),
        };
        body =
          command === 'publish'
            ? { type: 'publish' as const, ...draft }
            : { type: 'correct' as const, ...draft, ...change };
      }
      const next = await appendEntry(feed, body, await readKey(need(options, 'key')), times);
      if (!next.success) throw new Error(next.error);
      await writeFeed(file, next.data);
      return `Signed entry ${next.data.entries.length}. Upload ${path.basename(file)} and ${path.basename(calendarPath(file))} to publish it.`;
    }
    case 'rotate-key': {
      const file = need(options, 'feed');
      const next = await rotateKey(
        await loadVerified(file),
        await readKey(need(options, 'key')),
        await readKey(need(options, 'new-key')),
        times,
      );
      if (!next.success) throw new Error(next.error);
      await writeFeed(file, next.data);
      return 'Key rotated. Sign future entries with the new key.';
    }
    case 'sign': {
      const file = need(options, 'feed');
      const next = await refreshFeed(await loadVerified(file), await readKey(need(options, 'key')), times);
      if (!next.success) throw new Error(next.error);
      await writeFeed(file, next.data);
      return `Signed again, valid until ${next.data.validUntil}.`;
    }
    case 'verify': {
      const checked = await verifyFeed(await readJson(need(options, 'feed')), { now });
      if (!checked.success) throw new Error(checked.error);
      const { publisher, entries, notices, stale, keyFingerprint: fingerprint } = checked.data;
      return `OK: ${publisher.name}, ${entries.length} entries, ${notices.length} notices${stale ? ', STALE' : ''}. Key ${fingerprint}`;
    }
    case 'help':
    case '--help':
      return HELP;
    default:
      throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  }
}

export async function run(argv: string[], now = new Date()): Promise<Result<string, 'usage'>> {
  try {
    const [command = 'help', ...rest] = argv;
    const text = { type: 'string' } as const;
    const { values } = parseArgs({
      args: rest,
      options: {
        feed: text,
        key: text,
        'new-key': text,
        id: text,
        name: text,
        notice: text,
        title: text,
        statement: text,
        kind: text,
        date: text,
        days: text,
        item: { type: 'string', multiple: true },
        reason: text,
        severity: text,
        'valid-days': text,
      },
    });
    return ok(await execute(command, values, now));
  } catch (error) {
    return fail('usage', error instanceof Error ? error.message : String(error));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await run(process.argv.slice(2));
  if (result.success) console.info(result.data);
  else {
    console.error(result.error);
    process.exitCode = 1;
  }
}
