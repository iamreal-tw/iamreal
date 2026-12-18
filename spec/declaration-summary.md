# Declaration summary

Status: **Draft**.

The **declaration summary** is a file computed from the proof log and
published once a day, for developers to read: one row per card, with every
account the card has declared on each platform and the dates it was
declared from and to, the number of switches on each platform, the date of
the card's first valid record and its last card proof. A program that
downloads it can look up any unredacted account without downloading the
records themselves ([`record.md`](record.md)).

It is computed from the records alone, by the results the record rules give
them ([`record-rules.md`](record-rules.md)): whoever has the proof log
computes the same bytes, and a re-verifier compares the published file with
its own ("Comparing"). Its format is apart from the state the rules keep
(the card state file, [`record-rules.md`](record-rules.md), "The card state
file"): it has no `last_seq` or ordinal, and a change to the rules does
not change its format.

## Input

The first `count` records of a valid log file ([`record.md`](record.md)),
and the result the record rules give each ([`record-rules.md`](record-rules.md),
"Per record" and "Event rules"): valid or invalid, and for a valid record
its kinds, the (`platform`, kind) pairs.

Only valid records are read. An invalid record changes nothing here, as it
changes nothing in the state ("What an invalid record changes"). The summary
does not judge again which records are valid or what kind a record is on a
platform: it takes the rules' results, and lays the valid records of each
card out as a history.

## A card's history

A **card** is a `scoped_id` ("One scope string"). Of each card with a valid
record:

- `first`: the date of its first valid record, in `seq` order.
- `last_card_proof`: the item of that name of the record rules ("State"),
  the date of its last valid record.
- For each platform, its **spans**: each one account the card declared on
  that platform, the date from which and the date to which. A span is
  **open** while the card still declares the account: it has no `to` yet.
- For each platform with a span, `switch_count`: the number of valid
  records of this full `scoped_id` among the first `count` records whose
  kind on that platform is `switch`. Start at zero. Count each switch,
  even on the same date or back to an earlier account. A withdrawal
  preserves the count. Declaring the same account after withdrawal is a
  `refresh`. Declaring a different one is a `switch`.

Use the kinds assigned by the record rules, including for redacted
accounts. Redacting or restoring names changes only the affected
`username` values in each summary, never its counts. Two spans with
redacted names may represent either a switch or a refresh after
withdrawal. Neither the spans nor the redaction log give the counts.
Account owners' display settings are not an input.

The spans come from the valid records of the card, in `seq` order. For a
valid record of date `d`, each (`platform`, kind) of its kinds does this on
that platform, where the **entry** is the `username` the record's list has
for the platform ([`record-rules.md`](record-rules.md), "Words"):

| Kind | The platform has an open span | Effect |
|---|---|---|
| `first` | no | A span opens: the entry, from `d` |
| `switch` | yes | The open span closes, to `d`; a span opens: the entry, from `d` |
| `switch` | no: the account before was withdrawn | A span opens: the entry, from `d` |
| `refresh` | yes | None: the open span is of the entry |
| `refresh` | no: the account was withdrawn | A span opens: the entry, from `d` |
| `withdraw` | yes | The open span closes, to `d` |

The rules give no other combination: a `first` comes on a platform that has
never had an account, a `withdraw` only while the card declares one
(`current` is not none), and a `refresh` with an open span keeps the account
of that span ("Event rules"). An implementation that is given one of the
others stops with an error.

What follows:

- A platform has at most one open span, and its account is the slot's
  `current`. The card's open spans are its current list.
- The spans of a platform are in the order they opened. Each one's `from`
  is no earlier than the `to` of the one before, because the dates of a
  card's valid records never go back ([`record-rules.md`](record-rules.md),
  "What follows from these rules").
- A span can open and close on one date: an account declared and replaced
  the same day is a span from that day to that day.
- An account withdrawn and declared again is two spans of the same
  `username`: the history shows the time between, when the card declared
  none.
- A record that only names again the accounts the card declares changes no
  span. It moves `last_card_proof`, as every valid record does.
- A card that has withdrawn everything has spans and none of them is open.

As in the output of the rules, the accounts of a card are the accounts the
card declared. It does not follow that they belong to one person, or that
whoever holds the card controls an account: any cardholder can declare any
account (ADR-0003, ADR-0017).

## The summary of a date

A summary belongs to one date: the date in Taiwan on which it was written.
How it is named after its date, where it is published and how long it is
kept are not part of this specification.

**The summary of a date is the history of every card after the first
`count` records**, `count` being the one in the fingerprint file's line of
the same date ([`record.md`](record.md), "The published proof log"). The
count is not written in the file, and every line of the file is a card. The
server writes the summary after the line, from the line's count.

**A date may have a line and no summary.** A summary the server could not
write is not held against the line: the line is published all the same, and
once a later line is written the summary of the earlier date is not written
any more. A reader who wants the newest summary takes the newest one there
is, not the one of a given date.

**Which cards.** Every card that has a valid record among those records has
one row, and no other card has one. A card that has withdrawn everything
has a row. A proof log without a valid record gives the empty file.

**Order.** The rows are in the order of each card's first valid record, by
`seq`: the card of the earliest first valid record first. That is the order
of the cards' ordinals ([`record-rules.md`](record-rules.md), "The
ordinal"); the ordinal is not written. A card that gets its first valid
record later is added at the end, so the rows of an earlier date are the
first rows of a later one, each possibly with more spans, more switches
and a later `last_card_proof`.

### A row

A row is one line, in the same one-spelling form as a proof log line
([`record.md`](record.md), "Lines and files"): this template, followed by
one `LF` (`0x0A`).

```
{"scoped_id":"SCOPED_ID","first":"FIRST","last_card_proof":"LAST_CARD_PROOF","accounts":ACCOUNTS,"switch_count":SWITCH_COUNTS}
```

| Field | Format |
|---|---|
| `scoped_id` | The canonical spelling of a value below 2^248 ([`scoped-id.md`](scoped-id.md)) |
| `first` | The date of the card's first valid record |
| `last_card_proof` | The card's last card proof ("A card's history") |
| `accounts` | The card's spans, below |
| `switch_count` | The number of switches on each platform in `accounts`, below |

A date is written `YYYY-MM-DD`, as in a challenge
([`challenge.md`](challenge.md)): a year from `2000` to `2049`, a date that
exists.

```
ACCOUNTS = "{" "}"
         | "{" PLATFORM { "," PLATFORM } "}"
PLATFORM = "PLATFORM_ID":[ SPAN { "," SPAN } ]
SPAN     = {"username":USERNAME,"from":"FROM","to":TO}
TO       = null
         | "DATE"
SWITCH_COUNTS = "{" "}"
              | "{" COUNT_ENTRY { "," COUNT_ENTRY } "}"
COUNT_ENTRY   = "PLATFORM_ID":SWITCH_COUNT
```

| Part | Format |
|---|---|
| `PLATFORM_ID` | One of the platform IDs of this proof log, exactly as in the platform table ([`scope.md`](scope.md)) |
| `USERNAME` | `null` for a redacted span; otherwise a quoted string in the `username` format of the platform ([`scope.md`](scope.md)) |
| `SWITCH_COUNT` | `0` or a positive decimal integer without leading zeros, at most `9007199254740991`, unquoted |
| `FROM` | The date the span opened |
| `TO` | `null` while the span is open; otherwise the date it closed, in double quotes |

- **Only the platforms with a span are listed**, in ascending order of
  `PLATFORM_ID`, compared by byte values, each strictly greater than the
  one before it. A platform the card has never declared an account on is
  not listed, so the row of a card does not change when a platform is
  added to the table ([`scope.md`](scope.md), "Adding a platform").
- The spans of a platform are in the order they opened ("A card's
  history"); a listed platform has at least one.
- `switch_count` has exactly the keys of `accounts`, in the same order,
  including platforms with only closed spans. A missing count is an
  error, even when the count is zero.
- Keys are in the order of the template, all of them. No whitespace, no
  escape sequence, no other key.

The template needs no escape sequence: a scoped ID, a date and a platform
ID are printable ASCII without `"` or `\`, and none of the `username`
formats allows `"`, `\`, a control character or a non-ASCII character
([`scope.md`](scope.md), "The `username` format"). A platform whose format
allowed one of them could not be added without changing this template and
the record's.

Under the record rules every row has at least one span, at most one open
span and at most five switches per platform, and the dates of its
spans between `first` and `last_card_proof`. A row is written from the
history whatever it is: the format does not check these, and a wrong
history then shows as a row that differs ("Comparing").

### The file

A summary is its rows concatenated, in the order above. It has no byte
order mark and no empty lines, and its last byte is the `LF` of the last
row. A summary without rows is the empty file. Every byte is ASCII.

The same records with the same results therefore give the same bytes.

## Comparing

A re-verifier compares a published summary with the summary it writes
itself. It needs `count`: the count in the fingerprint file's line of the
summary's date, as that line is written. When there is not exactly one such
line, the summary is not compared, for the reasons given for the card state
file ([`record-rules.md`](record-rules.md), "Comparing").

**Once it has applied the rules to at least the first `count` records**, it
writes the summary of those records and compares it with the published
file, line by line: a line is the bytes up to and including the next `LF`,
and the bytes after the last `LF`, if any, are one more line. The two are
the same only if every line is equal. Otherwise the re-verifier reports the
first line, counting from 1, that differs: the first that is not equal, or,
where one file has more lines than the other, the first line that only one
of them has. Any difference fails the comparison.

**A re-verifier that has applied the rules to fewer than `count` records**
does not compare the summary yet. That is not a failure.

**A date without a summary** has nothing to compare. That is not a failure
either.

There is no other check. The file is compared as bytes and not read first:
another spelling, a key more, a row out of order, a card left out or a card
too many each show as a line that differs.

## Not the state of the rules

The card state file is there to be checked: it is the state the server
judges records by. The summary gives a history. Both files give the
number of switches at the same cutoff, but the summary omits
`last_declared` and `last_seq`.

- **A change to the record rules does not change this format.** The
  results of records already written do not change ([`record-rules.md`](record-rules.md),
  "Changing these rules"), so neither does the summary of a date that
  covers them. A kind added to the event rules would need its row in the
  table of "A card's history".
- What the summary does not say, such as how many switches a card has
  left, is computed from the records by the rules.

## One scope string

A row has no scope string. A proof log holds records of one scope string
until a version is retired ([`scope.md`](scope.md), "Starting over"); the
summary of a proof log with records of two is specified with retiring.

## Test vectors

[`vectors/declaration-summary.json`](vectors/declaration-summary.json):

- `rules_version` is the version number of the record rules the results
  below were computed by ([`record-rules.md`](record-rules.md), "The
  version number"). When the number goes up and a result of
  `record-rules.json` changes, the summaries are computed again.
- `summaries`: each is the summary of the first `count` events of a case
  of [`vectors/record-rules.json`](vectors/record-rules.json), named by
  `record_rules_case`, with that case's results. `count` 0 is a proof log
  without a record. `content` is the file; `cards` is its rows as JSON, in
  the order of the file. When `redacted` is true, hide every account name
  in the input to the summary, keeping the kinds the rules assigned.
- The cases cover a first declaration, a switch, a withdrawal, withdrawing
  everything, a record that changes no span, an account declared again
  after it was withdrawn, two platforms, cards in the order of their first
  valid record, invalid records, and the empty proof log. They include
  identical redacted spans with different counts, two switches on one
  date with a cutoff between them, and a rejected sixth switch.
- `scoped_id_format` gives the summary at 2^248 minus one and a rejected
  scoped ID equal to 2^248, with `content` set to null for rejection.
