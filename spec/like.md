# Like

Status: **Draft**. Version tag: `iamreal-like-v1`.

A like is one card's like of one card face, with a proof that a valid
citizen's primary card signed it (ADR-0042). Each card face has its own like
scope ([`scope.md`](scope.md), "Like scopes"), and the likes of one like
scope are its like log. A card may like a face again; a like is never taken
back. A face has two numbers, both counted in cards and not in likes: how
many cards ever liked it, and how many did in the last 30 days. The like
logs are published once a day, with the numbers, which anyone can count
again from them.

A like is made with the circuits and verification keys of a card proof
([`proof-verification.md`](proof-verification.md)): the first message the
card signs is the like scope string, the second is the like code. Nothing of
this document is written to a proof log, and a proof log accepts no like
scope string ([`scope.md`](scope.md)).

## Like code

The like code is the 31-byte string a card signs to state "this card likes
the card face of this like scope".

```
preimage = "iamreal-like-v1" LF
           scope_string      LF
           challenge

like_code = "L" || first 30 characters of base32(SHA-256(preimage))
```

- `LF` is the byte `0x0A`. There is no trailing `LF`. The preimage always
  has three lines.
- `scope_string` is the full 31-byte like scope string, including `_`
  padding ([`scope.md`](scope.md), "Like scopes").
- `challenge` is the challenge issued by the server for this like, written
  exactly as issued ([`challenge.md`](challenge.md)). It is the challenge of
  a card proof: same format, same date, same `current_time`.
- `base32` is the Crockford encoding defined in [`README.md`](README.md).

The result is 31 ASCII bytes: `L` followed by 30 characters carrying 150
bits of the hash. In the proof it is the public input the circuit names
`declaration_code_packed`, packed like a declaration code
([`scope.md`](scope.md), "Packing").

| Line | Purpose |
|---|---|
| Version tag | Says which statement this is. A declaration code has another tag ([`declaration-code.md`](declaration-code.md)), so no like preimage equals a declaration preimage |
| `scope_string` | Says which card face is liked, and whether the like is a test one or a production one |
| `challenge` | Shows the card signed after the server issued the challenge, and gives the like its date |

The face ID has no line of its own: it is in the like scope string, and
nowhere else in a like.

**A like is not a declaration, and a declaration is not a like.** A like
code starts with `L` and a declaration code with `D`, so the two public
inputs differ in their first byte whatever the hashes are; and a like scope
string is never the scope string of a proof log. A proof made for one
therefore verifies as nothing of the other.

No value contains `LF`, so the preimage splits back into its three lines in
only one way. A verifier never parses a preimage. It builds one from the
like and compares the result.

## Fields

| Field | Format |
|---|---|
| `scope_string` | The like scope string of this like log ([`scope.md`](scope.md), "Like scopes") |
| `scoped_id` | 52 characters, in the one accepted spelling ([`scoped-id.md`](scoped-id.md)) |
| `challenge` | 37 characters, in the one accepted spelling ([`challenge.md`](challenge.md)) |
| `issuer` | `G2` or `G3` |
| `smt_root` | 64 lowercase hex digits, a big-endian integer below the field modulus `p` ([`scoped-id.md`](scoped-id.md)) |
| `circuit` | 64 lowercase hex digits: SHA-256 of the verification key |
| `proof` | 19,544 characters: the standard base64 encoding of exactly 14,656 bytes, as in a record ([`record.md`](record.md), "Fields") |

A like has no field for the card face: its `scope_string` says which face it
is for. It has no `seq` and no time: the order in which the server received
the likes of different cards is not published (ADR-0042). Its **date** is
the date in `challenge`.

The `scoped_id` is the card's scoped ID in the like scope. It is unrelated
to the card's scoped ID in the public proof log and to its scoped ID in the
like scope of any other face ([`scoped-id.md`](scoped-id.md)).

## The line

A like is one line:

```
{"scope_string":"SCOPE_STRING","scoped_id":"SCOPED_ID","challenge":"CHALLENGE","issuer":"ISSUER","smt_root":"SMT_ROOT","circuit":"CIRCUIT","proof":"PROOF"}
```

followed by one `LF` (`0x0A`). The upper-case placeholders are replaced by
the field values; nothing else changes. The keys are in this order, there is
no whitespace and no escape sequence.

**Check a line** like a line of a proof log ([`record.md`](record.md), "Lines
and files"): parse it in any way, check every value against the table, then
write the line again from the template and compare bytes. The line's bytes
up to and including its `LF` must equal the template followed by `LF`. If
they differ, the line is malformed.

A line whose `scope_string` is not the like scope string of the like log it
is in, including the string of another face and another spelling of the
right one, is malformed.

## Verifying a like

The line is already well formed. A verifier, the server or anyone counting
again, runs the checks below in this order. The first one that fails gives
the like's reason code, and the later check does not run.

| # | Check | Code |
|---|---|---|
| 1 | The like's proof verifies, below | `proof` |
| 2 | Its `smt_root` is recognized for its `issuer` and date: the rule of a record, with the same CRLs and the same bounds ([`revocation-tree.md`](revocation-tree.md), "Which roots a record may use"; [`record-rules.md`](record-rules.md), check 3) | `root` |

Check 1 is the three steps of verifying a record ([`record.md`](record.md),
"Verifying a record"), with the like code in place of the declaration code:

1. `circuit` is one of the accepted circuits and goes with `issuer`
   ([`record.md`](record.md), "Accepted circuits").
2. The public inputs are rebuilt, in the circuit's order: `issuer_modulus`
   for `issuer`; `smt_root` from the like; `current_time` from the
   challenge's date; `nullifier` decoded from `scoped_id`; `scope_packed`
   from `scope_string`; and, as `declaration_code_packed`, the like code
   recomputed from the like's `scope_string` and `challenge`, packed.
3. `proof` verifies with these public inputs under the verification key
   whose SHA-256 is `circuit`.

The challenge is not a public input of its own. A like is tied to its
challenge, and so to its date, only by step 2: a proof made with one
challenge fails step 3 in a like that names another.

A like that passes the two checks is **valid**; otherwise it is **invalid**,
with its reason code. An invalid like counts for nothing.

**What these checks do not read**: the other likes, the list of card faces,
and the date of today. A like is valid or invalid by itself, and stays so.
The server also checks, before it keeps a like, that it issued the
challenge, that the challenge has not expired and is unused, and that the
face of the like scope is a listed card face; how many likes of one face a
card may send a day is the server's policy (ADR-0042). None of that is a
rule of the like log.

## The like log

A like log is every like the server kept in one like scope, each on its
line:

- **Lines are in ascending order of `scoped_id`**, compared by the byte
  values of the text.
- **Lines with the same `scoped_id`** are in the order the server received
  them: the earliest first.

So the likes of one card are together, and nothing in the file says in what
order the likes of different cards arrived (ADR-0042). A like that comes
later is not appended: it goes where its `scoped_id` puts it.

The file is its lines concatenated. It has no byte order mark and no empty
lines, and its last byte is the `LF` of the last line. A like log with no
likes is the empty file.

**Check a file** line by line, in order. For each line the two checks run in
this order; the first failure ends the check, and the file is **broken** at
that line (counting from 1) with that code:

| # | Check | Code |
|---|---|---|
| 1 | The line is well formed for this like log ("The line") | `line` |
| 2 | Its `scoped_id` is not less than the `scoped_id` of the line before | `order` |

Bytes after the last `LF`, an empty line and a byte order mark fail check 1.
A like log is valid or broken. The likes of a broken one are not verified,
and it has no numbers.

### The published like logs

The like logs of a site are published once a day, together, as a directory.
Where the directory is published is not part of this specification.

- Each like log that has at least one line is a directory of its own, named
  by its face ID ([`scope.md`](scope.md), "Face ID"). A like log with no
  likes has no directory.
- In that directory the like log file is cut every 1,000 lines, like a proof
  log ([`record.md`](record.md), "The published proof log"). Each file is
  named by the number of likes before it, written as 16 decimal digits with
  leading zeros, followed by `.jsonl`: `0000000000000000.jsonl` holds the
  first 1,000 lines, `0000000000001000.jsonl` the next 1,000, and so on.
- Every file holds exactly 1,000 lines, except the last, which holds 1 to
  1,000. There is no empty file.
- A like log is these files concatenated in name order. Everything in this
  document applies to that concatenation: the order of the lines holds
  across files.
- `likes.json`, beside the directories of the like logs, is the like counts
  file ("The like counts file").

```
likes.json
blue-magpie/0000000000000000.jsonl
blue-magpie/0000000000001000.jsonl
leopard-cat/0000000000000000.jsonl
```

**Each day the whole of every like log is published again**, not only the
lines that are new. A new like goes between the lines already there, so the
content of a file, and from that file on of every later file of that like
log, changes from one day to the next. A line once published stays in the
like log.

A directory that breaks one of these rules (a missing file, a file of the
wrong length, a `.jsonl` file whose name is not the number of likes before
it) is broken, like a malformed line; someone counting again reports it with
the code `directory`, as for a proof log. There are no record hash lists and
no fingerprint file: the like counts file gives the SHA-256 of every file.

## Counting

From a valid like log and a date `D`, the **date of the count**:

1. Every like is verified ("Verifying a like").
2. The **cards** of the like log are the number of `scoped_id`s that have a
   valid like.
3. The **recent cards** are the number of `scoped_id`s that have a valid
   like whose date is `D − 29` or later: one of the 30 dates that end with
   `D`, or a later date.

Each `scoped_id` counts once in each number, however many likes it has. A
card that liked long ago and again in the 30 dates counts once in both; a
card that liked only before them counts in the cards and not in the recent
cards. A `scoped_id` without a valid like counts for nothing. The recent
cards are never more than the cards.

`D − 29` is the date 29 days before `D` in the calendar. 30 is a parameter
of the count, not of a like: it is in no line, and the like counts file
writes it.

A like dated after `D` counts as recent. Whoever counts is given the files
and `D` together, and a file may hold a like that the server received
between the end of `D` and the moment it wrote the file.

Counting does not read the list of card faces: a like log has the numbers
its likes give it, whether or not its face is, or ever was, in the list.
Which faces a page shows is for the server.

**What counting again shows, and what it does not.** Anyone holding the
published files and the date gets the same numbers, and each counted like
was signed by a valid citizen's primary card that has one `scoped_id` in
this like scope. Nothing in the files proves the order of two likes of one
card, or that the server kept every like it was sent: a cardholder can look
for their own likes in the published like log, and nobody else can tell
that one is missing.

## The like counts file

`likes.json` is one line, in the same one-spelling form as a like: this
template, followed by one `LF`.

```
{"date":"DATE","days":DAYS,"faces":FACES}

FACES = "[" "]"
      | "[" FACE { "," FACE } "]"
FACE  = {"scope_string":"SCOPE_STRING","likes":LIKES,"cards":CARDS,"recent":RECENT,"files":FILES}

FILES = "[" FILE { "," FILE } "]"
FILE  = {"name":"NAME","sha256":"SHA256"}
```

| Part | Format |
|---|---|
| `date` | The date of the count, `YYYY-MM-DD`, written like the date of a challenge ([`challenge.md`](challenge.md)) |
| `days` | `DAYS` is 30: how many dates, ending with `date`, the recent cards cover ("Counting") |
| `faces` | Every like log that has at least one line, in ascending order of `SCOPE_STRING` by byte values, each once. This is not always the order of the face IDs: `iamreal:like-cat-2:0…` comes before `iamreal:like-cat:0…`, because `-` is less than `:`. A like log with no likes is not listed |
| `scope_string` | The like scope string of the like log; its range gives the face ID, which is also the name of the like log's directory |
| `likes` | The number of lines of the like log, valid and invalid: a decimal integer from `1`, without leading zeros, at most `9007199254740991` |
| `cards` | The cards of the like log: `0`, or a decimal integer without leading zeros, at most `likes` |
| `recent` | The recent cards of the like log on `date`, written like `cards`, at most `cards` |
| `files` | Every file of the published like log, in name order |
| `name` | The file's name in the directory of the like log, such as `0000000000000000.jsonl` |
| `sha256` | SHA-256 of the file's bytes, 64 lowercase hex digits |

The like scope strings of one file are all production ones or all test
ones. With no like at all, `faces` is `[]`.

Everything in the file but `date` is computed from the like logs and `date`.
Someone counting again takes `date` and `days` from the published file,
writes the file from their own count and compares bytes with the published
one; any difference is a problem to report. A `days` other than 30 is not a
file of this version.

The file is written again every day, with that day's `date`.

## Test vectors

[`vectors/like.json`](vectors/like.json):

- `codes`: like codes with their preimage, its SHA-256 and the packed
  value, among them cases that differ by the face only, by the challenge
  only and by test or production only; `declaration_codes` gives, for the
  inputs of the first case, the declaration codes a card proof would sign in
  the same scope string with the same challenge, each different from the
  like code;
- `well_formed_lines` and `malformed_lines`, each with the like scope string
  of the like log it is read for, the malformed ones with the reason;
- `verification`: likes with whether the proof verifies (`verifies`) and the
  CRL dates of the usable CRLs whose tree has the root (`crl_dates`, as in
  `record-rules.json`), and the result: valid, or invalid with its code;
- `like_logs`: likes in the order the server received them, with each one's
  result; the like log file they make, the files of its directory with
  their SHA-256, and the two numbers on several dates (`counts`). Among them
  a card that likes again, a card that liked only before the 30 dates, a
  card whose later like is invalid, a card with no valid like, and the empty
  like log;
- `generated_like_log`: a like log of 2,001 likes generated from one line,
  with the files of its directory, its two numbers on a date and the like
  counts file of that date;
- `like_counts_files`: like counts files of several of the `like_logs`
  together on a date, among them one that lists no like log and one whose
  order is not the order of the face IDs;
- `directories`: the files of the directory of one published like log,
  each with its number of lines, that are valid or broken;
- `files`: like log files that are valid or broken, with the line and the
  code.

Face IDs and like scope strings are in
[`vectors/scope.json`](vectors/scope.json) (`faces`, `like_scopes`).

The proofs are placeholder bytes, as in `record.json`: the vectors test the
formats, the order and the numbers, not proof verification. Lines write the
proof as a token, to be replaced by the string given under `tokens` before
testing.

[`vectors/like-inputs.json`](vectors/like-inputs.json): test cards that
signed a like scope string and a like code, one for each circuit, with the
CRL, the root and the public inputs the proof of each like must carry: as in
[`circuit-inputs.json`](vectors/circuit-inputs.json), with the like scope
string as `scope_packed` and the like code as `declaration_code_packed`. A
device makes a real proof from them.

Example:

```
iamreal-like-v1
iamreal:like-blue-magpie:0_____
2026-12-10.000G40R40M30E209185GR38E1W
```

gives `L56RQC9KS06C4Z68PFSED8PJPT0E4M1` (SHA-256 of the preimage: `29b17626…52622807`).
