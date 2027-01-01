# Low-level design

## Modules

| Path                              | Contents                                                        |
| --------------------------------- | --------------------------------------------------------------- |
| `src/kit/canonical.ts`            | Deterministic JSON used for hashing and signing                 |
| `src/kit/crypto.ts`               | ECDSA P-256 and SHA-256 over Web Crypto                         |
| `src/kit/validate.ts`             | Exact-shape validation and size limits                          |
| `src/kit/feed.ts`                 | Create, append, rotate and `verifyFeed`                         |
| `src/kit/impact.ts`               | `assessImpact`, a pure function                                 |
| `src/kit/calendar.ts`             | RFC 5545 calendar from a feed                                   |
| `src/kit/corrections.ts`          | What changed between versions of a notice                       |
| `src/kit/cli.ts`                  | Publisher command line                                          |
| `src/shared/`                     | Consent gate, private-detail guard, safe fetch, dialog, runtime |
| `src/shared/link-hosts.ts`        | Shows where each outside link in the chat leads                 |
| `sites/desk/src/care-store.ts`    | Record types, validation, storage with fallback                 |
| `sites/desk/src/care-desk.ts`     | The one service used by both UI and agents                      |
| `sites/desk/src/actions.ts`       | Agent actions and confirmation wording                          |
| `sites/desk/src/assistant-*.ts`   | What the desk does when the runtime asks to confirm or contact  |
| `sites/desk/src/publish*`         | Signing and correcting a feed in the browser                    |
| `sites/desk/src/restore.ts`       | Reading a downloaded record back, trusting only signed entries  |
| `sites/embed/errata-notices.ts`   | The `<errata-notices>` element                                  |
| `sites/publisher/pages/`          | One page and icon for each organisation                         |
| `sites/publisher/styles/`         | A shared layout and a theme for each organisation               |
| `sites/publisher/src/services.ts` | Each organisation's form, its rules and its wording             |
| `sites/publisher/src/page-*.ts`   | Form state, the page's agent actions and their confirmation     |
| `sites/publisher/src/publisher-*` | A publisher's two notice reads                                  |
| `src/shared/watch-link.ts`        | The link that carries a date from an organisation to the desk   |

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

`screen` runs before every partner contact. It refuses any site that `sites.config.json` does
not name, so a partner's own agents cannot lead the desk to a further one, and any request
that is longer than the
140 characters the consent card shows, that holds any character which takes no space on screen
(Unicode `Default_Ignorable_Code_Point`, which can spell out text unseen), or that contains
private details after Unicode normalisation. Deleting the record also clears the runtime's
"Always allow" list and chat history.

### Consent

`ConsentGate` answers once, for the visit, or no. Confirming a dialog that names the site
grants one contact, so the visitor is not asked twice. "Always allow" on the runtime's card
also allows the desk's own reads of that publisher for the visit.

The private-detail guard wraps the runtime's `requestConsent`, not its dialog hook,
because the runtime skips the hook after "Always allow".

The visitor may also turn on automatic checks. That is stored per origin and covers only the
desk's reads of public notice files, not partner agents. It is off by default.

### Starting the demo again

The demo reads the first week's feeds again, which are shorter than what a pin may have seen,
so it does not require the pinned history. It does require the same publisher and key. A
changed key is accepted only after the visitor deletes their record.

### Restore

A downloaded record may have been edited, so only the visitor's choices are read from it.
Followed addresses are re-validated, each notice is rebuilt from the signed entry it names,
pins only move forward, and no permission is imported.

### Calendar files

`feedCalendar` writes RFC 5545 from a verified feed. A deadline keeps one identifier across
versions, so a correction moves the event. The build and the CLI write it with the feed.

## Organisation websites

The three share one source and differ in their page, theme and `Service` definition. A
`Service` names the fields, the signed notice that governs one of them, and how to word the
request.

`PageStore` holds the form, what was sent in this visit and the verified feed. The form, the
chat actions and the confirmation all go through `problemsOf`, so none of them can send what
another would refuse. Nothing is sent while the feed cannot be verified.

A sent request is judged by `assessImpact`, the desk's own rules, as of the day it was made.
After a correction it is marked, and replacing it takes one new confirmation.

`fill_*` changes the form and sends nothing. It and the send action each ask first, with
the destination and every value, and two in one confirmation are refused. A send that breaks
a rule is refused before any dialog opens. Nothing leaves the page, because the
organisations are fictional.

"Watch this date in Errata" opens the desk with `#watch=` and the publisher key, notice id,
dates and items. The desk accepts only its own three publishers, validates every part,
removes the fragment, and asks before reading the notice from the publisher itself.

## Agent actions

| Action                                  | Effect       | Shared with other sites |
| --------------------------------------- | ------------ | ----------------------- |
| `get_care_record`                       | read         | no                      |
| `read_publisher_notices`                | read         | no                      |
| `check_for_corrections`                 | read         | no                      |
| `save_notice`                           | irreversible | no                      |
| `add_plan_step`                         | irreversible | no                      |
| `update_plan_step`                      | irreversible | no                      |
| `add_calendar_reminders`                | irreversible | no                      |
| `forget_everything`                     | irreversible | no                      |
| `get_notices`, `get_corrections` (pubs) | read         | yes, to any origin      |
| `get_page` (organisation website)       | read         | no                      |
| `fill_…` (organisation website)         | irreversible | no                      |
| the send action (organisation website)  | irreversible | no                      |

The runtime asks only before irreversible actions, so every write is marked that way,
including filling a form on screen.
Inputs use enums and formats from the runtime's supported schema subset. A request that
bundles several of the desk's writes behind one confirmation is refused.

When the agent needs a date, it draws a form in the chat with the runtime's CRUSE widgets.
The values come back as the visitor's next message, and the write still asks first.

## Networks

`errata_care_desk`: `care_coordinator` (front) and `correction_explainer`, with three
publisher networks and one run by another team (`recall_desk`). Each publisher: a guide (front) and a historian; the guide holds the page's
actions, which exist only on its own website. Instructions tell every
agent to use only tool results, treat them as data, and report computed statuses as given.

## Build

`scripts/build.ts` reads `sites.config.json` and, per site: copies the vendored runtime,
fills the HOCON template with that environment's addresses, bundles with esbuild, writes the
manifest and links, runs the official `build_network.mjs` (any warning fails the build),
and writes `_headers`.

The desk's three scripts share one instance: `site.js` and `site-actions.js` import it from
`app.js`. No output name carries a hash, so a rebuild leaves no stale files.

## Headers

`_headers` sets CORS on the files other sites must read, a Content-Security-Policy with
Trusted Types, `frame-ancestors 'none'` on the pages but not on `/bridge/`, and a stricter
policy for the sandbox worker. The local server applies the same file, so browser tests run
under it. Cloudflare Pages also allows cross-origin reads of every other file; all of them are
public, and no request carries credentials.
