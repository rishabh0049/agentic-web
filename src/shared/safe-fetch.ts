import { fail, ok, type Result } from '../kit/result.ts';
import { LIMITS } from '../kit/validate.ts';

export type FetchCode = 'offline' | 'timeout' | 'http' | 'too-large' | 'not-json';
export type JsonFetcher = (url: string) => Promise<Result<unknown, FetchCode>>;

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
}

async function readLimited(response: Response, maxBytes: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Fetch public JSON from another site as untrusted input: no cookies, no referrer, no
 * redirects (a redirect would be a destination the visitor did not approve), no cache (a
 * cached feed could hide a correction), with limits on time and size.
 */
export async function fetchJson(
  url: string,
  options: FetchOptions = {},
): Promise<Result<unknown, FetchCode>> {
  const { timeoutMs = 8000, maxBytes = LIMITS.feedBytes, fetchImpl = fetch } = options;
  try {
    const response = await fetchImpl(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return fail('http', `The site answered with status ${response.status}.`);
    const text = await readLimited(response, maxBytes);
    if (text === null) return fail('too-large', 'The file is larger than allowed.');
    try {
      return ok(JSON.parse(text) as unknown);
    } catch {
      return fail('not-json', 'The file is not valid JSON.');
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return fail('timeout', 'The site took too long to answer.');
    }
    return fail('offline', 'The site could not be reached.');
  }
}

// Not [::1]: a Content-Security-Policy cannot name it, so the request would be blocked.
const LOOPBACK = new Set(['localhost', '127.0.0.1']);

/** Accept the address of a publisher's site: HTTPS, or HTTP on this computer only. */
export function parseSiteBase(input: string): Result<string, 'bad-url'> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return fail('bad-url', 'Enter a full address, such as https://example.org/.');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
    return fail('bad-url', 'The address must start with https://.');
  }
  if (url.username || url.password) return fail('bad-url', 'The address must not contain a password.');
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/(index\.html|errata\.json)$/, '/');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return ok(url.href);
}
