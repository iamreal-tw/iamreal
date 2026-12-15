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
- The server makes no connection log entry for this request. A challenge is in its
  connection log only inside the body of a counted submission that did not
  become a record ("Rules for every endpoint").
- Errors: `429` `rate_limited`, `503` `busy`, `403` `early_access` ("Rules for every endpoint");
  `503` `paused` (under `records`, below): no challenge is issued.

The device asks for a challenge after getting the configuration and
before downloading the CRL index. The web page does so after reading the
card and checking its certificate. Android and iOS ask in the background
as the first screen of the flow opens, before reading the card. Failure
to get this early challenge does not stop the flow.

- **Web.** At confirmation, the page reuses the early challenge if the
  first signature (over the scope string) was made less than 3 minutes
  after the request and it is still the same day in Taiwan. Otherwise it
  asks again. The last signature must follow the first within 5 minutes,
  leaving at least 2 minutes of the early challenge's 10 for the proof and
  submission. Retrying that signature after a blocked window uses the same
  challenge.
- **Android and iOS.** Before the tap for both signatures, the app reuses
  the early challenge if it asked less than 3 minutes ago and it is still
  the same day in Taiwan. Otherwise it asks again. If the app checked
  the CRL against an earlier challenge, it checks again after signing.

The server accepts the second newest CRL root only for a challenge issued
before it learned of the newest CRL or at most 2 minutes later
([`spec/revocation-tree.md`](../../../spec/revocation-tree.md), "Who checks
what"). Asking before reading the index covers a change to the next CRL
during the flow. The web page can still get `root` if it needs a new
challenge at confirmation and the CRL changed more than 2 minutes ago.

Before the card signs the challenge, the device checks its canonical
format and that its date is today in Taiwan by the device's own clock.
Either check failing stops the flow.
