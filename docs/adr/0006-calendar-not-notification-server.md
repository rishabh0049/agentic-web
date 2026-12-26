# 6. Calendar files instead of a notification server

**Status:** accepted

## Context

A correction matters only if the person hears of it, and they may not open the desk again.
Email or push messages need a server that knows who relies on which notice.

## Decision

Each publisher serves an unsigned `errata.ics` made from its verified feed. A deadline keeps
one event identifier across versions, so a correction moves the event. The desk also offers
reminders for the visitor's own dates, and an opt-in check when the page is opened.

## Consequences

- Changes reach a subscriber's own calendar with no account and no server that holds plans.
- The calendar app decides how often it looks, which can be a day or more.
- A calendar file cannot be signed in a way calendar apps check, so it is a prompt to look.

## Alternatives

- **Mail or push server.** Sooner and surer, at the price of accounts, cost and a store of
  who depends on what.
- **Service worker with background sync.** Support differs between browsers, and it cannot be
  relied on to run when nothing is open.
