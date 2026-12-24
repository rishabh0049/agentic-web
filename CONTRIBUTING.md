# Contributing

1. `npm ci`, then `npx playwright install chromium firefox`.
2. Make the change, with tests. Bugs get a failing test first.
3. `npm run check` must pass. Run `npm run conformance` if you touched a site.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat`, `fix`,
`docs`, `test`, `build`, `ci`, `chore` or `refactor`, an optional scope, and an imperative
subject.

Guidelines:

- `vendor/` is the official runtime, unchanged. Update it only by copying a newer release.
- Treat everything from another origin as untrusted.
- Expected failures return a `Result`; do not throw them.
- Never put text into the page as HTML.
- A change to the feed format needs a new version number and an update to
  `docs/PROTOCOL.md`.
- Significant design choices get a short record in `docs/adr/`.
