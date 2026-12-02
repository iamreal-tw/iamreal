# Ballot API

Status: **Draft**. The interface between the cardholder's device (the two
apps) and the server for one ballot of the vote on card faces (ADR-0042).
Terms follow [`GLOSSARY.md`](../../GLOSSARY.md) ("卡面票選"). The formats of
the values, and what makes a ballot valid, are defined in
[`spec/ballot.md`](../../spec/ballot.md); this document only says which
request carries which value, and what the server does when it receives one.
The rules every endpoint follows are in [`card-proof.md`](card-proof.md),
"Rules for every endpoint".

This is not part of the protocol specification: nothing here changes what a
ballot is, how it is verified or how ballots are counted.

A ballot is made like a card proof, with the same circuit: the card signs
the vote scope string of the month and the ballot code
([`spec/ballot.md`](../../spec/ballot.md), "Ballot code"). The card needs no
record in the proof log, and the server cannot tell whether it has one: the
card's scoped ID in a vote scope is unrelated to its scoped ID in the proof
log, and to its scoped ID in any other month
([`spec/scoped-id.md`](../../spec/scoped-id.md)).

## Before the ballot

- The device asks `GET /api/v1/config?start` when the cardholder presses the
  button that begins a ballot, as when a card proof begins
  ([`card-proof.md`](card-proof.md), `config`): a ballot counts towards the
  site-wide limit of starts in a minute, and `paused` there stops a ballot
  too.
- The challenge is one of `POST /api/v1/challenges`
  ([`card-proof.md`](card-proof.md)): the same challenges, with the same
  10 minutes and the same five submissions. A challenge is used once,
  either for a record or for a ballot. **The device asks for a new
  challenge for every ballot, and never uses one it submitted with a card
  proof**: a challenge is a record's or a ballot's, whichever it was first
  submitted as, and the server refuses it as the other (`challenge_used`).
  A submission of a record that was refused is kept in the connection log
  with its body, which holds the challenge; a ballot's line holds its
  challenge too, so the two must never be the same one.
- The device does not ask `card-state` for a ballot. It has no use for the
  state of the card in the proof log, and it does not send the card's
  scoped ID of the proof log anywhere while it casts a ballot.

## `POST /api/v1/ballots`

Submits one ballot: one card's vote for one card face in the vote scope of
the current month.

- Request: the fields of a ballot
  ([`spec/ballot.md`](../../spec/ballot.md), "Fields"), and no other key:

  ```
  {"scope_string":"iamreal:faces-2026-12:0________","scoped_id":"…","face":"blue-magpie","challenge":"…","issuer":"G3","smt_root":"…","circuit":"…","proof":"…"}
  ```

  `scope_string` is the vote scope string of the month it is in Taiwan
  ([`spec/scope.md`](../../spec/scope.md), "Vote scopes"): the production
  site takes `iamreal`'s, a test site `iamreal-test`'s, and neither takes
  the other's. `face` is the ID of the card face, as the list of card faces
  has it.

  **The request carries no card proof device ID** (ADR-0039, ADR-0042). A
  body with a `device_id`, or any other key beside the eight, is
  `malformed`: the server does not read past it.

  The request is JSON, not a line of the ballot log: the order of the keys
  and whitespace between tokens are free. The server writes the line itself
  from the template.

- The server, in this order: reads the request and checks every field's
  format; checks that the vote scope is the current month's and that the
  challenge's date is in that month; checks that the face is in the list of
  card faces; checks the challenge (issued by it, less than 10 minutes ago,
  not accepted before, at most 5 submissions); verifies the ballot's proof
  ([`spec/ballot.md`](../../spec/ballot.md), "Verifying a ballot", check 1);
  checks the month and the challenge again; checks `smt_root` as for a
  record ([`card-proof.md`](card-proof.md), `records`); checks the limit of
  a day. If everything passes it keeps the ballot and marks the challenge
  as accepted, in one transaction.

- Response `201`:

  ```
  {"kind":"new"}
  ```

  `kind` is `new` when this is the first ballot the server kept for this
  scoped ID in this vote scope, and `change` when it kept one before: the
  card changed its vote, and this ballot is the one that counts
  ([`spec/ballot.md`](../../spec/ballot.md), "Counting"). The earlier
  ballots stay in the ballot log. The answer holds no count of votes: the
  counts are computed once a day.

- Errors, in the order the server checks. The first that applies is the
  answer:

  | Status | Code | When |
  |---|---|---|
  | `400` | `malformed` | The body is not one JSON object with exactly the eight keys, each a string, or a field other than `scope_string` is not in its format |
  | `400` | `scope` | `scope_string` is not a vote scope string of this site: the scope string of a proof log, a test site's on the production site or the reverse, another spelling |
  | `400` | `scope_month` | The vote scope is another month's than the current one in Taiwan: the vote of that month is over, or has not begun |
  | `400` | `challenge_month` | The date of the challenge is not in the month of the vote scope |
  | `503` | `paused` | The maintainer has stopped taking card proofs; no ballot is taken either |
  | `400` | `face_unlisted` | `face` is not in the list of card faces now: never listed, or unlisted |
  | `400` | `challenge_unknown` | The server did not issue the challenge, or issued it 10 minutes ago or more |
  | `400` | `challenge_used` | A record or a ballot was already accepted for the challenge, or the challenge was submitted as a record before, accepted or not |
  | `400` | `challenge_attempts` | The challenge was already submitted five times |
  | `400` | `proof` | The ballot's proof does not verify: `circuit` is not an accepted circuit of `issuer`, or the proof was not made for exactly this scope string, scoped ID, face, challenge and root. The proof of a card proof is never the proof of a ballot |
  | `503` | `crl_stale` | The newest CRL of `issuer` in the mirror is more than 3 days old |
  | `400` | `root` | `smt_root` is not a root the server takes now, by the rule of a record |
  | `400` | `daily_limit` | The server already kept the most ballots of this scoped ID it keeps with this date (below) |

  A ballot counts towards the challenge's five once the challenge passed
  the first look (the server issued it, it has not expired, and nothing was
  accepted for it), as a submission of a record does: one refused with an
  earlier code can be sent again with the same challenge.

  The device tells the cardholder: for `scope_month` and `challenge_month`,
  that the vote of that month is over and to cast a ballot of this month;
  for `face_unlisted`, that the card face is no longer in the list and no
  ballot was cast; for `daily_limit`, that the card can vote again tomorrow.

- **The limit of a day.** The server keeps at most 3 ballots of one scoped
  ID with one date, the date of their challenges; a test site's number is a
  setting. This is the server's policy, like the daily limit of records
  (ADR-0018), and no rule of the ballot log (ADR-0042): a ballot that is in
  the published ballot log counts by
  [`spec/ballot.md`](../../spec/ballot.md) alone. The device cannot know
  before the card signs whether the limit is reached: it does not know the
  card's scoped ID in the vote scope until then.

## What the server keeps of a ballot

- **The ballot**, in a table apart from the proof log: its line
  ([`spec/ballot.md`](../../spec/ballot.md), "The line"), under its vote
  scope string, its scoped ID, and which of that scoped ID's ballots in
  that vote scope it is (the first, the second, …). The server stores no
  time with it and no order among the ballots of different cards. The
  ballot's date is the one in its challenge. Only ballots that passed every
  check above are kept.
- **Nothing in the proof log.** No record, no card state, no page and no
  published file of the proof log changes when a ballot is kept or refused.
- **One entry in the connection log** (ADR-0022) for a ballot that was
  counted towards its challenge's five, kept for 31 days:

  ```
  {"request_id":"…","time":"…","result":201,"ip":"…","country":"TW","asn":3462}
  ```

  and for one that was counted and not kept, the error code too:

  ```
  {"request_id":"…","time":"…","result":400,"error":"proof","ip":"…","country":"TW","asn":3462}
  ```

  These are all the keys. The entry has nothing of the body, also when the
  ballot was refused: no scoped ID, no face, no challenge, no proof; and no
  card proof device ID, which the request does not carry. Nothing in it
  says which ballot of the ballot log the request brought, and its request
  ID is stored nowhere else. A ballot that was not counted (the codes
  before `challenge_unknown`, and `challenge_unknown`, `challenge_used` and
  `challenge_attempts` themselves) leaves no entry, like a submission of a
  record that was not counted. No entry of the connection log holds the
  challenge of a ballot: a challenge that was submitted as a ballot is
  refused as a record before that submission is counted.

**What this does not mean.** When a ballot arrives, the server reads the
ballot and the address it came from in the same request. It does not keep
the two together; that is something it does not do, not something it could
not do (ADR-0042, "Consequences"). Three more things hold, for the times
given:

- The entry's time is exact, and a published ballot has a date. An entry of
  a ballot and an entry of a card proof from one address within minutes of
  each other are both in the connection log; neither says which ballot or
  which face.
- The server keeps each challenge with the millisecond it was issued,
  until the challenge has expired and is deleted: 10 minutes, and until
  the deletion next runs. A ballot's line holds its challenge, so for that
  long the server's storage says when the challenge of a kept ballot was
  issued. The request that issued it is not in the server's connection
  log; the network's own sample of requests (ADR-0022) may hold it, as it
  may hold the request of the ballot.
- The server's storage is Cloudflare's. A Durable Object's SQLite storage
  can be restored to any point of the last 30 days
  ([Point In Time Recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)),
  so whoever holds the Cloudflare account could find out, from the storage
  itself, about when a row of the table was written, though the table
  stores no time, and could read the challenges as they were at any of
  those points.

## The ballot log and the counts

Not part of this endpoint. The ballots of a month are published once, after
the month has ended, with a result anyone can compute again
([`spec/ballot.md`](../../spec/ballot.md), "The published ballot log"); the
counts shown during the month are the server's, computed once a day
(ADR-0042), and given with the list of faces (`card-proof.md`, `GET
/api/v1/faces`): a ballot kept today is in the counts from tomorrow on.
