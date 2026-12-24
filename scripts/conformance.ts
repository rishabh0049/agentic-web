/**
 * Run the hackathon's official Stage 1 check against every local site.
 *
 *   npm run build && npm run conformance
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { chromium } from '@playwright/test';

import { baseUrls, PUBLISHER_INFO, ROOT, SITE_KEYS } from './sites.ts';
import { createStaticServer } from './static-server.ts';

const REPOSITORY = 'https://github.com/cognizant-ai-labs/agentic-web.git';
/** Pinned so that a result can be reproduced. Update on purpose, then run again. */
const COMMIT = '6d14439f0e3c311e83b48ed84ba0fb6fae1d0fb4';
const CHECKOUT = path.join(ROOT, '.cache/agentic-web');

const git = (...args: string[]) => execFileSync('git', ['-C', CHECKOUT, ...args], { stdio: 'inherit' });

async function fetchChecker(): Promise<string> {
  const script = path.join(CHECKOUT, 'conformance/check_site.mjs');
  if (!existsSync(script)) {
    await mkdir(CHECKOUT, { recursive: true });
    git('init', '--quiet');
    git('fetch', '--quiet', '--depth', '1', REPOSITORY, COMMIT);
    git('checkout', '--quiet', 'FETCH_HEAD');
  }
  return script;
}

const script = await fetchChecker();
const urls = baseUrls('local');
const servers = SITE_KEYS.map((key) => {
  const server = createStaticServer(path.join(ROOT, 'dist/local', key));
  server.listen(Number(new URL(urls[key]).port), '127.0.0.1');
  return server;
});

/** A synchronous spawn would stop this process from serving the sites. */
const run = (args: string[]) =>
  new Promise<number>((resolve) => {
    spawn(process.execPath, args, { stdio: 'inherit' }).on('close', (status) => resolve(status ?? 1));
  });

const only = process.argv[2];
let failed = 0;
for (const key of SITE_KEYS) {
  if (only && key !== only) continue;
  console.info(`\n[conformance] ${key}: ${urls[key]}`);
  const code = await run([script, urls[key], '--local-site', '--chrome', chromium.executablePath()]);
  if (code !== 0) failed += 1;
}
// Each publisher must also be callable from the desk's origin.
const partnerCheck = path.join(ROOT, 'vendor/agentify-website/scripts/check_partner.mjs');
for (const info of PUBLISHER_INFO) {
  if (only && info.key !== only) continue;
  console.info(`\n[conformance] partner link to ${info.key}`);
  const origin = new URL(urls.desk).origin;
  if ((await run([partnerCheck, `${urls[info.key]}${info.network}`, '--origin', origin])) !== 0) failed += 1;
}
for (const server of servers) server.close();
process.exitCode = failed > 0 ? 1 : 0;
