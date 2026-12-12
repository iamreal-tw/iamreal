## `POST /api/v1/purchases`

Register a single purchase immediately when payment completes, even without
a card. Send exactly these three strings in the JSON body.

```json
{"store":"google","credential":"<purchase token>","product_id":"support.2027"}
```

Or for StoreKit 2:

```json
{"store":"apple","credential":"<signed transaction JWS>","product_id":"support.2027"}
```

Use the product ID in [the face list](faces.md). Never put a credential
or permit in a URL. Do not send a `device_id`, permit, short ID, scoped ID
or account. For Play, send the original purchase token. The server verifies
the purchase with Play and acknowledges it synchronously if needed.
For Apple, send the unmodified [jwsRepresentation](https://developer.apple.com/documentation/storekit/verificationresult/jwsrepresentation-21vgo)
of the verified transaction. A transaction ID alone cannot authorize a purchase.
Both endpoints verify the JWS and [look up the original transaction](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info)
before granting access. Only purchaser-owned non-consumables qualify.
Test accepts only Sandbox for `tw.iamreal.app.test`, production only
Production for `tw.iamreal.app`. There is no environment fallback.
The signed lookup determines the current state. Once the server records a
revocation it is permanent here, including after a refund reversal.
Registration never assigns or moves a face. It is safe to repeat.

For both registration and a paid face change the site accepts 1–8,192
UTF-16 code units in `credential`, excluding U+0000–U+0020 and U+007F
(`malformed`). A token consisting solely of `.` or `..` is refused as
`purchase_invalid`. These are local input limits. Send the credential unchanged.

Both endpoints share site-wide limits per store, currently 30 per minute
and 1,000 per UTC day, in addition to per-IP limits. Play counts entry
into verification. Apple counts foreground lookups after local signature,
app, environment and product checks. Requests during an Apple rate-limit
pause do not use this quota. Local Apple validation errors still return
400 when the lookup quota is exhausted. Per-IP limits still apply.
Exhaustion or a store or service-account failure, including an unclassified
Publisher 4xx or any failed Apple lookup (including 404), returns `503 busy`. Wait at least `Retry-After` (60 seconds)
before retrying. Capacity may still be exhausted until the next UTC day.
A 503 does not establish that the purchase is invalid.

| HTTP | Body or error code | Client action |
|---|---|---|
| 200 | `{"status":"active"}` | Purchase confirmed. Applying it requires [a permit](card-face.md). |
| 400 | `malformed` | Check the exact keys, types and store. |
| 400 | `product_mismatch` | Check the product against the catalog and the purchase. |
| 400 | `purchase_invalid` | The store or environment did not accept this credential. |
| 400 | `purchase_revoked` | Stop using this purchase. |
| 409 | `purchase_pending` | Play only. No entitlement yet. Submit again as soon as payment completes. |
| 429 | `rate_limited` | Retry after `Retry-After` seconds. |
| 503 | `busy` | Verification or confirmation unavailable. Retry after `Retry-After` seconds. |

Errors use `{"error":"…"}`. On a lost response, retry. For Play, on opening either
the support screen or the face picker, call `queryPurchasesAsync` and
resubmit each completed but unacknowledged purchase. Handle new completions
immediately. Do not wait for a face change or rely on the server's retries.
Play's [three-day deadline](https://developer.android.com/google/play/billing/integrate)
starts when payment completes, including a transition from pending.
[License testers have three minutes](https://developer.android.com/google/play/billing/test/one-time).

Neither this request nor a face change writes a connection log entry.
The server keeps the store, transaction key, product and status. For Apple,
the key is the original string `originalTransactionId`, including for restores.
The scan uses these keys for progress and retries. No Apple JWS is retained.
For Play, the key is the SHA-256 of the token.
Only while Play confirmation is outstanding, the server keeps an encrypted
token for retries until confirmation, revocation or the deadline, whichever
comes first. Purchases and assignments survive a proof log rebuild and are
absent from its public files. Deletion here refers to live storage. Platform
restore points cover the previous 30 days and can still contain encrypted
tokens and past assignments. See ADR for paid faces (#1445).
