# High-level design

## 1. Context

People act on answers from agents: a closing date, how early to book, what to bring. An
answer can be right when given and wrong a week later. The publisher knows it changed; the
person who acted on it does not, and nothing connects the two.

**User:** someone keeping track of appointments and deadlines for a relative.
**Publisher:** any organisation that states dates, notice periods or required documents.

## 2. Goals and non-goals

Goals:

1. Show which of a person's decisions a correction breaks, and which it does not.
2. Make a saved answer verifiable: who said it, exactly what, and whether it changed.
3. Let any static site publish corrections with one file and no server.
4. Run entirely in the browser, free, within the Open Agentic Web MVP Profile.

Non-goals: server push, accounts, deciding whether a publisher is right, and advice on
benefits, health or law. Alerts rely on calendar feeds and on checks while the page is open.

## 3. Requirements

| Quality     | Requirement                                                                     |
| ----------- | ------------------------------------------------------------------------------- |
| Correctness | A step is reported fine only against a current, verified feed                   |
| Determinism | The same notice and plan always give the same result, with or without a model   |
| Privacy     | The plan stays on the device unless the visitor sends it                        |
| Consent     | No third-party request before the visitor allows it; no write without a confirm |
| Cost        | No server, database or paid service                                             |
| Bounds      | Every input from outside has a size, count and time limit                       |

## 4. Architecture

The four sites are deployed as separate static projects, so each has its own origin, key and
storage, as independent organisations would.

```mermaid
flowchart LR
  V((Visitor's browser))
  V --> D[errata-desk.pages.dev<br/>Care Desk]
  V --> O[three organisation sites<br/>each its own origin]
  D -- after consent --> O
  D -- after consent --> P[RecallDesk<br/>another team's agents]
  V -- visitor's own key --> L[AI provider]
```

```mermaid
flowchart TB
  subgraph Browser["Visitor's browser"]
    UI[Care Desk UI] --> S[CareDesk service]
    AG[Desk agents] --> S
    S --> K[Errata kit: verify, assess]
    S --> R[(localStorage record)]
    AG -. consent .-> PA[Publisher agents, run locally]
    PA --> BR[Bridge frame on publisher origin]
  end
  subgraph Hosts["Static hosts, one per organisation"]
    F[errata.json]
    N[network + manifest + bridge]
  end
  S --> F
  BR --> F
  PA --> N
  AG --> LLM[LLM router, visitor's key]
```

| Component       | Responsibility                                                                |
| --------------- | ----------------------------------------------------------------------------- |
| Errata kit      | Feed format, signing, verification, impact rules. No dependencies, reusable   |
| CareDesk        | The only code that changes the record. UI and agents call the same methods    |
| Publisher sites | A website with its own form, a signed feed, and agent actions for both        |
| Publishing page | Signs and corrects a feed in the publisher's browser; uploads nothing         |
| Embed element   | `<errata-notices>`: verified notices on any web page                          |
| Calendar files  | `errata.ics` beside each feed, for changes while the desk is closed           |
| Agent runtime   | Official browser runtime, vendored unchanged, extended only through its hooks |

## 5. Data model

```mermaid
erDiagram
  FEED ||--o{ ENTRY : "append-only, hash-chained"
  PIN ||--|| FEED : "remembers head and key"
  RECEIPT }o--|| ENTRY : "copy of"
  STEP }o--|| RECEIPT : "rests on"
  CORRECTION |o--|| RECEIPT : "supersedes"
  REPORT ||--o{ STEP : "one result each"
```

The feed is the only shared data. Receipts, pins, steps, corrections and the last report
stay in one versioned record in the visitor's browser.

## 6. Key flows

### Checking for corrections

```mermaid
sequenceDiagram
  actor V as Visitor
  participant D as CareDesk
  participant P as Publisher site
  V->>D: Check for corrections
  D->>V: May I contact these organisations?
  V->>D: Allow
  par each publisher
    D->>P: GET errata.json (no cookies, no cache, no redirects)
    P-->>D: signed feed
    D->>D: shape, signature, chain, pin, replay
  end
  D->>D: apply impact rules to every step
  D-->>V: redo / still works / unchanged / cannot verify
```

### Asking an organisation

```mermaid
sequenceDiagram
  actor V as Visitor
  participant A as Desk agent
  participant G as Desk guard
  participant P as Publisher agent (in this tab)
  participant B as Publisher bridge frame
  A->>G: request text
  G->>G: short enough to review, no private details
  G->>V: consent card with origin and request
  V->>G: Allow
  G->>P: run the publisher's network on the visitor's model
  P->>B: get_notices
  B-->>P: verified notices
  P-->>A: answer (data, never saved as fact)
```

## 7. Trust boundaries

1. Publisher files are untrusted until shape, signature, chain and pin all pass. A first-time
   reader has no pin, so it trusts whoever signed the file it was served.
2. Partner agent text is untrusted: given to the model as data, never saved.
3. Model output can request actions. It cannot confirm them, decide impact, or send more
   than the visitor can read.
4. Browser storage is user-editable, so it is validated on every load.

Details and residual risks are in the [threat model](THREAT_MODEL.md).

## 8. Reliability

| Failure                            | Behaviour                                        |
| ---------------------------------- | ------------------------------------------------ |
| Publisher offline or slow          | "Cannot verify" after at most 8 seconds          |
| Forged, rewritten or older feed    | Refused; the last good pin is kept               |
| Feed past `validUntil`             | Never reported as fine                           |
| Correction known, later read fails | The step stays "Redo"                            |
| Assistant runtime fails to load    | A status line; everything else works             |
| Storage blocked or full            | A warning; the record lasts for the visit        |
| Record unreadable                  | Set aside, a new one starts, the visitor is told |
| Record cannot be rendered          | An offer to delete it                            |
| Record replaced mid-operation      | The stale result is discarded                    |

## 9. Performance and scale

Measured with `npm run bench` on a 2022 laptop processor (i5-12450H), Node 24:

| Feed entries | File size | Verification (median) |
| ------------ | --------- | --------------------- |
| 10           | 5 KB      | 1 ms                  |
| 100          | 44 KB     | 6 ms                  |
| 500 (limit)  | 221 KB    | 27 ms                 |

The desk's own script is about 90 KB gzipped, plus the agent runtime.

Every file is static, so traffic is a CDN's job and there is no per-visitor server cost. A
check is one request per publisher, in parallel. LLM use is billed to the visitor. Limits:
256 KB and 500 entries per feed, 20 followed sites, 100 plan steps.

Verification is linear in the number of entries. A publisher that outgrows 500 needs a new
format version with signed checkpoints ([ADR 3](adr/0003-signed-log-with-pinning.md)).

These are single-machine timings and will differ elsewhere. The point is the shape: well
under a tenth of a second at the size limit.

## 10. Observability

There is no telemetry, by design. Failures are written to the browser console as
structured entries, and shown to the visitor in words.

## 11. Testing and release

Unit and property tests for the kit and service; browser tests on four real origins with
production headers in Chromium and Firefox; the official conformance checker. CI runs all
of it, plus dependency audit and static analysis. After a deployment, `npm run smoke` repeats
the main journeys on the public addresses. See [testing](TESTING.md).

## 12. Alternatives considered

The main decisions, with what each costs, are recorded in [the decision records](adr/).

| Alternative                     | Why not                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| A server that watches and mails | Accounts, stored plans, cost; outside the static, local brief |
| A model compares old and new    | Same input could give different answers                       |
| Save the agent's reply          | Nobody signed it                                              |
| Blockchain or transparency log  | Extra party and cost; can be added later without a new format |

## 13. Risks and future work

- Publishers must adopt the format. The kit and command line keep that to one file.
- First contact trusts the publisher's key. A public key directory would help.
- Only typed notices are judged automatically. New kinds need new rules.
- Possible next steps: a browser extension that checks in the background, witnesses that
  cross-check pins, and a feed discovery entry in agent registries.
