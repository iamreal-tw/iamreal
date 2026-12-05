# Card proof API

Status: **Draft**. The interface between the cardholder's device (`web/`,
later the apps) and the server for one card proof. The server is the
Worker (`worker/`). Terms follow
[`GLOSSARY.md`](../../GLOSSARY.md). The formats of the values are defined in
[`spec/`](../../spec/README.md); this document only says which request
carries which value.

This is not part of the protocol specification: nothing here changes what a
record is or how it is verified. It can change without invalidating records.

## Rules for every endpoint

- Same origin as the page. No cookies, no credentials, no CORS headers.
- Requests and responses are JSON (`application/json`, UTF-8) unless stated.
- Responses carry `Cache-Control: no-store`, except the static files and
  the list of faces (`faces`).
- Every response carries `X-Content-Type-Options: nosniff`.
- **A request that carries a scoped ID or a short ID is a `POST` with it in
  the body, never in the URL.** Of a short ID that is so for `face-preview`,
  `card-page` and `card-image`, which a client sends once a card proof was done (`card-page` lists when): the
  network the service is reached through keeps the address of a request,
  and lists no field of its body (ADR-0039, "不動的線").
- **Every endpoint can answer `429` `rate_limited`**, with a `Retry-After`
  header: the number of seconds to wait, a whole minute at most. The server
  counts the requests of one network in each minute, an IPv4 address by
  itself and an IPv6 address by its /64, and counts them apart in ten
  classes, so that being over one's limit does not stop the others
  (ADR-0026): `challenges`; `card-state`; `records`; `card-face`; the public reads `config`, `fingerprint`,
  `rebuild` and `faces` together; `counts`; `feedback`
  ([`feedback.md`](feedback.md)); `face-preview` and `card-image`
  together; `card-page`; and the visitors' pages.
  A request that is answered `429` was not read: it does not count towards
  a challenge's five submissions, and nothing is kept of it. The limits
  are more than a household or an office behind one address uses; they
  are the maintainer's settings and not part of this document. A request
  that was answered `429` can be sent again as it was once the time has
  passed: the card does not have to be read or sign again for it. The web
  page and the two apps offer to send again after a `429` to
  `challenges`, `card-state` or `records`, and a `429` to a `config`
  without the mark (`config`, below) does not stop their card proofs.
- **Every endpoint that asks the proof log can answer `503` `busy`**, with
  a `Retry-After` header: the proof log is overloaded and turned the
  request away (ADR-0026, "Durable Object 撐不住時"). Like a `429`, the
  request can be sent again as it was once the time has passed. A
  submission turned away after it was counted is kept in the connection
  log as a refused one (error `busy`); one turned away before is not.
  `config` answers `503` `busy` too, when it carries the mark of a card
  proof's start and too many card proofs started in this minute (`config`,
  below).
- **The server keeps a connection log of one kind of request, and of no
  other** (ADR-0022): a submission of a record (`POST /api/v1/records`)
  that carried a challenge the server issued and that it counted towards
  the challenge's five (under `records`: "a submission counts once the
  challenge passed the first look"). For each such submission it keeps one entry, for
  31 days, after which the entry is deleted:
  - the request ID, the time, the HTTP status answered, the IP address the
    request came from, the country code and the AS number of that address,
    and the card proof device ID if the request carried one (`device_id`,
    under `records`);
  - for a submission that became a record, the record's `seq`, and not the
    body: it is in the proof log;
  - for a submission that did not, the error code answered and the body as
    it came (the scoped ID, the accounts, the challenge, the proof): what
    it takes to reproduce a failed verification.

  Nothing is written for any other request: a page, a static file,
  `config`, `challenges`, `card-state`, `card-face`, `fingerprint`, `faces`,
  `face-preview`, `card-page`, `card-image`, a count (`counts`,
  which is kept elsewhere and without an address: see there), a feedback
  (`feedback.md`, kept elsewhere and without an address too), and a
  submission that was not counted: one that is not well formed, one refused because
  card proofs are stopped, and one whose challenge does not pass the first
  look (the server did not issue it or it has expired, a record was
  already written for it, or it was counted five times). Those can be sent
  without end by anyone, so they are not kept. In particular the server
  keeps no entry that puts the scoped ID of a `card-state` request next to
  an IP address. The entry of a submission that became a record does put an
  IP address next to a `seq`, and through it next to a scoped ID and its
  accounts, for those 31 days; the privacy notice says so. The network the
  service is reached through has its own view of requests' addresses, for
  the same 31 days: a sample, not every request (ADR-0022).
- Every API response carries the header `X-Request-Id`. For a request that
  has an entry in the connection log, the entry carries the same ID. For
  any other request the server writes nothing, unless it fails itself
  (`500`): then one line with the ID, the endpoint and where it failed, and
  nothing that came in the request, to its live log, which is not kept. The
  device shows the ID next to an error from the server, so that a
  cardholder can report it.
- A request body that the endpoint reads is at most 64 KB (65,536 bytes); a
  larger one is `400` `malformed`. (`counts` has a limit and an answer of
  its own: see there; so has `feedback`, `feedback.md`.) `challenges` takes no body and does not
  read one: whatever is sent with it, of any length, is ignored.
- A body that is read is `400` `malformed` unless it is UTF-8 without a byte
  order mark and one JSON value with nothing but whitespace around it. No
  request nests arrays and objects more than 3 deep; one that nests more
  than 16 deep is `malformed` whatever else it holds. What each endpoint
  requires of the value is under "Reading the request" (`records`) and holds
  for `card-state` too: exactly the keys listed, each once, spelled as
  shown.
- Besides the codes listed per endpoint: `404` `not_found` for a path that
  is no endpoint; `405` `method_not_allowed` for an endpoint asked with
  another method, with the header `Allow` naming the one it takes; `500`
  `internal`.
- An error is a 4xx or 5xx status with `{"error":"CODE"}`. The device shows a
  message for the code. Of a failure of its own (a card that cannot pass, a
  challenge it refused) it tells the server one thing: a reason code of a
  fixed table, in a count (`counts`; ADR-0032). Nothing else of the failure
  leaves the device (ADR-0016).
- The device treats every value it receives as described under "What the
  device does with it". The server deciding a value is never enough
  (ADR-0016).

## `POST /api/v1/challenges`

Issues a challenge ([`spec/challenge.md`](../../spec/challenge.md)).

- Request: empty body. It carries no account, no platform, no scope and no
  scoped ID. A challenge is not issued for a platform or a list: the
  declaration code the card signs names them
  ([`spec/declaration-code.md`](../../spec/declaration-code.md)).
- Response `200`: `{"challenge":"2026-11-16.000G40R40M30E209185GR38E1W"}`
- The server stores the challenge with the time it was issued. It is usable
  for 10 minutes, for one accepted card proof, and for at most 5
  submissions.
- The server writes nothing for this request. A challenge is in its
  connection log only inside the body of a counted submission that did not
  become a record ("Rules for every endpoint").
- Errors: `429` `rate_limited`, `503` `busy` ("Rules for every endpoint");
  `503` `paused` (under `records`, below): no challenge is issued.

When the device asks for it: once the card is read and its certificate
passed, after `config` and before it downloads the CRL's index. The server
accepts the root of the second newest CRL only for a challenge issued
before it learned of the newest, or at most 2 minutes after
([`spec/revocation-tree.md`](../../spec/revocation-tree.md), "Who checks
what"): a challenge issued before the device read the index is one, so a
CRL that changes during the card proof does not make it `root`. The card
signs that challenge if its first signature (the one with the PIN, over
the scope string) was made less than 3 minutes after the device asked for
it, by the device's clock, and the cardholder confirms on the same date in
Taiwan. The last signature comes at most 5 minutes after the first (the
PIN is kept no longer), so the challenge is at most 8 minutes old when the
card signs it: at least 2 of its 10 minutes are left for the proof and the
submission. Otherwise, and when that request got no challenge (any
failure: it is not a stop, and it is not counted), the device asks for a
new one when the cardholder confirms. A last signature made again (a card
that left, a blocked window) signs the same challenge. A card proof that
asks for its challenge at the confirmation can still meet a CRL that
changed more than 2 minutes before, and stop at `root`.

What the device does with it, before the card signs it: checks the format
in its one spelling; checks that the date is today in Taiwan by the
device's own clock, and stops otherwise.

## `POST /api/v1/card-state`

The state of one card, as computed by the record rules
([`spec/record-rules.md`](../../spec/record-rules.md)): its whole list of
accounts, the date of its last card proof, and what the rules count for it.
One request answers for all platforms, because the card has one scoped ID
for all of them (ADR-0017).

- Request: `{"scope_string":"…","scoped_id":"…"}`. It carries no platform.
- Response `200`:

  ```
  {"last_card_proof":"2026-11-04","proofs_on_last_date":1,"daily_limit":3,"platforms":{"threads":{"current":"bob","last_declared":"bob","switch_count":1}},"count":137}
  ```

  - `last_card_proof` is the card's. A card with no valid record has
    `null`; this is not an error.
  - `proofs_on_last_date` is the number of valid records of the card dated
    `last_card_proof`, 0 for a card with no valid record. It is not an item
    of the record rules' state: the server counts it for its own limit
    (`daily_limit`, below), and anyone can count it from the proof log.
  - `daily_limit` is the most records of one card the server writes with
    one date: 3 on the production site; on the test site a setting the
    maintainer can change, usually 20 (`worker/README.md`, "一天的上限"). It is the
    server's rule, not the record rules' ([`spec/record-rules.md`](../../spec/record-rules.md),
    "Not part of these rules"; ADR-0018); each site has its own, and it is
    the same for every card.
  - `platforms` has one entry for every platform this proof log accepts
    ([`spec/scope.md`](../../spec/scope.md)), keyed by the platform ID,
    whether or not the card declares an account there. The order of the
    entries means nothing.
  - Each entry is the state of the card's slot on that platform:
    - `current` and `last_declared`: the account, or `null` when the rules
      have none.
    - `switch_count`: the number of switches the slot has used, 0 to 5.

    A slot the card never used has `null`, `null` and 0.
  - **The card's list** is the `current` of every entry where it is not
    `null`. It is not sent a second time in another form.
  - The dates of the individual switches are not sent. The rules do not
    read them; they are in the proof log.
  - `count` is the number of records the answer was computed at: every
    record stored at that moment, not the count of the last line published
    in `fingerprints.jsonl`. The answer carries no proof log fingerprint.
- Errors: `400` `malformed`, also for a scope this proof log does not accept;
  `429` `rate_limited`, `503` `busy` ("Rules for every endpoint").

The server sends facts, not conclusions. The device computes the rest from
them and from today's date in Taiwan by its own clock:

| What the cardholder is told | How the device gets it |
|---|---|
| Records of today, out of `daily_limit` | `proofs_on_last_date` if `last_card_proof` is today; 0 if it is earlier. If it is later, a card proof dated today is `date_order` (a card's dates do not go back). With `daily_limit` or more, the server writes no card proof of the card today |
| Switches left on a platform, out of 5 | 5 minus that entry's `switch_count` |
| What a list would do on a platform | Its entry against the slot: `first`, `refresh`, `switch`, `withdraw`, or blocked ([`spec/record-rules.md`](../../spec/record-rules.md), "Event rules") |

What the device does with it: shows the card's whole list, and lets the
cardholder change it. Before the card signs, the device shows the whole list
that will be signed and what it does on every platform, including the
accounts it withdraws by leaving them out and the switches it uses up; a
list that the rules would refuse (`switch_limit`, `empty`), or that the
server would not write today (`daily_limit`), is not offered. The device cannot check the answer without the whole
proof log. A wrong answer cannot identify the cardholder. It can mislead them:
a state that hides an account would lead to a list without it, which
withdraws it; a wrong `switch_count` would hide how many switches are left. The
cardholder sees the list before signing, and the proof log would show what the
server answered wrongly.
[`spec/list-consequence.md`](../../spec/list-consequence.md) defines how the
device reads this answer and the platform table of `config`, and what it
computes for a list, with test vectors.

What the device does with what it cannot read. "A platform the device does
not know" is one that has no row it can read in the platform table of
`GET /api/v1/config`, or that the device has no definition of its own for
(`config`, below).

- **`current` is not `null` on a platform the device does not know**: the
  device keeps that account in the list exactly as it is, in its place in
  the order of the list (ascending by platform ID, compared by byte
  values), and shows it as a row that cannot be changed or removed. A list
  without it would withdraw an account the cardholder did not choose to
  withdraw. The device cannot check the `username` against a format; it
  checks only what every platform ID and every `username` satisfy: the
  platform ID is 1 to 21 characters of `a-z`, `0-9`, `-`, and the
  `username` is 1 or more printable ASCII characters without `"` and `\`.
  If either fails, the device treats the state as unread (below).
- **An entry for a platform the device does not know, with `current`
  `null`**: the device ignores it and does not offer the platform.
- **A platform of the table has no entry**: the device does not offer it.
- **No response, a response without `platforms`, or one in which it cannot
  read `last_card_proof`, `proofs_on_last_date`, `daily_limit`, `count` or the entry of a
  platform it knows**: the device treats the state as unread and does not
  go on to the declaration. Without the state it cannot build the list.
- **A field it does not know, in the response or inside an entry it can
  otherwise read**: the device ignores the field.

## `POST /api/v1/records`

Submits one card proof: the card's whole list of accounts.

- Request: the fields of a record except `seq`
  ([`spec/record.md`](../../spec/record.md)):

  ```
  {"scope_string":"…","scoped_id":"…","accounts":[{"platform":"threads","username":"alice"}],"challenge":"…","issuer":"G3","smt_root":"…","circuit":"…","proof":"…"}
  ```

  `accounts` is required and is the whole list: the same accounts in the
  same order as in the record, ascending by `platform`, each platform at
  most once, `[]` for none. The server does not sort it, does not merge it
  with the card's current list and does not fill in anything. The list is
  what the card signed; any other list fails verification.

  The request may carry one more key, `device_id`: the card proof device ID
  (ADR-0039), 16 random bytes as 32 lowercase hexadecimal digits, which the
  page or the app made and replaces after 31 days. It is no field of the
  record and is never written to the proof log: the server keeps it only in
  the connection log's entry of this request ("Rules for every endpoint").
  A request without it is taken as ever. So is one whose `device_id` is not
  such a string, whatever its type: the value is dropped, as if the key had
  not been sent, and the entry says none. A card proof is not refused over
  a value that is kept only for the connection log.

  The request is JSON, not a line of the proof log. The order of the keys of
  the request and of an account, and whitespace between tokens, are free;
  the server writes the proof log line itself from the template. What is not
  free is the content: the order of the accounts in the list, and one
  account per platform.

- The server, in this order: reads the request (below); checks every
  field's format; checks the challenge (issued by it, less than 10 minutes
  ago, not accepted before, at most 5 submissions); verifies the record
  ([`spec/proof-verification.md`](../../spec/proof-verification.md)); checks
  that `smt_root` is the root of the newest CRL of `issuer` in the mirror,
  or of the second newest for a challenge issued while the list was
  changing, and that the newest is at most 3 days old; applies the record
  rules. If everything passes it appends the record and marks the challenge
  as accepted, in one transaction.
- Response `201`:

  ```
  {"seq":138,"record_hash":"…","ordinal":42,"card_image_version":"5e3d92c8bbb9","kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":1}],"face_permit":"2.138.1795327200.1803139200.6a6a…","face_permit_expires":1803139200}
  ```

  `ordinal` is the card's ordinal once the record is applied: the place of
  its first valid record among the first valid records of every card of the
  proof log ([`spec/record-rules.md`](../../spec/record-rules.md), "The
  ordinal"). It is the same for every record of the card: this record gives
  it only when it is the card's first. Anyone computes it again from the
  proof log.

  `card_image_version` is the version in the address of the image the
  page of the card's short ID has as its link preview, once the record is
  applied (`/p/<short ID>/card.png?v=…`; `worker/README.md`,
  "每一張島民證明的預覽圖"): the page asked right after this answer has
  the same. It is null when that page has no image of its own: the card
  declares no Threads account, or the short ID resolves to more than one
  card.

  `face_permit` is the permit to choose a face for the card (`card-face`,
  below), and `face_permit_expires` the moment it expires, in seconds since
  the epoch. Both are null when the page of the card's short ID does not
  draw the card once the record is applied: the card declares no Threads
  account. A card has one permit at most: a new record of the card ends the
  one before, whether or not it gives another. The device does not read
  what is in the permit. A client that shows how long the cardholder can
  still choose is to follow `face_permit_expires`, not a length of time
  written into it. The two apps read the field and keep the permit on the
  phone until that moment ([#902](https://github.com/iamreal-tw/iamreal/issues/902));
  the web page does not read it and holds the permit in memory only.

  A site gives permits of one of two kinds, and takes only the kind it
  gives ([`worker/src/face-permits.ts`](../../worker/src/face-permits.ts)):

  - **Signed**, when the site has the key for it (`worker/README.md`,
    "選卡面"): `2.<seq>.<issued>.<expires>.<mac>`. `seq` is this record's;
    `issued` and `expires` are moments in seconds since the epoch; `mac` is
    an HMAC-SHA-256 under the site's key, in lowercase hex, over the
    purpose and version, which proof log the site serves, the record's
    scope string, scoped ID, `seq` and record hash, and the two moments.
    It expires at the first moment, in Taiwan, of the date on which the
    card's page begins to say that the last card proof is more than three
    months old: the record's date and 91 days. The server keeps nothing of
    it; what it checks one against is the `seq` and record hash of each
    card's last record, which the proof log has anyway. A site's permits are of no use at another site, and a new key ends
    every permit the key before it signed.
  - **Unsigned**, when the site has no key: the moment it expires, in
    seconds since the epoch, a `.`, and 32 random bytes in lowercase hex.
    It expires 30 minutes after the record was written.

  `kinds` has one entry for every platform on which the record has a kind
  ([`spec/record-rules.md`](../../spec/record-rules.md)), in ascending order
  of `platform`; there is at least one. `kind` is `first`, `refresh`,
  `switch` or `withdraw`. `username` is the account: the one
  the list has for that platform, or for `withdraw` the one that was
  withdrawn. `account_cards` is the number of cards whose `current` on that
  platform is that `username`, in the record's scope, once the record is
  applied (after a withdrawal, the cards that still declare it). The same
  `username` on another platform is another account and is not counted.

  The link the device asks the cardholder to put on a profile is the page
  of the card, by its short ID
  ([`spec/scoped-id.md`](../../spec/scoped-id.md)); it does not depend on
  this response. The device uses `kinds` to tell the cardholder what was
  recorded, `account_cards` only to say whether other cards declare the
  same account, `ordinal` in the text it suggests for sharing the link and
  to tell the card from another of the same short ID (`card-page`,
  `card-image`), `face_permit` only to choose a face (`card-face`), and `card_image_version` to know whether an app has the
  card's image (`card-image`) and in the link it suggests for sharing, as
  `?v=` after the card's page: the address changes whenever anything
  drawn on the card does, so a platform that keeps previews by address
  fetches the preview again then; when nothing drawn changed, the address
  is the one shared before, and the preview it kept draws the same card. A wrong number or
  version cannot identify the cardholder. A device
  that cannot read `kinds` or `account_cards`, or gets a `kind` it does not
  know, treats them as unknown and says only that the list was recorded:
  the record is in the proof log by then. A device that cannot read
  `ordinal` suggests the text without a number; one that cannot read
  `card_image_version` suggests the card's page without `?v=`.
  [`spec/records-response.md`](../../spec/records-response.md) defines how
  the device reads this response and how it compares `kinds` with what its
  confirmation screen said, so that every client tells the same.
- Errors:

  | Status | Code | Meaning |
  |---|---|---|
  | `400` | `malformed` | The request cannot be read, or a field is not in its format |
  | `400` | `scope` | The scope is not accepted by this proof log |
  | `400` | `platform` | An account of the list is on a platform this proof log does not accept |
  | `503` | `paused` | The server accepts no card proof for now. Nothing is wrong with the request, which was not looked at beyond its format |
  | `400` | `challenge_unknown` | Not issued by this server, or expired |
  | `400` | `challenge_used` | A card proof was already accepted for it |
  | `400` | `challenge_attempts` | Submitted more than 5 times |
  | `400` | `proof` | The record does not verify |
  | `400` | `root` | `smt_root` is not the root of the issuer's newest CRL, nor of the second newest for a challenge issued before the server learned of the newest or at most 2 minutes after |
  | `400` | `date_order` | The record rule of that name (check 4): the challenge's date is more than 4 days before the latest date among the valid records of the proof log, or before the card's `last_card_proof`. The second happens to a card that took two challenges around midnight and submitted the later-dated one first; the earlier one cannot be submitted, and the card proof is made again with a new challenge. The whole list is refused; nothing is recorded for any platform |
  | `400` | `empty`, `switch_limit` | The record rule of that name. The whole list is refused; nothing is recorded for any platform |
  | `400` | `daily_limit` | The record rules accept the record, but the server has written `daily_limit` records of the card with the challenge's date (`card-state`). It is the server's rule, not the record rules'. The whole list is refused; the card proof can be made the next day |
  | `503` | `crl_stale` | The newest CRL of the record's issuer key is more than 3 days old, or the server has none; no card proof of that issuer key is accepted |
  | `429` | `rate_limited` | The network sent too many submissions in this minute ("Rules for every endpoint"). The submission was not read and does not count |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint"). The same submission can be sent again |

  A submission that fails leaves the challenge usable, up to the 5
  submissions. The challenge is looked at twice (below), and a submission
  counts once the challenge passed the first look, wherever it fails after
  that: a proof that does not verify, `crl_stale`, a root that is not
  accepted, a list the record rules refuse, a `challenge_used` or
  `challenge_unknown` of the second look, and a `500` when the server's
  verifier could not run or the record could not be written. One that is
  `paused`, or `challenge_unknown` or `challenge_used` at the first look,
  does not count. Neither does one the server fails on
  (`500`) before it has counted it: it could not read its settings or what
  it stores, or the write that counts the submission itself failed. The
  submissions that count are the ones the connection log has an entry for,
  short of a failure of the server between counting one and writing its
  entry
  ("Rules for every endpoint"): so a challenge has five entries at most,
  the one of its record among them. That includes a submission the second
  look refuses with `challenge_used` or `challenge_unknown`: it was counted
  by then, and its entry has its body.

  **Reading the request**, and which of `malformed`, `scope` and `platform`
  it gets:

  1. The body is one JSON object with exactly the keys of the example, or
     those and `device_id`, each once, spelled as shown. Every value except
     `accounts` and `device_id` is a string; `accounts` is present;
     `device_id` may hold anything (above). Otherwise `malformed`:
     not JSON, a missing key (also `accounts`), an extra key, a key twice,
     a key in another case, a value of another type. This comes first
     because without it there is no scope to look at.
  2. `scope_string` is not a scope of this proof log: `scope`.
  3. `accounts` is a list, every element of it is an object with exactly
     the two keys `platform` and `username`, each once, both strings, and
     at least one `platform` is not a platform ID of this proof log:
     `platform`.
  4. Anything else that is not in its format: `malformed`. For the list:
     `accounts` is not a list; an element is not an object of exactly those
     two string keys (an extra key, a key twice, a key in another case,
     `null`), whatever the other elements are; a platform twice; accounts
     not in ascending order; a `username` that is not in the format of its
     platform.

  A submission that ends at one of these four steps does not count towards
  the 5.

  When several of the later codes apply, the first in this order: `paused`,
  `challenge_unknown`, `challenge_used`, `challenge_attempts`, `proof`,
  `crl_stale`, `root`, the record rules in their own order, then
  `daily_limit`. A proof made for one list and submitted with another is
  `proof`: the declaration code does not match.

  The challenge is looked at twice: before the proof is verified, and again
  at the moment the record is written. A challenge that passed the first
  time can be `challenge_used` the second time, when it was submitted twice
  at once and the other submission was written first; or
  `challenge_unknown`, when its 10 minutes ran out in between: the second
  look is by the server's clock at the moment of the write, so a challenge
  submitted in its last moments can expire while the proof is being
  verified. Nothing is written then, and the submission has counted. Of two
  submissions of one challenge at the same moment, at most one is written.

  **`paused`**: the server accepts no card proof for now, and issues no
  challenge. Two causes:

  - The maintainer stopped taking card proofs, from the admin or by the
    setting `CARD_PROOFS_PAUSED` (ADR-0033, ADR-0041; `worker/README.md`,
    "停止和恢復收過卡"). `config` says so (`paused`). The Worker refuses
    before it asks the proof log's object; the daily publication goes on.
    Each stop and resume from the admin is a line of a public file
    (`card-proof-pauses.jsonl`, "Public files").
  - The state of the cards the server stores was computed by another
    version of the record rules than the one it runs
    ([`spec/record-rules.md`](../../spec/record-rules.md), "The version
    number"), and writing a record from that state could accept one the
    rules refuse. `config` does not say this one.

  `card-state`, `config`, `fingerprint` and the visitors' pages answer as
  ever. What the device does: when `config` says `paused` it says so before
  a card is read, and stops reading one if `config` says it on the way;
  when `challenges` or `records` answer `503` with `error: "paused"`,
  the response includes `pause_reason: "proof_untrusted"` if either switch
  identifies a proof incident. When stopped after step 1, the device says
  nothing was published and shows the request ID when available. With
  `proof_untrusted` from either `config` or the refusal, omit the invitation
  to come back later; absent or unrecognized reasons keep the usual wording
  (`design/copy/card-proof.md`). Sending the same
  record again is not offered: it would be `paused` again until the
  maintainer resumes, so the device offers only going back to the beginning.

  A server that cannot run its proof verifier answers `500` `internal`. That
  is not a verdict on the proof: the record is not written.

  `switch_limit` does not say which platform is blocked. The device knows
  from the state it showed; if it is surprised by the code, the state has
  changed, and it asks for it again.

  A device that gets a code it does not know shows it as an error of the
  server, with the request ID, and treats the card proof as not recorded.

  "More than 3 days old" compares dates in Taiwan: the server's date is
  later than the CRL date plus 3 days. The two newest CRLs are the two
  usable ones with the highest `crl_number`; when the second newest is
  accepted is in [`spec/revocation-tree.md`](../../spec/revocation-tree.md),
  "Who checks what".

## `POST /api/v1/card-face`

Chooses a face for a card, with the permit its last card proof gave
(`face_permit`, under `records`). From then on the card's page and its link
preview draw the card with that face. The card can choose again, another
face or the same, until the permit expires or the card's next record is
written; after that, it chooses only with a new card proof. The permit is
given only to a card proof that the card signed, and it chooses a face and
nothing else: it writes no record, and changes no account and no date
(ADR-0006 is about records; ADR-0016, "app 在手機上留下什麼"). Whoever
holds a permit chooses with it: a device keeps it to itself.

- Request: `{"scope_string":"…","scoped_id":"…","face_permit":"…","face":"black-bear"}`.
  `face` is the code of a face of the list (`faces/index.jsonl`, "Public
  files"). It is read as `card-state` reads its own, with these four keys.
  With a signed permit the request may also be
  `{"face_permit":"…","face":"black-bear"}`, these two keys alone: the card
  is the one of the record the permit names. A request that names another
  card than that one is refused as `permit_unknown`.
- A political face (`worker/README.md`, "卡面的清單") is chosen only in the
  30 minutes after the permit was issued, whatever the permit's own
  moment: for such a face the card is there each time.
- A choice counts toward no limit of a day (`daily_limit` is of records):
  the limit of this endpoint is the one by IP address ("Rules for every
  endpoint").
- Response `200`: `{"card_image_version":"5e3d92c8bbb9"}`: the version of
  the link preview of the page of the card's short ID with the face, as
  `card_image_version` under `records`; null when that page has no image of
  its own. The device puts it in the link it suggests for sharing.
- The face chosen is not part of the proof log. Nothing of the proof log,
  its files, its fingerprint or the card state file changes, and a rebuild
  from the proof log keeps it. The server keeps, for each card that chose
  one, the code of the face; a face that is taken off the list is drawn as
  the default face on the cards that chose it, until it is back. Of a
  signed permit it keeps nothing; of an unsigned one the SHA-256, the card
  and when it expires, until it expires.
- The server writes nothing else for this request: it has no entry in the
  connection log ("Rules for every endpoint").
- Errors:

  | Status | Code | Meaning |
  |---|---|---|
  | `400` | `malformed` | The request cannot be read, also for a scope this proof log does not accept or a scoped ID not in its format |
  | `400` | `permit_unknown` | Not a permit this site takes, or one the card's next record ended |
  | `400` | `permit_expired` | The permit's moment has come; or the face is a political one and the permit was issued 30 minutes ago or more |
  | `400` | `permit_card` | An unsigned permit of another card |
  | `400` | `face_unknown` | No face of the list has this code, or it was taken off the list |
  | `429` | `rate_limited` | ("Rules for every endpoint") |
  | `503` | `busy` | ("Rules for every endpoint") |

  At a site that signs its permits, the permit is looked at in this order:
  its format; whether its `seq` is that of a card's last record, one that
  gave a permit; the card the request names, if it names one; its HMAC;
  then its moment, the 30 minutes of a political face, and last the face.
  Everything up to the HMAC answers `permit_unknown`: a permit with any
  part changed, another card's, another site's, one an earlier key signed
  and a text that is no permit are not told apart, and `permit_expired` is
  answered only for a permit the site's key signed. `permit_card` is never
  answered there.

  At a site without the key: the format (`permit_unknown`); the moment in
  the permit (`permit_expired`, whether or not the server gave it); whether
  the server has it (`permit_unknown`); its card (`permit_card`); the face.

What the device does with it: the web page keeps the permit in memory,
never in storage, and it is gone once the page is left. The apps keep it
on the phone with the island proof ([#902](https://github.com/iamreal-tw/iamreal/issues/902);
ADR-0016, "app 在手機上留下什麼"): out of backups, replaced by the next
card proof's, deleted when the phone forgets the card, when its moment has
come and the page of faces is opened, and when the server refuses it. From
their home screen they send it alone, with the face. With `permit_unknown`
or `permit_expired` the device tells the cardholder that changing the face
takes another card proof.

## `GET /api/v1/config`

- **The mark of a start: `GET /api/v1/config?start`.** A client asks for
  `config` with `start` (the parameter's value is not read) once a card
  proof, when the cardholder presses the button that begins it, before a
  card is read. Only that request is counted against the site-wide limit:
  how many card proofs may start in a minute, all networks together
  (ADR-0026, "全站的總量上限"). Over it, `config` answers `503` `busy`
  with `Retry-After`, and the client tells the cardholder that too many
  people are using it now, before a card is read. Every other time a
  client asks for `config` (when a page opens, while a card is read) it
  does so without the mark, and only the per-network limit applies; a
  `429` or a `503` then does not stop a card proof, which goes on with
  the `config` it already has. The apps go on with the start's answer;
  they ask again, without the mark, only when the start had no answer they
  can use, or for a card proof that does not begin at the home screen
  (重新輸入 PIN 碼). The web page asks again while the card is read.
- Response `200`:

  ```
  {"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}],"min_app":{"android":{"build":12,"from":"2027-03-01"},"ios":{"build":9,"from":"2027-03-01"}}}
  ```

  - `paused` is `true` while the maintainer has stopped taking card proofs,
    from the admin or by the setting (ADR-0033, ADR-0041; `worker/README.md`,
    "停止和恢復收過卡"): `challenges` and
    `records` then answer `paused`. It says nothing of the other cause of
    `paused` (the record rules' version, under `records`), which only those
    two find. A server that does not send it (the Go backend) has not
    stopped; a device reads its absence as `false`.
  - `pause_reason` accompanies `paused: true` when the reason is known.
    If `CARD_PROOFS_PAUSED` is `"true"` and the admin switch cannot be read,
    the response is still `200` with `paused: true` and no `pause_reason`.
    `maintenance` is the ordinary stop and keeps the usual message about
    existing proofs. `proof_untrusted` means that a problem with the proof
    technology has put the validity of existing proofs in question (ADR-0031).
    It takes precedence when both switches stop card proofs. If the field is
    absent or has an unrecognized value, say only that obtaining and updating
    island proofs is paused. Ignore the field when `paused` is false.
    `challenges` and `records` also include `pause_reason` in their
    `paused` errors for a proof incident, as described under `records`.
  - `platforms` is the platform table of this proof log
    ([`spec/scope.md`](../../spec/scope.md)), one element per row, in
    ascending order of `platform`: the platform ID, the display name, and
    the `username` format exactly as written in the table.
  - `min_app` is the minimum app version
    ([`spec/min-app.md`](../../spec/min-app.md), ADR-0035): for the Android
    app and the iOS app, the lowest build that may still do a card proof
    (`build`) and the date in Taiwan that bound starts on (`from`). The
    production site and the test site each have their own values. The Go
    backend does not send it.

The device asks for it at every card proof, before it shows the list.

What an app does with `min_app`: reads its own entry (`android` or `ios`) and
compares its own build with it, as [`spec/min-app.md`](../../spec/min-app.md)
says. Before `from`, a lower build goes on and says from which date it can
no longer do a card proof; from `from` on, it stops before it asks for the
PIN or reads the card. A `min_app` it cannot read stops it the same way.
The web page does not read it: the page comes from the server at every card
proof, so it has no version to be too old. The server does not look at app
versions when it accepts a card proof.

What the device does with `crl_max_age_days`: uses the smaller of this
number and its built-in 7
([`spec/revocation-tree.md`](../../spec/revocation-tree.md)).

What the device does with `platforms`: offers the platforms of this table
that it has a definition of its own for (their names, how an account is
written), shows its own names for them, not the `display_name` of this
table, and checks a `username` the cardholder types against the format of
its platform given here, as a whole value, before the declaration code is
computed. A platform of this table that the device has no definition of its
own for is a platform the device does not know (`card-state`, above). A
`username_format` is one character class followed by one length range,
`[…]{m,n}` ([`spec/scope.md`](../../spec/scope.md)); the device reads that
form itself, and a row whose format is not in it is a row it cannot read.

**The table is a convenience for the device.** Which platforms a proof log
accepts, and in which format, is decided by the table of the specification,
which every re-verifier has; a row the server adds on its own leads to
records that make the log file broken. The device does not take from
this response, or from any other, which scope string the card signs
(ADR-0016). A wrong table cannot identify the cardholder, and it does not
name the platforms the cardholder sees: the device shows its own names
(ADR-0019). It can lose them a card proof, with a platform or a format the
proof log does not accept; the cardholder sees the platform ID and the account
in the list before signing.

- Errors: `429` `rate_limited` ("Rules for every endpoint"); `503` `busy`,
  only with the mark of a start (above).

What the device does with what it cannot read:

- **No response, or no `platforms` it can read**: the device does not go on
  to the declaration. It has nothing to offer and nothing to check an
  account against.
- **An app, with no `min_app` it can read**: it does not go on
  ([`spec/min-app.md`](../../spec/min-app.md)). Only its own entry is
  read; the rest of `min_app` is ignored.
- **A row it cannot read** (a key missing, a format not in the form
  above): the platform of that row is one the device does not know
  (`card-state`, above).
- **A field it does not know**: the device ignores it.

## `GET /api/v1/fingerprint`

- Response `200`: `{"date":"2026-11-20","count":138,"fingerprint":"…"}`:
  the last line of the fingerprint file the server published
  ([`spec/record.md`](../../spec/record.md), "The published proof log"), with
  the fields of that line: the date in Taiwan on which it was written, the
  number of records at that moment, and their proof log fingerprint
  (ADR-0021). It is the last line the server wrote to that file and read
  back, as the server keeps it; the file is not read to answer. A line the
  server has decided on and not yet written to the file is not answered.
- A proof log that was never published:
  `{"date":null,"count":0,"fingerprint":"0000…0000"}`, no date, no record,
  and the proof log fingerprint of the empty proof log (64 zeros).
- It says nothing of the records written since that line: `count` here can
  be less than the `count` of `card-state`.
- It is answered while the proof log is paused.
- Errors: `429` `rate_limited`, `503` `busy` ("Rules for every endpoint").

## `GET /api/v1/rebuild`

For the maintainer, and for anyone who wants to see it: how far the last
rebuild from the proof log is (ADR-0033; `worker/README.md`, "從證明紀錄重建").
No device reads it.

- Response `200`: `{"name":"2026-11-27-1","status":"running","records":3000,"reason":null}`
  - `name`: the name the maintainer gave the rebuild (`REBUILD_PROOF_LOG`), 1 to
    40 of `A-Za-z0-9._-`.
  - `status`: `running`; `swapped`, when what was computed was put in place
    of what the server had; `refused`, when it ended without changing
    anything.
  - `records`: the number of records applied so far, from the first; for a
    rebuild that ended, how far it came.
  - `reason`: for `refused`, why, in a sentence of English that names a
    record's `seq` or a file where it can; otherwise `null`.
- A server that never began a rebuild:
  `{"name":null,"status":null,"records":0,"reason":null}`.
- It says what the last rebuild begun was, not whether one is asked for: a
  name the maintainer set while card proofs were not stopped begins nothing,
  and the answer stays what it was.
- While a rebuild is `running`, `challenges` and `records` answer `paused`.
- Errors: `429` `rate_limited`, `503` `busy` ("Rules for every endpoint").

## `POST /api/v1/counts`

One count: a visitor opened a page, or a card proof reached a step or
stopped (ADR-0032, ADR-0039). The table every value is chosen from, the
members of a count and which counts are taken are in
[`spec/counts.md`](../../spec/counts.md).

- Request: one count, a JSON object whose values are all strings, at most
  2,048 bytes:
  `{"client":"web","event":"stop","reason":"no_reader","device_id":"0123456789abcdef0123456789abcdef","attempt_id":"fedcba9876543210fedcba9876543210","browser":"chrome","os":"windows"}`
- Response `204`, with no body, whether the count was taken or dropped. A
  client does not read the answer and does not wait for it: a count that
  could not be sent is not sent again, and a card proof goes on without it.
- A count that is not as `spec/counts.md` has it is dropped whole: a value
  that is not in the table, a member too many or too few, an ID or a version
  or a card reader's name not in its format, a body that is not JSON or is
  longer than the limit. A dropped count leaves nothing on the server.
- What the server keeps of a count that is taken is the count, rebuilt
  member by member from the table, and the minute it was received in (UTC).
  Not the IP address, which is used for the limit below and for nothing
  else; no header of the request; not the request ID. A count is not in the
  connection log, and nothing of a count is written to the live log: when
  the server itself fails to keep one, the line it writes there says that
  it failed and nothing of the count.
- The counts of one minute are written as one file, in a place that is not
  public, where they are deleted after 31 days. A minute holds a set number
  of counts at most (the maintainer's setting); more than that in one minute
  are not kept, and the file only says how many there were.
- The part of the server that takes counts does not ask the part that
  writes the proof log, so counts never wait on a card proof, nor a card
  proof on them.
- Counts can be sent by anyone, with any values the table has. They are for
  the maintainer to see where card proofs stop, and decide nothing about any
  record (ADR-0005).
- Errors, each with the JSON body of any error: `429` `rate_limited`
  ("Rules for every endpoint"), and the count is then not read; `405` for
  another method; `500` `internal` when the server's settings are not
  right, as for every endpoint.

## `GET /api/v1/faces`

The faces a card can be drawn with (#687), as the screens of choosing one
show them: every face of the list, the categories and the row under
"你的島民證明" (#736, 定了的, 19 and 20). Which categories there are, in what order, and
which faces the row has are data the server gives, so they change without a
new app.

- Response `200`:

  ```json
  {"faces":[{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null,"thumbnail":"/face-img/<SHA-256>.360.png","designer":"official","series":"s-x3p8d0qa"}],
   "series":[{"code":"s-x3p8d0qa","name":"海棠花玻璃","designer":"official"}],
   "categories":[{"code":"popular","name":"熱門","faces":["black-bear"]},
                 {"code":"new-listings","name":"新上架","faces":["black-bear"]},
                 {"code":"animals","name":"台灣的動物","faces":["black-bear"]}],
   "row":["black-bear"]}
  ```

  - `faces`: every face listed now, in ascending order of `code`. `code` is
    the face's code, a face ID (`spec/scope.md`, "Face ID"), which
    `face-preview` takes;
    `name` and `credit` are its name and who made it, as the card page
    writes them; `credit_url` is where the credit leads, an `https:`
    address, or `null`; `thumbnail` is the path on this site of a picture of
    the face, 360 by 227 pixels, a PNG, with no words on it. What is at a
    thumbnail's path never changes (`Cache-Control: public,
    max-age=31536000, immutable`). `designer`
    and `series` are which designer's the face is and the series it is in, as the
    public list of faces writes them ("Public files", `faces/index.jsonl`;
    #919): `designer` is the public number of a designer's account (`ds-`
    and 8 lowercase letters or digits), and the faces with the same number
    are one designer's; or it is `official`, for a face this project
    provides, which no designer made (the pages write "島民證明提供"); `series` is a series' code or
    `null`. Both are `null` for a face listed before they were written
    down.
  - `series`: the series that have a face listed now, in ascending order
    of `code`, each with its `code`, its `name` as it is now and its
    `designer`. The faces of a series are those of `faces` with its code in
    `series`. A series' name may change; its code, its `designer` and which
    faces are in it do not.
  - `categories`: in the order they are shown, each with its code, its
    name, and the codes of its faces in the order they are shown. A face can
    be in several. A category with no face listed now is left out. The
    first is made by the server, and has every face listed now: `popular`,
    "熱門", by how many cards are drawn with the face now, the largest
    number first; of faces with the same number, the one listed last is
    first, then by `code`. A card is counted for the face it chose last
    (`card-face`) while it gives its place on some platform to an account;
    a card that chose none is counted for no face, whichever the default
    is. The numbers are as they are when the list is asked, and are in no
    answer; while the server is filling its tables again from the proof
    log, every number is taken as 0.
    The server also makes `new-listings`, "新上架", shown after `popular`
    when any face has been listed in the last 30 days, including exactly
    30 days ago. It includes faces this project provides and uses the most
    recent listing time for a relisted face. It shows at most 30 faces,
    newest first, then by `code` when times are equal. Both codes are
    reserved by the server.
  - `row`: the codes of the faces of the row under "你的島民證明", in order.
  - A face that was unlisted is in none of them; the cards that chose it
    are drawn with the default face.
  - Until #913 each face had a key `likes` and so had the answer, beside
    `faces`: the numbers of a feature that was removed. A client reads the
    answer without them.
- The same for every device: `Cache-Control: public, max-age=300`, so a face
  listed or unlisted shows within five minutes.
- Errors: `429` `rate_limited`, counted with the public reads; `503` `busy`
  ("Rules for every endpoint").

What the device does with it: shows the row and the categories as they are
given, in that order, with the thumbnails; a code in `categories` or `row`
that is not in `faces` is left out. It decides nothing with it: which face a
card has is the server's to draw.

- **A field it does not know**, in the response or in a face or a category:
  the device ignores it.

## `POST /api/v1/face-preview`

The card of a card page as it would be with another face of the list (#687,
定了的, 5): the account, the ordinal and the date are the card's, the face is
the one named. It is the image the card page's link preview would be with
that face (`proof-page.md`, section 7, 預覽圖): the server draws a card one
way only, and the device shows the image it is given. No permit is needed:
everything drawn is public.

- Request: `{"short_id":"7K2Q9FM4XD","face":"black-bear"}`. The short ID in
  its one spelling (10 characters of the alphabet of `spec/scoped-id.md`,
  uppercase; not read leniently as in an address); `face` a code of
  `faces`. Anything else is `400` `malformed`.
- Response `200`: the image, `Content-Type: image/png`, 1200 by 630 pixels.
  The card is at 158, 36, 884 by 558 pixels, its corners rounded by 37, on
  white. More than 90 days after the last card proof it is at 206, 36, 788
  by 498, its corners rounded by 33, with a line of words under it.
- Nothing is written: the card keeps its face, and its page and its link
  preview are as they were. The image is not kept.

  | Status | `error` | When |
  |---|---|---|
  | `404` | `face_unknown` | `face` is no face listed now |
  | `404` | `proof_unknown` | The short ID resolves to no card page with a link preview of its own: no card, several cards, or one with no account on Threads |
  | `429` | `rate_limited` | Its own class ("Rules for every endpoint") |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint") |

What the device does with it: shows the image in place of the card until
the cardholder chooses or picks another. Until the image comes, and when it
does not, it shows the face's thumbnail at the card's place on the image,
so that nothing moves when the image comes; the thumbnail has no words, and
the device writes none on it. Under "你的島民證明" it asks for the images of the
row before any is pressed. It does not ask for those of every face: they
are counted, with `card-image`, in one class. The web page does not keep it; an
app keeps the preview of the face that was chosen, as the card's image.

## `POST /api/v1/card-page`

What a card page says now, for an app that keeps it on the phone and
refreshes it when the cardholder pulls down (#736, 定了的, 6), and the
card's records of today, which the page of faces tells before a card is
read (#736, 定了的, 23).

- Request: `{"short_id":"7K2Q9FM4XD"}`, the short ID as in `face-preview`.
  Anything else is `400` `malformed`.
- Response `200`:
  `{"cards":[{"account":"alice","ordinal":128,"last_card_proof":"2026-11-06","face":{"code":"black-bear","name":"台灣黑熊","credit":"以 AI 繪製","credit_url":null},"card_image_version":"0123456789ab","proofs_today":0}],"daily_limit":3}`
  - `cards`: every card the short ID resolves to that has an account on
    Threads, in ascending order of scoped ID; at least one. A short ID is
    not certain to be one card's (`GLOSSARY.md`, 短編號): the device keeps
    the card of its `ordinal`, which is one card's.
  - `account`: the account on Threads the card gives its place to, without
    the @.
  - `ordinal`: the card's ordinal ([`spec/record-rules.md`](../../spec/record-rules.md),
    "The ordinal").
  - `last_card_proof`: the date of the card's last card proof.
  - `face`: the face the card is drawn with now, its fields as in `faces`:
    the one it chose if that is listed, else the default face; `null` for the
    face the server draws itself.
  - `card_image_version`: the version of the card's image (`card-image`).
    When the short ID is this card's alone, it is the version of the card
    page's link preview, as `records` gives it.
  - `proofs_today`: the card's records dated today (Taiwan's date), out of
    `daily_limit`, as in `card-state`.

  | Status | `error` | When |
  |---|---|---|
  | `404` | `proof_unknown` | No card of the short ID has an account on Threads: the card page is no longer one an app keeps (every account withdrawn, or the proof log cleared) |
  | `429` | `rate_limited` | Its own class ("Rules for every endpoint") |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint") |

What the device does with it: replaces what it keeps of the card page with
the card of the ordinal it keeps; with `proof_unknown`, or no card of that
ordinal, deletes what it keeps. A `card_image_version` other than the one
it keeps, it asks `card-image` for the image. With `proofs_today` at
`daily_limit` it says before a card is read that the card can be read again
tomorrow.

When a device sends a short ID. This is the list the other documents point
to (ADR-0016, the privacy statement); a moment added to a client is added
here. Each follows something the cardholder did: an app does not ask when it
is opened, it shows what it keeps.

| When | Request | Who |
|---|---|---|
| A card proof is done | `card-page`; an app `card-image` as well | Web page, apps |
| The faces are shown under "你的島民證明", or one is pressed there or on the page of faces | `face-preview` | Web page |
| A face is pressed on "選一張卡面" or on the page of faces | `face-preview` | Apps |
| A face was chosen, and the app has not its name or its image | `card-page`, `card-image` | Apps |
| A face may have been chosen: `card-face` failed for a reason other than the permit | `card-page`; an app `card-image` when the version changed | Web page, apps |
| The cardholder pulls down on the home screen | `card-page`; `card-image` when the version changed | Apps |
| The page of faces is open without a permit still good: as it opens, or when the permit turns out not to be good | `card-page`, for the card's records of today | Apps |

`card-face` carries the permit, not a short ID, and is sent only once the
cardholder pressed a face.

- **A field it does not know**: the device ignores it.

## `POST /api/v1/card-image`

The image of one card of a short ID as it is drawn now, which an app keeps
on the phone to show the card (#736, 定了的, 6; ADR-0016): the image the card
page's link preview is (`proof-page.md`, section 7, 預覽圖), with the face
the card is drawn with now. It is drawn for the card alone, so a card whose
short ID is another card's too has one, though its page has no link preview
of its own.

- Request: `{"short_id":"7K2Q9FM4XD","ordinal":128}`. The short ID as in
  `face-preview`; `ordinal` the card's ordinal, a whole number from 1, as
  `card-page` gives it. Anything else is `400` `malformed`.
- Response `200`: the image, `Content-Type: image/png`, 1200 by 630 pixels.
- Nothing is written, and the image is not kept.

  | Status | `error` | When |
  |---|---|---|
  | `404` | `proof_unknown` | No card of the short ID with an account on Threads has this ordinal |
  | `429` | `rate_limited` | Counted with `face-preview` ("Rules for every endpoint") |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint") |

What the device does with it: an app keeps it with the rest of the card
page (`card-page`), once a card proof is done and whenever the card's
`card_image_version` changed, and shows it in place of the card. Right after
a card proof it has the ordinal and the version from the answer to the
record, and asks for the image and for `card-page` at the same time.

## Public files

The CRL archive and the published proof log are not served by the server.
They are files on their own domain, `https://data.iamreal.tw/`, downloaded
without going through the server's code (ADR-0027). The test site's are on
`https://test-data.iamreal.tw/`, in the same layout (ADR-0028).

| URL | Content |
|---|---|
| `https://data.iamreal.tw/crl/index.jsonl` | The archive index ([`spec/revocation-tree.md`](../../spec/revocation-tree.md), "Archive index") |
| `https://data.iamreal.tw/crl/<SHA-256>.crl` | One CRL of the archive, the original bytes; `<SHA-256>` is the file's SHA-256 as 64 lowercase hex digits |
| `https://data.iamreal.tw/connection-log/oldest.json` | `{"checked":"2026-11-26T12:00:07.123Z","oldest":"2026-10-27"}`: when the server last looked at its connection log (UTC), every hour, and the date (UTC) of the oldest entry it then held, `null` if it held none. Nothing else of the connection log is published. An `oldest` more than 33 days before today means the entries are not being deleted after the 31 days of "Rules for every endpoint" (31 days, up to a day for the deletion to happen, and the dates being UTC); a `checked` more than two hours old means the server no longer looks. No device reads this file |
| `https://data.iamreal.tw/count-events/oldest.json` | The same of the counts the server keeps (`counts`): `{"checked":"2026-11-26T12:00:07.123Z","oldest":"2026-10-27"}`, when the server last looked (UTC), every hour, and the date (UTC) of the oldest minute of counts it then held, `null` if it held none. Nothing else of the counts is published. Read in the same way: an `oldest` more than 33 days before today means the counts are not being deleted after their 31 days. No device reads this file |
| `https://data.iamreal.tw/feedback/oldest.json` | The same of the feedback the server keeps, which is kept 90 days: [`feedback.md`](feedback.md), "Public file" |
| `https://data.iamreal.tw/card-proof-pauses.jsonl` | Each time the maintainer stopped or resumed taking card proofs from the admin (ADR-0041, "停止和恢復收過卡"), one line, oldest first: `{"time":"2026-11-30T03:12:45Z","action":"pause","reason":"…"}`. `time` is when (UTC, to the second); `action` is `pause` or `resume`; `reason` is the sentence the maintainer wrote, 1 to 200 characters, as it was written. The server only adds lines at the end and never changes one (ADR-0029: only the Worker writes the data bucket). A line is written before the switch changes, and the switch does not change when it cannot be written. Rarely, a line is written while the server could not tell, and the switch did not change: two lines of the same `action` in a row mean that the earlier is such a line, and the later is when the switch changed. A stop by the setting `CARD_PROOFS_PAUSED` writes no line. No file until the first stop; `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson`. No device reads this file |
| `https://data.iamreal.tw/faces/index.jsonl` | The list of card faces (#687): one line each time a maintainer listed or unlisted a face, oldest first, and one each time a series was given a name. A listing is `{"time":"2026-12-02T03:04:05Z","action":"list","code":"black-bear","name":"台灣黑熊","credit":"島民證明提供","credit_url":"","ink":"light","shade":"standard","sha256":"<64 hex>","licence":"repository","political":false,"designer":"official","series":"s-x3p8d0qa"}`: `time` is when (UTC, to the second); `code` the face's code, a face ID (`spec/scope.md`, "Face ID"), which no other face ever has, listed or unlisted; `name` and `credit` its name and who made it; `credit_url` an `https:` address or `""`; `ink` the colour of the words on it, `light` (white) or `dark` (ink); `shade` the level of the shade between the picture and the words: `none`, `light`, `standard`, or `deep`. New listings write the level as a string. Readers also always accept the original booleans: `true` means `standard` and `false` means `none`. Only white words receive a shade, regardless of the setting for ink words; `sha256` the SHA-256 of its picture; `licence` is `repository` (this repository's licence), `face-terms` (the terms for its designer) or `iamreal-only` (a face this project provides, its picture for this service's use only, not under the repository's licence; #943), each as `design/face-terms.md` has it, and a reader that meets another value takes the picture as under no licence it knows; `political` whether it is marked political (no rule reads it yet); `designer` which designer's it is (#919): the designer number, the public number of an account of the designers' back end, `ds-` and 8 lowercase letters or digits picked at random when the account was made, the same on every face that account lists, whatever `credit` says. It is not the account's email and is not made from it. A face this project provides has no designer, and says `official`; `series` the code of the series the face is in, or `null`: a series has one `designer`, and a face is only ever in a series whose `designer` is its own. A `list` line with neither key was written before designers were: both are read as `null`, which says they were not written down, not that the face is official. A series is given its name by `{"time":"…","action":"series","code":"s-x3p8d0qa","designer":"official","name":"海棠花玻璃"}`: `code` is `s-` and 8 lowercase letters or digits, made by the server; a later `series` line of the same code gives the series another name, and its `designer` is never another. No two series of one name are made with the same `designer`; a renaming may give two the same name. An unlisting is `{"time":"…","action":"unlist","code":"black-bear"}`. Read from the first line, the lines give the list as it is now: `list` lists the face of that code, `unlist` unlists it, and a `list` of a code listed before lists it again with the same fields, as a listed face is never changed: which series it is in is one of them, the series' name is not. A reader skips a line whose `action` it does not know. The server only adds lines at the end and never changes one. A line is written before the list changes, and the list does not change when it cannot be written; rarely, a line is written while the server could not tell, and the same line follows it when the maintainer tries again. Which categories a face is in and which face is the default are not in this file. No file until the first listing; `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson`. No device reads this file |
| `https://data.iamreal.tw/faces/<SHA-256>.png` | The picture of one face, the bytes the maintainer uploaded: a PNG, 2022 by 1276 pixels; `<SHA-256>` is the file's SHA-256 as 64 lowercase hex digits. What is at an address never changes, and the file stays when the face is unlisted; `Cache-Control: public, max-age=31536000, immutable`. `faces/<SHA-256>.1200.png`, with the same `<SHA-256>`, is a copy 1200 pixels wide that the server made from it, which the pages and the link previews are drawn from |
| `https://data.iamreal.tw/summary/` | The declaration summaries of the dates within 7 days up to the newest one written, `summary/<date>.jsonl` (a date the server could not write one for has none), and the newest one again as `summary/latest.jsonl` ([`spec/declaration-summary.md`](../../spec/declaration-summary.md)). For developers ([`docs/developers.md`](../developers.md)); no device reads these files |
| `https://data.iamreal.tw/proof-log/` | The log directory, its record hash lists (`hashes/`) and `fingerprints.jsonl` ([`spec/record.md`](../../spec/record.md), "The published proof log"), and the card state files of the last days (`card-state/`, [`spec/record-rules.md`](../../spec/record-rules.md), "The card state file") |

A page of any origin may `GET` these files (CORS,
`Access-Control-Allow-Origin: *`), and the card proof page's
`Content-Security-Policy` lets it connect to this one domain besides its
own (`web/README.md`).

What the device does with the CRL: takes from the index the usable line of
its issuer with the highest `crl_number`, downloads that file, and checks
everything itself: the file's SHA-256, MOICA's signature, that the CRL is
usable, its number against the highest it remembers, its date against the
bound. It uses nothing else from the index; it builds the tree itself.
