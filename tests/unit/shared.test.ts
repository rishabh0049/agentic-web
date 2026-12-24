import { describe, expect, it, vi } from 'vitest';

import { ConsentGate, type ConsentAnswer } from '../../src/shared/consent.ts';
import { findPrivateContent } from '../../src/shared/egress-guard.ts';
import { errorText, logError } from '../../src/shared/logger.ts';
import { fetchJson, parseSiteBase } from '../../src/shared/safe-fetch.ts';

const site = { origin: 'https://a.example', name: 'A' };
const own = 'https://desk.example';
const gate = (...answers: ConsentAnswer[]) => {
  const ask = vi.fn(() => Promise.resolve(answers.shift() ?? 'deny'));
  return { ask, consent: new ConsentGate(ask, own) };
};

describe('ConsentGate', () => {
  it('never asks about this site, and asks once about several targets', async () => {
    const { ask, consent } = gate('once');
    await expect(consent.approve([{ origin: own, name: 'me' }], 'x')).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
    await expect(
      consent.approve([site, site, { origin: 'https://b.example', name: 'B' }], 'read'),
    ).resolves.toBe(true);
    expect(ask).toHaveBeenCalledExactlyOnceWith([site, { origin: 'https://b.example', name: 'B' }], 'read');
  });

  it('remembers "session" until forgotten, and never remembers "once" or "deny"', async () => {
    const { ask, consent } = gate('session', 'once', 'deny');
    await consent.approve([site], 'x');
    await expect(consent.approve([site], 'x')).resolves.toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    consent.forget();
    await consent.approve([site], 'x');
    await expect(consent.approve([site], 'x')).resolves.toBe(false);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('spends a one-time grant on exactly one contact', async () => {
    const { ask, consent } = gate();
    consent.grantOnce(site.origin);
    await expect(consent.approve([site], 'x')).resolves.toBe(true);
    await expect(consent.approve([site], 'x')).resolves.toBe(false);
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe('findPrivateContent', () => {
  const terms = ['Asha Rao', '  '];

  it.each([
    ['the whole name', 'Book for Asha Rao'],
    ['part of the name, in any case', 'ride for ASHA please'],
    ['a possessive', "Asha's appointment"],
    ['an email address', 'write to a.b@mail.example'],
    ['a phone number', 'call +91 98765-43210'],
  ])('finds %s', (_name, text) => {
    expect(findPrivateContent(text, terms)).not.toEqual([]);
  });

  it.each([
    'How far ahead must a ride be booked?',
    'Rides on 2027-03-12 for 2 people, and on 2027-03-19',
    'Is the ashram open?',
    'Order 12345678',
  ])('lets through: %s', (text) => {
    expect(findPrivateContent(text, terms)).toEqual([]);
  });
});

describe('fetchJson', () => {
  const respond = (body: string, init?: ResponseInit) =>
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, init)));
  const get = (fetchImpl: typeof fetch, maxBytes?: number) =>
    fetchJson('https://a.example/x.json', { fetchImpl, ...(maxBytes ? { maxBytes } : {}) });

  it('sends no cookies or referrer and follows no redirect', async () => {
    const fetchImpl = respond('{"a":1}');
    await expect(get(fetchImpl)).resolves.toEqual({ success: true, data: { a: 1 } });
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
    });
  });

  it('names each failure', async () => {
    await expect(get(respond('', { status: 500 }))).resolves.toMatchObject({ code: 'http' });
    await expect(get(respond('<html>'))).resolves.toMatchObject({ code: 'not-json' });
    await expect(get(respond(JSON.stringify('x'.repeat(100))), 10)).resolves.toMatchObject({
      code: 'too-large',
    });
    await expect(get(() => Promise.reject(new TypeError('net')))).resolves.toMatchObject({ code: 'offline' });
    await expect(get(() => Promise.reject(new DOMException('slow', 'TimeoutError')))).resolves.toMatchObject({
      code: 'timeout',
    });
    await expect(get(() => Promise.resolve(new Response(null)))).resolves.toMatchObject({ code: 'not-json' });
  });
});

describe('parseSiteBase', () => {
  it.each([
    ['https://a.example', 'https://a.example/'],
    [' https://a.example/x/index.html?q=1#h ', 'https://a.example/x/'],
    ['https://a.example/x/errata.json', 'https://a.example/x/'],
    ['http://localhost:4000/', 'http://localhost:4000/'],
    ['http://127.0.0.1:4000/y', 'http://127.0.0.1:4000/y/'],
  ])('accepts %s', (input, expected) => {
    expect(parseSiteBase(input)).toEqual({ success: true, data: expected });
  });

  it.each([
    '',
    'a.example',
    'http://a.example',
    'javascript:alert(1)',
    'file:///etc',
    'https://u:p@a.example/',
  ])('refuses %s', (input) => {
    expect(parseSiteBase(input)).toMatchObject({ success: false, code: 'bad-url' });
  });
});

describe('logger', () => {
  it('prefixes the place and keeps context structured', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logError('place', 'what', { a: 1 });
    expect(spy).toHaveBeenCalledWith('[place] what', { a: 1 });
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('plain')).toBe('plain');
  });
});
