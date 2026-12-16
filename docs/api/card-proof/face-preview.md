## `POST /api/v1/face-preview`

The card of a card page as it would be with another face of the list (#687,
定了的, 5): the account, the ordinal and the date are the card's, the face is
the one named. It is the image the card page's link preview would be with
that face (`proof-page.md`, section 7, 預覽圖): the server draws a card one
way only, and the device shows the image it is given. No permit is needed:
everything drawn is public.

- Request: `{"short_id":"7K2Q9FM4XD","face":"black-bear"}`. The short ID in
  its one spelling (10 characters of the alphabet of `spec/scoped-id.md`,
  uppercase; not read leniently as in an address); `face` a face code, as
  in [`faces`](faces.md) or [`limited-faces`](limited-faces.md). An invalid
  request format is `400` `malformed`. For a face with `max_ordinal`, the
  server checks the card's ordinal from its proof log as in [`card-face`](card-face.md).
- Response `200`: the image, `Content-Type: image/png`, 1200 by 630 pixels.
  The card is at 158, 36, 884 by 558 pixels, its corners rounded by 37, on
  white. More than 90 days after the last card proof it is at 206, 36, 788
  by 498, its corners rounded by 33, with a line of words under it.
- Nothing is written: the card keeps its face, and its page and its link
  preview are as they were. The image is not kept.

  | Status | `error` | When |
  |---|---|---|
  | `400` | `not_eligible` | The face has an ordinal limit and the card's ordinal is unknown or above it |
  | `404` | `face_unknown` | `face` is no face listed now |
  | `404` | `proof_unknown` | The short ID resolves to no card page with a link preview of its own: no card, several cards, or one with no visible account on Threads (including a display stop) |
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
