# 5. Every agent write asks first

**Status:** accepted

## Context

The runtime runs `read` and `write` actions without a dialog and asks only for
`irreversible` ones. The specification requires confirmation before writes.

## Decision

Mark every state-changing action `irreversible`, supply our own dialog that names the
publisher, destination and arguments, and refuse to put several writes behind one click.
When the confirmed dialog named the site to be contacted, do not ask a second question.

## Consequences

- No agent can change the record unnoticed.
- More clicks than a silent write, even for changes that are easy to undo.
- Buttons the visitor clicks directly do not ask twice: the click is the confirmation.

## Alternatives

- **Silent reversible writes with undo.** Faster, but a prompt-injected model could fill a
  plan with steps the person never chose.
- **Change the runtime.** It is the official one and is used unchanged.
