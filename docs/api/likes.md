# Like API

Status: **Draft**. The interface between the cardholder's device (the two
apps) and the server for one like of a card face (ADR-0042). Terms follow
[`GLOSSARY.md`](../../GLOSSARY.md) ("對卡面喊水啦"). The formats of the
values, and what makes a like valid, are defined in
[`spec/like.md`](../../spec/like.md); this document only says which request
carries which value, and what the server does when it receives one. The
rules every endpoint follows are in [`card-proof.md`](card-proof.md),
"Rules for every endpoint".

This is not part of the protocol specification: nothing here changes what a
like is, how it is verified or how likes are counted.

A like is made like a card proof, with the same circuit: the card signs the
like scope string of the card face and the like code
([`spec/like.md`](../../spec/like.md), "Like code"). The card needs no
record in the proof log, and the server cannot tell whether it has one: the
card's scoped ID in the like scope of a face is unrelated to its scoped ID
in the proof log, and to its scoped ID in the like scope of any other face
([`spec/scoped-id.md`](../../spec/scoped-id.md)).

## Before the like

- The device asks `GET /api/v1/config?start` when the cardholder presses the
  button that begins a like, as when a card proof begins
  ([`card-proof.md`](card-proof.md), `config`): a like counts towards the
  site-wide limit of starts in a minute, and `paused` there stops a like
  too.
- The challenge is one of `POST /api/v1/challenges`
  ([`card-proof.md`](card-proof.md)): the same challenges, with the same
  10 minutes and the same five submissions. A challenge is used once, for
  one record or for one like. **The device asks for a new challenge for
  every like, also when one card likes several faces in a row, and never
  uses one it submitted with a card proof**: a challenge is a record's or a
  like's, whichever it was first submitted as, and the server refuses it as
  the other (`challenge_used`); and once a like was kept for it, the server
  refuses it for any other like. A record's line and a like's line each
  hold their challenge, and a submission of a record that was refused is
  kept in the connection log with its body, which holds the challenge. One
  challenge in two of them would say that the two are one card's.
- The device does not ask `card-state` for a like. It has no use for the
  state of the card in the proof log, and it does not send the card's
  scoped ID of the proof log anywhere while it sends a like.

## `POST /api/v1/likes`

Submits one like: one card's like of one card face.

- Request: the fields of a like ([`spec/like.md`](../../spec/like.md),
  "Fields"), and no other key:

  ```
  {"scope_string":"iamreal:like-blue-magpie:0_____","scoped_id":"…","challenge":"…","issuer":"G3","smt_root":"…","circuit":"…","proof":"…"}
  ```

  `scope_string` is the like scope string of the card face
  ([`spec/scope.md`](../../spec/scope.md), "Like scopes"): the production
  site takes `iamreal`'s, a test site `iamreal-test`'s, and neither takes
  the other's. The request has no key for the face: the face ID is in the
  like scope string, and it is the face's `code` in the list of card faces
  ([`card-proof.md`](card-proof.md), `GET /api/v1/faces`). A face of the
  list whose code is not a face ID
  ([`spec/scope.md`](../../spec/scope.md), "Face ID") has no like scope and
  cannot be liked.

  **The request carries no card proof device ID** (ADR-0039, ADR-0042). A
  body with a `device_id`, or any other key beside the seven, is
  `malformed`: the server does not read past it.

  The request is JSON, not a line of the like log: the order of the keys
  and whitespace between tokens are free. The server writes the line itself
  from the template.

- The server, in this order: reads the request and checks every field's
  format; checks that the face of the like scope is in the list of card
  faces now; checks the challenge (issued by it, less than 10 minutes ago,
  not accepted before, at most 5 submissions); verifies the like's proof
  ([`spec/like.md`](../../spec/like.md), "Verifying a like", check 1);
  checks the challenge again; checks `smt_root` as for a record
  ([`card-proof.md`](card-proof.md), `records`); checks the limit of a day.
  If everything passes it keeps the like and marks the challenge as
  accepted, in one transaction.

- Response `201`:

  ```
  {}
  ```

  The answer is the same for a card's first like of the face and for any
  later one: it does not say whether the card liked the face before. It
  holds no number either: the two numbers of a face are counted once a day
  from the published like logs ([`spec/like.md`](../../spec/like.md),
  "Counting").

- Errors, in the order the server checks. The first that applies is the
  answer:

  | Status | Code | When |
  |---|---|---|
  | `400` | `malformed` | The body is not one JSON object with exactly the seven keys, each a string |
  | `400` | `scope` | `scope_string` is not a like scope string of this site: the scope string of a proof log, a test site's on the production site or the reverse, another spelling, a face ID outside its format |
  | `400` | `malformed` | A field other than `scope_string` is not in its format |
  | `503` | `paused` | The maintainer has stopped taking card proofs; no like is taken either |
  | `400` | `face_unlisted` | The face of the like scope is not in the list of card faces now: never listed, or unlisted |
  | `400` | `challenge_unknown` | The server did not issue the challenge, or issued it 10 minutes ago or more |
  | `400` | `challenge_used` | A record or a like was already accepted for the challenge, or the challenge was submitted as a record before, accepted or not |
  | `400` | `challenge_attempts` | The challenge was already submitted five times |
  | `400` | `proof` | The like's proof does not verify: `circuit` is not an accepted circuit of `issuer`, or the proof was not made for exactly this scope string, scoped ID, challenge and root. The proof of a card proof is never the proof of a like, and the proof of a like of one face is not one of another face |
  | `503` | `crl_stale` | The newest CRL of `issuer` in the mirror is more than 3 days old |
  | `400` | `root` | `smt_root` is not a root the server takes now, by the rule of a record |
  | `400` | `daily_limit` | The server already kept the most likes of this face it keeps of this scoped ID with this date (below) |

  A like counts towards the challenge's five once the challenge passed the
  first look (the server issued it, it has not expired, and nothing was
  accepted for it), as a submission of a record does: one refused with an
  earlier code can be sent again with the same challenge.

  The device tells the cardholder: for `face_unlisted`, that the card face
  is no longer in the list and the like was not sent; for `daily_limit`,
  that the card already liked this face today and can like it again
  tomorrow.

- **A face unlisted while a like is on its way.** The list is asked once,
  before the proof is verified. A like of a face that is unlisted in the
  moment between that and the like being kept, the second or so the
  verification takes, is still kept.

- **The limit of a day.** The server keeps one like of one scoped ID, which
  is one card's of one face, with one date, the date of the challenge; a
  test site's number is a setting. This is the server's policy, like the
  daily limit of records (ADR-0018), and no rule of the like log
  (ADR-0042): a like that is in the published like log counts by
  [`spec/like.md`](../../spec/like.md) alone. A card may like any number
  of faces on one date. The device cannot know before the card signs
  whether the limit is reached: it does not know the card's scoped ID in
  the like scope until then. `daily_limit` is answered only after the proof
  verified, so only someone with the card learns from it that the card
  liked the face that date.

## What the server keeps of a like

- **The like**, in a table apart from the proof log: its line
  ([`spec/like.md`](../../spec/like.md), "The line"), under its like scope
  string, its scoped ID, and which of that scoped ID's likes in that like
  scope it is (the first, the second, …), with the date read from the
  line. The server stores no time with it, and no order among the likes of
  different cards or of different faces. Only likes that passed every check
  above are kept.
- **While the like logs are being published, which likes came since it
  began**: they wait for the next date. The list is of the likes' places in
  the table, without a time or an order. It is emptied when the publication
  ends well: soon after it began if the first try does, up to hours later
  if it has to be tried again. If none of that date's tries ends well, it
  is emptied when the next date's publication begins. After a publication
  that ended well, anyone comparing its files with the next date's learns
  the same; until then, the list says more than the public files do.
- **Nothing in the proof log.** No record, no card state, no page and no
  published file of the proof log changes when a like is kept or refused.
- **Nothing in the connection log** (ADR-0022). The server writes no
  entry for a like: not for one it kept, not for one it refused at any
  step, and so no body of a refused like either. The connection log holds
  submissions of records only. An entry with the time a like was kept and
  the address it came from would be the shortest way from a line of a like
  log back to an address: on a date with few likes, the entries and the
  lines could be matched by counting. What the maintainer gives up is told
  in ADR-0022: when likes are abused or go wrong, the server's own records
  do not say where they came from, and hold no body to reproduce the fault
  with. The limit by address still counts (it is a count of the moment and
  keeps nothing).
- **One line in the live log, only when the server itself fails.** A like
  answered `500` or `503` because something of the server failed leaves
  one line in the Worker's live log: the request ID, the path, and for a
  `500` which step failed and the class of the error. Not the address, not
  the body. (A failure of the limit by address writes a line with the name
  of the class of requests and no request ID.) The server's code writes no
  line for a like that is kept or refused. The live log is not stored.
- **While a maintainer is reading the live log, every request is shown**,
  not only one that failed: its path, its time and its headers, with the
  address among them, for a like as for any request. Not the body, so not
  which face. This is seen at that moment and kept nowhere.

**What this does not mean.** When a like arrives, the server reads the
like, with the face it is of, and the address it came from in the same
request. It does not keep the two together; that is something it does not
do, not something it could not do (ADR-0042, "Consequences"). The same
holds for one device that likes several faces in a row: the server reads
each like with the same address, and does not keep which likes those were.
Three more things hold, for the times given:

- The server keeps each challenge with the millisecond it was issued,
  until the challenge has expired and is deleted: 10 minutes, and until
  the deletion next runs. A like's line holds its challenge, so for that
  long the server's storage says when the challenge of a kept like was
  issued, and that the challenges of two likes of different faces, or of a
  like and a record, were issued close together.
- Cloudflare keeps its own data of requests (address, path and time, for
  31 days, a sample; ADR-0022), which the maintainer can read and cannot
  turn off. The request that issued a challenge and the request of a like
  may both be in it. It has no body, so it does not say which face; on a
  date with few likes, the time and the path still tell something.
- The server's storage is Cloudflare's. A Durable Object's SQLite storage
  can be restored to any point of the last 30 days
  ([Point In Time Recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)),
  so whoever holds the Cloudflare account could find out, from the storage
  itself, about when a row of the table was written, though the table
  stores no time, and could read the challenges as they were at any of
  those points. Rows written about the same moment, of the like logs of
  different faces or of a like and a record, could be told to be so; and
  the time a row was written could be set beside Cloudflare's data of
  requests. The server's code does not do this and stores nothing that
  would make it easier; it is something not done, not something that
  cannot be done.

## The like logs and the numbers

Not part of this endpoint. Once a day, when the date in Taiwan changes, the
server publishes the whole like log of every face that has a like, and the
like counts file with the two numbers of each, which anyone can count again
from the like logs ([`spec/like.md`](../../spec/like.md), "The published
like logs", "Counting"). They are public files
([`card-proof.md`](card-proof.md), "Public files"):

```
https://data.iamreal.tw/likes/likes.json
https://data.iamreal.tw/likes/blue-magpie/0000000000000000.jsonl
https://data.iamreal.tw/likes/blue-magpie/0000000000001000.jsonl
```

and the test site's are at the same paths of `https://test-data.iamreal.tw/`.
How to download them and count them again with a program is in
[`cmd/iamreal-verify/README.md`](../../cmd/iamreal-verify/README.md).

- **The date of a count is the date it was published on**, in Taiwan. A
  like kept after that day's publication is in no file and no number until
  the next one.
- **The numbers of `GET /api/v1/faces` are those of the `likes.json`
  published last**, and the response says which date they are of. The
  server gives no number it counted from the likes as they come in.
- **A publication that is tried again on the same date writes the same
  bytes**: it is of the likes kept when the first try of that date began. So
  nobody learns from the files of two tries which likes came between them.
- **The names of the files do not change from day to day.** The server
  writes the like logs first and `likes.json` last, so while it is
  publishing, and after a publication that broke off until a later try ends
  well, the files of a face with new likes are newer than `likes.json`. A
  copy taken in that time does not match `likes.json`, and one put
  together from caches, which keep each file for up to 60 seconds, may not
  either. Download it again once the `date` of `likes.json` is today's.
- The like log of a face that was unlisted stays published, and its numbers
  stay in `likes.json`; the list of faces gives neither while it is
  unlisted.
