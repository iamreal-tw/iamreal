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
    the @. A redacted slot has `account: null`, `face: null`,
    `card_image_version: null`, and `display_stop: "redacted"`. The app retains
    the card and shows the redaction notice in place of the name. `redacted_seq`
    identifies the public record of this currently redacted declaration. A device
    matches it against its own receipt before using the old name for an in-memory
    warning. An absent or different sequence gives no such match. A redacted slot
    also includes `switches_left` (0 to 5) so the device can offer the available actions.
  - `ordinal`: the card's ordinal ([`spec/record-rules.md`](../../../spec/record-rules.md),
    "The ordinal").
  - `last_card_proof`: the date of the card's last card proof.
  - `face`: the face the card is drawn with now, its fields as in `faces`:
    the one it chose if that is listed, else the default face; `null` for the
    face the server draws itself.
  - `card_image_version`: the version of the card's image (`card-image`).
    When the short ID is this card's alone, it is the version of the card
    page's link preview if the card is displayed, as `records` gives it.
  - `display_stop`: present when the website suppresses this account on this
    card. `other` covers an official document or a police report, and
    `account_owner` indicates an account owner's display setting. The response
    keeps the card's ordinal, date and daily count. Both stops return
    `account: null`, `face: null` and `card_image_version: null`. Neither
    changes the proof log or carries a redaction sequence. The device clears
    the saved name, face, image and version, keeps the reason and shows the
    notice. A later visible response can restore the card.
  - `proofs_today`: the card's records dated today (Taiwan's date), out of
    `daily_limit`, as in `card-state`.

  | Status | `error` | When |
  |---|---|---|
  | `404` | `proof_unknown` | No card of the short ID has an account on Threads: the card page is no longer one an app keeps (every account withdrawn, or the proof log cleared) |
  | `429` | `rate_limited` | Its own class ("Rules for every endpoint") |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint") |

What the device does with it: replaces what it keeps of the card page with
the card of the ordinal it keeps; with `proof_unknown`, or no card of that
ordinal, deletes what it keeps. A non-null `card_image_version` other than the one
it keeps, it asks `card-image` for the image. With `proofs_today` at
`daily_limit` it says before a card is read that the card can be read again
tomorrow.

### When a device sends a short ID

This is the list the other documents point
to (ADR-0016, ADR-0039, the privacy statement). A moment added to a
client is added here. Each follows something the cardholder did: an app does not ask when it
is opened, it shows what it keeps. After a tap returns a redacted slot, the apps
use the card-state response for the remaining switches and update the matching
local receipt without sending a short ID.

| When | Request | Who |
|---|---|---|
| A card proof is done | `card-page`; an app `card-image` as well | Web page, apps |
| The faces are shown under "你的島民證明", or one is pressed there or on the page of faces | `face-preview` | Web page |
| A face is pressed on "選一張卡面" or on the page of faces | `face-preview` | Apps |
| A face was chosen, and the app has not its name or its image | `card-page`, `card-image` | Apps |
| A face may have been chosen: `card-face` failed for a reason other than the permit | `card-page`; an app `card-image` when the version changed | Web page, apps |
| The cardholder pulls down on the home screen | `card-page`; `card-image` when the version changed | Apps |
| The cardholder opens the page of faces from the app's home screen without a usable permit, or the app finds that the permit is no longer usable while the cardholder is choosing a face | `card-page`, for the card's records of today | Apps |
| The cardholder presses 「更新島民證明後換上」 after opening the page of faces from a face link, when the app has yet to check today's limit | `card-page`, for the card's records of today | iOS |

`card-face` carries the permit, not a short ID, and is sent only once the
cardholder pressed a face. An app sends it only when the cardholder presses 「選這張卡面」 or 「換成這一張」, or pressed
「更新島民證明後換上」 and the update's submission succeeded. Opening the app,
entering the page of faces and pressing a face for its preview send no
permit. The record the permit names (its `seq`) tells which island proof it
is of; like the short ID, the permit goes in the body of the request.

A change to this list changes no ADR as long as each moment follows
something the cardholder did and the short ID or the permit is in the body.
A request that carries either without that (when the app is opened, on a
schedule, in the background), or carries it in the address, changes ADR-0016
first. Change ADR-0039 and the privacy statement first if an app request
carries the short ID or permit in its URL, is kept in the connection log,
or crosses the 31-day limit on linking a record.

- **A field it does not know**: the device ignores it.
