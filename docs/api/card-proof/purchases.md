## `POST /api/v1/purchases`

Register a single purchase immediately when payment completes, even without
a card. Send exactly these three strings in the JSON body.

```json
{"store":"google","credential":"<purchase token>","product_id":"support.2027"}
```

Use the product ID in [the face list](faces.md) and the original purchase
token. Never put either a token or a permit in a URL. Do not send a
`device_id`, permit, short ID, scoped ID or account. The server verifies
the purchase with Play and acknowledges it synchronously if needed.
Registration never assigns or moves a face. It is safe to repeat.

For both registration and a paid face change the site accepts 1–8,192
UTF-16 code units in `credential`, excluding U+0000–U+0020 and U+007F
(`malformed`). A token consisting solely of `.` or `..` is refused as
`purchase_invalid`. These are local input limits. Send the token unchanged.

Both endpoints share site-wide limits on entering store verification,
currently 30 per minute and 1,000 per UTC day, in addition to per-IP limits.
Exhaustion or a store or service-account failure, including an unclassified
Publisher 4xx, returns `503 busy`. Wait at least `Retry-After` (60 seconds)
before retrying. Capacity may still be exhausted until the next UTC day.
A 503 does not establish that the purchase is invalid.

| HTTP | Body or error code | Client action |
|---|---|---|
| 200 | `{"status":"active"}` | Purchase confirmed. Applying it requires [a permit](card-face.md). |
| 400 | `malformed` | Check the exact keys, types and store. |
| 400 | `product_mismatch` | Check the product against the catalog and the purchase. |
| 400 | `purchase_invalid` | The store or environment did not accept this credential. |
| 400 | `purchase_revoked` | Stop using this purchase. |
| 409 | `purchase_pending` | No entitlement yet. Submit again as soon as payment completes. |
| 429 | `rate_limited` | Retry after `Retry-After` seconds. |
| 503 | `busy` | Verification or confirmation unavailable. Retry after `Retry-After` seconds. |

Errors use `{"error":"…"}`. On a lost response, retry. On opening either
the support screen or the face picker, call `queryPurchasesAsync` and
resubmit each completed but unacknowledged purchase. Handle new completions
immediately. Do not wait for a face change or rely on the server's retries.
Play's [three-day deadline](https://developer.android.com/google/play/billing/integrate)
starts when payment completes, including a transition from pending.
[License testers have three minutes](https://developer.android.com/google/play/billing/test/one-time).

Neither this request nor a face change writes a connection log entry.
The server keeps the store, SHA-256 of the token, product and status.
Only while confirmation is outstanding, the server keeps an encrypted
token for retries until confirmation, revocation or the deadline, whichever
comes first. Purchases and assignments survive a proof log rebuild and are
absent from its public files. Deletion here refers to live storage. Platform
restore points cover the previous 30 days and can still contain encrypted
tokens and past assignments. See ADR for paid faces (#1445).
