# Feedback API

Status: **Draft**. The interface between a client (the web page's feedback
form; later the two apps) and the server for one feedback: what someone
writes to the maintainers (ADR-0041). Terms follow
[`GLOSSARY.md`](../../GLOSSARY.md) ("回饋"). The rules every endpoint follows
are in [`card-proof.md`](card-proof.md), "Rules for every endpoint"; the
formats of the device's fields are in
[`spec/counts.md`](../../spec/counts.md).

This version takes text only. Screenshots come with a later ticket (#608).

A request ID is not a member of the request. When the web page's card proof
stops with one, its link to the feedback page puts the ID after the
address's `#`, which a browser sends to no server; the page's script writes
it as the first line of the text, where the cardholder sees it and can
delete it (`design/copy/feedback.md`, "從過卡出錯的畫面打開時"; ADR-0041,
"不和過卡連起來"). If it is left there, it is a part of `message` and
nothing else.

## `POST /api/v1/feedback`

- Request: one JSON object, at most 32 KiB (32,768 bytes), with these
  members and no other:

  | Member | Value | |
  |---|---|---|
  | `message` | The text: a string of 1 to 4,000 characters (Unicode code points), not only white space | Required |
  | `email` | An email to write back to: at most 254 characters, something before an `@` and something after it, no space or control character | May be left out |
  | `client` | A code of "Clients" (spec/counts.md) | May be left out |
  | `browser`, `os` | A code of "Browsers", "Operating systems" | May be left out |
  | `browser_version`, `os_version`, `app_version` | A version number (spec/counts.md, "A version number") | May be left out |
  | `model` | A phone's model (spec/counts.md, "A phone's model") | May be left out |

  `{"message":"第 3 步一直轉圈。","email":"alice@example.com","client":"web","browser":"chrome","os":"windows","browser_version":"131","os_version":"10.0"}`

- Response `204`, with no body: the feedback was received and kept. Nothing
  of what was sent is answered back.
- A device's field that is not a string in its form is dropped, and the
  rest of the feedback is kept. Anything else not as above refuses the
  feedback whole, and nothing of it is kept:
  - `413` `too_large`: a text over 4,000 characters, or a body over 32 KiB;
  - `400` `malformed`: not one JSON object (or not UTF-8, or a key twice),
    no text or a text of white space only, an email not in its form, or a
    member that is not in the table. A feedback carries no card proof
    device ID, attempt ID, request ID or visit ID (`device_id`,
    `attempt_id`, `request_id`, `visit_id`): a request with one is
    `malformed` (ADR-0041, "不和過卡連起來").
- `503` `full_today`: the server keeps a set number of feedback a day (UTC)
  at most, all networks together (the maintainer's setting); this day's
  are kept already. A client tells the sender to try again the next day.
  Two feedback that come at the same moment can both be kept when one
  place is left: the cap keeps how much is stored from being up to whoever
  sends, it does not count exactly.
- `429` `rate_limited`, with `Retry-After`: feedback is a class of its own
  of the per-IP limits ("Rules for every endpoint"). The request is not
  read.
- `405` for another method; `500` `internal` when the server's settings are
  not right or the feedback could not be kept, as for every endpoint. The
  one line the server then writes to its live log has nothing of the
  feedback.

### What the server keeps

One object for each feedback, in a place that is not public, deleted 90
days after it was received, whatever was done with it. It holds what was
sent as read above, and the time it was received, to the second (UTC):

`{"received":"2026-11-29T03:04:05Z","message":"第 3 步一直轉圈。","email":"alice@example.com","device":{"client":"web","browser":"chrome","os":"windows","browser_version":"131","os_version":"10.0"}}`

- `email` is `null` when none was given; `device` holds the fields that
  were kept, in spec/counts.md's order.
- Not the IP address, which is used for the per-IP limit and for nothing
  else; no header of the request; not the request ID. A feedback is not in
  the connection log.
- Only the maintainers read it. What they do with it is ADR-0041's, and the
  privacy notice says so ("回饋").

## Public file

| URL | Content |
|---|---|
| `https://data.iamreal.tw/feedback/oldest.json` | `{"checked":"2026-11-29T12:00:07.123Z","oldest":"2026-09-01"}`: when the server last looked at the feedback it keeps (UTC), every hour, and the date (UTC) of the oldest one it then held, `null` if it held none. Nothing else of the feedback is published. An `oldest` more than 92 days before today means feedback is not being deleted after its 90 days (90 days, up to a day for the deletion to happen, and the dates being UTC); a `checked` more than two hours old means the server no longer looks. No device reads this file |

The test site's is on `https://test-data.iamreal.tw/`, in the same place.
