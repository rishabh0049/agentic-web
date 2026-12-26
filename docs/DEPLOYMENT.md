# Deployment

Any static host that can set response headers works. These steps use Cloudflare Pages'
free plan, which reads the generated `_headers` file.

## 1. Set the addresses

Edit `environments.production` in `sites.config.json` with the four addresses you will use,
and set `repositoryUrl` to the public repository. If a project name is taken, the host
gives a different address: use the real one.

## 2. Build

```sh
npm ci
npm run build:production
```

This writes `dist/production/{desk,benefits,clinic,transit}`. The addresses are compiled
in, so rebuild after changing them.

## 3. Upload

Create one project per folder. Either use the dashboard (Workers & Pages, create, upload
assets) or, after signing in with Wrangler:

```sh
npx wrangler pages deploy dist/production/desk --project-name errata-desk
npx wrangler pages deploy dist/production/benefits --project-name errata-wrenfield-aging
npx wrangler pages deploy dist/production/clinic --project-name errata-cedar-grove
npx wrangler pages deploy dist/production/transit --project-name errata-dial-a-ride
```

## 4. Verify the live sites

Local checks do not prove a host's behaviour.

```sh
# Headers, including the hidden .well-known files. The last command must show a policy
# without frame-ancestors, or partner calls cannot work.
curl -sI https://YOUR-DESK/agent-manifest.json | grep -i access-control
curl -sI https://YOUR-DESK/.well-known/nsdeploy.json | head -1
curl -sI https://YOUR-BENEFITS/bridge/action-bridge | grep -i content-security

# The official checker, once per site (npm run conformance has downloaded it)
node .cache/agentic-web/conformance/check_site.mjs https://YOUR-DESK/

# The partner link, once per publisher
node vendor/agentify-website/scripts/check_partner.mjs \
  https://YOUR-BENEFITS/wrenfield_benefits --origin https://YOUR-DESK
```

**Run it with a model key at least once.** Judges do, and it is part of the pass or fail
stage. Export `CONFORMANCE_OTARI_API_KEY` in your own shell first, using a separate key with
a spending limit. Never commit a key.

Then, in a private window: run the one-minute demo, and with your own key ask the assistant
to question one organisation. That exercises the cross-origin bridge. Some hosts redirect
`.html` addresses, which only this step will reveal.

## Keeping it live

- Sites must stay up through judging.
- The demo does not expire: its fictional organisations follow the fixed `demoDate` in
  `sites.config.json`.
- Back up `.keys/` somewhere private. `npm run seed -- --force` rewrites the history
  (reusing those keys), which makes returning visitors' browsers refuse the feeds.
