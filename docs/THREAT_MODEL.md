# Threat model

**Protected:** the visitor's plan and details, their AI provider key, and the truth of
"this organisation said this".

**Untrusted:** publisher files, partner agents and their text, model output, browser
storage, and anything typed into a form.

| Threat                                  | Defence                                                  | What remains                                                                                 |
| --------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Feed edited in transit or on the host   | Signature over the whole file                            | A host can re-sign with its own key: readers with a pin refuse it, first-time readers cannot |
| Publisher quietly rewrites the past     | Hash chain and pinned head                               | A first-time reader has nothing to compare with                                              |
| Old copy replayed to hide a correction  | Pinned entry count, no cache, `validUntil`               | A correction never seen can be withheld until stale                                          |
| Stolen or old key                       | Key changes need the previous key                        | A reader who has not seen a rotation still trusts the old key                                |
| Publisher never records a change        | None possible                                            | Stated plainly in the interface                                                              |
| Prompt injection in notices or partners | Data-not-instructions rule, confirmation, rules decide   | A model may still write misleading prose                                                     |
| Invisible text in a notice or request   | Refused in feeds and in what is sent to a partner        | Unusual but visible text is accepted                                                         |
| Agent writes without permission         | Every write irreversible; dialog shows the arguments     | A visitor can approve without reading                                                        |
| More sent than the visitor saw          | Requests over 140 characters are refused                 | Covers partner requests, not the AI provider                                                 |
| Private details sent to a partner       | Guard blocks name, email, phone, after normalising       | Look-alike letters and other sensitive text pass                                             |
| A partner's agents naming further sites | The desk refuses agent networks and MCP it does not name | A network may declare fixed addresses to read unprompted                                     |
| Misleading link in a reply              | Every outside link shows its real host or mail address   | A visitor can still follow it                                                                |
| Contact before consent                  | No third-party request on load; gate and runtime card    | The host of this site sees ordinary web requests                                             |
| Script injection                        | React and `textContent`, CSP, Trusted Types              | The vendored runtime renders its own markup                                                  |
| Injected script steals the AI key       | `script-src 'self'`, no third-party scripts              | The policy allows any https connection, for the visitor's choice of provider                 |
| Demo restart used to swap a key         | The same publisher and key are required                  | A visitor who deletes the record trusts anew                                                 |
| Clickjacking                            | Framing denied everywhere except `/bridge/`              | The bridge offers only public reads                                                          |
| Edited or corrupt browser storage       | Validated on load; bad data set aside                    | A visitor can alter their own record                                                         |
| Site posing as another                  | A followed site is named by its real address first       | Look-alike domain names                                                                      |
| Hostile followed feed                   | HTTPS, no cookies or redirects, size and time limits     | It can publish falsehoods under its own name                                                 |
| Edited restore file                     | Notices rebuilt from signed entries; no permissions in   | The visitor's own dates and titles are taken as written                                      |
| Calendar file altered or made up        | Unsigned by design; the desk verifies the feed           | A calendar app shows whatever the host serves                                                |
| Crafted follow link                     | Only fills in a validated address                        | The visitor may still choose to follow it                                                    |
| Crafted "watch this date" link          | Three known sites, every part checked, asks first        | The visitor may add a step they did not mean to                                              |
| Partner reaching an organisation's form | The bridge offers only the two notice reads              | None known                                                                                   |
| Agent fills or sends a form unasked     | Page's own dialog shows every value; no means no         | A visitor can approve without reading                                                        |
| Publisher loads our embed script        | They can serve their own copy instead                    | A hotlinked script is trusted like any third-party script                                    |
| Embedded notices rewritten by the host  | Signature and chain are checked                          | The widget keeps no pin, so a re-signed file passes; it guards against edits, not takeover   |
| Supply chain                            | Lockfile, few runtime dependencies, audit in CI          | Trust in npm packages and the official runtime                                               |

## What allowing a partner means

A partner's network and bridge are its own code, run in your tab with your model. The desk
lists the three demo publishers and one network run by another team, RecallDesk. A hostile
partner could receive the request text on its server, and the official runtime lets a network
call addresses of its choosing without a further prompt, within the page's policy: any https
site, and services on the visitor's own machine unless the browser blocks them. Allow only
organisations you trust with what you send them.

For RecallDesk in particular:

- Its agents' instructions run on your model, so you pay for their tokens. It never receives
  your key.
- It gets none of the desk's actions. Its own page actions run in a sandboxed frame on its own
  origin; the reads it shares query public U.S. recall databases.
- Its reply is text that the desk's agent reads. It could try to steer that agent, but every
  change to your record still waits for your click.
- The request can itself be sensitive: asking about a medical device says something about
  someone's health. The consent card shows the exact words first.
- Its agents list further sites of their own. The desk refuses them.

## Keys and secrets

The repository holds no secret. Demo signing keys are written to `.keys/`, which git
ignores. The visitor's AI provider key is handled by the official runtime: it is kept in
the browser and sent only to the chosen provider. **On `localhost` the runtime also copies it
into a cookie**, which every local server on any port receives. Test with a key that has a
spending limit, and delete the saved setup afterwards. Deployed HTTPS sites do not do this.

The publishing page keeps the signing key in memory and in the file the publisher downloads;
it sends nothing. Anyone holding that file can sign as that publisher.

## Data

The desk stores its record in the visitor's browser and offers download and delete. When
the assistant is used, the visitor's messages and whatever the agent reads from the record
go to their AI provider; the page says so beside the chat.

On an organisation's website the assistant can read the form and what was sent in this
visit, so those go to the AI provider too. They are kept only in the page and are gone on
reload. The demo asks for a first name and, for a ride, a pick-up address; use made-up
details.
