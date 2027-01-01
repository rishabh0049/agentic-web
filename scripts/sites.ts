/** The settings the build, the server and the checks share. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isIsoDate } from '../src/kit/dates.ts';
import type { PartnerSite, PublisherKey, SiteConfig } from '../src/shared/site-config.ts';
import { PUBLISHERS } from './demo-data.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type SiteKey = 'desk' | PublisherKey;
export type EnvName = 'local' | 'production';

export const SITE_KEYS: SiteKey[] = ['desk', 'benefits', 'clinic', 'transit'];

interface SitesFile {
  router: string;
  model: string;
  repositoryUrl: string;
  demoDate: string;
  partners: PartnerSite[];
  environments: Record<EnvName, Record<SiteKey, string>>;
}

export interface PublisherInfo {
  key: PublisherKey;
  name: string;
  network: string;
  /** Prefix of the agent names in this publisher's network. */
  prefix: string;
  tagline: string;
  /** A question and a request to try, listed with the network. */
  sample: string;
  task: string;
}

export const PUBLISHER_INFO: PublisherInfo[] = [
  {
    key: 'benefits',
    name: 'Wrenfield Aging Services',
    network: 'wrenfield_benefits',
    prefix: 'benefits',
    tagline: 'County help for older residents and the people who look after them.',
    sample: 'When do home support grant applications close?',
    task: 'Fill in a home support application for me.',
  },
  {
    key: 'clinic',
    name: 'Cedar Grove Family Clinic',
    network: 'cedar_grove_clinic',
    prefix: 'clinic',
    tagline: 'A neighbourhood family clinic.',
    sample: 'What should we bring to a first visit?',
    task: 'Request a check-up for me.',
  },
  {
    key: 'transit',
    name: 'Wrenfield Dial-a-Ride',
    network: 'wrenfield_dial_a_ride',
    prefix: 'ride',
    tagline: 'Door-to-door rides for older and disabled residents.',
    sample: 'How far ahead must a ride be booked?',
    task: 'Book me a ride to the clinic.',
  },
];

export const DESK_NETWORK = 'errata_care_desk';

export function readSitesFile(): SitesFile {
  return JSON.parse(readFileSync(path.join(ROOT, 'sites.config.json'), 'utf8')) as SitesFile;
}

export function parseEnv(argv: string[]): EnvName {
  const flag = argv.indexOf('--env');
  const value = flag < 0 ? 'local' : argv[flag + 1];
  if (value !== 'local' && value !== 'production') throw new Error('--env must be local or production.');
  return value;
}

/** Each site's address as a base URL that ends in "/". */
export function baseUrls(env: EnvName): Record<SiteKey, string> {
  const urls = readSitesFile().environments[env];
  const out = {} as Record<SiteKey, string>;
  for (const key of SITE_KEYS) {
    const url = new URL(urls[key]);
    const loopback = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !loopback)
      throw new Error(`${key}: a public site address must use https.`);
    out[key] = `${url.href.replace(/\/+$/, '')}/`;
  }
  if (new Set(Object.values(out)).size !== SITE_KEYS.length)
    throw new Error('Every site needs its own address.');
  return out;
}

function demoDate(): string {
  const { demoDate: value } = readSitesFile();
  if (!isIsoDate(value)) throw new Error('demoDate in sites.config.json must be YYYY-MM-DD.');
  return value;
}

function partners(): PartnerSite[] {
  return readSitesFile().partners.map((partner) => {
    if (new URL(partner.url).protocol !== 'https:')
      throw new Error(`${partner.name}: a partner network must use https.`);
    return partner;
  });
}

export function siteConfig(env: EnvName): SiteConfig {
  const urls = baseUrls(env);
  return {
    deskUrl: urls.desk,
    repositoryUrl: readSitesFile().repositoryUrl,
    demoDate: demoDate(),
    partners: partners(),
    publishers: PUBLISHER_INFO.map((p) => {
      const demo = PUBLISHERS.find((d) => d.key === p.key);
      if (!demo) throw new Error(`No demo data for ${p.key}.`);
      return {
        key: p.key,
        name: p.name,
        base: urls[p.key],
        network: p.network,
        noticeIds: demo.notices.map((d) => d.noticeId),
      };
    }),
  };
}
