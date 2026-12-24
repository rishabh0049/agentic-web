# 4. Rules, not a model, decide what broke

**Status:** accepted

## Context

"Is my plan still valid?" is the one answer that must not vary between runs or depend on a
visitor having an API key.

## Decision

Notices carry a typed value (`deadline`, `lead-time`, `required-items`, `text`). A pure
function compares it with the plan. Agents report its result and may explain it.

## Consequences

- Same inputs, same answer; testable with properties; works with no model.
- Only the typed kinds can be judged. A `text` change asks the person to read it.
- A new kind of fact needs a new rule and a new format version.

## Alternatives

- **Ask a model to compare old and new text.** Handles anything, but can be confidently
  wrong about the one thing that matters.
- **General rule language in the feed.** Flexible, but publisher-supplied logic is far
  harder to make safe.
