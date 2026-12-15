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
| `https://data.iamreal.tw/card-proof-pauses.jsonl` | Each time the maintainer stopped or resumed taking card proofs from the admin, or changed its pause reason ([the admin switch and the public file](../../../worker/docs/pause-and-resume.md#管理後台的開關和公開檔)), one line, oldest first: `{"time":"2026-11-30T03:12:45Z","action":"pause","reason":"…"}`. `time` is when (UTC, to the second); `action` is `pause`, `resume`, or `change_reason`; `reason` is the sentence the maintainer wrote, 1 to 200 characters, as it was written. A `change_reason` line also has `by: "maintainer"` (the authenticated role), and `from` and `to` for the old and new pause reasons of the admin switch (each `maintenance` or `proof_untrusted`). The server only adds lines at the end and never changes one (ADR-0029: only the Worker writes the data bucket). A line is written before the switch changes, and the switch does not change when it cannot be written. Rarely, a line is written while the server could not tell, and the switch did not change. A retry may leave two consecutive lines for the same operation: two pauses, two resumes, or two reason changes with the same `from` and `to`. A stop by the setting `CARD_PROOFS_PAUSED` writes no line. No file until the first stop; `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson`. No device reads this file |
| `https://data.iamreal.tw/display-stops.jsonl` | Each display change from the admin, oldest first. Example: `{"date":"2026-12-06","action":"stop","category":"official_document"}`. Dates are Taiwan dates, actions are `stop` and `resume` for `official_document`, and `set` and `clear` for `account_owner`. The line is written before changing display. There is no account, card number, or supporting evidence in the file. The file first appears after a change is logged. `Content-Type: application/x-ndjson`, `Cache-Control: public, max-age=60`. Independent verification does not use this file |
| `https://data.iamreal.tw/account-owner-settings.jsonl` | Current account owner settings ([format and example](../../developers.md#帳號擁有者的設定)). The entire file is replaced when a setting is added, changed or cleared. An empty file means there are no active settings. Stops based on official documents are excluded. `Content-Type: application/x-ndjson`, `Cache-Control: public, max-age=60, must-revalidate`. Independent verification does not use this file |
| `https://data.iamreal.tw/faces/index.jsonl` | The append-only history of card faces, oldest first. See [Replaying the face list](#replaying-the-face-list) for the record types and an offline example. A listing is `{"time":"2026-12-02T03:04:05Z","action":"list","code":"black-bear","name":"台灣黑熊","credit":"島民證明","credit_url":"","ink":"light","shade":"standard","sha256":"<64 hex>","licence":"repository","designer":"official","series":"s-x3p8d0qa"}`: `time` is when (UTC, to the second); `code` the face's code, a face ID (`spec/scope.md`, "Face ID"), which no other face ever has, listed or unlisted; `name` and `credit` its name and who made it; `credit_url` an `https:` address or `""`; `ink` the colour of the words on it, `light` (white) or `dark` (ink); `shade` the level of the shade between the picture and the words: `none`, `light`, `standard`, or `deep`. New listings write the level as a string. Readers also always accept the original booleans: `true` means `standard` and `false` means `none`. Only white words receive a shade, regardless of the setting for ink words; `sha256` the SHA-256 of its picture; `licence` is `repository` (this repository's licence), `face-terms` (the terms for its designer) or `iamreal-only` (a face this project provides, its picture for this service's use only, not under the repository's licence; #943), each as `design/face-terms.md` has it, and a reader that meets another value takes the picture as under no licence it knows; `designer` which designer's it is (#919): the designer number, the public number of an account of the designers' back end, `ds-` and 8 lowercase letters or digits picked at random when the account was made, the same on every face that account lists, whatever `credit` says. It is not the account's email and is not made from it. A face this project provides has no designer, and says `official`; `series` the code of the series the face is in, or `null`: series are the ones this project provides, a series has one `designer`, `official`, and a face is only ever in a series whose `designer` is its own, so a designer's face says `null`. A `list` line with neither key was written before designers were: both are read as `null`, which says they were not written down, not that the face is official. A series is given its name by `{"time":"…","action":"series","code":"s-x3p8d0qa","designer":"official","name":"海棠花玻璃"}`: `code` is `s-` and 8 lowercase letters or digits, made by the server; a later `series` line of the same code gives the series another name, and its `designer` is never another. No two series of one name are made with the same `designer`; a renaming may give two the same name. An unlisting is `{"time":"…","action":"unlist","code":"black-bear"}`. A reader skips a line whose `action` it does not know. The server only adds lines at the end and never changes one. A line is written before the list changes, and the list does not change when it cannot be written; rarely, a line is written while the server could not tell, and the same line follows it when the maintainer tries again. The file excludes categories, display order, the default face, whether a face is offered for new choices, and reasons for unlisting. It first appears when the server writes the first record; `Cache-Control: public, max-age=60`, `Content-Type: application/x-ndjson`. Readers ignore the legacy `political` key. Since it is omitted from new listings, a relisting need not carry that key even if the original did. No device reads this file |
| `https://data.iamreal.tw/faces/<SHA-256>.png` | The picture of one face, the bytes the maintainer uploaded: a PNG, 2022 by 1276 pixels; `<SHA-256>` is the file's SHA-256 as 64 lowercase hex digits. An address serves the same bytes while any listed face uses this SHA-256. The server withdraws both files when the last such face is unlisted and restores the same bytes when it is listed again. `Cache-Control: public, max-age=86400, must-revalidate`. `faces/<SHA-256>.1200.png`, with the same `<SHA-256>`, is a copy 1200 pixels wide that the server made from it, which the pages and the link previews are drawn from |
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

### Replaying the face list

The server writes `list`, `unlist`, `designer` and `series` records.
An `update` records a new name for a listed face with the face's current
series code, which is `null` for a designer's face. The format keeps it, but
designers cannot rename a listed face for now, so the server writes none. Series are the ones this project provides: the maintainer
makes and renames them, and their `designer` is `official`. Renaming a
series appends one `series` record. Earlier names remain public. See
[ADR-0043](../../adr/0043-designer-studio.md).

Read in file order, including lines with the same time. Apply repeated
lines in place. Skip unknown actions. Face and series names contain
1–40 Unicode code points with no control characters, line breaks or
leading or trailing whitespace.

- The first `list` for a code fixes its original fields and sets its
  current name and series. Use `sha256` alone to locate the picture.
  Compare legacy values after normalization, ignoring `political`.
  The optional `crop` string is `x-y-zoom` in unsigned decimal integers
  without leading zeros. On an 856 × 540 canvas, the top left is (x, y)
  and the size is (491 × 100 / zoom, 310 × 100 / zoom). Reject rectangles
  outside the canvas or zoom outside 58–156. Absent means (365, 126)
  at 100%. Only the comment card uses this rectangle. Its path is
  `/face-img/<sha256>.small.<crop>.png`, or `/face-img/<sha256>.small.png`
  when absent.
- A later `list` for that code repeats the original fields, marks it
  listed again and sets the listing time. Reject a mismatch in any
  original field, including `sha256`, `ink`, `shade`, `crop`, `designer`, `licence`,
  the original name, series and listing credits. Keep the current name
  and series assignment from the latest `update`, if any.
- An `unlist` marks the face unlisted without erasing its fields.
  Use the time of the last consecutive `unlist`.
- A `series` line names a series or renames it for all its members.
  Reject a change of designer. On both `list` and `update`, a non-null
  series must already exist and belong to the face's designer.
- An `update` line carries only `time`, `action`, `code`, `name` and `series`.
  It replaces both current values without changing the listing time or
  status. Give the full name and the face's current series code.
  Repeating the same values has no further effect. Reject an
  `update` or `unlist` before the first `list` for that face.

A designer record is `{"time":"…","action":"designer","designer":"ds-7k2q9fm4","threads":"alice"}`.
The latest such record for a designer number supplies `@alice` and
`https://www.threads.com/@alice` to the faces of that designer. A new
studio listing omits `credit` and `credit_url`. Official listings still
write those keys. Older listings without a designer record use the
credit and URL from their own listing. A designer record can precede
the successful listing of the first face.

Older readers that skip updates may show stale names. Repeating the original listing fields lets those readers
continue to track unlistings and relistings.

#### Offline example

These fictional records include an older face without a designer, a
designer's face that starts as 甲 and becomes 乙, and an official face in
the series 春, which becomes 夏. The designer record supplies `@alice`.
The designer's face is then unlisted and listed again with its original
credit.

```jsonl
{"time":"2026-12-01T00:00:00Z","action":"list","code":"legacy","name":"山","credit":"島民證明","credit_url":"","ink":"dark","shade":false,"sha256":"0000000000000000000000000000000000000000000000000000000000000000","licence":"repository","political":true}
{"time":"2026-12-02T00:00:01Z","action":"list","code":"d-7k2q9fm4","name":"甲","credit":"舊署名","credit_url":"","ink":"light","shade":"standard","sha256":"1111111111111111111111111111111111111111111111111111111111111111","licence":"face-terms","designer":"ds-7k2q9fm4","series":null}
{"time":"2026-12-02T00:00:02Z","action":"series","code":"s-x3p8d0qa","designer":"official","name":"春"}
{"time":"2026-12-02T00:00:03Z","action":"list","code":"lily","name":"百合","credit":"島民證明","credit_url":"","ink":"dark","shade":"none","sha256":"2222222222222222222222222222222222222222222222222222222222222222","licence":"repository","designer":"official","series":"s-x3p8d0qa"}
{"time":"2026-12-03T00:00:00Z","action":"update","code":"d-7k2q9fm4","name":"乙","series":null}
{"time":"2026-12-03T00:00:00Z","action":"update","code":"d-7k2q9fm4","name":"乙","series":null}
{"time":"2026-12-03T00:00:00Z","action":"series","code":"s-x3p8d0qa","designer":"official","name":"夏"}
{"time":"2026-12-03T00:00:00Z","action":"designer","designer":"ds-7k2q9fm4","threads":"alice"}
{"time":"2026-12-03T00:00:00Z","action":"unlist","code":"d-7k2q9fm4"}
{"time":"2026-12-04T00:00:00Z","action":"list","code":"d-7k2q9fm4","name":"甲","credit":"舊署名","credit_url":"","ink":"light","shade":"standard","sha256":"1111111111111111111111111111111111111111111111111111111111111111","licence":"face-terms","designer":"ds-7k2q9fm4","series":null}
```

With the workspace dependencies installed and the earlier commit in
your local Git history, run this from the repository root (Node 26.15.0).
Both readers use the sample above and the same local dependencies.

```sh
cd worker/src
for reader in current deed7f802158273fbb2ff0f5b218954794d6dc2f; do
  echo "$reader"
  {
    if [ "$reader" = current ]; then
      cat face-list.ts
    else
      git show "$reader:worker/src/face-list.ts"
    fi
    cat <<'JS'
import { readFileSync } from "node:fs";
const doc = readFileSync("../../docs/api/card-proof/public-files.md", "utf8");
const sample = doc.split("#### Offline example")[1];
const text = sample.split("```jsonl\n")[1].split("```")[0];
for (const face of facesOfLines(text).filter(f => f.code !== "legacy")) {
  const group = seriesOfLines(text).find(s => s.code === face.series);
  console.log(face.code, face.name, group?.name ?? null, face.credit, face.unlistedAt === null, face.listedAt);
}
JS
  } | node --experimental-strip-types --input-type=module-typescript
done
```

| Reader | Code | Name | Series | Credit | Listed | Last listed (UTC) |
|---|---|---|---|---|---|---|
| Current | `d-7k2q9fm4` | 乙 | `null` | @alice | true | 2026-12-04T00:00:00Z |
| Current | `lily` | 百合 | 夏 | 島民證明 | true | 2026-12-02T00:00:03Z |
| Earlier (`deed7f80`) | `d-7k2q9fm4` | 甲 | `null` | @alice | true | 2026-12-04T00:00:00Z |
| Earlier (`deed7f80`) | `lily` | 百合 | 夏 | 島民證明 | true | 2026-12-02T00:00:03Z |
