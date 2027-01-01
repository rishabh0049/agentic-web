/** What must never leave the browser or be trusted, and a demo that does not expire. */
import { describe, expect, it, vi } from 'vitest';

import { headerRules, headersFor, parseHeaders, renderHeaders } from '../../scripts/headers.ts';
import { PUBLISHERS } from '../../scripts/demo-data.ts';
import { makeHooks, REVIEWABLE_CHARACTERS } from '../../sites/desk/src/assistant-hooks.ts';
import { CareDesk, DEMO_STEPS } from '../../sites/desk/src/care-desk.ts';
import { emptyRecord, isCareRecord, memoryStorage, RecordStore } from '../../sites/desk/src/care-store.ts';
import { daysBetween, shiftDays } from '../../src/kit/dates.ts';
import { isSafeText } from '../../src/kit/text.ts';
import { ConsentGate } from '../../src/shared/consent.ts';
import { linkDestination } from '../../src/shared/link-hosts.ts';
import { findPrivateContent } from '../../src/shared/egress-guard.ts';
import { demoClock, demoDay } from '../../src/shared/demo-calendar.ts';
import type { ConsentInfo } from '../../src/shared/runtime-types.ts';
import sitesFile from '../../sites.config.json' with { type: 'json' };
import { CONFIG, demoWorld, makeDesk } from './desk-fixture.ts';
import { deadline, makeFeed, newKey } from './helpers.ts';

function hooksFor(terms: string[]) {
  const notify = vi.fn();
  const hooks = makeHooks({
    desk: { privateTerms: () => terms } as unknown as CareDesk,
    consent: new ConsentGate(() => Promise.resolve('deny'), 'https://desk.example'),
    config: CONFIG,
    ownOrigin: 'https://desk.example',
    notify,
    confirm: () => Promise.resolve(false),
    runtimeReview: () => Promise.resolve(false),
    runtimeConsent: () => Promise.resolve('decline'),
  });
  return { hooks, notify };
}

const ask = (requestText: string): ConsentInfo => ({
  kind: 'network',
  peerLabel: 'Wrenfield',
  peerOrigin: 'benefits.example',
  requestText,
});

describe('nothing leaves that the visitor could not read', () => {
  it('refuses a request longer than the consent card shows', () => {
    const { hooks, notify } = hooksFor([]);
    expect(hooks.screen(ask('x'.repeat(REVIEWABLE_CHARACTERS)))).toBe(true);
    expect(hooks.screen(ask('x'.repeat(REVIEWABLE_CHARACTERS + 1)))).toBe(false);
    expect(notify).toHaveBeenCalledOnce();
  });

  // Text a person cannot see can still carry a name to the other site, spelled in code points.
  const tags = (text: string) =>
    Array.from(text, (c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');

  it.each([
    ['tag characters', `How far ahead?${tags('Asha a@x.io')}`],
    ['zero-width bits', 'How far ahead?\u200b\u200c\u200b\u200c'],
    ['a direction override', 'How far \u202eahead?'],
    ['variation selectors', 'How far ahead?\ufe01\u{e0100}'],
  ])('refuses text hidden as %s', (_, request) => {
    const { hooks, notify } = hooksFor([]);
    expect(hooks.screen(ask(request))).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('could not be seen'));
  });
});

describe('the desk goes one hop and no further', () => {
  it('lets a request through to a partner it names', () => {
    const { hooks, notify } = hooksFor([]);
    expect(hooks.screen({ ...ask('Any walker recalls?'), peerOrigin: 'recalls.example' })).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  // A partner's agents may name sites of their own, which this visitor never agreed to.
  it('refuses a site it does not name, whoever asks for it', () => {
    const { hooks, notify } = hooksFor([]);
    expect(hooks.screen({ ...ask('Any walker recalls?'), peerOrigin: 'third.example' })).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('only the sites it names'));
  });
});

describe('a link says where it really goes', () => {
  const at = (href: string) => linkDestination(new URL(href), 'https://desk.example');

  it('names the host of another site, and nothing for this one', () => {
    expect(at('https://elsewhere.example/a?b=1')).toBe('elsewhere.example');
    expect(at('https://desk.example/publish.html')).toBeNull();
  });

  it('names the address a mail or call link would use', () => {
    expect(at('mailto:who@elsewhere.example')).toBe('who@elsewhere.example');
    expect(at('tel:5550142')).toBe('5550142');
    expect(at('mailto:who@elsewhere.example?body=the%20plan')).toBe(
      'who@elsewhere.example, with a prepared message',
    );
    expect(at('data:text/plain,hello')).toBe('data:');
  });
});

describe('private details in disguise', () => {
  it.each([
    ['en dashes', 'Call 555\u2013014\u20132233'],
    ['non-breaking hyphen', 'Call 555\u20110142'],
    ['slashes', 'Call 555/014/2233'],
    ['spaced dashes', 'Call 555 - 014 - 2233'],
    ['full-width digits', 'Call \uff15\uff15\uff15-\uff10\uff11\uff14\uff12'],
    ['full-width at sign', 'Write to a\uff20b.example'],
    ['zero-width joiner in a name', 'Can As\u200dha apply?'],
    ['soft hyphen in a name', 'Can As\u00adha apply?'],
    ['escaped line break before a name', '{"note":"first\\nAsha"}'],
  ])('finds %s', (_label, text) => {
    expect(findPrivateContent(text, ['Asha'])).not.toEqual([]);
  });

  it('matches a name however its accents are encoded', () => {
    expect(findPrivateContent('Is Rene\u0301e eligible?', ['Ren\u00e9e'])).not.toEqual([]);
  });

  it('stays quick on a very long unbroken string', () => {
    const start = performance.now();
    findPrivateContent(`${'a'.repeat(100_000)}@${'.'.repeat(100_000)}`, ['Asha']);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('a followed site cannot pose as another', () => {
  it('leads with its real address and collapses padding', async () => {
    const world = await demoWorld();
    const key = await newKey();
    const feed = await makeFeed('evil', key, deadline('2027-05-01'));
    const { createFeed, appendEntry } = await import('../../src/kit/feed.ts');
    const times = { issuedAt: feed.issuedAt, validUntil: feed.validUntil };
    const posing = await createFeed(
      { id: 'evil', name: `Wrenfield Aging Services${'\u00a0'.repeat(40)}(official)` },
      key,
      times,
    );
    const signed = await appendEntry(posing, { type: 'publish', ...deadline('2027-05-01') }, key, times);
    if (!signed.success) throw new Error(signed.error);
    world.web.files['https://evil.example/errata.json'] = signed.data;
    const followed = await makeDesk(world).desk.followSite('https://evil.example/');
    expect(followed.success && followed.data.name).toBe(
      'evil.example (calls itself "Wrenfield Aging Services (official)")',
    );
  });
});

describe('hidden text in a notice', () => {
  it.each(['\u00ad', '\u061c', '\u2028', '\u206a', '\u3164', '\ufe00', '\ufff9', '\u{e0041}', '\u{e0101}'])(
    'is refused: %j',
    (hidden) => {
      expect(isSafeText(`Closes${hidden}today`, 100)).toBe(false);
    },
  );

  it('still allows emoji and joiners that languages need', () => {
    expect(isSafeText('Bring \u2764\ufe0f and \u{1f469}\u200d\u2695\ufe0f', 100)).toBe(true);
  });
});

describe('deleting the record', () => {
  it('tells others to forget the choices they hold', async () => {
    const { desk } = makeDesk(await demoWorld());
    const erased = vi.fn();
    desk.onErase(erased);
    await desk.startDemo();
    expect(erased).not.toHaveBeenCalled();
    desk.reset();
    expect(erased).toHaveBeenCalledOnce();
  });
});

describe('a tampered record is set aside, not shown', () => {
  it.each([
    { followed: [{ key: 'k', name: 'n', base: 'x' }] },
    { followed: [{ key: 'k', name: 'n', base: 'javascript:alert(1)' }] },
    { lastCheck: { checkedAt: '', results: {}, problems: [null], stale: [] } },
    { lastCheck: { checkedAt: '', results: {}, problems: [], stale: [{}] } },
  ])('%j', (change) => {
    expect(isCareRecord({ ...emptyRecord(), ...change })).toBe(false);
  });
});

describe('only the bridge may be framed', () => {
  const rules = parseHeaders(renderHeaders(headerRules({ publicFiles: [], frameSources: [] })));
  const csp = (path: string) => headersFor(rules, path)['Content-Security-Policy'];

  it.each(['/', '/index.html', '/%69ndex.html', '//index.html', '/anything'])('denies %s', (path) => {
    expect(csp(path)).toContain("frame-ancestors 'none'");
  });

  it('allows the bridge page, with the rest of the policy intact', () => {
    expect(csp('/bridge/action-bridge.html')).not.toContain('frame-ancestors');
    expect(csp('/bridge/action-bridge.html')).toContain("script-src 'self'");
  });
});

describe('the demo outlives its dates', () => {
  it('has a calendar that agrees with the signed feeds and the planned steps', () => {
    const { demoDate } = sitesFile;
    const later = demoDay(demoDate, 'week-later');
    expect(later).toBe(shiftDays(demoDate, 7));
    for (const step of DEMO_STEPS) expect(daysBetween(later, step.actOn ?? later)).toBeGreaterThanOrEqual(0);
    expect(PUBLISHERS).toHaveLength(3);
  });

  it('runs the whole story years later', async () => {
    const world = await demoWorld();
    const desk = new CareDesk({
      config: CONFIG,
      consent: new ConsentGate(() => Promise.resolve('session'), 'https://desk.example'),
      fetchJson: world.web.fetcher,
      store: new RecordStore(memoryStorage()),
      now: () => new Date('2031-06-01T00:00:00Z'),
    });
    expect(await desk.startDemo()).toMatchObject({ success: true });
    desk.advanceWeek();
    await desk.checkForCorrections();
    const statuses = desk.getState().steps.map((s) => desk.getState().lastCheck?.results[s.id]?.status);
    expect(statuses).toEqual(['action-needed', 'still-ok', 'unchanged']);
    const broken = desk.getState().steps[0]!;
    expect(await desk.updateStep(broken.id, { actOn: '2027-03-05' })).toMatchObject({ success: true });
    expect(demoClock(CONFIG.demoDate, 'now').toISOString()).toBe('2026-12-20T12:00:00.000Z');
  });
});
