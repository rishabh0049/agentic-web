# 3. A signed, hash-chained log with pinning

**Status:** accepted

## Context

A signed "current values" file proves authorship but not history: a publisher, or someone
with the host, could swap in different past statements without trace.

## Decision

Publish an append-only log in which each entry carries the hash of the previous one, sign
the whole file, and have readers pin the key and last hash they saw.

## Consequences

- Forgery, rollback and rewriting are detected by anyone who read before.
- The first read trusts what it sees.
- The file grows with every change. 500 entries is ample for a notice page; beyond that,
  a later version would need checkpoints.

## Alternatives

- **Signature only.** Simpler, and blind to rewritten history.
- **Transparency log or blockchain.** Protects first-time readers too, but adds a third
  party, cost and operations. Pins could later be cross-checked by one without changing
  the feed.
- **Ed25519.** Fine choice; P-256 was taken because it is the signature algorithm Web
  Crypto supports most widely.
