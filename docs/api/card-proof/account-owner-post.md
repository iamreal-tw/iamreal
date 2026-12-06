## `GET /api/v1/account-owner-post`

Returns `{"url":null}` when the public Threads post for requesting a display
setting has no valid configured URL, or `{"url":"…"}` with its URL. It takes
no account or proof information and does not contact Threads.
