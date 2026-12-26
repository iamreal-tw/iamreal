## Public files

The CRL archive and the published proof log are not served by the server.
They are files on their own domain, `https://data.iamreal.tw/`, downloaded
without going through the server's code (ADR-0027). The test site's are on
`https://test-data.iamreal.tw/`, in the same layout (ADR-0028).

| URL | Content |
|---|---|
| `https://data.iamreal.tw/crl/index.jsonl` | The archive index ([`spec/revocation-tree.md`](../../../spec/revocation-tree.md), "Archive index") |
| `https://data.iamreal.tw/crl/<SHA-256>.crl` | One CRL of the archive, the original bytes; `<SHA-256>` is the file's SHA-256 as 64 lowercase hex digits |
| `https://data.iamreal.tw/connection-log/oldest.json` | `{"checked":"2026-11-26T12:00:07.123Z","oldest":"2026-10-27"}`: when the server last looked at its connection log (UTC), every hour, and the date (UTC) of the oldest entry it then held, `null` if it held none. Nothing else of the connection log is published. An `oldest` more than 33 days before today means the entries are not being deleted after the 31 days of "Rules for every endpoint" (31 days, up to a day for the deletion to happen, and the dates being UTC); a `checked` more than two hours old means the server no longer looks. No device reads this file |
| `https://data.iamreal.tw/count-events/oldest.json` | The same of the counts the server keeps (`counts`): `{"checked":"2026-11-26T12:00:07.123Z","oldest":"2026-10-27"}`, when the server last looked (UTC), every hour, and the date (UTC) of the oldest minute of counts it then held, `null` if it held none. Nothing else of the counts is published. Read in the same way: an `oldest` more than 33 days before today means the counts are not being deleted after their 31 days. No device reads this file |
| `https://data.iamreal.tw/count-totals/oldest.json` | When the server last looked (UTC), every hour, and the date of the earliest day of count totals it then held, in the same `checked` and `oldest` fields. The totals are kept permanently in the same private bucket as the detailed counts. The date lets anyone check whether the earliest day's totals were deleted by an expiration rule ([Count totals](../../../worker/docs/count-totals.md)). No device reads this file |
| `https://data.iamreal.tw/feedback/oldest.json` | The same of the feedback the server keeps, which is kept 90 days: [`feedback.md`](../feedback.md), "Public file" |
| `https://data.iamreal.tw/verifier/check.json` | `{"version":"…","checked":"2026-12-26T12:00:07.123Z","passed":true,"tries":1,"proofs":[{"issuer":"G2","valid":true,"changed":false},…]}`: after each deploy, the verifier that runs in the Worker verifies one proof of a test card per issuer and the same proof with one bit changed. `version` is the deployed version, `valid` and `changed` are the two verdicts, `null` if there was none, `passed` is whether they were `true` and `false` for both issuers, and `tries` is how often this version was checked, at most 10 times. It says nothing about any card holder's proof. No device reads this file |
| `https://data.iamreal.tw/card-proof-pauses.jsonl` | Each time the maintainer stopped or resumed taking card proofs from the admin, or changed its pause reason ([the admin switch and the public file](../../../worker/docs/pause-and-resume.md#管理後台的開關和公開檔)), one line, oldest first: `{"time":"2026-11-30T03:12:45Z","action":"pause","reason":"…"}`. `time` is when (UTC, to the second); `action` is `pause`, `resume`, or `change_reason`; `reason` is the sentence the maintainer wrote, 1 to 200 characters, as it was written. A `change_reason` line also has `by: "maintainer"` (the authenticated role), and `from` and `to` for the old and new pause reasons of the admin switch (each `maintenance` or `proof_untrusted`). The server only adds lines at the end and never changes one (ADR-0029: only the Worker writes the data bucket). A line is written before the switch changes, and the switch does not change when it cannot be written. Rarely, a line is written while the server could not tell, and the switch did not change. A retry may leave two consecutive lines for the same operation: two pauses, two resumes, or two reason changes with the same `from` and `to`. A stop by the setting `CARD_PROOFS_PAUSED` writes no line. No file until the first stop; `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson`. No device reads this file |
| `https://data.iamreal.tw/display-stops.jsonl` | Each change of an account owner's display setting, oldest first. Example: `{"date":"2026-12-06","action":"set","category":"account_owner"}`. Dates are Taiwan dates. `action` is `set` when a setting is added or changed and `clear` when it is removed; `category` is always `account_owner`. The line is written before changing display. There is no account, card number, or supporting evidence in the file. The file first appears after a change is logged. `Content-Type: application/x-ndjson`, `Cache-Control: public, max-age=60`. Independent verification does not use this file |
| `https://data.iamreal.tw/account-owner-settings.jsonl` | Current account owner settings ([format and example](../../developers.md#帳號擁有者的設定)). The entire file is replaced when a setting is added, changed or cleared. An empty file means there are no active settings. `Content-Type: application/x-ndjson`, `Cache-Control: public, max-age=60, must-revalidate`. Independent verification does not use this file |
| `https://data.iamreal.tw/face-map.jsonl` | [Face map](#face-map). One snapshot, `Content-Type: application/x-ndjson` |
| `https://data.iamreal.tw/faces/index.jsonl` | [Currently listed faces](#reading-the-face-list), one JSON object per line. `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson` |
| `https://data.iamreal.tw/faces/<SHA-256>.png` | The picture of one face, the bytes the maintainer uploaded: a PNG, 2022 by 1276 pixels; `<SHA-256>` is the file's SHA-256 as 64 lowercase hex digits. An address serves the same bytes while any listed face uses this SHA-256. The server withdraws both files when the last such face is unlisted and restores the same bytes when it is listed again. `Cache-Control: public, max-age=86400, must-revalidate`. `faces/<SHA-256>.1200.png`, with the same `<SHA-256>`, is a copy 1200 pixels wide that the server made from it, which the pages and the link previews are drawn from. The server also stores a 360 by 227 thumbnail as `faces/<SHA-256>.360.png` (older listings may lack it until requested). It removes the thumbnail with the last listing and regenerates it on relisting |
| `https://data.iamreal.tw/summary/` | The declaration summaries of the dates within 7 days up to the newest one written, `summary/<date>.jsonl` (a date the server could not write one for has none), and the newest one again as `summary/latest.jsonl` ([`spec/declaration-summary.md`](../../../spec/declaration-summary.md)). For developers ([`docs/developers.md`](../../developers.md)); no device reads these files |
| `https://data.iamreal.tw/proof-log/` | The log directory, its record hash lists (`hashes/`) and `fingerprints.jsonl` ([`spec/record.md`](../../../spec/record.md), "The published proof log"), and the card state files of the last days (`card-state/`, [`spec/record-rules.md`](../../../spec/record-rules.md), "The card state file") |

A page of any origin may `GET` the files in the table (CORS,
`Access-Control-Allow-Origin: *`).

The browser downloads proving keys from `https://keys.iamreal.tw`
(`https://test-keys.iamreal.tw` on the test site). The path is
`/proving-keys/<SHA-256>.key.gz`, with the SHA-256 of the uncompressed
key. The response is `application/gzip` with
`Cache-Control: public, max-age=31536000, immutable` and no
`Content-Encoding`. The key domain allows `GET` from its corresponding
site origin. The browser decompresses the key and verifies its length and
SHA-256 before using it. The page's `Content-Security-Policy` allows both
the data and key domains of its environment.
[Page headers](../../../web/docs/page-headers.md#content-security-policy)

What the device does with the CRL: takes from the index the usable line of
its issuer with the highest `crl_number`, downloads that file, and checks
everything itself: the file's SHA-256, MOICA's signature, that the CRL is
usable, its number against the highest it remembers, its date against the
bound. It uses nothing else from the index; it builds the tree itself.

The connection-log, count-events and count-totals checks each replace one
file per hour and keep no earlier copies. None is part of the proof log
or needed for independent verification. Update this list when a change
respects the existing boundaries. Changing a boundary, such as exposing
more than the two values in one of these checks, needs an
[ADR-0027](../../adr/0027-public-files-on-data-subdomain.md#怎麼判斷一個修改有沒有越線)
update first.

### Face map

The first line gives the snapshot time `as_of` in UTC. Each following
line gives one `scoped_id` and its `face`, in ascending ASCII order of the
full ID. UTF-8, one JSON object per line, each ending in LF. A header alone
means no cards. Ignore additional fields. [Test vector](../../../spec/vectors/face-map.json).

```jsonl
{"as_of":"2026-11-20T16:00:05.000Z"}
{"scoped_id":"7K2Q9FM4XDM9S346Q3D25VT4F5V37E3S3E28JT97KB6CQ643D800","face":"black-bear"}
```

The file says which face the site draws now for each card whose account it shows. It has one entry per card: the complete anonymous ID and a face code or `null`. It has no account, no mark of whether the holder chose the face, no history and no reason for a missing entry.

| The card | Its entry |
|---|---|
| The holder chose a face that is listed | That face |
| The holder never chose one | The default face, not marked as the default |
| The site draws its own picture: no default is set, or the default is not usable | `null`. A reader shows no picture and puts no other in its place |
| Its face is stopped for new choices | That face, as before |
| Its face is banned or unlisted | The default face, or `null` without one. The chosen face again once it is listed again, unless the holder chose another |
| Its account was changed | The entry stays with the card, and the account owner setting of the new account applies |
| No account is shown: withdrawn, redacted, or hidden by the account owner setting | No entry. The entry returns when the account is shown again |

- **When.** Once a day, after the date changes in Taiwan and the declaration summary has been tried, whether or not the summary could be written. The content is the state at that moment, not at midnight, and the file gives that time (UTC). A change after it appears in the next file. If the file cannot be written, the previous one stays and the write is tried again; publishing the proof log does not wait for it.
- **Copies.** The whole file is replaced. Only the newest one is served, with no dated copies. `Cache-Control: public, max-age=60, must-revalidate`, with an `ETag`.
- **Reading it.** Combine it with the newest declaration summary, the account owner settings and the face list below, and show a picture only when all four allow it. The files change at different times, so a code that is no longer in the face list shows no picture, and the reader deletes the pictures it stored for it.
- **A banned face.** It leaves the face list at once (cached for up to 60 seconds), without waiting for the next face map. Its picture is withdrawn too, unless another listed face uses the same one, and caches may keep it for up to a day.
- **Permission.** An external service may use and show the faces designers submitted when it displays an island proof: with the credit, a link back to the proof, and no other use ([`design/face-terms.md`](../../../design/face-terms.md#外部服務)). Official faces are under the Apache License 2.0, without these conditions.

### Reading the face list

The server replaces `faces/index.jsonl` with the complete set of currently listed faces, ordered by code. Each code occurs once. A face stopped for new choices remains listed. A banned or unlisted face is absent. Replace the local copy on each successful download. A listing contains its current name and credit. The file contains no listing or unlisting times. Before the first listing the file may be absent. When the last face leaves the list, the file is empty.

```json
{"code":"black-bear","name":"台灣黑熊","credit":"島民證明","credit_url":"","ink":"light","shade":"standard","sha256":"<64 lowercase hex digits>","licence":"repository","designer":"official"}
```

For a submitted face, `designer` is its designer number, `credit` is the current Threads attribution and `credit_url` is the profile URL. Include `crop` only when set. Download `faces/<sha256>.png` and compare the SHA-256 of its bytes with `sha256`. The file does not show categories, display order, the default face, availability for new choices or reasons for removal.

- `code` is a face ID (`spec/scope.md`). A code stays reserved after removal.
  `designer` is `official` or `ds-` followed by eight lowercase letters or digits.
  The number is random and independent of the designer's email.
- `name` and `credit` are the work name and attribution (at most 40 and 60
  Unicode code points). `credit_url` is an HTTPS URL (at most 200 UTF-8 bytes)
  or the empty string.
- `ink` is `light` or `dark`. The shade behind light text is `none`, `light`,
  `standard` or `deep`. Dark text has no shade.
- `licence` is `repository` (Apache License 2.0, every official face) or
  `face-terms` (designer terms). See [`design/face-terms.md`](../../../design/face-terms.md).
  A list may still mark some official faces `iamreal-only`. Those faces are
  under the Apache License 2.0 too.
  Any other value grants no known permission.
- `max_ordinal`, when present, is a positive integer set at first listing.
  It stays fixed, including after relisting. A card meets the limit when
  its ordinal is at most this value. To check it, compute the card's ordinal
  from the same site's proof log using [The ordinal](../../../spec/record-rules.md#the-ordinal)
  and compare the two numbers. A card with no known ordinal does not meet
  the limit. Absence of `max_ordinal` means the face has no ordinal limit.
  A face with a limit cannot be the default face.

The optional `crop` string is `x-y-zoom` in unsigned decimal integers
without leading zeros. On an 856 × 540 canvas, the top left is (x, y)
and the size is (491 × 100 / zoom, 310 × 100 / zoom). Reject rectangles
outside the canvas or zoom outside 58–156. Absent means (365, 126)
at 100%. Only the comment card uses this rectangle. Its path on the corresponding site (not the data domain) is
`/face-img/<sha256>.small.<crop>.png`, or `/face-img/<sha256>.small.png`
when absent.

For example, to check original PNGs, download the full file and verify each
original before replacing the local copy. A failed request or a hash mismatch
leaves that copy intact for verification only. Never use it to restore a
withdrawn picture. For display, follow the [comment card example](../../developers.md#mini-卡面).

```python
import hashlib, json, re
from pathlib import Path
from urllib.request import urlopen

base = "https://data.iamreal.tw/faces/"
with urlopen(base + "index.jsonl") as response:
    snapshot = response.read()
for line in snapshot.splitlines():
    sha = json.loads(line)["sha256"]
    if not re.fullmatch("[0-9a-f]{64}", sha):
        raise ValueError("invalid digest")
    with urlopen(base + sha + ".png") as image:
        if hashlib.sha256(image.read()).hexdigest() != sha:
            raise ValueError("picture changed")
temp = Path("index.jsonl.tmp")
temp.write_bytes(snapshot)
temp.replace("index.jsonl")
```
