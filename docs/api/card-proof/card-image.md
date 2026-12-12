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
  | `404` | `proof_unknown` | No card of the short ID with a visible account on Threads has this ordinal, including a card under a display stop |
  | `429` | `rate_limited` | Counted with `face-preview` ("Rules for every endpoint") |
  | `503` | `busy` | The proof log is overloaded ("Rules for every endpoint") |

What the device does with it: an app keeps it with the rest of the card
page (`card-page`), once a card proof is done and whenever the card's
`card_image_version` changed, and shows it in place of the card. Right after
a card proof it has the ordinal and the version from the answer to the
record, and asks for the image and for `card-page` at the same time.
