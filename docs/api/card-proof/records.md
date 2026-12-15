## `POST /api/v1/records`

Submits one card proof: the card's whole list of accounts.

- Request: the fields of a record except `seq`
  ([`spec/record.md`](../../../spec/record.md)):

  ```
  {"scope_string":"…","scoped_id":"…","accounts":[{"platform":"threads","username":"alice","salt":"000G40R40M30E209185GR38E1W"}],"challenge":"…","issuer":"G3","smt_root":"…","circuit":"…","proof":"…"}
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
  ([`spec/proof-verification.md`](../../../spec/proof-verification.md)); checks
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
  proof log ([`spec/record-rules.md`](../../../spec/record-rules.md), "The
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
  gives ([`worker/src/face-permits.ts`](../../../worker/src/face-permits.ts)):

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
  ([`spec/record-rules.md`](../../../spec/record-rules.md)), in ascending order
  of `platform`; there is at least one. `kind` is `first`, `refresh`,
  `switch` or `withdraw`. `username` is the account: the one
  the list has for that platform, or for `withdraw` the one that was
  withdrawn. For a withdrawn redacted account the row gives `commitment`
  in place of `username` and `account_cards` is null. For a visible name, `account_cards` is the number of cards whose `current` on that
  platform is that `username`, in the record's scope, once the record is
  applied (after a withdrawal, the cards that still declare it). The same
  `username` on another platform is another account and is not counted.

  The link the device asks the cardholder to put on a profile is the page
  of the card, by its short ID
  ([`spec/scoped-id.md`](../../../spec/scoped-id.md)); it does not depend on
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
  [`spec/records-response.md`](../../../spec/records-response.md) defines how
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
  | `400` | `account_redacted` | After proof verification, a submitted account matches a redacted account of this card. The submission uses none of the daily allowance. |
  | `400` | `daily_limit` | The record rules accept the record, but the server has written `daily_limit` records of the card with the challenge's date (`card-state`). It is the server's rule, not the record rules'. The whole list is refused; the card proof can be made the next day |
  | `503` | `crl_stale` | The newest CRL of the record's issuer key is more than 3 days old, or the server has none; no card proof of that issuer key is accepted |
  | `429` | `rate_limited` | The network sent too many submissions in this minute ("Rules for every endpoint"). The submission was not read and does not count |
  | `403` | `early_access` | Early access is on and the request has none of its codes ("Rules for every endpoint"). The submission was not read and does not count |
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
     the three keys `platform`, `username` and `salt`, each once, all strings, and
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
    ([`spec/record-rules.md`](../../../spec/record-rules.md), "The version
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
  accepted is in [`spec/revocation-tree.md`](../../../spec/revocation-tree.md),
  "Who checks what".
