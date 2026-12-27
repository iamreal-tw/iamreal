# Counts

Status: **Draft**.

A count is one event a client reports to the server, such as opening a
page, reaching a step in a card proof, or pressing a designated button
(ADR-0032, ADR-0039). This
document defines the table every value of a count is chosen from, and which
counts the server takes. The three clients (the web page, the Android app,
the iOS app) and the server use this one table; a thing that means the same
on two clients has one code.

What a count is used for, how long it is kept and who sees it are in
ADR-0032 and ADR-0039. The request is in
[`docs/api/card-proof.md`](../docs/api/card-proof.md), `POST /api/v1/counts`.

Changing a code, adding a page, step or action within an existing kind,
changing when an action is reported, or changing a bucket within an
existing dimension needs no ADR change while both decisions still hold.
Change [ADR-0032](../docs/adr/0032-analytics-counts-events-not-people.md)
first if the kinds of things counted or another of its limits would change.
Change [ADR-0039](../docs/adr/0039-counts-carry-ids-that-live-under-a-month.md)
first if the kinds of IDs, their uses, their lifetimes, or another of its
limits would change. Update the privacy statement together with the
applicable ADR when the kinds of data collected or retention periods
change, and as required by ADR-0039.

## A count

A count is a JSON object whose values are all strings. Its members:

| Member | Value | Which counts have it |
|---|---|---|
| `client` | A code of "Clients" | Every count |
| `event` | A code of "Events" | Every count |
| `page` | A code of "Pages" | `page` |
| `short_id` | A short ID ([`scoped-id.md`](scoped-id.md)) in its one spelling: 10 characters of the base32 alphabet, uppercase | `page`, when `page` is `card`. May be in an `action` of a visitor, pressed on a proof page; no other count |
| `source` | A domain a visitor came from (see "Sources") | May be in a `page`; no other count |
| `step` | A code of "Steps", or for `duration` of "Timed steps" | `step`, `duration` |
| `reason` | A code of "Reasons" | `stop`, `retry` |
| `action` | A code of "Actions of a card proof", "Actions of a visitor", or "App actions without IDs" | `action` |
| `tap` | `1`, `2` or `3`: which tap of an app's card proof. `1`: the tap (issue #1004), which reads the certificate and signs the scope string and the declaration code. `3`: another tap, which signs the declaration code of another list. `2`: only from older apps, whose card signed at a second tap | `action`, when `action` is `tap_dropped`; no other count |
| `took` | A code of "Durations" | `duration` |
| `visit_id` | A visit ID | A visitor's count |
| `device_id` | A card proof device ID | A card proof's count |
| `attempt_id` | An attempt ID | A card proof's count |
| `browser` | A code of "Browsers" | Every count of the client `web`; no count of an app |
| `os` | A code of "Operating systems" | Every count of the client `web`; no count of an app |
| `browser_version` | A version number | May be in a card proof's count of the client `web` |
| `os_version` | A version number | May be in a card proof's count |
| `app_version` | A version number | May be in a card proof's count of an app |
| `model` | A phone's model | May be in a card proof's count of an app |
| `reader` | A card reader's name | May be in a card proof's count of the client `web` |

- **A visitor's count** is a `page`, or an `action` whose code is of
  "Actions of a visitor". Its client is `web`.
- **A card proof's count** is a `step`, a `stop`, a `retry`, a `duration`,
  or an `action` whose code is of "Actions of a card proof".
- **An app action without IDs** is an `action` from `android` or `ios`
  whose code is of "App actions without IDs". It has only `client`, `event`
  and `action`. If any other member is present, including `visit_id`,
  `device_id`, `attempt_id` or `short_id`, the server drops the whole count.
- **An ID** (`visit_id`, `device_id`, `attempt_id`) is 16 random bytes
  written as 32 lowercase hexadecimal digits. The device makes it from its
  random source and from nothing else. See [The three IDs](#the-three-ids).
- **A version number** is 1 to 4 parts joined by `.`, each part 1 to 5
  decimal digits: `131.0.6778.86`, `18.1`. Nothing else of a version (a
  build's name, a letter) is sent. An app's `os_version` is the system's
  version as the system gives it (Android's `Build.VERSION.RELEASE`, iOS's
  `UIDevice.current.systemVersion`), and its `app_version` the version the
  store shows (Android's `versionName`, iOS's
  `CFBundleShortVersionString`). Neither carries a security patch's date, a
  firmware's name or a build number (ADR-0039).
- **A card reader's name** is the one field the card reader's component
  reports as the reader's name, 1 to 64 characters, each an ASCII letter, a
  digit or a space. A client leaves out a name that is anything else; it
  does not shorten or rewrite it.
- **A phone's model** is the identifier the phone's system gives its model:
  Android's `Build.MODEL` (`SM-S918B`, `Pixel 8 Pro`, `moto g(60)`), iOS's
  `utsname().machine` (`iPhone15,2`). It is never a name the phone's owner
  gave it. It is 1 to 32 characters, each an ASCII letter, a digit, a space,
  or one of `-` `_` `.` `,` `(` `)` `+`. An app leaves out a model that is
  anything else; it does not shorten or rewrite it (ADR-0032, ADR-0039).
- **A source** is the host of the `Referer` a visitor's page was opened
  with, as the browser gives it (`document.referrer`): 1 to 253 characters,
  each a lowercase ASCII letter, a digit, `.` or `-`. Nothing else of the
  `Referer` is sent: no scheme, port, path or query. A page opened without
  a `Referer`, or with one whose host is anything else (an IPv6 address, a
  name in letters outside ASCII), is counted without a source; the client
  does not shorten or rewrite it. Nothing of the page's own address is
  read: not its query, not the part after `#`.

A count has no time (the server uses the time it received it, and keeps
that to the minute), no account, no scoped ID, nothing read from a card, a
certificate or a CRL, and no text of any error: a failure is one code of
"Reasons", chosen by the client's own program.

## The three IDs

The device replaces every ID within a month and keeps no old ID. A card
proof's page and the apps do not read a visit ID. Visitor pages do not
read the card proof device ID. The visitor's count never carries a card
proof device ID or an attempt ID. Do Not Track and Global Privacy
Control do not change the IDs carried by the web client. The apps have
neither setting.

| ID | Where it is kept | When it is replaced | What it joins |
|---|---|---|---|
| `visit_id` | The tab's `sessionStorage` or page memory when storage is unavailable | At the age limit below for stored IDs, or on a visitor page after the card proof page opens. Closing the tab discards the ID | Pages in one visit, where the visitor left, and whether they pressed a button to start a card proof or download the app |
| `device_id` | The web client's `localStorage` or the app's own storage | 31 days after it was made | Card proofs on one device within 31 days, including retries on a later day and submissions for different cards |
| `attempt_id` | Memory | At the next card proof (the app returns home or the web page reads the next card) or on closing the page or app | Steps and retries of one card proof, and the actions after it is done described in [Actions of a card proof](#actions-of-a-card-proof) |

A visit ID lives in one tab. When kept in `sessionStorage`,
it is replaced on the first count at least 31 days after it was made.
The creation time stays in the tab. If storage is unavailable, the
page uses one visit ID while it is open.

### The card proof device ID

The web client uses `localStorage`. Each app uses its own storage.
A device keeps its card proof device ID with the date it was made on, in
Taiwan (UTC+8), as one value: the ID, `.`, the date as `YYYY-MM-DD`
(`0123456789abcdef0123456789abcdef.2027-01-01`). On a day in Taiwan, the
device uses the ID it keeps when the value is in that form, with a date
that exists, not after that day, and fewer than 31 days before it. Else it
makes a new ID from 16 random bytes and keeps it with that day, in place of
the old value: the old ID is not kept anywhere (ADR-0039).

The submission also carries `device_id` next to the record. The server
keeps it alongside the IP and the record number for 31 days in the
connection log. The proof log never includes it (ADR-0022, ADR-0039).

## Totals kept indefinitely

### Daily totals

Keep the date and totals by page, step, action, source domain, error code
and browser family. The decision includes in-app browser categories once
they are defined in [Sources](#sources). Keep the
number of proof pages opened 0 times, 1 to 9 times, 10 to 99 times, and
100 times or more that day. Daily totals contain neither an IP address
nor a short ID. To get a single proof page's count for a day, count its
openings in the details available for the last 31 days.

### Monthly totals

Keep these monthly totals:

- **One row per proof page per month** with separate totals for openings,
  app download button presses and card proof starts. All three come from visitor
  counts. Card proof counts carry no referring proof page, so there is
  no total of how many card proofs it led to completion.
- **Devices that submitted exactly two or at least three distinct cards**,
  calculated from successful submissions sharing a card proof device ID
  in the connection log. Counts can be sent by anyone. These
  submissions require a verified proof.
- **Card proof counts and stopping reasons by model, version and reader**.
  For apps, use phone model, system version and app version. For the web,
  use browser version, operating system version and reader name. The
  monthly buckets contain no date or ID and cannot be joined to a record.
  These buckets and the permanent buckets by source domain have no
  minimum count. For each day, client and dimension, track at most the
  first 20,000 distinct values. Keep the 100 tracked values with the most
  attempts, breaking ties in ascending byte order. Add counts for all
  other values to `other` and attempts with no value to `none` before
  adding the day's counts to the month.

Only maintainers see these totals. There is no public page or interface
to look them up by short ID. If a cardholder is later shown their proof
page's opening count, it goes only in the response completing a card
proof (ADR-0039).

## Taking a count

The server takes a count, or drops it whole. It is dropped when any of
these is not so:

1. It is a JSON object, and every value is a string.
2. `client` and `event` are codes of their tables.
3. It is a count the table has: a `page` only from `web`; a `step`,
   `reason`, `action` or timed step that the table has for this client.
4. It has every member its kind of count has (the table above), each in its
   form, and no other member. The members a count "may" have can be left
   out; when present they are in their form.

A dropped count leaves nothing: the server does not keep it, count it or
log it. A count that was read is answered the same whether it was taken or
dropped.

A count that is taken is kept with its members in the order of the table
above, whatever order they came in.

### Keeping the details

The [counts endpoint](../docs/api/card-proof/counts.md#post-apiv1counts)
defines the private minute files, their cap and overflow count, and their
deletion after 31 days. Counts have a separate rate limit, with its initial
value in the server configuration (ADR-0032).

## The table

### Clients

| Code | Meaning |
|---|---|
| `web` | The web page |
| `android` | The Android app |
| `ios` | The iOS app |

### Events

| Code | Meaning |
|---|---|
| `page` | A visitor opened a page |
| `step` | A card proof reached a step |
| `stop` | A card proof stopped, and is over |
| `retry` | A step did not pass and can be tried again; the card proof goes on |
| `action` | A named action |
| `duration` | How long a timed step took |

### Pages

The kinds of visitors' pages. A count of the page `card` carries the short
ID of the proof page; a count of `account` does not carry the account.
Opening the card proof page is not a `page`: it is the step `open` of a
card proof, sent with the card proof's own IDs.

| Code | Meaning |
|---|---|
| `home` | `/` |
| `card` | `/p/<short ID>`: a proof page |
| `account` | `/threads/<account>` and `/threads/<account>/settings` |
| `proof_log` | `/proof-log` |
| `faq` | `/faq` |
| `verify` | `/verify` |
| `check` | `/check` |
| `prepare` | `/prepare` |
| `terms` | `/terms` |
| `privacy` | `/privacy` |
| `developers` | `/developers` |
| `why` | `/why` |
| `how` | `/how` |
| `hang` | `/hang` and everything under it |
| `face` | `/faces/<code>`: a listed or unlisted card face's page, without its code |
| `designer` | `/designers/<number>`: a designer’s portfolio, including the official one, without its number or Threads account |
| `faces` | `/faces`: the gallery, without the topic |

### Steps

In the order a card proof reaches them; `config` to `tree` run together and
come in any order. A client sends each step once in a card proof, when it
is reached.

In the two apps the card signs both messages at one tap, after the PIN is
typed (issue #1004): they reach `read` when the cardholder pressed the button
on the home screen and `config` right after it, then `pin` and `challenge`
before the tap, then `certificates` and `certificate`, then `crl`, `tree`,
`circuit`, `engine` and `checked`, and `scope_signed` and `code_signed` before
`state`; `confirmed` comes right before `proved`. For a first island proof the
card is read and checked at a tap of its own before the PIN is typed (issue
#1014): `certificates` to `checked` come before `pin`. The
codes are the same, and so are their meanings, except that `code_signed` is
sent before the signature is verified: the core verifies it when it makes the
proof.

| Code | Clients | Meaning |
|---|---|---|
| `open` | web, android, ios | The card proof page was opened, or the app showed the first screen of a card proof |
| `read` | web, android, ios | The cardholder asked for the card to be read |
| `component` | web | The card reader's component answered |
| `certificates` | web, android, ios | The card returned its certificates |
| `certificate` | web, android, ios | One certificate passed the device's checks |
| `config` | web, android, ios | The server answered its `config` |
| `circuit` | web, android, ios | The circuit file matched its SHA-256 |
| `engine` | web, android, ios | The proof engine is ready |
| `crl` | web, android, ios | The CRL was fetched and checked |
| `tree` | web, android, ios | The tree was built, and the serial number is not in it |
| `checked` | web, android, ios | Every check that needs no signature passed |
| `pin` | web, android, ios | The cardholder entered the PIN |
| `scope_signed` | web, android, ios | The card signed the scope string, and the signature verified |
| `state` | web, android, ios | The server answered the card's state |
| `chosen` | web, android, ios | The cardholder chose a list, and the device showed what it would do |
| `confirmed` | web, android, ios | The cardholder confirmed the list |
| `challenge` | web, android, ios | The challenge was fetched and checked |
| `code_signed` | web, android, ios | The card signed the declaration code, and the signature verified |
| `proved` | web, android, ios | The proof was made and passed the device's own check |
| `done` | web, android, ios | The server took the record |

### Reasons

Why a card proof stopped (`stop`) or a step must be tried again (`retry`).
The client maps each of its own failures to one of these; what a card, a
reader, a browser or the server said in words is never sent.

| Code | Clients | Meaning |
|---|---|---|
| `component_unreachable` | web | The card reader's component cannot be reached |
| `no_reader` | web | The component found no card reader |
| `no_card` | web | No card in the reader |
| `popup_blocked` | web | The browser blocked the component's window |
| `nfc_off` | android, ios | NFC is turned off |
| `no_nfc` | android, ios | The phone has no NFC |
| `no_tap` | android, ios | No card was sensed in the time the phone waits |
| `tap_cancelled` | android, ios | The cardholder closed the tap |
| `other_card` | android, ios | The card held to the phone is not the one that took the PIN before, or that signed |
| `pin_maybe_received` | android, ios | The tap broke off while the PIN was being sent: the card may have counted it |
| `channel` | android, ios | The secure channel to the card could not be made |
| `first_generation` | android, ios | A card the app cannot read |
| `pin_incorrect` | web, android, ios | The card refused the PIN |
| `card_locked` | web, android, ios | The card is locked |
| `card_error` | web, android, ios | Anything else the card, the reader or the component reported |
| `card_signature` | web, android, ios | A signature the card returned does not verify under its certificate's key |
| `no_certificate` | web, android, ios | The card returned no certificate |
| `cert_expired` | web, android, ios | The certificate has expired |
| `cert_not_yet_valid` | web, android, ios | The certificate is not valid yet |
| `cert_not_citizen_primary` | web, android, ios | Not a citizen's primary certificate |
| `cert_unsupported_format` | web, android, ios | A certificate in a format the circuit does not take |
| `cert_unknown_issuer` | web, android, ios | Neither issuer key signed the certificate |
| `cert_ambiguous` | web, android, ios | More than one certificate on the card passes every check |
| `crl_unavailable` | web, android, ios | No usable CRL could be fetched |
| `crl_hash` | web, android, ios | A CRL file's SHA-256 is not the one its name says |
| `crl_unusable` | web, android, ios | A CRL file that is not a usable CRL under the issuer key |
| `crl_rollback` | web, android, ios | A CRL older than one the device has used |
| `crl_stale` | web, android, ios | The newest CRL is too old |
| `revoked` | web, android, ios | The certificate is on the CRL |
| `artifact` | web, android, ios | A circuit or parameter file could not be fetched, or does not match its SHA-256 |
| `engine` | web, android, ios | The proof engine could not start or prove |
| `proof_check` | web, android, ios | The proof did not pass the device's own check |
| `challenge_malformed` | web, android, ios | The challenge is not in its one spelling |
| `challenge_not_today` | web, android, ios | The challenge is not dated today by the device's clock |
| `idle` | web, android, ios | Web: the PIN was kept for 5 minutes. In an app: the confirmation was not pressed within 5 minutes of the card signing, or too little of them was left for another tap (older apps also as the web) |
| `state` | web, android, ios | A step was called out of order: a fault of the program |
| `app_too_old` | android, ios | The app is older than the minimum version |
| `clock` | android, ios | The phone's clock is outside the years the core takes (2000 to 2049) |
| `username` | web, android, ios | An account typed is not in its platform's format |
| `blocked_switch_limit` | web, android, ios | The list switches a slot whose switches are used up |
| `blocked_empty` | web, android, ios | The list is empty, and the card declares no account. Web: also when the cardholder goes on with the field for another account left empty. The apps count neither an empty field there or before the PIN, nor an empty list found right after the tap |
| `blocked_daily_limit` | web, android, ios | The server writes no more records of the card today (`card-state`, `daily_limit`) |
| `server_network` | web, android, ios | No answer from the server |
| `server_malformed_response` | web, android, ios | An answer the device cannot read |
| `server_paused` | web, android, ios | The server answered `paused` |
| `server_rate_limited` | web, android, ios | The server answered `rate_limited` |
| `server_busy` | web, android, ios | The server answered `busy`: too many card proofs started in this minute (`config` with the mark of a start), or the proof log is overloaded (ADR-0026) |
| `server_internal` | web, android, ios | The server answered `internal` |
| `server_crl_stale` | web, android, ios | The server answered `crl_stale` |
| `server_challenge_unknown` | web, android, ios | The server answered `challenge_unknown` |
| `server_challenge_used` | web, android, ios | The server answered `challenge_used` |
| `server_challenge_attempts` | web, android, ios | The server answered `challenge_attempts` |
| `server_proof` | web, android, ios | The server answered `proof` |
| `server_root` | web, android, ios | The server answered `root` |
| `server_date_order` | web, android, ios | The server answered `date_order` |
| `server_empty` | web, android, ios | The server answered `empty` |
| `server_switch_limit` | web, android, ios | The server answered `switch_limit` |
| `server_daily_limit` | web, android, ios | The server answered `daily_limit` |
| `server_malformed` | web, android, ios | The server answered `malformed` |
| `server_scope` | web, android, ios | The server answered `scope` |
| `server_platform` | web, android, ios | The server answered `platform` |
| `server_other` | web, android, ios | Any other code, or an HTTP status without one |

### Actions of a card proof

A tap that broke off is an action and not a reason: the cardholder taps
again, and the card proof goes on.

| Code | Clients | Meaning |
|---|---|---|
| `tap_dropped` | android, ios | The card left the phone during a tap; the count says which tap (`tap`) |
| `resubmit` | web, android, ios | The cardholder sent the same record again after a submission that did not get through |
| `done_copy_link` | web, android, ios | After the card proof was done, the cardholder pressed the button that copies their proof page's link, on the step that hangs it on a profile |
| `done_share_threads` | web, android, ios | After the card proof was done, the cardholder pressed the button that opens Threads to post their proof page's link |

After the step `done`, only `done_copy_link` and `done_share_threads`
carry the attempt ID of the card proof that was done. The device
keeps it in memory while the cardholder is on the steps that follow
`done`, and drops it when the cardholder leaves them (back to the
beginning, for the proof page that the web opens at the end, or by closing
the page or the app) or a new card proof begins. In an app, the steps
that follow `done` are the card with its faces and the one that hangs
the link. The home screen comes after them: the attempt ID is dropped
there. The home screen's "share to Threads" is not counted. Its system
share sheet button is counted as an [app action without IDs](#app-actions-without-ids).
Of the apps, only a version from before its card proof ended
on the home screen sends `done_share_threads`; the web sends it from
the screen of the card. Without them nothing says whether
cardholders take the link anywhere; with the attempt ID, they say it
of the card proofs that were done. They carry no short ID or account, and use the device ID and
the attempt ID of that card proof. They count a button pressed, not a
link pasted or a post made: the server reads nothing of Threads
(ADR-0003). Opening a proof page is not joined to them: it is a
visitor's `page` (ADR-0039).

### App actions without IDs

| Code | Clients | Meaning |
|---|---|---|
| `done_share_sheet` | android, ios | The cardholder pressed the app home screen's button to open the system share sheet. Which app they chose and whether they shared are not counted. |

Each count taken adds to the daily action count for its client. It is
not joined to a card proof or counted in monthly totals, including when the
home screen is shown just after a card proof.

### Actions of a visitor

| Code | Clients | Meaning |
|---|---|---|
| `start_card_proof` | web | Pressed the button that starts a card proof |
| `download_app_android` | web | Pressed the link to the Android app |
| `download_app_ios` | web | Pressed the link to the iOS app |
| `copy_proof_link` | web | Copied a proof page's link |

### Store campaign links

The app download links of a proof page carry that page's short ID in the
store's campaign parameter (`ct` for the App Store, `utm_campaign` for
Google Play). The apps do not read the parameter. Use the stores'
campaign reports for installs credited to each proof page.

The links are pending [#457](https://github.com/iamreal-tw/iamreal/issues/457).
Before implementing them, check whether Google Play can report each
`utm_campaign` value and whether the App Store has a reporting threshold.

### Timed steps

| Code | Clients | Meaning |
|---|---|---|
| `crl` | web, android, ios | Fetching and checking the CRL |
| `tree` | web, android, ios | Building the tree |
| `proved` | web, android, ios | Making the proof |

### Durations

| Code | Meaning |
|---|---|
| `lt_1s` | under 1 second |
| `1s_3s` | 1 second to under 3 |
| `3s_10s` | 3 seconds to under 10 |
| `10s_30s` | 10 seconds to under 30 |
| `30s_60s` | 30 seconds to under 60 |
| `1m_3m` | 1 minute to under 3 |
| `gt_3m` | 3 minutes or more |

A client measures a timed step on its own clock, from when the step begins
to when it is done, and sends the one duration the time falls in: each
holds its start and not its end, so 999 ms is `lt_1s` and 1000 ms is
`1s_3s` (`durations_of` in the vectors). The time itself is not sent. A
step that did not get done sends no duration, and a time below 0 (a clock
that went back) none either.

### Sources

Where a visitor came from. Before defining the in-app browser categories,
check on the test site what `Referer` and `User-Agent` Threads sends when
opening a link in its in-app browser. Until that measurement has been
made, sources are only told apart as below. A
`page` without `source` is `none`; one with it is `domain`, and `source`
is that domain.

| Code | Meaning |
|---|---|
| `none` | No `Referer` |
| `domain` | A `Referer`: its domain |

### Browsers

Without a version. A client that cannot tell sends `other`.

| Code | Meaning |
|---|---|
| `chrome` | |
| `edge` | |
| `firefox` | |
| `safari` | |
| `samsung` | |
| `other` | |

### Operating systems

| Code | Meaning |
|---|---|
| `windows` | |
| `macos` | |
| `linux` | |
| `chromeos` | |
| `android` | |
| `ios` | |
| `other` | |

## Test vectors

[`vectors/counts.json`](vectors/counts.json): `table` is every code above
with the clients it is for; `cases` are parsed counts, each taken or
dropped; `durations_of` are numbers of milliseconds and the duration each
is (`null`: none); `device_ids` are a value a device keeps, a moment, 16 random bytes, and
the card proof device ID it uses then and the value it keeps from then on
(`null`: the one it kept).
