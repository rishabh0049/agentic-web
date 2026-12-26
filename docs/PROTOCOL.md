# The errata feed, version 1

A feed is one JSON file that lists what a publisher has stated and every change to it.

## Discovery

Serve it at `<site>/errata.json` with `Access-Control-Allow-Origin: *` and
`Cache-Control: no-cache`. An agent site may also name it in `agent-manifest.json`:

```json
{ "errata": { "feed": "./errata.json" } }
```

A publisher should also serve `<site>/errata.ics`, a calendar made from the feed, so that
readers can subscribe to changes. It is a convenience and carries no signature.

## Feed

| Field        | Type      | Meaning                                                 |
| ------------ | --------- | ------------------------------------------------------- |
| `errata`     | `"1"`     | Format version                                          |
| `publisher`  | object    | `id` (lowercase, digits, hyphens) and `name`            |
| `key`        | JWK       | Current public key: `kty` EC, `crv` P-256, `x`, `y`     |
| `issuedAt`   | date-time | When this file was signed                               |
| `validUntil` | date-time | The publisher promises to refresh before this           |
| `entries`    | array     | Append-only log                                         |
| `signature`  | base64url | ECDSA P-256 with SHA-256 over every field except itself |

Objects must have exactly the listed fields. An unknown field would be unsigned data inside
a signed file, so it is rejected.

## Entries

Every entry has `type`, `sequence` (from 1), `issuedAt`, `previousHash` and `hash`.

| `type`       | Further fields                                    |
| ------------ | ------------------------------------------------- |
| `publish`    | `noticeId`, `title`, `statement`, `kind`, `value` |
| `correct`    | the same, plus `reason` and `severity`            |
| `retract`    | `noticeId`, `reason`, `severity`                  |
| `rotate-key` | `newKey`, `endorsement`                           |

`severity` is `info`, `important` or `urgent`.

| `kind`           | `value`                        |
| ---------------- | ------------------------------ |
| `deadline`       | `{ "date": "YYYY-MM-DD" }`     |
| `lead-time`      | `{ "days": 0..3650 }`          |
| `required-items` | `{ "items": ["…"] }` (1 to 30) |
| `text`           | `{}`                           |

A notice is published once. It may be corrected any number of times without changing its
`kind`, and withdrawn once, after which it is closed. Its version is 1 plus the number of
changes.

## Limits

File 256 KB; 500 entries; title and publisher name 120 characters; statement and reason 500;
each required item 80. A notice id is up to 64 lowercase letters, digits and hyphens.
Text must not contain control, line or paragraph separator, direction-changing, filler, tag or
invisible characters, or variation selectors other than U+FE0E and U+FE0F. The zero-width
joiners U+200C and U+200D are allowed.

## Canonical form

Objects are written with keys sorted, no spaces, arrays in order, and values as
`JSON.stringify` writes them. Only JSON values are allowed, to a depth of 20.

## Hashes and signatures

Each input starts with its own label, so a signature for one purpose cannot be used for
another.

| Value         | Input                                                                 |
| ------------- | --------------------------------------------------------------------- |
| `hash`        | `"errata-entry/1\n"` + canonical entry without `hash`                 |
| `signature`   | `"errata-feed/1\n"` + canonical feed without `signature`              |
| `endorsement` | `"errata-rotate/1\n"` + canonical `{ publisherId, sequence, newKey }` |

Hashes are written `sha256-` + base64url. The first entry's `previousHash` is `sha256-`
followed by 43 `A` characters. `endorsement` is signed with the **previous** key.

## Reading a feed

1. Validate the shape and limits.
2. Verify `signature` with `key`.
3. Recompute every hash and check the chain.
4. With a saved pin, require the same publisher id, at least as many entries, and the same
   hash at the pinned position.
5. With a saved pin, require each later key change to be endorsed by the key before it, and
   the final key to equal `key`.
6. Replay the entries.
7. Save the new pin: publisher id, key, entry count, last hash.

A reader without a pin trusts the key it sees first.

## Publisher duties

- Never edit or remove an entry. Correct or retract instead.
- Re-sign before `validUntil` (`npm run errata -- sign`).
- Keep the private key offline and out of version control.
- To change keys, use `rotate-key` while you still hold the old one. A lost key cannot be
  recovered: readers will refuse the new one.
