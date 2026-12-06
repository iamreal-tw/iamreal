## `POST /api/v1/account-display`

Reads the public display setting for a Threads account before the second
signature. The request body is exactly `{"account":"alice"}` using the
canonical username without `@`. Other fields or an invalid username
return `400 malformed`. The device does not send its card's identifier,
a challenge or anything from the card proof with this request. The
username goes in the body, so it does not appear in the request address.

The response is one of:

- `{"selection":null}` when there is no owner setting.
- `{"selection":"none"}` when the owner does not allow any proof to display.
- `{"selection":"only","visible_card":null}` when the owner chose one proof
  and that proof is not currently visible for this account.
- `{"selection":"only","visible_card":"…"}` when the chosen proof is
  currently visible for this account. The value is the public scoped ID
  of that proof. The device compares its own scoped ID on the device.

The response contains no evidence from the owner's request. This lookup
uses the same display rules as the account page and the public reads rate
limit. It does not write a proof or an entry in the connection log.
