# How this meets the Open Agentic Web specification

The [MVP specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(Profile 0.3), section by section. "Runtime" means the official browser runtime in
`vendor/`, used unchanged. The site also meets Profile 0.2 of 6 November 2026; 0.3 changes only
links and typos.

`npm run conformance` runs the official checker on all four sites. On 26 December 2026 it
also passed on the four public HTTPS addresses, with 27 checks and no warnings on each. It was
run without a model key, so the request to a real model was skipped.

## Representation (section 2)

| Requirement                       | How                                                                    |
| --------------------------------- | ---------------------------------------------------------------------- |
| Neuro SAN HOCON network           | `sites/desk/errata_care_desk.hocon`, `sites/publisher/network.hocon`   |
| Resolved JSON for the browser     | Built by the official `build_network.mjs`; any warning fails the build |
| Invocation schemas                | Every agent and action declares a JSON Schema                          |
| Private context denied by default | No network names a field to pass across sites                          |

## Runtime (section 3.1)

| Requirement                    | How                                                                    |
| ------------------------------ | ---------------------------------------------------------------------- |
| Validate, run the agent loop   | Runtime                                                                |
| Same-site actions with effects | `sites/desk/src/actions.ts`, `sites/publisher/src/page-actions.ts`     |
| Show destination and arguments | Every write asks first, showing both (see below)                       |
| Report outcomes accurately     | Failures return `ok: false` with a reason; instructions forbid guesses |
| Bounded execution              | `max_steps` in each network; runtime limits; feed and plan limits      |

The official runtime asks only before `irreversible` actions, while the specification also
says to show a write before it happens. So every write here is marked `irreversible`,
including filling a form on screen, which sends nothing.

Actions do not declare output schemas, which the specification recommends (section 2.1).

## Loading a peer site (section 3.2)

| Requirement                         | How                                                                  |
| ----------------------------------- | -------------------------------------------------------------------- |
| Peer referenced by URL              | Three publisher network URLs, and RecallDesk, run by another team    |
| Runs locally on the caller's router | Runtime; the peer never receives the key                             |
| Consent naming origin and purpose   | Runtime card for agents; desk dialog for its own feed reads          |
| Relaxation only by explicit choice  | "Allow for this visit" and "Always allow" are buttons, never default |
| HTTPS except local development      | Enforced by the build and by `parseSiteBase`                         |

RecallDesk's address is in `sites.config.json`. The official `check_partner.mjs` reports that
it can be called from the desk's public origin (1 January 2027). The desk goes no further than
the sites it names: a request to any other network is refused before the consent card.

## Public files (sections 3.3 and 3.4)

Each site publishes `agent-manifest.json`, `<network>.network.json`, `links.json` and the
discovery files with CORS open. The list is generated into `_headers` by
`scripts/build.ts`.

## Inference (section 4)

Bring-your-own-key through the runtime's settings panel. The key stays in the visitor's
browser and goes only to the chosen router. Each site sends a Content-Security-Policy. No
publisher pays for or sees a visitor's model calls.

## Security and privacy (section 5)

| Requirement                | How                                                                  |
| -------------------------- | -------------------------------------------------------------------- |
| Peer text is untrusted     | Instructions treat it as data; it cannot be saved as fact            |
| Consent before contact     | No third-party request on page load (tested)                         |
| Fail closed                | A feed that cannot be verified is reported, never shown as unchanged |
| Runtime-owned confirmation | The model can propose a write; only the visitor's click runs it      |

The specification allows a runtime to relax per-contact consent only on an explicit user
choice. "Check for me automatically" is that choice: unchecked by default, confirmed in a
dialog naming each origin, limited to reading public notice files, and revocable. It is
remembered between visits; agent contacts still ask as before.

Beyond the specification, requests to partner sites are screened for the saved name, email
addresses and phone numbers. See the [threat model](THREAT_MODEL.md) for its limits.

## Interoperability checks (section 6)

| Check                                         | Evidence                                       |
| --------------------------------------------- | ---------------------------------------------- |
| Two-agent network and manifest on a web host  | All four sites                                 |
| Runs in a browser with BYOK                   | `tests/e2e/agent.spec.ts` (stand-in model)     |
| An internal agent and a grounded site action  | Desk coordinator, explainer and `website_*`    |
| A second origin's network, after approval     | `agent.spec.ts` and `partner.spec.ts`          |
| The second site never receives the key        | Official checker, `page.key`                   |
| No private context at the peer                | No allow rule exists; request text is screened |
| Invalid network, cycle, budget, denied origin | `tests/e2e/limits.spec.ts`                     |

A real model is not part of the automated tests.
