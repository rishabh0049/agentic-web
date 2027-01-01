# Errata: recall notices for AI agents

[![CI](https://github.com/rishabh0049/agentic-web/actions/workflows/ci.yml/badge.svg)](https://github.com/rishabh0049/agentic-web/actions/workflows/ci.yml)
[![CodeQL](https://github.com/rishabh0049/agentic-web/actions/workflows/codeql.yml/badge.svg)](https://github.com/rishabh0049/agentic-web/actions/workflows/codeql.yml)
[![License](https://img.shields.io/badge/license-Apache_2.0-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-brightgreen.svg)

**[Open the live demo](https://errata-desk.pages.dev)** (no account or API key needed) ·
[User guide](docs/USER_GUIDE.md) · [Design](docs/HLD.md) · [Protocol](docs/PROTOCOL.md)

An agent tells you a grant closes on 26 March. You plan around it. A week later the date
moves to 5 March. Nothing tells you.

Errata keeps a signed copy of what each organisation told you. When one of them issues a
correction, it shows which of your decisions no longer holds, and leaves the others alone.

![The Care Desk showing that one of three steps must be redone](docs/images/desk.png)

## Demo video

[![Watch the demo](https://img.youtube.com/vi/7FtPKjW8pTw/hqdefault.jpg)](https://youtu.be/7FtPKjW8pTw)

[Watch the walkthrough](https://youtu.be/7FtPKjW8pTw) (under two minutes).

## Live sites

Four static sites on four origins, each with its own agent network. The Care Desk is the
product. The three organisations are fictional and exist to issue corrections.

| Site                      | Address                                  | Agent network                  |
| ------------------------- | ---------------------------------------- | ------------------------------ |
| Errata Care Desk          | https://errata-desk.pages.dev            | [`errata_care_desk`][n-desk]   |
| Wrenfield Aging Services  | https://errata-wrenfield-aging.pages.dev | [`wrenfield_benefits`][n-ben]  |
| Cedar Grove Family Clinic | https://errata-cedar-grove.pages.dev     | [`cedar_grove_clinic`][n-cli]  |
| Wrenfield Dial-a-Ride     | https://errata-dial-a-ride.pages.dev     | [`wrenfield_dial_a_ride`][n-r] |

[n-desk]: https://errata-desk.pages.dev/errata_care_desk.network.json
[n-ben]: https://errata-wrenfield-aging.pages.dev/wrenfield_benefits.network.json
[n-cli]: https://errata-cedar-grove.pages.dev/cedar_grove_clinic.network.json
[n-r]: https://errata-dial-a-ride.pages.dev/wrenfield_dial_a_ride.network.json

## Linked site

The desk also calls one agent network that another team runs:
[RecallDesk](https://recalldesk-webin.pages.dev/), to ask whether a product, food or vehicle
has been recalled. Its network URL is `https://recalldesk-webin.pages.dev/recall_desk`.

- A card shows who will be contacted and the request before anything is sent. **Always
  allow** skips the card for that site until the page is reloaded.
- The request is one short sentence about the thing, not the person. It is not sent if it
  holds the saved name, an email address or a phone number.
- RecallDesk's network runs in your browser, on your key, with only the read actions its
  bridge shares. The desk does not follow it on to further sites.
- A call costs far more than the card's token estimate. In testing, one recall question
  used about 12,000 tokens, more than Groq's free tier allows in a minute.

## Try it in one minute

1. On the [Care Desk](https://errata-desk.pages.dev), press **Start the 1-minute demo** and
   allow the contact. Three signed notices are verified and three steps are planned.
2. Press **Jump one week ahead**, then **Check for corrections**.
   - The application must be redone: the deadline moved before your date.
   - The ride still works: the notice period went from 2 to 3 days and you booked with 4.
   - The clinic step is unchanged.
3. Press **Read the forged file**. A feed with one edited sentence is refused.
4. Open [the grants office](https://errata-wrenfield-aging.pages.dev), send the form, then
   tick **one week later**. What you sent is marked, and **Watch this date** carries it to
   the desk.

With your own AI provider key (**AI settings**) the assistant fixes the broken step, asks for
a date with a form in the chat, adds calendar reminders, and asks an organisation's own agent,
or RecallDesk, after you allow it. Every change waits for your confirmation.

## Screenshots

| A correction beside the field it affects                                      | The assistant asks before it sends                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![A grant application marked as needing a new day](docs/images/corrected.png) | ![A dialog listing a ride booking](docs/images/ask-send.png)       |
| **Nothing is contacted without consent**                                      | **Another site's agent, after you allow it**                       |
| ![A dialog naming three organisations](docs/images/consent.png)               | ![A consent card naming the site](docs/images/partner-consent.png) |

More in the [user guide](docs/USER_GUIDE.md).

## How it works

```mermaid
flowchart LR
  subgraph Publisher sites
    F[errata.json<br/>signed, append-only log]
    P[publisher agent network<br/>+ read-only bridge]
  end
  subgraph Care Desk in the visitor's browser
    V[verify signature,<br/>chain and pin]
    R[(receipts and plan<br/>localStorage)]
    I[impact rules]
    A[agent network]
  end
  F --> V --> R --> I
  A -- consent --> P
  A -- actions --> R
```

- **Signed data, not model text.** A saved answer can only come from a publisher's signed,
  hash-chained file. A model's reply is never stored as fact.
- **Rules, not a model, decide what broke.** The check needs no model or API key.
- **Unverifiable is never "fine".** An offline, stale, forged or rewritten feed is reported
  as such.
- **Nothing leaves without consent**, and no agent changes anything without a confirmation.

The open agentic web side: each site publishes its network, manifest and links with CORS
open, runs them in the visitor's browser with the official runtime and the visitor's own key,
and the desk loads a publisher's network only after consent. See
[spec conformance](docs/SPEC_CONFORMANCE.md).

## Design decisions

| Decision                                              | What it costs                                        |
| ----------------------------------------------------- | ---------------------------------------------------- |
| [Receipts from signed data only][a1]                  | A publisher must add a feed to take part             |
| [Static sites, state in the browser][a2]              | No push alerts, no sync between devices              |
| [Signed, hash-chained log with pinning][a3]           | The first visit trusts the key it sees               |
| [Fixed rules decide impact][a4]                       | Only typed notices are judged automatically          |
| [Every agent write asks first][a5]                    | One more click, even for changes that are reversible |
| [Calendar files instead of a notification server][a6] | The calendar app decides how often it looks          |
| [The official runtime, unchanged][a7]                 | Its limits are ours until it changes upstream        |

[a1]: docs/adr/0001-signed-data-not-model-text.md
[a2]: docs/adr/0002-static-and-local-first.md
[a3]: docs/adr/0003-signed-log-with-pinning.md
[a4]: docs/adr/0004-deterministic-impact.md
[a5]: docs/adr/0005-confirm-every-write.md
[a6]: docs/adr/0006-calendar-not-notification-server.md
[a7]: docs/adr/0007-official-runtime-unchanged.md

## Use it on your own site

Any static site can publish correctable notices. Create and sign them on the desk's
[publishing page](https://errata-desk.pages.dev/publish), or from the command line. Keep the
key file private.

```sh
npm run errata -- keygen --key my.key.json
npm run errata -- init --feed errata.json --key my.key.json --id my-org --name "My Org"
npm run errata -- publish --feed errata.json --key my.key.json --notice closing-date \
  --title "Closing date" --statement "Applications close on 26 March 2027." \
  --kind deadline --date 2027-03-26

# Before the validity runs out (180 days by default), sign again
npm run errata -- sign --feed errata.json --key my.key.json
```

Both also write `errata.ics`. Serve the two files with `Access-Control-Allow-Origin: *`.

**Show your notices** with one element. It checks the signature in the reader's browser and
lists your notices, what changed and a calendar link. The page must use HTTPS.

```html
<script type="module" src="https://errata-desk.pages.dev/errata-notices.js"></script>
<errata-notices src="/errata.json"></errata-notices>
```

**Verify a feed in your own code** with `errata-kit.js`, which has no dependencies:

```js
import { assessImpact, verifyFeed } from 'https://errata-desk.pages.dev/errata-kit.js';

const response = await fetch('https://errata-wrenfield-aging.pages.dev/errata.week-later.json');
const feed = await verifyFeed(await response.json());
if (feed.success) {
  const notice = feed.data.notices.find((n) => n.noticeId === 'application-deadline');
  // You saw version 1 and planned to act on 19 March.
  console.log(assessImpact(1, { kind: 'deadline', actOn: '2027-03-19' }, notice).status);
  // "action-needed"
}
```

You can serve your own copy of either script; both come with the desk build. The format is in
[docs/PROTOCOL.md](docs/PROTOCOL.md).

## Run it locally

Needs Node.js 22.18 or newer.

```sh
git clone https://github.com/rishabh0049/agentic-web.git
cd agentic-web
npm ci
npm run build     # four sites into dist/local
npm start         # http://localhost:4170 and three publisher origins
```

| Command               | What it does                                                   |
| --------------------- | -------------------------------------------------------------- |
| `npm run check`       | Types, lint, unit tests with coverage, build and browser tests |
| `npm run conformance` | The official conformance checker on all four sites             |
| `npm run smoke`       | Browser checks against the deployed sites                      |
| `npm run errata`      | The publisher command line                                     |
| `npm run screenshots` | Regenerate the images in the guides                            |
| `npm run bench`       | Measure verification time and page weight                      |

Browser tests need two browsers once: `npx playwright install chromium firefox`. Details and
troubleshooting are in the [development guide](docs/DEVELOPMENT.md).

**Fork it and host your own:** change the four addresses in `sites.config.json`, build, and
upload to any static host that can set headers. The
[deployment guide](docs/DEPLOYMENT.md) walks through it on a free plan.

## Project layout

```text
src/kit/          the signed feed: format, verification, impact rules, CLI
src/shared/       consent, private-detail guard, safe fetching, dialog
sites/desk/       Errata Care Desk
sites/publisher/  the three organisation websites: a shared source, a page and theme each
sites/embed/      the <errata-notices> element
scripts/          build, local server, demo data, conformance runner
tests/            unit, browser, live-site and screenshot tests
vendor/           the official browser runtime, unchanged
```

## Documentation

| Document                                     | For                                  |
| -------------------------------------------- | ------------------------------------ |
| [User guide](docs/USER_GUIDE.md)             | Using the desk, with screenshots     |
| [Development](docs/DEVELOPMENT.md)           | Installing, running, troubleshooting |
| [High-level design](docs/HLD.md)             | Goals, architecture, flows, scale    |
| [Low-level design](docs/LLD.md)              | Modules, algorithms, state           |
| [Protocol](docs/PROTOCOL.md)                 | The feed format                      |
| [Threat model](docs/THREAT_MODEL.md)         | Risks and what remains               |
| [Decision records](docs/adr/)                | Why it is built this way             |
| [Spec conformance](docs/SPEC_CONFORMANCE.md) | The Open Agentic Web MVP Profile     |
| [Testing](docs/TESTING.md)                   | What is and is not covered           |
| [Deployment](docs/DEPLOYMENT.md)             | Hosting the four sites               |

## Limits

- No server, so the desk cannot push a message while it is closed. A calendar app chooses
  how often it refreshes, which can be a day or more.
- A calendar file is not signed. Treat it as a prompt to look; the desk verifies the feed.
- It cannot know about a change a publisher never records.
- A first visit trusts the publisher's key it sees. Later visits hold it to that key.
- The private-detail guard finds the saved name, email addresses and phone numbers. It
  does not recognise other sensitive text or look-alike letters.
- Allowing a partner means trusting its code; see the [threat model](docs/THREAT_MODEL.md).
- RecallDesk belongs to another team. It can change or stop working, and its answers are not
  signed notices: the desk never saves them or plans around them.
- Tested in Chromium and Firefox, not Safari.
- The demo organisations are fictional, and nothing sent on their websites goes anywhere.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Report
vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). Third-party code is listed in [NOTICE](NOTICE).
