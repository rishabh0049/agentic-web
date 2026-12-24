import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

import { canonicalize, isPlainObject } from '../../src/kit/canonical.ts';
import {
  fromBase64Url,
  generateKeyPair,
  keyFingerprint,
  publicPart,
  samePublicKey,
  sha256,
  signText,
  toBase64Url,
  verifyText,
} from '../../src/kit/crypto.ts';
import { daysBetween, formatDate, isIsoDate, isIsoDateTime, plural } from '../../src/kit/dates.ts';
import { isSafeText } from '../../src/kit/text.ts';

describe('canonicalize', () => {
  it('ignores the order keys were written in', () => {
    expect(canonicalize({ b: 1, a: { d: [1, 2], c: null } })).toBe('{"a":{"c":null,"d":[1,2]},"b":1}');
  });

  it('gives the same text after a JSON round trip, whatever the value', async () => {
    await fc.assert(
      fc.property(fc.jsonValue({ maxDepth: 4 }), (value) => {
        const copy = JSON.parse(JSON.stringify(value)) as unknown;
        expect(canonicalize(copy)).toBe(canonicalize(value));
      }),
    );
  });

  it.each([undefined, Number.NaN, Infinity, () => 1, 1n, new Date()])('refuses %s', (value) => {
    expect(() => canonicalize({ value })).toThrow();
  });

  it('refuses very deep data instead of overflowing', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 50; i += 1) deep = [deep];
    expect(() => canonicalize(deep)).toThrow();
  });

  it('recognises only plain objects', () => {
    expect(isPlainObject({})).toBe(true);
    for (const value of [null, [], 'a', 1, new Date()]) expect(isPlainObject(value)).toBe(false);
  });
});

describe('crypto', () => {
  it('signs and verifies, and refuses any change', async () => {
    const { privateKey, publicKey } = await generateKeyPair();
    const signature = await signText(privateKey, 'hello');
    await expect(verifyText(publicKey, signature, 'hello')).resolves.toBe(true);
    await expect(verifyText(publicKey, signature, 'hellp')).resolves.toBe(false);
    const other = await generateKeyPair();
    await expect(verifyText(other.publicKey, signature, 'hello')).resolves.toBe(false);
  });

  it('answers false, not an error, for garbage', async () => {
    const { publicKey } = await generateKeyPair();
    await expect(verifyText(publicKey, '!!!', 'hello')).resolves.toBe(false);
    await expect(verifyText({ ...publicKey, x: 'AAAA' }, 'AAAA', 'hello')).resolves.toBe(false);
  });

  it('round trips bytes through base64url', async () => {
    await fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
        expect(Array.from(fromBase64Url(toBase64Url(bytes)) ?? [])).toEqual(Array.from(bytes));
      }),
    );
  });

  it('identifies a key by its public part only', async () => {
    const { privateKey, publicKey } = await generateKeyPair();
    expect(publicPart(privateKey)).toEqual(publicKey);
    expect(publicPart(privateKey)).not.toHaveProperty('d');
    expect(samePublicKey(privateKey, publicKey)).toBe(true);
    await expect(keyFingerprint(privateKey)).resolves.toBe(await keyFingerprint(publicKey));
    await expect(sha256('a')).resolves.toMatch(/^sha256-[A-Za-z0-9_-]{43}$/);
  });
});

describe('dates', () => {
  it('accepts only real calendar dates', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    for (const value of ['2027-02-29', '2027-13-01', '2027-1-1', 'tomorrow', '', 5, null]) {
      expect(isIsoDate(value)).toBe(false);
    }
  });

  it('accepts only full timestamps', () => {
    expect(isIsoDateTime('2027-01-01T00:00:00.000Z')).toBe(true);
    for (const value of ['2027-01-01', '2027-01-01T00:00:00', 'x', 1])
      expect(isIsoDateTime(value)).toBe(false);
  });

  it('counts days across month, year and leap boundaries', () => {
    expect(daysBetween('2027-12-31', '2028-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2027-03-10', '2027-03-01')).toBe(-9);
  });

  it('formats for people', () => {
    expect(formatDate('2027-03-05')).toBe('5 Mar 2027');
    expect(formatDate('2027-03-05T23:59:00.000Z')).toBe('5 Mar 2027');
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(2, 'day')).toBe('2 days');
  });
});

describe('isSafeText', () => {
  it('accepts ordinary text in any script', () => {
    for (const text of ['Hello', 'मंगलवार', 'مرحبا', '👩‍👧 family']) expect(isSafeText(text, 100)).toBe(true);
  });

  it('refuses hidden, direction-changing and control characters', () => {
    for (const code of [0x00, 0x07, 0x200b, 0x202e, 0x2066, 0xfeff, 0xe0041]) {
      expect(isSafeText(`a${String.fromCodePoint(code)}b`, 100)).toBe(false);
    }
  });

  it('refuses empty, blank, long and non-text values', () => {
    for (const value of ['', '   ', 'x'.repeat(11), 5, null]) expect(isSafeText(value, 10)).toBe(false);
  });
});
