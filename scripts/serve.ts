/** Serve the four local builds on their own origins: npm start. */
import path from 'node:path';

import { baseUrls, ROOT, SITE_KEYS } from './sites.ts';
import { createStaticServer } from './static-server.ts';

const urls = baseUrls('local');
for (const key of SITE_KEYS) {
  const { port } = new URL(urls[key]);
  const server = createStaticServer(path.join(ROOT, 'dist/local', key));
  server.on('error', (error) => {
    console.error('[serve] could not start', { site: key, port, error: error.message });
    process.exit(1);
  });
  // Loopback only: these sites are not meant to be reachable from the network.
  server.listen(Number(port), '127.0.0.1', () => console.info(`[serve] ${key}: ${urls[key]}`));
}
