## `POST /api/v1/card-face`

Chooses a face for a card, with the permit its last card proof gave
(`face_permit`, under `records`). From then on the card's page and its link
preview draw the card with that face. The card can choose again, another
face or the same, until the permit expires or the card's next record is
written; after that, it chooses only with a new card proof. The permit is
given only to a card proof that the card signed, and it chooses a face and
nothing else: it writes no record, and changes no account and no date
(ADR-0006 is about records; ADR-0016, "app 在手機上留下什麼"). Whoever
holds a permit chooses with it: a device keeps it to itself.

- Request: `{"scope_string":"…","scoped_id":"…","face_permit":"…","face":"black-bear"}`.
  `face` is a face code from [`faces`](faces.md) or [`limited-faces`](limited-faces.md),
  subject to the offering and eligibility rules below.
  It is read as `card-state` reads its own, with these four keys.
  With a signed permit the request may also be
  `{"face_permit":"…","face":"black-bear"}`, these two keys alone: the card
  is the one of the record the permit names. A request that names another
  card than that one is refused as `permit_unknown`.
- A permit within its lifetime can choose a currently listed face that
  is offered and for which the card is eligible. For a face with
  `max_ordinal`, the server uses the card's ordinal from its proof log.
  An ordinal above the limit or an unknown ordinal is refused, leaving
  the choice unchanged. A face whose offering is stopped (`GLOSSARY.md`, 停止提供)
  only the card that has it now can send again, so that a request repeated
  after a lost answer is taken; once the card chose another, it cannot
  choose that face back until its offering is resumed.
- A choice counts toward no limit of a day (`daily_limit` is of records):
  the limit of this endpoint is the one by IP address ("Rules for every
  endpoint").
- Response `200`: `{"card_image_version":"5e3d92c8bbb9"}`: the version of
  the link preview of the page of the card's short ID with the face, as
  `card_image_version` under `records`; null when that page has no image of
  its own. The device puts it in the link it suggests for sharing.
- The face chosen is not part of the proof log. Nothing of the proof log,
  its files, its fingerprint or the card state file changes, and a rebuild
  from the proof log keeps it. The server keeps, for each card that chose
  one, the code of the face; a face that is taken off the list is drawn as
  the default face on the cards that chose it, until it is back. Of a
  signed permit it keeps nothing; of an unsigned one the SHA-256, the card
  and when it expires, until it expires.
- The server writes nothing else for this request: it has no entry in the
  connection log ("Rules for every endpoint").
- Errors:

  | Status | Code | Meaning |
  |---|---|---|
  | `400` | `malformed` | The request cannot be read, also for a scope this proof log does not accept or a scoped ID not in its format |
  | `400` | `permit_unknown` | Not a permit this site takes, or one the card's next record ended |
  | `400` | `permit_expired` | The permit's moment has come |
  | `400` | `permit_card` | An unsigned permit of another card |
  | `400` | `face_unknown` | No face of the list has this code, it was taken off the list, or its offering is stopped and the card does not have it now |
  | `400` | `not_eligible` | The face has an ordinal limit and the card's ordinal is unknown or above it |
  | `429` | `rate_limited` | ("Rules for every endpoint") |
  | `503` | `busy` | ("Rules for every endpoint") |

  At a site that signs its permits, the permit is looked at in this order:
  its format; whether its `seq` is that of a card's last record, one that
  gave a permit; the card the request names, if it names one; its HMAC;
  then its expiry, whether the card's last record is still the same, and
  last the face.
  Everything up to the HMAC answers `permit_unknown`: a permit with any
  part changed, another card's, another site's, one an earlier key signed
  and a text that is no permit are not told apart, and `permit_expired` is
  answered only for a permit the site's key signed. `permit_card` is never
  answered there.

  At a site without the key: the format (`permit_unknown`); the moment in
  the permit (`permit_expired`, whether or not the server gave it); whether
  the server has it (`permit_unknown`); its card (`permit_card`); the face.

What the device does with it: the web page keeps the permit in memory,
never in storage, and it is gone once the page is left. The apps keep it
on the phone with the island proof ([#902](https://github.com/iamreal-tw/iamreal/issues/902);
"What an app keeps on the phone"; ADR-0016, "app 在手機上留下什麼"): out of backups, replaced by the next
card proof's, deleted when the phone forgets the card, when its moment has
come and the page of faces is opened, and when the server refuses it. From
their home screen they send it alone, with the face. With `permit_unknown`
or `permit_expired` the device tells the cardholder that changing the face
takes another card proof.
