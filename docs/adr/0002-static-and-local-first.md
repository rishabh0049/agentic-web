# 2. Static sites, state in the browser

**Status:** accepted

## Context

The MVP Profile runs agents in the visitor's browser. A carer's plan is sensitive. The
project must cost nothing to run and stay up through judging without attention.

## Decision

Four static sites and no server. State lives in `localStorage`. Checks happen when the
visitor asks.

## Consequences

- No accounts, no database, no breach of stored plans, no hosting bill.
- No alerts while the page is closed, and no sync between devices.
- `localStorage` can be cleared by the browser; the record can be downloaded.

## Alternatives

- **Server with scheduled checks and email.** Catches changes sooner, at the price of
  storing who relies on what.
- **IndexedDB.** Larger and asynchronous; the record is a few kilobytes, so the simpler API
  is enough. The `RecordStore` interface allows a later change.
