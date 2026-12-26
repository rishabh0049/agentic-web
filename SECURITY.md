# Security

Please report a vulnerability privately through the
[security advisory form](https://github.com/rishabh0049/agentic-web/security/advisories/new),
not in a public issue. Include the steps to reproduce it and what an attacker would gain. You
will get a reply as soon as possible, normally within a week.

Only the current `main` branch and the deployed demo are supported.

In scope: feed verification, consent and confirmation bypasses, private data leaving the
browser, and script injection. See the [threat model](docs/THREAT_MODEL.md) for what is
already known. Faults in the official runtime under `vendor/` are best reported
[upstream](https://github.com/cognizant-ai-labs/agentic-web) as well.

Please test against your own copy (`npm start`) where you can, and never send other people's
data to the public demo.
