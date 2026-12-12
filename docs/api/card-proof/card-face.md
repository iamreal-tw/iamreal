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
  `face` is the code of a face of the list (`faces/index.jsonl`, "Public
  files"). It is read as `card-state` reads its own, with these four keys.
  With a signed permit the request may also be
  `{"face_permit":"…","face":"black-bear"}`, these two keys alone: the card
  is the one of the record the permit names. A request that names another
  card than that one is refused as `permit_unknown`.
- For a paid face add `"store":"google"` and `"credential":"<purchase token>"`
  or `"store":"apple"` and `"credential":"<signed transaction JWS>"`
  to either form. Omit both for a free face. Never send `device_id`.
  The server takes the product from the listed face and verifies the
  purchase again. A restored purchase can be registered at this step.
  For Apple send the same StoreKit 2 JWS as for [registration](purchases.md).
  The server checks the signed original with Apple on every valid paid
  application. If unavailable, the choice is unchanged and the server
  returns `503 busy`.
  Whoever holds the valid purchase credential and the destination card's
  valid permit can move the face. The previous card returns to the default.
  Switching away releases the purchase. Unlisting retains the choice and
  assignment for relisting. Revocation clears only its current assignment
  and returns that card to the default. Expiry of the sale does not affect use.
- All choices have the per-IP limit in "Rules for every endpoint".
  The record limit `daily_limit` does not apply. Paid choices also share
  [registration's credential limits and site-wide verification quota per store](purchases.md)
  of 30 per minute and 1,000 per UTC day. Even the first request from an IP
  can receive `503 busy`. Wait at least `Retry-After` (60 seconds) before
  retrying. The quota may remain exhausted until the next UTC day.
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
- The server keeps purchase data as in [registration](purchases.md) and the assignment while selected. This request has no entry in the
  connection log ("Rules for every endpoint").
- Errors:

  | Status | Code | Meaning |
  |---|---|---|
  | `400` | `malformed` | The request cannot be read, also for a scope this proof log does not accept or a scoped ID not in its format |
  | `400` | `permit_unknown` | Not a permit this site takes, or one the card's next record ended |
  | `400` | `permit_expired` | The permit's moment has come |
  | `400` | `permit_card` | An unsigned permit of another card |
  | `400` | `face_unknown` | No face of the list has this code, or it was taken off the list |
  | `400` | `purchase_required` | A paid face requires a purchase, including on older clients |
  | `400` | `purchase_invalid`, `product_mismatch`, `purchase_revoked` | As for [registration](purchases.md) |
  | `409` | `purchase_pending` | Payment is pending (Play only) |
  | `429` | `rate_limited` | ("Rules for every endpoint") |
  | `503` | `busy` | Site or store unavailable, including verification quota, authorization failure or an unclassified Publisher 4xx or a failed Apple lookup. Retry as above. |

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
