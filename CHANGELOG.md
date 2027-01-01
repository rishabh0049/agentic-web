# Changelog

## Unreleased

- The desk can ask RecallDesk, another team's agent network, whether a product, food or
  vehicle has been recalled, after you approve the request.
- The desk refuses to contact any site it does not name, including one a partner's agents
  ask for.

## 1.0.0 - 2026-12-26

First release: the errata feed format, verification and command line; the Care Desk; three
demo organisations; agent networks for all four.

- The three demo organisations are now websites of their own: a grant application, an
  appointment request and a ride booking, which their assistants can fill in and send after
  you confirm. Each shows a correction next to the field it affects, marks what you already
  sent, and can pass the date to the Care Desk.
- A calmer Care Desk, with the demo reduced to a small strip.
- New layout: the assistant is a panel with chat and settings tabs, common questions are one click, and a
  light and dark switch with a new palette for both.
- The assistant can fix a broken step, add reminders and ask for dates with a chat form.
- `<errata-notices>`: one element that shows verified notices on any website.
- Calendar feeds for publishers, personal reminders and opt-in checking on open.
- Publish and sign notices in the browser.
- Restore a downloaded record, undo a removed step, accept a harmless change.
- Refuse plan dates that already miss a deadline or notice period.
- `npm run smoke` checks a deployment's headers and main journeys.
- Requests to another site are refused if they hold characters that cannot be seen.
- Mail and call links in the chat show the address they lead to.
- Starting the demo again no longer accepts a changed publisher key.
