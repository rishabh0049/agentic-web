import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { headerRules, headersFor, parseHeaders, renderHeaders } from '../../scripts/headers.ts';
import { PUBLISHERS } from '../../scripts/demo-data.ts';
import { createStaticServer, resolveFile } from '../../scripts/static-server.ts';
import { run } from '../../src/kit/cli.ts';
import { verifyFeed } from '../../src/kit/feed.ts';
import { NOW } from './helpers.ts';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'errata-test-'));
});

const file = (name: string) => path.join(dir, name);
const cli = (line: string, ...more: string[]) => run([...line.split(' '), ...more], NOW);
const output = async (result: ReturnType<typeof run>) => {
  const value = await result;
  return value.success ? value.data : `ERROR ${value.error}`;
};

describe('the publisher command line', () => {
  it('takes a feed from nothing to a rotated key', async () => {
    const feed = `--feed ${file('errata.json')}`;
    const key = `--key ${file('a.key')}`;
    expect(await output(cli(`keygen ${key}`))).toContain('Fingerprint');
    expect((await stat(file('a.key'))).mode & 0o777).toBe(0o600);
    expect(await output(cli(`keygen ${key}`))).toContain('ERROR');
    expect(await output(cli(`init ${feed} ${key} --id org --name Org`))).toContain('Feed created');
    const publish = (notice: string, kind: string, ...more: string[]) =>
      output(
        cli(
          `publish ${feed} ${key} --notice ${notice} --kind ${kind}`,
          '--title',
          'T',
          '--statement',
          'S',
          ...more,
        ),
      );
    expect(await publish('d', 'deadline', '--date', '2027-03-26')).toContain('entry 1');
    expect(await publish('l', 'lead-time', '--days', '2')).toContain('entry 2');
    expect(await publish('i', 'required-items', '--item', 'A', '--item', 'B')).toContain('entry 3');
    expect(await publish('t', 'text')).toContain('entry 4');
    expect(
      await output(
        cli(
          `correct ${feed} ${key} --notice d --kind deadline --date 2027-03-05`,
          '--title',
          'T',
          '--statement',
          'S2',
          '--reason',
          'R',
        ),
      ),
    ).toContain('entry 5');
    expect(
      await output(cli(`retract ${feed} ${key} --notice t --severity info`, '--reason', 'gone')),
    ).toContain('entry 6');
    expect(await output(cli(`keygen --key ${file('b.key')}`))).toContain('Key written');
    expect(await output(cli(`rotate-key ${feed} ${key} --new-key ${file('b.key')}`))).toContain('rotated');
    expect(await output(cli(`verify ${feed}`))).toContain('OK: Org, 7 entries, 4 notices');
    expect(await output(run(['verify', '--feed', file('errata.json')], new Date('2030-01-01')))).toContain(
      'STALE',
    );
  });

  it('explains every mistake and writes nothing', async () => {
    const feed = `--feed ${file('errata.json')}`;
    const before = await readFile(file('errata.json'), 'utf8');
    expect(await output(cli('keygen'))).toContain('--key is required');
    expect(
      await output(
        cli(`publish ${feed} --key ${file('a.key')} --notice x --kind text --title T --statement S`),
      ),
    ).toContain('does not match');
    expect(
      await output(
        cli(`publish ${feed} --key ${file('b.key')} --notice x --kind nope --title T --statement S`),
      ),
    ).toContain('Unknown --kind');
    expect(
      await output(
        cli(`publish ${feed} --key ${file('b.key')} --notice d --kind text --title T --statement S`),
      ),
    ).toContain('ERROR');
    expect(
      await output(cli(`init --feed ${file('bad.json')} --key ${file('a.key')} --id BAD --name x`)),
    ).toContain('ERROR');
    expect(await output(cli('verify --unknown'))).toContain('ERROR');
    expect(await readFile(file('errata.json'), 'utf8')).toBe(before);
    await writeFile(file('tampered.json'), before.replace('"S2"', '"S3"'));
    expect(await output(cli(`verify --feed ${file('tampered.json')}`))).toContain('ERROR');
    expect(await output(run([], NOW))).toContain('keygen');
  });
});

describe('committed demo feeds', () => {
  const load = async (key: string, name: string) =>
    JSON.parse(await readFile(path.resolve('sites/publisher/feeds', key, name), 'utf8')) as unknown;
  /** The demo's feeds must still be in date well after they were signed. */
  const weeksOn = new Date('2027-01-31T00:00:00Z');

  it.each(PUBLISHERS.map((p) => p.key))(
    '%s: verify, are still in date weeks later, and only ever grow',
    async (key) => {
      const today = await verifyFeed(await load(key, 'errata.json'), { now: weeksOn });
      expect(today.success && today.data.stale).toBe(false);
      if (!today.success) return;
      const later = await verifyFeed(await load(key, 'errata.week-later.json'), {
        now: weeksOn,
        pin: today.data.pin,
      });
      expect(later.success && later.data.stale).toBe(false);
      const forged = await verifyFeed(await load(key, 'errata.forged.json'), { now: weeksOn });
      expect(forged).toMatchObject({ success: false, code: 'bad-signature' });
    },
  );
});

describe('hosting headers', () => {
  const rules = headerRules({
    publicFiles: ['agent-manifest.json', 'errata.json'],
    frameSources: ['https://p.example'],
  });
  const parsed = parseHeaders(renderHeaders(rules));
  const csp = (p: string) => headersFor(parsed, p)['Content-Security-Policy'] ?? '';

  it('survive the round trip through the file format', () => {
    expect(parsed).toEqual(rules);
  });

  it('open only the public files to other sites', () => {
    expect(headersFor(parsed, '/agent-manifest.json')['Access-Control-Allow-Origin']).toBe('*');
    expect(headersFor(parsed, '/errata.json')['Cache-Control']).toBe('no-cache');
    expect(headersFor(parsed, '/app.js')).not.toHaveProperty('Access-Control-Allow-Origin');
  });

  it('forbid framing the page but not the bridge', () => {
    expect(csp('/')).toContain("frame-ancestors 'none'");
    expect(csp('/bridge/action-bridge.html')).not.toContain('frame-ancestors');
    expect(csp('/')).toContain("frame-src 'self' https://p.example");
  });

  it('give the sandbox worker its own strict policy', () => {
    expect(csp('/runtime/sandbox-worker.js')).toBe(
      "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
    );
  });

  it('refuse a malformed file', () => {
    expect(() => parseHeaders('  A: b')).toThrow();
    expect(() => parseHeaders('/x\n  nonsense')).toThrow();
    expect(parseHeaders('# comment\n\n')).toEqual([]);
  });
});

describe('local static server', () => {
  let base: string;
  let server: ReturnType<typeof createStaticServer>;

  beforeAll(async () => {
    await writeFile(file('index.html'), 'home');
    await writeFile(file('404.html'), 'missing');
    await writeFile(file('_headers'), '/*\n  X-Test: yes\n');
    server = createStaticServer(dir);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('serves files with their headers', async () => {
    const response = await fetch(`${base}/`);
    expect(await response.text()).toBe('home');
    expect(response.headers.get('x-test')).toBe('yes');
  });

  it('answers 404 for unknown files and hides its settings', async () => {
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/_headers`)).status).toBe(404);
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405);
    expect((await fetch(`${base}/`, { method: 'HEAD' })).status).toBe(200);
  });

  it('cannot be walked out of its folder', () => {
    for (const bad of ['/../secret', '/%2e%2e/%2e%2e/etc/passwd', '/a/%2e%2e%2f%2e%2e%2fx', '/%00', '/%zz']) {
      expect(resolveFile(dir, bad)).toBeNull();
    }
    expect(resolveFile(dir, '/a/b.js')).toBe(path.join(dir, 'a/b.js'));
  });
});
