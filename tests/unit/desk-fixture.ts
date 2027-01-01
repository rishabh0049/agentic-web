import { PUBLISHERS } from '../../scripts/demo-data.ts';
import { CareDesk } from '../../sites/desk/src/care-desk.ts';
import { memoryStorage, RecordStore, type StorageLike } from '../../sites/desk/src/care-store.ts';
import type { PrivateKeyJwk } from '../../src/kit/crypto.ts';
import type { Feed } from '../../src/kit/types.ts';
import { ConsentGate, type ConsentAnswer, type ContactTarget } from '../../src/shared/consent.ts';
import type { PublisherKey, SiteConfig } from '../../src/shared/site-config.ts';
import { extend, fakeWeb, makeFeed, newKey, NOW, type Change } from './helpers.ts';

export const BASE: Record<PublisherKey, string> = {
  benefits: 'https://benefits.example/',
  clinic: 'https://clinic.example/',
  transit: 'https://transit.example/',
};

export const CONFIG: SiteConfig = {
  deskUrl: 'https://desk.example/',
  repositoryUrl: '',
  demoDate: '2026-12-20',
  publishers: PUBLISHERS.map((p) => ({
    key: p.key,
    name: p.name,
    base: BASE[p.key],
    network: `net_${p.key}`,
    noticeIds: p.notices.map((n) => n.noticeId),
  })),
  partners: [{ name: 'RecallDesk', url: 'https://recalls.example/recall_desk' }],
};

export interface World {
  keys: Record<string, PrivateKeyJwk>;
  web: ReturnType<typeof fakeWeb>;
}

/** The demo publishers as served files: today, a week later and forged. */
export async function demoWorld(): Promise<World> {
  const keys: Record<string, PrivateKeyJwk> = {};
  const files: Record<string, unknown> = {};
  for (const publisher of PUBLISHERS) {
    const key = await newKey();
    keys[publisher.key] = key;
    const today = await makeFeed(publisher.id, key, ...publisher.notices);
    const later = await extend(
      today,
      key,
      ...publisher.corrections.map((c): Change => ({ type: 'correct', ...c })),
    );
    const forged: Feed = structuredClone(today);
    (forged.entries[0] as { statement: string }).statement = 'Edited.';
    files[`${BASE[publisher.key]}errata.json`] = today;
    files[`${BASE[publisher.key]}errata.week-later.json`] = later;
    files[`${BASE[publisher.key]}errata.forged.json`] = forged;
  }
  return { keys, web: fakeWeb(files) };
}

export function makeDesk(world: World, options: { storage?: StorageLike; answers?: ConsentAnswer[] } = {}) {
  const asked: { targets: ContactTarget[]; purpose: string }[] = [];
  const answers = options.answers;
  const consent = new ConsentGate((targets, purpose) => {
    asked.push({ targets, purpose });
    return Promise.resolve(answers ? (answers.shift() ?? 'deny') : 'session');
  }, 'https://desk.example');
  let id = 0;
  const storage = options.storage ?? memoryStorage();
  const desk = new CareDesk({
    config: CONFIG,
    consent,
    fetchJson: world.web.fetcher,
    store: new RecordStore(storage),
    now: () => NOW,
    newId: () => `step-${(id += 1)}`,
  });
  return { desk, consent, asked, storage };
}
