/**
 * The hosting headers, in the `_headers` format that Cloudflare Pages and Netlify read.
 * The local server applies the same file, so local tests see the production policy.
 */

export interface HeaderRule {
  path: string;
  set: [string, string][];
  detach: string[];
}

const CSP = 'Content-Security-Policy';

function policy(frameSources: string[], framed: boolean): string {
  return [
    // Only the action bridge may be shown inside another site's page.
    ...(framed ? [] : ["frame-ancestors 'none'"]),
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    // The visitor may point the assistant at their own AI provider or a local model.
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
    `frame-src ${["'self'", ...frameSources].join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "require-trusted-types-for 'script'",
    'trusted-types agentify-website',
  ].join('; ');
}

export function headerRules(options: { publicFiles: string[]; frameSources: string[] }): HeaderRule[] {
  const rules: HeaderRule[] = [
    {
      path: '/*',
      set: [
        ['X-Content-Type-Options', 'nosniff'],
        ['Referrer-Policy', 'strict-origin-when-cross-origin'],
        ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'],
        [CSP, policy(options.frameSources, false)],
      ],
      detach: [],
    },
    // Framing is denied by default, so an oddly encoded path cannot slip past it.
    { path: '/bridge/*', set: [[CSP, policy(options.frameSources, true)]], detach: [CSP] },
    {
      path: '/runtime/sandbox-worker.js',
      set: [[CSP, "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'"]],
      detach: [CSP],
    },
  ];
  for (const file of options.publicFiles) {
    const set: [string, string][] = [['Access-Control-Allow-Origin', '*']];
    if (/errata[^/]*\.(json|ics)$/.test(file)) set.push(['Cache-Control', 'no-cache']);
    rules.push({ path: `/${file}`, set, detach: [] });
  }
  return rules;
}

export function renderHeaders(rules: HeaderRule[]): string {
  return rules
    .map((rule) =>
      [
        rule.path,
        ...rule.detach.map((name) => `  ! ${name}`),
        ...rule.set.map(([k, v]) => `  ${k}: ${v}`),
      ].join('\n'),
    )
    .join('\n')
    .concat('\n');
}

export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!line.startsWith(' ')) {
      rules.push({ path: line.trim(), set: [], detach: [] });
      continue;
    }
    const rule = rules.at(-1);
    const entry = line.trim();
    if (!rule) throw new Error(`Header before any path: ${entry}`);
    if (entry.startsWith('! ')) rule.detach.push(entry.slice(2));
    else {
      const colon = entry.indexOf(':');
      if (colon < 1) throw new Error(`Not a header: ${entry}`);
      rule.set.push([entry.slice(0, colon), entry.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

/** The headers for one request path. Repeated names are joined, as the hosts do. */
export function headersFor(rules: HeaderRule[], requestPath: string): Record<string, string> {
  const out = new Map<string, string>();
  for (const rule of rules) {
    const matches = rule.path.endsWith('*')
      ? requestPath.startsWith(rule.path.slice(0, -1))
      : requestPath === rule.path;
    if (!matches) continue;
    for (const name of rule.detach) out.delete(name);
    for (const [name, value] of rule.set) {
      const earlier = out.get(name);
      out.set(name, earlier ? `${earlier}, ${value}` : value);
    }
  }
  return Object.fromEntries(out);
}
