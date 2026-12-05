## `POST /api/v1/challenges`

Issues a challenge ([`spec/challenge.md`](../../../spec/challenge.md)).

- Request: empty body. It carries no account, no platform, no scope and no
  scoped ID. A challenge is not issued for a platform or a list: the
  declaration code the card signs names them
  ([`spec/declaration-code.md`](../../../spec/declaration-code.md)).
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
([`spec/revocation-tree.md`](../../../spec/revocation-tree.md), "Who checks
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
