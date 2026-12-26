# 7. The official browser runtime, unchanged

**Status:** accepted

## Context

Agents run in the visitor's browser through the runtime that comes with the specification.
We need behaviour it does not have: our own confirmation wording, a screen on what leaves for
a partner, and a label on outside links.

## Decision

Copy the runtime into `vendor/` and never edit it. Extend it only through the hooks it offers
and through our own code around it.

## Consequences

- Updating is a copy, and what other sites and checkers run is the code they already know.
- Its limits are ours: it asks only before `irreversible` actions
  ([ADR 5](0005-confirm-every-write.md)), renders its own chat markup, and a partner network
  can use any tool the runtime gives it.
- CodeQL and lint skip `vendor/`.

## Alternatives

- **Fork and patch.** Fixes the limits, and every upstream change then has to be merged.
- **Write a runtime.** Full control, at the price of conformance and interoperability.
