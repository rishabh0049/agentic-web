# Testing

| Layer       | Command                 | Covers                                                   |
| ----------- | ----------------------- | -------------------------------------------------------- |
| Types       | `npm run typecheck`     | Strict TypeScript, including tests                       |
| Lint        | `npm run lint`          | Type-aware ESLint and formatting                         |
| Unit        | `npm run test:coverage` | Kit, desk service, actions, consent, guard, CLI, headers |
| Browser     | `npm run test:e2e`      | Four real origins, production headers, two engines       |
| Conformance | `npm run conformance`   | The official checker, pinned to one commit               |
| Live sites  | `npm run smoke`         | The deployed addresses: headers and the main journeys    |

`security.test.ts` covers what must never leave the browser or be trusted.
`organisations.test.ts` and `organisations.spec.ts` cover the three websites: form rules,
what a correction does to a sent request, the confirmation, and the link to the desk.
`limits.spec.ts` shows the refusals the specification lists: an invalid network, a
composition cycle, a model that never stops, and an origin outside the manifest.
`state-integrity.test.ts` checks that results never outlive what they rest on.

`npm run check` runs everything but conformance, which downloads the checker on first use.

## What matters most

- **Properties.** Canonical form survives a JSON round trip; editing a signed file never
  verifies; a plan is `action-needed` exactly when the rule says so.
- **Official code as the judge.** Action definitions are registered in the runtime's own
  registry, the network is built by its builder, and links are checked by its partner
  checker.
- **Negative paths.** Offline, forged, rolled back, refused consent, reset mid-check, full
  storage.
- **Every browser test fails** on a console error, page error or CSP violation unless it
  declares one it expects.
- **Accessibility.** axe checks WCAG 2.2 AA rules in light and dark themes, on our markup.
  The runtime's assistant panel is excluded because it is used unchanged.

## The stand-in model

Browser tests answer the model requests from a script, so they need no key and do not vary.
The runtime, networks, actions, consent card and partner bridge are all real.

For RecallDesk, which another team hosts, the browser tests serve a small stand-in at its
address, so CI does not depend on their site. `npm run smoke` checks that the real one can
still be read.

## Not covered

- Behaviour of a real model, such as whether it picks the right tool.
- Importing the calendar files into real calendar apps.
- A deployed host is covered only when you run `npm run smoke` and the official checker
  against it; CI does not.
- Safari.
