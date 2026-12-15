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
  {"paused":false,"crl_max_age_days":3,"platforms":[{"platform":"threads","display_name":"Threads","username_format":"[a-z0-9._]{1,30}"}],"min_app":{"android":{"build":12,"from":"2027-03-01"},"ios":{"build":9,"from":"2027-03-01"}},"early_access":false}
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
    ([`spec/scope.md`](../../../spec/scope.md)), one element per row, in
    ascending order of `platform`: the platform ID, the display name, and
    the `username` format exactly as written in the table.
  - `min_app` is the minimum app version
    ([`spec/min-app.md`](../../../spec/min-app.md), ADR-0035): for the Android
    app and the iOS app, the lowest build that may still do a card proof
    (`build`) and the date in Taiwan that bound starts on (`from`). The
    production site and the test site each have their own values. The Go
    backend does not send it.
  - `early_access` is `true` while the maintainer has set early-access
    codes: a card proof's `challenges` and `records` then need one of them
    ("Rules for every endpoint", "Early access"), and the device asks the
    cardholder for it before the card is read. A device reads its absence
    as `false`.

The device asks for it at every card proof, before it shows the list.

What an app does with `min_app`: reads its own entry (`android` or `ios`) and
compares its own build with it, as [`spec/min-app.md`](../../../spec/min-app.md)
says. Before `from`, a lower build goes on and says from which date it can
no longer do a card proof; from `from` on, it stops before it asks for the
PIN or reads the card. A `min_app` it cannot read stops it the same way.
The web page does not read it: the page comes from the server at every card
proof, so it has no version to be too old. The server does not look at app
versions when it accepts a card proof.

What the device does with `crl_max_age_days`: uses the smaller of this
number and its built-in 7
([`spec/revocation-tree.md`](../../../spec/revocation-tree.md)).

What the device does with `platforms`: offers the platforms of this table
that it has a definition of its own for (their names, how an account is
written), shows its own names for them, not the `display_name` of this
table, and checks a `username` the cardholder types against the format of
its platform given here, as a whole value, before the declaration code is
computed. A platform of this table that the device has no definition of its
own for is a platform the device does not know (`card-state`, above). A
`username_format` is one character class followed by one length range,
`[…]{m,n}` ([`spec/scope.md`](../../../spec/scope.md)); the device reads that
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
  ([`spec/min-app.md`](../../../spec/min-app.md)). Only its own entry is
  read; the rest of `min_app` is ignored.
- **A row it cannot read** (a key missing, a format not in the form
  above): the platform of that row is one the device does not know
  (`card-state`, above).
- **A field it does not know**: the device ignores it.
