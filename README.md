# Errata: recall notices for AI agents

[![CI](https://github.com/rishabh0049/agentic-web/actions/workflows/ci.yml/badge.svg)](https://github.com/rishabh0049/agentic-web/actions/workflows/ci.yml)
[![CodeQL](https://github.com/rishabh0049/agentic-web/actions/workflows/codeql.yml/badge.svg)](https://github.com/rishabh0049/agentic-web/actions/workflows/codeql.yml)
[![License](https://img.shields.io/badge/license-Apache_2.0-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-brightgreen.svg)

An agent tells you a grant closes on 26 March. You plan around it. A week later the date
moves to 5 March. Nothing tells you.

Errata keeps a signed copy of what each organisation told you. When one of them issues a
correction, it shows which of your decisions no longer holds, and leaves the others alone.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/):
four static agent sites, no backend, no accounts, no paid services.

![The Care Desk showing that one of three steps must be redone](docs/images/desk.png)

The three organisations are websites of their own, with an assistant that fills in and sends
their forms once you confirm. A correction shows up beside the field it affects:

![A grant application marked as needing a new day](docs/images/corrected.png)

**[User guide](docs/USER_GUIDE.md)** · **[Development](docs/DEVELOPMENT.md)** ·
**[Design](docs/HLD.md)** · **[Protocol](docs/PROTOCOL.md)**

## How it behaves

- Each saved answer is tied to the step it supports, so a correction points at a decision.
- Receipts come only from a publisher's signed, chained feed, never from model text.
- Fixed rules decide what broke. No model or API key is needed.
- A step is never reported as fine when the feed is offline, stale, forged or rewritten.
- Nothing is sent to another organisation without your consent.

## Hearing about a change

- **Calendar feeds.** Each publisher serves `errata.ics` beside its feed. Subscribe once and
  your calendar app picks up corrections, even if you never open the desk again.
- **Your own dates.** Download reminders before each planned date, plus a weekly check.
- **On opening.** If you allow it, the desk checks those organisations by itself.

## Try it in one minute

No API key needed.

1. **Start the 1-minute demo.** Three organisations are asked once, with your consent.
   Their signed notices are verified and three steps are planned.
2. **Jump one week ahead**, then **Check for corrections.**
   - The application step must be redone: the deadline moved before your date.
   - The ride step still works: notice went from 2 to 3 days and you booked with 4.
   - The clinic step is unchanged.
3. **Read the forged file.** A feed with one edited sentence is refused.
4. **Visit an organisation.** Send its form, tick **one week later**, and see what you sent
   marked. **Watch this date** carries it to the desk.

Add an AI provider key to work from chat. The assistant can ask you for a date with a form,
fix the broken step, add calendar reminders and ask each organisation's own agent network
across origins. Every change waits for your confirmation.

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

Three rules hold the design together:

- **Signed data, not model text.** A receipt can only come from a publisher's signed file.
  A model's reply is never saved as fact ([ADR 1](docs/adr/0001-signed-data-not-model-text.md)).
- **Rules, not a model, decide what broke** ([ADR 4](docs/adr/0004-deterministic-impact.md)).
- **Unverifiable is never "fine".** An offline, forged or rewritten feed is reported as such.

## Run it

Needs Node.js 22.18 or newer.

```sh
npm ci
npm run build     # four sites into dist/local
npm start         # http://localhost:4170 and three publisher origins
```

| Command               | What it does                                                   |
| --------------------- | -------------------------------------------------------------- |
| `npm run check`       | Types, lint, unit tests with coverage, build and browser tests |
| `npm run conformance` | The hackathon's official Stage 1 checker on all four sites     |
| `npm run errata`      | The publisher command line                                     |
| `npm run screenshots` | Regenerate the images in the guides                            |
| `npm run bench`       | Measure verification time and page weight                      |

Browser tests need two browsers once: `npx playwright install chromium firefox`. Details and
troubleshooting are in the [development guide](docs/DEVELOPMENT.md).

## Publish your own notices

Any static site can do this. Open `publish.html` on the desk to create, correct and sign
notices in the browser, or use the command line. Keep the key file private.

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

To show the notices on your own pages, add one element. It checks the signature in the
reader's browser and lists your notices, what changed and a calendar link:

```html
<script type="module" src="https://YOUR-DESK/errata-notices.js"></script>
<errata-notices src="/errata.json"></errata-notices>
```

The script comes with the desk build, so you can also serve your own copy. The page must
use HTTPS. To verify feeds in your own
project, use `errata-kit.js`, which the desk build produces. The format is in
[docs/PROTOCOL.md](docs/PROTOCOL.md).

## Layout

```text
src/kit/          the signed feed: format, verification, impact rules, CLI
src/shared/       consent, private-detail guard, safe fetching, dialog
sites/desk/       Errata Care Desk
sites/publisher/  the three organisation websites: a shared source, a page and theme each
scripts/          build, local server, demo data, conformance runner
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

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Report
vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Limits

- No server, so the desk cannot push a message while it is closed. A calendar app chooses
  how often it refreshes; Google Calendar can take a day or more.
- A calendar file is not signed. Treat it as a prompt to look; the desk verifies the feed.
- It cannot know about a change a publisher never records.
- A first visit trusts the publisher's key it sees. Later visits hold it to that key.
- The private-detail guard finds the saved name, email addresses and phone numbers. It
  does not recognise other sensitive text or look-alike letters.
- Allowing a partner means trusting its code; see the threat model.
- Tested in Chromium and Firefox, not Safari. The demo organisations are fictional.

## License

[Apache-2.0](LICENSE). Third-party code is listed in [NOTICE](NOTICE).
