# Feedback API

Status: **Draft**. The interface between a client (the web page's feedback
form, and the two apps' form: `design/copy/app.md`, "意見回饋") and the server for one feedback: what someone
writes to the maintainers (ADR-0041). Terms follow
[`GLOSSARY.md`](../../GLOSSARY.md) ("回饋"). The rules every endpoint follows
are in [`card-proof.md`](card-proof.md), "Rules for every endpoint"; the
formats of the device's fields are in
[`spec/counts.md`](../../spec/counts.md).

A feedback is its text and the device's fields, with up to three
screenshots.

A request ID is not a member of the request. When the web page's card proof
stops with one, its link to the feedback page puts the ID after the
address's `#`, which a browser sends to no server; the page's script writes
it as the first line of the text, where the cardholder sees it and can
delete it (`design/copy/feedback.md`, "從過卡出錯的畫面打開時"; ADR-0041,
"不和過卡連起來"). If it is left there, it is a part of `message` and
nothing else. An app's card proof that stopped with one opens the app's
form with the same first line (`design/copy/app.md`, "從過卡出錯的畫面打開時");
it too is only a part of `message`.

An app sends the device's fields its counts send (spec/counts.md):
`client` (`android` or `ios`), `app_version`, `os_version`, `model`; no
`os`, `browser` or `browser_version`. It sends one more, which its counts
do not: `app_build`, its build number. The version is the date of the
upload, the same for two uploads of one day; the build tells them apart
(ADR-0036). The web page does not send one.

## `POST /api/v1/feedback`

- Request: one JSON object, at most 32 KiB (32,768 bytes), with these
  members and no other; or, with screenshots, a form of it and them (below):

  | Member | Value | |
  |---|---|---|
  | `message` | The text: a string of 1 to 4,000 characters (Unicode code points), not only white space, once the characters that cannot be seen are taken out (below) | Required |
  | `email` | An email to write back to: at most 254 characters, something before an `@` and something after it, no space and none of the characters that are taken out of a text (below): an email with one is refused | May be left out |
  | `client` | A code of "Clients" (spec/counts.md) | May be left out |
  | `browser`, `os` | A code of "Browsers", "Operating systems" | May be left out |
  | `browser_version`, `os_version`, `app_version` | A version number (spec/counts.md, "A version number") | May be left out |
  | `app_build` | A build number (below) | May be left out |
  | `model` | A phone's model (spec/counts.md, "A phone's model") | May be left out |

  `{"message":"第 3 步一直轉圈。","email":"alice@example.com","client":"web","browser":"chrome","os":"windows","browser_version":"131","os_version":"10.0"}`

  **Characters that are taken out.** A text can hold characters that show
  as nothing and that a language model reads all the same. The server takes
  them out of `message` before it measures and keeps it, so that what the
  maintainers read is all there is (ADR-0041, "交給 AI、回信、開票"). It does
  not refuse a text for them, unless nothing but white space is left. They
  are, by their Unicode properties as the server's engine has them:
  - control characters but the line feed and the tab (`Cc`), and those that
    end a line (below);
  - format characters (`Cf`): zero width ones, the controls of
    bidirectional text, the tag characters;
  - private use characters (`Co`), code points that are not assigned
    (`Cn`), and half a surrogate pair (`Cs`);
  - whatever else is ignored when drawn (`Default_Ignorable_Code_Point`):
    the variation selectors, in which any bytes can be written, and a few
    fillers;
  - three that are drawn blank though no property says so: U+2800, U+1D159
    and U+16FE4.

  Whatever ends a line (a carriage return, alone or before a line feed, a
  vertical tab, a form feed, U+0085, U+2028, U+2029) is kept as one line
  feed, and a space of another width, or that does not break, as a plain
  one; the full width space (U+3000) is kept. All scripts, accents and emoji
  are kept, but for what joins or varies them: a variant of a Chinese
  character is kept as the character, Persian without its zero width
  non-joiners, and a character of someone's own (private use) is gone. The
  zero width joiner is a format character, so an emoji that is several
  joined by it is kept as those, one after the other (a family as its
  people); and one followed by a variation selector that asks for its
  colours is kept without it, and may be drawn as a plain sign. A client may
  count its characters before any of this: it then refuses a text the server
  would take, never the other way.

  **A build number** is 1 to 7 decimal digits: the app's build as the
  system has it, Android's `versionCode`, iOS's `CFBundleVersion`
  (`1000042`). The test app's are 7 digits (from 1,000,000; the
  development build's is 2,000,000), more than a part of a version number
  holds, so it is a member of its own and not a part of `app_version`. An
  app leaves out a build that is anything else; it does not shorten or
  rewrite it. The counts do not carry it: they count how card proofs go,
  not which build each was.

- With screenshots: `Content-Type: multipart/form-data` (RFC 7578), at
  most 3,194,880 bytes (32 KiB, three screenshots of 1 MiB, and 16 KiB for
  the form's boundaries and headers), with these parts and no other:

  | Part | Value | |
  |---|---|---|
  | `feedback` | The JSON object above, as text: a part with no file name | Required, once |
  | `screenshot` | A file: a PNG or a JPEG of at most 1 MiB (1,048,576 bytes), whose `Content-Type` is `image/png` or `image/jpeg`, the type its first bytes are (a PNG's signature `89 50 4E 47 0D 0A 1A 0A`; a JPEG's `FF D8 FF`). Its file name is not read or kept | Up to three, in the order they are to be shown |

  A client makes each screenshot anew on the device before it sends it
  ([ADR-0041](../adr/0041-feedback-and-admin.md#回饋收什麼), [feedback fields and limits](../../worker/docs/feedback.md#回饋欄位與上限)): drawn again and saved from its pixels alone, so
  that nothing of its EXIF (the place, the camera) is sent, its long side
  at most 2,000 pixels. The server does not decode a screenshot: it checks
  how many there are, how large each is and what each begins with.

  A form with no `screenshot` is a feedback without screenshots, as the
  JSON alone is. The `feedback` part is read as the form's text parts are:
  as UTF-8, a byte that is not UTF-8 taken as U+FFFD rather than refused.
- Response `204`, with no body: the feedback was received and kept, with
  its screenshots. Nothing of what was sent is answered back.
- A device's field that is not a string in its form is dropped, and the
  rest of the feedback is kept. Anything else not as above refuses the
  feedback whole, and nothing of it is kept:
  - `413` `too_large`: a text over 4,000 characters, a body over its limit
    (32 KiB, or 3,194,880 bytes for a form), a `feedback` part over 32 KiB,
    or a screenshot over 1 MiB;
  - `400` `malformed`: not one JSON object (or not UTF-8, or a key twice),
    no text, or one with nothing but white space left, an email not in its form, or a
    member that is not in the table. For a form: one that cannot be read,
    no `feedback` part or more than one, one that is a file, a part that is
    not in the table, a `screenshot` that is not a file, more than three
    screenshots, or one that is empty, is not a PNG or a JPEG by its first
    bytes, or says it is another type than it is. A feedback carries no card proof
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
  not right or the feedback or one of its screenshots could not be kept, as
  for every endpoint; what was kept of it is then deleted. The one line the
  server then writes to its live log has nothing of the feedback.

### What the server keeps

One object for each feedback, in a place that is not public, deleted 90
days after it was received, whatever was done with it. It holds what was
sent as read above, and the time it was received, to the second (UTC):

`{"received":"2026-11-29T03:04:05Z","message":"第 3 步一直轉圈。","email":"alice@example.com","device":{"client":"web","browser":"chrome","os":"windows","browser_version":"131","os_version":"10.0"}}`

- `email` is `null` when none was given; `device` holds the fields that
  were kept, in spec/counts.md's order, `app_build` after `app_version`.
- Each screenshot is one object of its own beside it, the bytes as they
  were sent, with the type they were checked as: the first sent is the
  first, and so on. Deleted 90 days after it was received, as the feedback,
  and with the feedback when the maintainers delete one early. The
  maintainers see them in the admin (ADR-0041, "管理後台"). The admin does
  not give them to the AI the maintainers may hand a feedback's text to;
  that AI may be given them from the maintainers' own computer all the same
  (ADR-0041, "交給 AI、回信、開票"). They are answered as
  `image/png` or `image/jpeg` only, with `X-Content-Type-Options: nosniff`.
- A text kept before the server took characters out of it is not written
  again: the same are taken out as it is shown to the maintainers or given to
  the AI.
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
