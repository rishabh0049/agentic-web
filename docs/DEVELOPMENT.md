# Development guide

## Prerequisites

| Tool    | Version                                  |
| ------- | ---------------------------------------- |
| Node.js | 22.18 or newer (`.nvmrc` pins the major) |
| npm     | the one that ships with Node             |
| Git     | any recent version, for `conformance`    |

Linux, macOS and Windows with WSL should all work. No accounts or keys are needed to build,
test or run the demo.

## Install

```sh
git clone https://github.com/rishabh0049/agentic-web.git
cd agentic-web
npm ci
npx playwright install chromium firefox   # once, for the browser tests
```

On a fresh Linux machine, `npx playwright install --with-deps chromium firefox` also
installs the system libraries the browsers need.

## Run

```sh
npm run build   # four sites into dist/local
npm start       # serve them; Ctrl+C stops
```

| Site                     | Address               |
| ------------------------ | --------------------- |
| Errata Care Desk         | http://localhost:4170 |
| Wrenfield Aging Services | http://127.0.0.1:4171 |
| Cedar Grove clinic       | http://127.0.0.1:4172 |
| Wrenfield Dial-a-Ride    | http://127.0.0.1:4173 |

The names differ on purpose: each is a separate origin, so consent, CORS and the
cross-site bridge behave as they do in production. There is no file watcher; rebuild after
an edit.

**Testing with your own AI key on `localhost`:** the runtime copies the key into a cookie that
every local server receives. Use a key with a spending limit and delete the saved setup in
**AI model settings** afterwards.

## Commands

| Command                    | What it does                                                |
| -------------------------- | ----------------------------------------------------------- |
| `npm run check`            | Types, lint, unit tests with coverage, build, browser tests |
| `npm run conformance`      | The official checker on all four sites (downloads it once)  |
| `npm run typecheck`        | TypeScript only                                             |
| `npm run lint`             | ESLint and formatting check                                 |
| `npm run format`           | Apply formatting                                            |
| `npm test`                 | Unit tests                                                  |
| `npm run test:e2e`         | Browser tests in Chromium and Firefox                       |
| `npm run screenshots`      | Regenerate the images in `docs/images`                      |
| `npm run smoke`            | Browser checks against the deployed sites                   |
| `npm run bench`            | Measure verification time and page weight                   |
| `npm run build:production` | Deployable sites into `dist/production`                     |
| `npm run seed`             | Create demo feeds if missing                                |
| `npm run errata`           | Publisher command line                                      |

## Where to change things

| To change                     | Edit                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| Site addresses, router, model | `sites.config.json`                                                                                |
| Demo notices and corrections  | `scripts/demo-data.ts`, then `npm run seed -- --force`                                             |
| What an agent may do          | `actions.ts` (desk), `page-actions.ts` and `publisher-data.ts` (organisations), the `.hocon` files |
| Verification or impact rules  | `src/kit/` (update `PROTOCOL.md` if the format changes)                                            |
| Security headers              | `scripts/headers.ts`                                                                               |

`npm run seed -- --force` rewrites the demo history, reusing the keys in `.keys/` (new ones
if none are there). Browsers that read the old feeds will refuse the new ones, which is
correct behaviour: do it only before first publication.

The screenshots come from your local build. `SITES=production npm run screenshots` takes them
from the deployed sites instead, so that they show public addresses.

## Debugging

- The browser console carries structured logs, prefixed with the function name.
- A failed browser test keeps a trace: `npx playwright show-trace <trace.zip>`.
- To see the headers a page gets: `curl -sI http://localhost:4170/`.

## Troubleshooting

| Symptom                                | Cause and fix                                              |
| -------------------------------------- | ---------------------------------------------------------- |
| `EADDRINUSE` on 4170 to 4173           | Another `npm start` is running; stop it                    |
| "The address must start with https://" | Only `localhost` and `127.0.0.1` may use http              |
| A feed is refused after re-seeding     | The browser pinned the old history; use "Delete my record" |
| Browser tests cannot launch a browser  | Run the `playwright install` command above                 |
| The assistant asks for a key           | Expected: chat needs your own AI provider key              |
