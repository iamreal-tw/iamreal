## `POST /api/v1/card-state`

The state of one card, as computed by the record rules
([`spec/record-rules.md`](../../../spec/record-rules.md)): its whole list of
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
    server's rule, not the record rules' ([`spec/record-rules.md`](../../../spec/record-rules.md),
    "Not part of these rules"; ADR-0018); each site has its own, and it is
    the same for every card.
  - `platforms` has one entry for every platform this proof log accepts
    ([`spec/scope.md`](../../../spec/scope.md)), keyed by the platform ID,
    whether or not the card declares an account there. The order of the
    entries means nothing.
  - Each entry is the state of the card's slot on that platform:
    - `current` and `last_declared`: the username, `{"commitment":"C"}` for a redacted
      account (C is 64 lowercase hexadecimal digits), or `null` when the
      rules have none. After withdrawal, `current` is null and
      `last_declared` retains the previous declaration in either form.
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
| What a list would do on a platform | Its entry against the slot: `first`, `refresh`, `switch`, `withdraw`, or blocked ([`spec/record-rules.md`](../../../spec/record-rules.md), "Event rules") |

What the device does with it: shows the card's whole list, and lets the
cardholder change it. On the web, the cardholder reviews the whole list and
its consequences before the card signs the declaration code. On Android and
iOS, the card signs the scope string and the declaration code in one tap.
The app then reads the card's state and shows the list and its consequences
for confirmation before generating the proof. On every platform, the
confirmation shows which accounts the list withdraws by leaving them out
and which switches it uses up. A list that the rules would refuse
(`switch_limit`, `empty`), or that the
server would not write today (`daily_limit`), is not offered. The device cannot check the answer without the whole
proof log. A wrong answer cannot identify the cardholder. It can mislead them:
a state that hides an account would lead to a list without it, which
withdraws it; a wrong `switch_count` would hide how many switches are left. The
cardholder sees the list before submitting, and the proof log would show what the
server answered wrongly.
[`spec/list-consequence.md`](../../../spec/list-consequence.md) defines how the
device reads this answer and the platform table of `config`, and what it
computes for a list, with test vectors.

What the device does with what it cannot read. "A platform the device does
not know" is one that has no row it can read in the platform table of
`GET /api/v1/config`, or that the device has no definition of its own for
(`config`, below).

On first reading a redacted current declaration, the device discards the PIN and
all signatures before generating a proof or submitting. On Threads the holder
can explicitly replace the account (if a switch remains) or withdraw it.
The chosen action starts a fresh signing session. The device reads the state
again, preserves other platforms, and shows the consequence before submission.
A redacted current declaration on an unknown platform always stops the session:
the device cannot carry the account forward and asks the holder to update.
The rest of the answer is still read, so the apps hide what they keep of a
Threads account redacted in the same answer, as when Threads alone is redacted.
A redacted historical declaration does not trigger this screen.

- **`current` is a readable account name on a platform the device does not know**: the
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
