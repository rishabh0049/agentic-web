# Deployment

Any static host that can set response headers works. These steps use Cloudflare Pages' free
plan, which reads the generated `_headers` file. The public demo runs at:

| Folder     | Project                  | Address                                  |
| ---------- | ------------------------ | ---------------------------------------- |
| `desk`     | `errata-desk`            | https://errata-desk.pages.dev            |
| `benefits` | `errata-wrenfield-aging` | https://errata-wrenfield-aging.pages.dev |
| `clinic`   | `errata-cedar-grove`     | https://errata-cedar-grove.pages.dev     |
| `transit`  | `errata-dial-a-ride`     | https://errata-dial-a-ride.pages.dev     |

## Hosting your own copy

Project names are unique across the host, so choose your own.

### 1. Set the addresses

In `sites.config.json`, change the four addresses under `environments.production` and set
`repositoryUrl` to your repository. Nothing else in the code names them.

The demo feeds are signed with the original author's keys and can be served as they are. To
publish under your own keys, run `npm run seed -- --force` **before** your first deployment,
and keep `.keys/` somewhere private.

In your fork, also update `.github/CODEOWNERS`, the advisory link in
`.github/ISSUE_TEMPLATE/config.yml` and `SECURITY.md`, and the addresses in `README.md`.

### 2. Build

```sh
npm ci
npm run build:production
```

This writes `dist/production/{desk,benefits,clinic,transit}`. The addresses are compiled in,
so rebuild after changing them.

### 3. Upload

Create one project per folder, once, then upload. Use your own project names.

```sh
npx wrangler login
npx wrangler pages project create errata-desk --production-branch main
npx wrangler pages project create errata-wrenfield-aging --production-branch main
npx wrangler pages project create errata-cedar-grove --production-branch main
npx wrangler pages project create errata-dial-a-ride --production-branch main

npx wrangler pages deploy dist/production/desk --project-name errata-desk
npx wrangler pages deploy dist/production/benefits --project-name errata-wrenfield-aging
npx wrangler pages deploy dist/production/clinic --project-name errata-cedar-grove
npx wrangler pages deploy dist/production/transit --project-name errata-dial-a-ride
```

If the host gives a project a different address from the one you configured, put the real
address in `sites.config.json`, then build and upload all four again. Wrangler may suggest
its newer command line tool; the suggestion can be ignored.

For later changes, run step 2 and the four `deploy` lines.

## Verify the live sites

Local checks do not prove a host's behaviour. First the browser checks, which need no key and
read the addresses from `sites.config.json`:

```sh
npx playwright install chromium firefox   # once
npm run smoke
```

Then the official conformance checker, once per site (`npm run conformance` downloads it):

```sh
node .cache/agentic-web/conformance/check_site.mjs https://errata-desk.pages.dev/
node .cache/agentic-web/conformance/check_site.mjs https://errata-wrenfield-aging.pages.dev/
node .cache/agentic-web/conformance/check_site.mjs https://errata-cedar-grove.pages.dev/
node .cache/agentic-web/conformance/check_site.mjs https://errata-dial-a-ride.pages.dev/
```

And the partner link, once per organisation:

```sh
node vendor/agentify-website/scripts/check_partner.mjs \
  https://errata-wrenfield-aging.pages.dev/wrenfield_benefits --origin https://errata-desk.pages.dev
```

And for the other team's network, which can change without notice:

```sh
node vendor/agentify-website/scripts/check_partner.mjs \
  https://recalldesk-webin.pages.dev/recall_desk --origin https://errata-desk.pages.dev
```

A warning that the bridge page redirects from `.html` is expected on Cloudflare Pages; the
runtime follows it.

**Run the checker with a model key at least once.** Without one it skips the request to a
real model, so it cannot tell you that the provider accepts what the page sends. Set
`CONFORMANCE_OTARI_API_KEY` in your own shell, using a separate key with a spending limit, and
never commit it:

```sh
read -s CONFORMANCE_OTARI_API_KEY && export CONFORMANCE_OTARI_API_KEY
# run the checker commands above, then
unset CONFORMANCE_OTARI_API_KEY
```

Finally, in a private window with your own key, ask the assistant to question one
organisation. That exercises a real model and the cross-origin bridge together.

## Keeping it live

- The demo does not expire: its fictional organisations follow the fixed `demoDate` in
  `sites.config.json`.
- Feeds are valid for 180 days. A site that follows them with the real clock will call them
  out of date after that; re-sign with `npm run errata -- sign`.
- Back up `.keys/`. `npm run seed -- --force` rewrites the history (reusing those keys), which
  makes returning visitors' browsers refuse the feeds until they delete their record.
