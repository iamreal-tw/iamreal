## `GET /api/v1/limited-faces`

Lists the faces that are listed, offered for selection and have an ordinal
limit (#1904). The request carries no card identifier, ordinal or permit.
The response is the same for every device on the site.

- Response `200`, `Cache-Control: public, max-age=300`:

  ```json
  {"faces":[{"code":"early-face","name":"千島醬","credit":"島民證明","credit_url":null,"thumbnail":"/face-img/<SHA-256>.360.png","designer":"official","designer_sees_use":false,"max_ordinal":1000}]}
  ```

  Each entry has the same fields as a face in [`faces`](faces.md), plus
  `max_ordinal`, a positive integer. See [Reading the face list](public-files.md#reading-the-face-list)
  for the meaning of the limit. When none are offered, `faces` is empty.
- Errors: `429` `rate_limited`, counted with the public reads; `503` `busy`
  ([Rules for every endpoint](rules.md)).

The device uses the card's ordinal from the same site, already received with
the result of a card proof. It shows faces whose limit equals or exceeds
that ordinal, in the "限定" category. The web also puts them at the front of
the row under "你的島民證明", and Android at the front of a category of that
name; iOS shows them in "限定" only (#2045). If the ordinal is unknown or no face qualifies,
it shows neither the limited faces nor that category. Apps that only fetch
`faces` continue to see only the ordinary list.
