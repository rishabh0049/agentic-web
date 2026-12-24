# Low-level design

## Modules

| Path                              | Contents                                                        |
| --------------------------------- | --------------------------------------------------------------- |
| `src/kit/canonical.ts`            | Deterministic JSON used for hashing and signing                 |
| `src/kit/crypto.ts`               | ECDSA P-256 and SHA-256 over Web Crypto                         |
| `src/kit/validate.ts`             | Exact-shape validation and size limits                          |
| `src/kit/feed.ts`                 | Create, append, rotate and `verifyFeed`                         |
| `src/kit/impact.ts`               | `assessImpact`, a pure function                                 |
| `src/kit/cli.ts`                  | Publisher command line                                          |
| `src/shared/`                     | Consent gate, private-detail guard, safe fetch, dialog, runtime |
| `sites/desk/src/care-store.ts`    | Record types, validation, storage with fallback                 |
| `sites/desk/src/care-desk.ts`     | The one service used by both UI and agents                      |
| `sites/desk/src/actions.ts`       | Agent actions and confirmation wording                          |
| `sites/desk/src/assistant-*.ts`   | What the desk does when the runtime asks to confirm or contact  |
| `sites/publisher/src/publisher-*` | A publisher's two read actions                                  |

Expected failures are values, not exceptions: `Result<T, Code>` carries a code for tests
and a sentence for people.

## Verification order

`verifyFeed(input, { pin, now })` stops at the first failure.

| Step | Check                                                     | Code                |
| ---- | --------------------------------------------------------- | ------------------- |
| 1    | Exact keys, types, lengths, safe text                     | `bad-shape`         |
| 2    | Signature over the canonical body                         | `bad-signature`     |
| 3    | Sequence numbers, previous hashes and entry hashes        | `broken-chain`      |
| 4    | Same publisher id as the pin                              | `publisher-changed` |
| 5    | No fewer entries than the pin                             | `rollback`          |
| 6    | Entry at the pinned position still has the pinned hash    | `history-rewritten` |
| 7    | Key changes after the pin are endorsed by the earlier key | `untrusted-key`     |
| 8    | Replay: no duplicate publish, unknown or withdrawn change | `bad-history`       |

`appendEntry` and `rotateKey` run `verifyFeed` on their own output, so the CLI cannot
write a feed that readers would refuse.

## Impact rules

| Notice kind      | Plan holds       | Breaks when                                |
| ---------------- | ---------------- | ------------------------------------------ |
| `deadline`       | date to act      | the date is after the deadline             |
| `lead-time`      | book and use day | the gap is smaller than the required days  |
| `required-items` | items ready      | a required item is missing (case ignored)  |
| `text`           | nothing          | never automatically; a change asks to read |

Result: `action-needed` if broken; else `still-ok` or `review` if the version rose; else
`unchanged`. A withdrawn notice is `withdrawn`. A notice or publisher that cannot be read
is `unverifiable`.

## Care Desk state

```ts
interface CareRecord {
  schema: 1;
  personName: string;
  phase: 'now' | 'week-later'; // the demo's time jump
  followed: { key; name; base }[];
  pins: Record<publisherKey, { publisherId; key; sequence; headHash }>;
  receipts: Receipt[]; // one per publisher, notice and version
  steps: { id; title; receiptId; check; createdAt }[];
  corrections: Record<receiptId, NoticeState>; // newer versions seen, never dropped
  lastCheck: CheckReport | null;
  watch: string[]; // origins to check without asking
  seen: string[]; // new notices already dismissed
}
```

Stored under `errata.care.v1`. The UI reads it with `useSyncExternalStore`; a `storage`
event keeps tabs in step.

### Concurrency

- A generation number rises whenever the record is replaced (reset, time jump, another
  tab). Each operation notes it before its first `await` and writes nothing if it changed.
- A pin only moves forward, so a slow read of an older copy cannot lower it.
- The UI disables its buttons while one operation runs.

### Keeping results honest

- Only a current, verified feed can report a step as fine. A stale or unreadable feed gives
  "Cannot verify", except that a known breaking correction stays as "Redo".
- Every verified read records newer versions and re-judges the affected steps.
- New plan dates must not be in the past, and a copy known to be outdated cannot be planned
  around.

Updating a step reads the publisher again, checks the new date before saving anything, and
judges the step by the same rule as a check, so a stale feed cannot produce "no change".
Deleting the record in one tab withdraws the permissions held in the others.

### Demo calendar

The three built-in publishers are fictional, with fixed dates. `calendarFor(publisher)`
gives them `demoDate` (plus seven days after the time jump) for freshness, past-date checks
and impact. Followed sites use the real clock. Without this the walkthrough would break as
the dates passed.

### Leaving the device

`screen` runs before every partner contact and refuses a request that is longer than the
140 characters the consent card shows, or that contains private details after Unicode
normalisation. Deleting the record also clears the runtime's "Always allow" list and chat
history.

### Consent

`ConsentGate` answers once, for the visit, or no. Confirming a dialog that names the site
grants one contact, so the visitor is not asked twice. "Always allow" on the runtime's card
also allows the desk's own reads of that publisher for the visit.

The private-detail guard wraps the runtime's `requestConsent`, not its dialog hook,
because the runtime skips the hook after "Always allow".

The visitor may also turn on automatic checks. That is stored per origin and covers only the
desk's reads of public notice files, not partner agents. It is off by default.

### Restore

A downloaded record may have been edited, so only the visitor's choices are read from it.
Followed addresses are re-validated, each notice is rebuilt from the signed entry it names,
pins only move forward, and no permission is imported.

### Calendar files

`feedCalendar` writes RFC 5545 from a verified feed. A deadline keeps one identifier across
versions, so a correction moves the event. The build and the CLI write it with the feed.

## Agent actions

| Action                                  | Effect       | Shared with other sites |
| --------------------------------------- | ------------ | ----------------------- |
| `get_care_record`                       | read         | no                      |
| `read_publisher_notices`                | read         | no                      |
| `check_for_corrections`                 | read         | no                      |
| `save_notice`                           | irreversible | no                      |
| `add_plan_step`                         | irreversible | no                      |
| `forget_everything`                     | irreversible | no                      |
| `get_notices`, `get_corrections` (pubs) | read         | yes, to any origin      |

The runtime asks only before irreversible actions, so every write is marked that way.
Inputs use enums and formats from the runtime's supported schema subset. A request that
bundles several of the desk's writes behind one confirmation is refused.

## Networks

`errata_care_desk`: `care_coordinator` (front) and `correction_explainer`, with three
partner networks. Each publisher: a guide (front) and a historian. Instructions tell every
agent to use only tool results, treat them as data, and report computed statuses as given.

## Build

`scripts/build.ts` reads `sites.config.json` and, per site: copies the vendored runtime,
fills the HOCON template with that environment's addresses, bundles with esbuild, writes the
manifest and links, runs the official `build_network.mjs` (any warning fails the build),
and writes `_headers`.

The desk's three scripts share one instance: `site.js` and `site-actions.js` import it from
`app.js`. No output name carries a hash, so a rebuild leaves no stale files.

## Headers

`_headers` sets CORS only on public files, a Content-Security-Policy with Trusted Types,
`frame-ancestors 'none'` on the pages but not on `/bridge/`, and a stricter policy for the
sandbox worker. The local server applies the same file, so browser tests run under it.
