/**
 * Build the four static sites into dist/<env>/<site>.
 *
 *   node scripts/build.ts --env local|production
 *
 * Files are overwritten in place and no name carries a hash, so a rebuild leaves nothing stale.
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { build, type BuildOptions, type Plugin } from 'esbuild';

import { SERVICES } from '../sites/publisher/src/services.ts';
import { feedCalendar } from '../src/kit/calendar.ts';
import { verifyFeed } from '../src/kit/feed.ts';
import { headerRules, renderHeaders } from './headers.ts';
import {
  baseUrls,
  DESK_NETWORK,
  parseEnv,
  PUBLISHER_INFO,
  readSitesFile,
  ROOT,
  siteConfig,
  type EnvName,
  type PublisherInfo,
  type SiteKey,
} from './sites.ts';

const VENDOR = path.join(ROOT, 'vendor/agentify-website');
const DESK_ACTIONS = [
  'get_care_record',
  'read_publisher_notices',
  'check_for_corrections',
  'save_notice',
  'add_plan_step',
  'update_plan_step',
  'add_calendar_reminders',
  'forget_everything',
];
/** The reads every publisher offers. Each also has its page read, and a form to fill and send. */
const PUBLISHER_ACTIONS = ['get_page', 'get_notices', 'get_corrections'];
/** The suggestions in each site's assistant panel: a label, and what it sends. */
const CHIPS: Record<SiteKey, [label: string, say: string][]> = {
  desk: [
    ['Fix the broken step', 'Fix the step that no longer works.'],
    ['Ask Dial-a-Ride', 'Ask Dial-a-Ride how far ahead to book.'],
    ['What does my plan rest on?', 'What does my plan rest on?'],
    ['Remind me', 'Remind me before my dates.'],
    ['Any recalls?', 'Ask RecallDesk whether any adult bed rail has been recalled.'],
  ],
  benefits: [
    ['When do applications close?', 'When do home support applications close?'],
    [
      'Apply for meals',
      'Send a home support application for Sam: meals delivered, documents on 15 February.',
    ],
    ['What has changed?', 'Have you corrected anything recently?'],
  ],
  clinic: [
    ['What should I bring?', 'What should we bring to a first visit?'],
    ['Request a check-up', 'Request a check-up for Sam on 15 February in the morning.'],
    ['Repeat prescriptions', 'How far ahead should I ask for a repeat prescription?'],
  ],
  transit: [
    ['How far ahead?', 'How far ahead must a ride be booked?'],
    ['Book a ride', 'Book a ride for Sam from 12 Mill Lane to the clinic on 15 February at 09:00.'],
    ['What has changed?', 'Have you corrected anything recently?'],
  ],
};
const FEEDS = ['errata.json', 'errata.week-later.json', 'errata.forged.json'];
/** The feeds that also get a calendar. The forged one is only there to be refused. */
const CALENDARS = ['errata', 'errata.week-later'];

async function buildCalendars(env: EnvName, info: PublisherInfo, out: string): Promise<void> {
  for (const name of CALENDARS) {
    const file = source('publisher/feeds', info.key, `${name}.json`);
    const feed = await verifyFeed(JSON.parse(await readFile(file, 'utf8')) as unknown);
    if (!feed.success) throw new Error(`[build] ${info.key} ${name}.json: ${feed.error}`);
    const calendar = feedCalendar(feed.data, { name: `${info.name} (demo)`, url: baseUrls(env)[info.key] });
    await writeFile(path.join(out, `${name}.ics`), calendar);
  }
}

interface Network {
  metadata: { description: string; sample_queries: string[] };
  tools: { name: string }[];
}

const source = (...parts: string[]) => path.join(ROOT, 'sites', ...parts);

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function fill(template: string, values: Record<string, string>): string {
  let out = template;
  // A function, so that "$" in a value is not read as a pattern.
  for (const [token, value] of Object.entries(values)) out = out.replaceAll(token, () => value);
  return out;
}

interface Assistant {
  title: string;
  note: string;
  launcher: string;
  chips: [label: string, say: string][];
}

/** A page with the parts every page shares put in. */
async function page(file: string, values: Record<string, string>, assistant?: Assistant): Promise<string> {
  const partial = (name: string) => readFile(source('shared/partials', name), 'utf8');
  const chips = (assistant?.chips ?? [])
    .map(
      ([label, say]) => `<button type="button" data-say="${escapeHtml(say)}">${escapeHtml(label)}</button>`,
    )
    .join('');
  const panel = assistant
    ? fill(await partial('assistant.html'), {
        '{{ASSISTANT_TITLE}}': escapeHtml(assistant.title),
        '{{ASSISTANT_NOTE}}': escapeHtml(assistant.note),
        '{{LAUNCHER}}': escapeHtml(assistant.launcher),
        '<!--CHIPS-->': chips,
      })
    : '';
  return fill(await readFile(file, 'utf8'), {
    '<!--THEME_TOGGLE-->': await partial('theme-toggle.html'),
    '<!--ASSISTANT-->': panel,
    ...values,
  });
}

const writeJson = (file: string, value: unknown) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

/** Point imports of the desk instance at app.js, so all of the page's scripts share one desk. */
const sharedInstance: Plugin = {
  name: 'shared-instance',
  setup(plugin) {
    plugin.onResolve({ filter: /^\.\/instance\.ts$/ }, () => ({ path: './app.js', external: true }));
  },
};

function esbuildOptions(env: EnvName): BuildOptions {
  return {
    bundle: true,
    format: 'esm',
    target: 'es2023',
    platform: 'browser',
    jsx: 'automatic',
    minify: env === 'production',
    legalComments: 'eof',
    logLevel: 'warning',
    define: {
      __SITE_CONFIG__: JSON.stringify(siteConfig(env)),
      'process.env.NODE_ENV': '"production"',
    },
  };
}

async function bundle(env: EnvName, entry: string, outfile: string, plugins: Plugin[] = []): Promise<void> {
  await build({ ...esbuildOptions(env), entryPoints: [entry], outfile, plugins });
}

interface Common {
  networkName: string;
  html: string;
  /** The site's own stylesheets, after the shared ones, and its icon. */
  styles: string[];
  icon: string;
}

async function writeCommon(env: EnvName, out: string, common: Common): Promise<void> {
  const { networkName, html } = common;
  // A classic script, so that it runs before the first paint.
  await build({
    ...esbuildOptions(env),
    format: 'iife',
    entryPoints: [source('shared/theme.ts')],
    outfile: path.join(out, 'theme.js'),
  });
  await cp(path.join(VENDOR, 'runtime'), path.join(out, 'runtime'), { recursive: true });
  const styles = await Promise.all(
    [
      source('shared/base.css'),
      path.join(VENDOR, 'templates/assistant.css'),
      source('shared/assistant-theme.css'),
      ...common.styles,
    ].map((file) => readFile(file, 'utf8')),
  );
  await writeFile(path.join(out, 'styles.css'), styles.join('\n'));
  await cp(common.icon, path.join(out, 'favicon.svg'));
  await cp(path.join(ROOT, 'LICENSE'), path.join(out, 'LICENSE'));
  await writeFile(path.join(out, 'index.html'), html);
  // Without a 404 page some static hosts answer unknown paths with index.html.
  await writeFile(
    path.join(out, '404.html'),
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Not found</title><h1>Not found</h1><p><a href="/">Home</a></p></html>\n',
  );
  await writeJson(path.join(out, 'links.json'), { version: 1, networks: { [networkName]: {} } });
}

async function parseNetwork(text: string): Promise<Network> {
  const url = pathToFileURL(path.join(VENDOR, 'runtime/hocon.js')).href;
  const { parseHocon } = (await import(url)) as { parseHocon: (input: string) => Network };
  return parseHocon(text);
}

interface ManifestInput {
  brand: string;
  networkName: string;
  network: Network;
  agentTools: string[];
  allowedPeers: string[];
  errataFeed?: string;
}

function manifest(input: ManifestInput) {
  const { router } = readSitesFile();
  const { networkName, network } = input;
  const frontMan = network.tools[0]?.name ?? '';
  return {
    brand: input.brand,
    networks: [
      {
        name: networkName,
        front_man: frontMan,
        hocon: `./${networkName}.network.json`,
        description: network.metadata.description,
        tags: ['agentified-website'],
        sample_queries: network.metadata.sample_queries,
      },
    ],
    llm_router: { base_url: router, mock: false, byok_router: router },
    allowed_peers: input.allowedPeers,
    peer_policy: {
      mode: 'closed',
      deny_origins: [],
      note:
        input.allowedPeers.length > 0
          ? 'Only the sites in allowed_peers, after the visitor agrees.'
          : 'This site contacts no other site.',
    },
    agent_mcp: {
      protocol: 'nsdeploy-agent-mcp/v1',
      network: networkName,
      front_man: frontMan,
      available: false,
      reason: 'This is a static bundle; a public MCP facade requires an application host.',
    },
    linking: {
      protocol: 'nsdeploy-link/v1',
      exports: [
        { network: networkName, front_man: frontMan, aliases: [networkName, frontMan], url: networkName },
      ],
      imports: [],
      link_updates: { mode: 'browser-local' },
    },
    deployment: {
      mode: 'static',
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: false,
    },
    actions: {
      version: 1,
      module: './site-actions.js',
      bridge: './bridge/action-bridge.html',
      agentTools: input.agentTools,
    },
    ...(input.errataFeed ? { errata: { feed: input.errataFeed } } : {}),
  };
}

/** Run the official builder, which writes the network JSON, discovery files and bridge. */
function buildNetwork(out: string, networkName: string): void {
  const output = execFileSync(
    process.execPath,
    [
      path.join(VENDOR, 'scripts/build_network.mjs'),
      path.join(out, `${networkName}.hocon`),
      '--manifest',
      path.join(out, 'agent-manifest.json'),
    ],
    { encoding: 'utf8' },
  );
  if (output.includes('WARNING:')) throw new Error(`[build] ${networkName} has warnings:\n${output}`);
}

async function writeHosting(
  out: string,
  networkName: string,
  extra: string[],
  frameSources: string[],
): Promise<void> {
  const publicFiles = [
    'agent-manifest.json',
    `${networkName}.network.json`,
    'links.json',
    'agent-mcp.json',
    '.well-known/nsdeploy.json',
    '.well-known/nsdeploy-agent.json',
    ...extra,
  ];
  await writeFile(path.join(out, '_headers'), renderHeaders(headerRules({ publicFiles, frameSources })));
}

async function buildDesk(env: EnvName, out: string): Promise<void> {
  const config = siteConfig(env);
  await mkdir(out, { recursive: true });

  const networkOf = (p: (typeof config.publishers)[number]) => `${p.base}${p.network}`;
  const [recalls] = config.partners;
  if (!recalls) throw new Error('[build] sites.config.json names no partner for the desk.');
  const recallsSite = new URL('./', recalls.url).href;
  const peers = [...config.publishers.map((p) => p.base), ...config.partners.map((p) => p.url)].map(
    (url) => new URL(url).origin,
  );
  const hocon = fill(await readFile(source('desk/errata_care_desk.hocon'), 'utf8'), {
    __MODEL__: readSitesFile().model,
    __RECALLS_URL__: recalls.url,
    __RECALLS_NAME__: recalls.name,
    __RECALLS_SITE__: recallsSite,
    ...Object.fromEntries(config.publishers.map((p) => [`__${p.key.toUpperCase()}_URL__`, networkOf(p)])),
  });

  const links = config.publishers
    .map((p) => `<a href="${escapeHtml(p.base)}">${escapeHtml(p.name)}</a>`)
    .join(', ');
  const repo = config.repositoryUrl ? ` <a href="${escapeHtml(config.repositoryUrl)}">Source code</a>.` : '';
  const html = await page(
    source('desk/index.html'),
    {
      '<!--PUBLISHER_LINKS-->': links,
      '<!--REPO_LINK-->': repo,
      '<!--PARTNER_LINK-->': `<a href="${escapeHtml(recallsSite)}">${escapeHtml(recalls.name)}</a>`,
    },
    {
      title: 'Ask the assistant',
      note: 'Your messages and the plan data it reads go to the AI provider you choose.',
      launcher: 'Ask the assistant',
      chips: CHIPS.desk,
    },
  );
  const common = {
    styles: [source('desk/theme.css')],
    icon: source('shared/favicon.svg'),
  };
  await writeCommon(env, out, { networkName: DESK_NETWORK, html, ...common });
  await writeFile(path.join(out, `${DESK_NETWORK}.hocon`), hocon);

  await writeFile(path.join(out, 'publish.html'), await page(source('desk/publish.html'), {}));
  await bundle(env, source('desk/src/publish.tsx'), path.join(out, 'publish.js'));
  await bundle(env, source('desk/src/app.tsx'), path.join(out, 'app.js'));
  await bundle(env, source('desk/src/site.ts'), path.join(out, 'site.js'), [sharedInstance]);
  await bundle(env, source('desk/src/site-actions.ts'), path.join(out, 'site-actions.js'), [sharedInstance]);
  await bundle(env, path.join(ROOT, 'src/kit/index.ts'), path.join(out, 'errata-kit.js'));
  // Other sites load this one, so it is served to them like the kit.
  await bundle(env, source('embed/errata-notices.ts'), path.join(out, 'errata-notices.js'));

  await writeJson(
    path.join(out, 'agent-manifest.json'),
    manifest({
      brand: 'Errata Care Desk Assistant',
      networkName: DESK_NETWORK,
      network: await parseNetwork(hocon),
      agentTools: DESK_ACTIONS,
      allowedPeers: peers,
    }),
  );
  buildNetwork(out, DESK_NETWORK);
  await writeHosting(out, DESK_NETWORK, ['errata-kit.js', 'errata-notices.js'], peers);
}

async function buildPublisher(env: EnvName, info: PublisherInfo, out: string): Promise<void> {
  await mkdir(path.join(out, 'bridge'), { recursive: true });
  const service = SERVICES[info.key];
  const hocon = fill(await readFile(source('publisher/network.hocon'), 'utf8'), {
    __NAME__: info.name,
    __SAMPLE__: info.sample,
    __TASK__: info.task,
    __PREFIX__: info.prefix,
    __NOUN__: service.noun,
    __FILL__: service.fill,
    __SEND__: service.send,
    __MODEL__: readSitesFile().model,
  });
  const html = await page(
    source('publisher/pages', `${info.key}.html`),
    {
      '{{NAME}}': escapeHtml(info.name),
      '{{TAGLINE}}': escapeHtml(info.tagline),
      '{{DESK_URL}}': escapeHtml(baseUrls(env).desk),
    },
    {
      title: `Ask ${info.name}`,
      note: 'Your messages and what it reads on this page go to the AI provider you choose.',
      launcher: 'Ask us',
      chips: CHIPS[info.key],
    },
  );
  await writeCommon(env, out, {
    networkName: info.network,
    html,
    styles: [source('publisher/styles/site.css'), source('publisher/styles', `${info.key}.css`)],
    icon: source('publisher/pages', `${info.key}.svg`),
  });
  await writeFile(path.join(out, `${info.network}.hocon`), hocon);
  for (const feed of FEEDS) await cp(source('publisher/feeds', info.key, feed), path.join(out, feed));
  await buildCalendars(env, info, out);

  await bundle(env, source('publisher/src/app.tsx'), path.join(out, 'app.js'));
  await bundle(env, source('publisher/src/site.ts'), path.join(out, 'site.js'), [sharedInstance]);
  await bundle(env, source('publisher/src/site-actions.ts'), path.join(out, 'site-actions.js'), [
    sharedInstance,
  ]);
  // Before buildNetwork, which names the bridge module only when it exists.
  await bundle(env, source('publisher/src/bridge-actions.ts'), path.join(out, 'bridge/bridge-actions.js'));

  await writeJson(
    path.join(out, 'agent-manifest.json'),
    manifest({
      brand: `${info.name} Assistant`,
      networkName: info.network,
      network: await parseNetwork(hocon),
      agentTools: [...PUBLISHER_ACTIONS, service.fill, service.send],
      allowedPeers: [],
      errataFeed: './errata.json',
    }),
  );
  buildNetwork(out, info.network);
  await writeHosting(out, info.network, [...FEEDS, ...CALENDARS.map((name) => `${name}.ics`)], []);
}

export async function buildSites(env: EnvName): Promise<Record<SiteKey, string>> {
  const dir = (key: SiteKey) => path.join(ROOT, 'dist', env, key);
  await buildDesk(env, dir('desk'));
  for (const info of PUBLISHER_INFO) await buildPublisher(env, info, dir(info.key));
  return { desk: dir('desk'), benefits: dir('benefits'), clinic: dir('clinic'), transit: dir('transit') };
}

const env = parseEnv(process.argv.slice(2));
const dirs = await buildSites(env);
console.info(
  `[build] ${env}: ${Object.values(dirs)
    .map((d) => path.relative(ROOT, d))
    .join(', ')}`,
);
