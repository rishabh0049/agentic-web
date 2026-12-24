# 1. Receipts come from signed data, never from model text

**Status:** accepted

## Context

A correction can only be matched to a decision if both refer to the same, exact statement.
A model paraphrases, can invent, and can be steered by text it reads.

## Decision

A receipt is created only by copying a notice out of a feed that passed verification. A
partner agent's reply is shown in chat but cannot be saved or planned around. Agents choose
_which_ notice to save by id; they cannot supply its content.

## Consequences

- Every saved statement is attributable and reproducible.
- Organisations must publish a feed to take part. The cost is one static file.
- Free-form answers are not tracked.

## Alternatives

- **Save the agent's reply.** Works with any site, but records text nobody signed.
- **Scrape pages and diff them.** No cooperation needed, but changes in layout look like
  changes in fact, and nothing proves what was there before.
