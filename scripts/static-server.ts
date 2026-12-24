/** A small static file server that applies a site's `_headers` file. For local use only. */
import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';

import { headersFor, parseHeaders } from './headers.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.hocon': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** The file a request path names inside root, or null when it points outside. */
export function resolveFile(root: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = path.resolve(root, `.${decoded.endsWith('/') ? `${decoded}index.html` : decoded}`);
  return file.startsWith(`${path.resolve(root)}${path.sep}`) && path.basename(file) !== '_headers'
    ? file
    : null;
}

export function createStaticServer(root: string): Server {
  return createServer((request, response) => {
    void (async () => {
      // Appended rather than resolved, so that a path starting "//" is not read as a host.
      const { pathname } = new URL(`http://local${request.url ?? '/'}`);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      const rules = parseHeaders(await readFile(path.join(root, '_headers'), 'utf8'));
      const file = resolveFile(root, pathname);
      const found = file
        ? await stat(file).then(
            (s) => s.isFile(),
            () => false,
          )
        : false;
      const target = found && file ? file : path.join(root, '404.html');
      const body = await readFile(target);
      response.writeHead(found ? 200 : 404, {
        ...headersFor(rules, pathname),
        'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream',
        'Content-Length': body.length,
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    })().catch((error: unknown) => {
      console.error('[createStaticServer] request failed', { url: request.url, error: String(error) });
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
}
