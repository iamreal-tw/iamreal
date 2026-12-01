# Ballot

Status: **Draft**. Version tag: `iamreal-ballot-v1`.

A ballot is one card's vote in one vote scope: the ID of one card face, and a
proof that a valid citizen's primary card signed it (ADR-0042). A vote scope
is one month of the vote on card faces ([`scope.md`](scope.md), "Vote
scopes"). The ballots of one vote scope are its ballot log. It is published
once, after the month has ended, with a result that anyone can compute again
from it.

A ballot is made with the circuits and verification keys of a card proof
([`proof-verification.md`](proof-verification.md)): the first message the
card signs is the vote scope string, the second is the ballot code. Nothing
of this document is written to a proof log, and a proof log accepts no vote
scope string ([`scope.md`](scope.md)).

## Face ID

The ID of a card face, as a ballot writes it:

```
face = 1 to 32 characters of a-z, 0-9, "-"
```

Written like a `username` format ([`scope.md`](scope.md)): `[a-z0-9-]{1,32}`,
matched against the whole value. The list of card faces uses the same format
for its IDs. A face ID contains no `"`, no `\`, no `:` and no line feed; the
ballot code and the ballot's line rely on that.

This document does not read the list of card faces. A ballot is well formed
whatever face ID in this format it names; refusing an ID that is not in the
list is for the server when it receives a ballot.

## Ballot code

The ballot code is the 31-byte string a card signs to state "this card
votes for this card face in this vote scope".

```
preimage = "iamreal-ballot-v1" LF
           scope_string        LF
           face                LF
           challenge

ballot_code = "V" || first 30 characters of base32(SHA-256(preimage))
```

- `LF` is the byte `0x0A`. There is no trailing `LF`. The preimage always
  has four lines.
- `scope_string` is the full 31-byte vote scope string, including `_`
  padding ([`scope.md`](scope.md), "Vote scopes").
- `face` is the face ID.
- `challenge` is the challenge issued by the server for this ballot, written
  exactly as issued ([`challenge.md`](challenge.md)). It is the challenge of
  a card proof: same format, same date, same `current_time`.
- `base32` is the Crockford encoding defined in [`README.md`](README.md).

The result is 31 ASCII bytes: `V` followed by 30 characters carrying 150
bits of the hash. In the proof it is the public input the circuit names
`declaration_code_packed`, packed like a declaration code
([`scope.md`](scope.md), "Packing").

| Line | Purpose |
|---|---|
| Version tag | Says which statement this is. A declaration code has another tag ([`declaration-code.md`](declaration-code.md)), so no ballot preimage equals a declaration preimage |
| `scope_string` | A ballot of one month is not a ballot of another month, and a test ballot is not a production one |
| `face` | The one card face the ballot is for |
| `challenge` | Shows the card signed after the server issued the challenge, and gives the ballot its date |

**A ballot is not a declaration, and a declaration is not a ballot.** A
ballot code starts with `V` and a declaration code with `D`, so the two
public inputs differ in their first byte whatever the hashes are; and a vote
scope string is never the scope string of a proof log. A proof made for one
therefore verifies as nothing of the other.

No value contains `LF`, so the preimage splits back into its four lines in
only one way. A verifier never parses a preimage. It builds one from the
ballot and compares the result.

## Fields

| Field | Format |
|---|---|
| `scope_string` | The vote scope string of this ballot log ([`scope.md`](scope.md), "Vote scopes") |
| `scoped_id` | 52 characters, in the one accepted spelling ([`scoped-id.md`](scoped-id.md)) |
| `face` | A face ID |
| `challenge` | 37 characters, in the one accepted spelling ([`challenge.md`](challenge.md)) |
| `issuer` | `G2` or `G3` |
| `smt_root` | 64 lowercase hex digits, a big-endian integer below the field modulus `p` ([`scoped-id.md`](scoped-id.md)) |
| `circuit` | 64 lowercase hex digits: SHA-256 of the verification key |
| `proof` | 19,544 characters: the standard base64 encoding of exactly 14,656 bytes, as in a record ([`record.md`](record.md), "Fields") |

A ballot has no `seq` and no time: the order in which the server received
the ballots of different cards is not published (ADR-0042). Its date is the
date in `challenge`.

The `scoped_id` is the card's scoped ID in the vote scope. It is unrelated
to the card's scoped ID in the public proof log and to its scoped ID in any
other month ([`scoped-id.md`](scoped-id.md)).

## The line

A ballot is one line:

```
{"scope_string":"SCOPE_STRING","scoped_id":"SCOPED_ID","face":"FACE","challenge":"CHALLENGE","issuer":"ISSUER","smt_root":"SMT_ROOT","circuit":"CIRCUIT","proof":"PROOF"}
```

followed by one `LF` (`0x0A`). The upper-case placeholders are replaced by
the field values; nothing else changes. The keys are in this order, there is
no whitespace and no escape sequence.

**Check a line** like a line of a proof log ([`record.md`](record.md), "Lines
and files"): parse it in any way, check every value against the table, then
write the line again from the template and compare bytes. The line's bytes
up to and including its `LF` must equal the template followed by `LF`. If
they differ, the line is malformed.

A line whose `scope_string` is not the vote scope string of the ballot log
it is in, including the string of another month and another spelling of the
right one, is malformed.

## Verifying a ballot

The line is already well formed. A verifier, the server or anyone counting
again, runs the checks below in this order. The first one that fails gives
the ballot's reason code, and the later checks do not run.

| # | Check | Code |
|---|---|---|
| 1 | The ballot's proof verifies, below | `proof` |
| 2 | Its `smt_root` is recognized for its `issuer` and date: the rule of a record, with the same CRLs and the same bounds ([`revocation-tree.md`](revocation-tree.md), "Which roots a record may use"; [`record-rules.md`](record-rules.md), check 3) | `root` |
| 3 | Its date is in the month of its `scope_string` | `month` |

The **date** of a ballot is the date in its challenge. The **month** of a
vote scope string is the `YYYY-MM` in its range; a date is in it when its
year and month are those.

Check 1 is the three steps of verifying a record ([`record.md`](record.md),
"Verifying a record"), with the ballot code in place of the declaration
code:

1. `circuit` is one of the accepted circuits and goes with `issuer`
   ([`record.md`](record.md), "Accepted circuits").
2. The public inputs are rebuilt, in the circuit's order: `issuer_modulus`
   for `issuer`; `smt_root` from the ballot; `current_time` from the
   challenge's date; `nullifier` decoded from `scoped_id`; `scope_packed`
   from `scope_string`; and, as `declaration_code_packed`, the ballot code
   recomputed from the ballot's `scope_string`, `face` and `challenge`,
   packed.
3. `proof` verifies with these public inputs under the verification key
   whose SHA-256 is `circuit`.

The face and the challenge are not public inputs of their own. A ballot is
tied to its card face only by step 2: a proof made for one face fails step 3
in a ballot that names another.

A ballot that passes the three checks is **valid**; otherwise it is
**invalid**, with its reason code. An invalid ballot counts for nothing.

**What these checks do not read**: the other ballots. A ballot is valid or
invalid by itself. The server also checks, before it keeps a ballot, that it
issued the challenge, that the challenge has not expired and is unused, that
the vote scope is the one of the current month, and that the face is in the
list of card faces; how many ballots a card may send a day is the server's
policy (ADR-0042). None of that is a rule of the ballot log.

## The ballot log

A ballot log is every ballot the server kept in one vote scope, valid or
invalid, each on its line:

- **Lines are in ascending order of `scoped_id`**, compared by the byte
  values of the text.
- **Lines with the same `scoped_id`** are in the order the server received
  them: the earliest first.

So the ballots of one card are together and in the order they were cast, and
nothing in the file says in what order the ballots of different cards
arrived (ADR-0042).

The file is its lines concatenated. It has no byte order mark and no empty
lines, and its last byte is the `LF` of the last line. A ballot log with no
ballots is the empty file.

**Check a file** line by line, in order. For each line the two checks run in
this order; the first failure ends the check, and the file is **broken** at
that line (counting from 1) with that code:

| # | Check | Code |
|---|---|---|
| 1 | The line is well formed for this ballot log ("The line") | `line` |
| 2 | Its `scoped_id` is not less than the `scoped_id` of the line before | `order` |

Bytes after the last `LF`, an empty line and a byte order mark fail check 1.
A ballot log is valid or broken; only in a valid one can a single ballot be
valid or invalid, and a broken one has no result.

### The published ballot log

The ballot log of a vote scope is published once, after its month has ended
in Taiwan, as a directory. Where the directory is published is not part of
this specification.

- The file is cut every 1,000 lines, like a proof log
  ([`record.md`](record.md), "The published proof log"). Each file is named
  by the number of ballots before it, written as 16 decimal digits with
  leading zeros, followed by `.jsonl`: `0000000000000000.jsonl` holds the
  first 1,000 lines, `0000000000001000.jsonl` the next 1,000, and so on.
- Every file holds exactly 1,000 lines, except the last, which holds 1 to
  1,000. There is no empty file. A ballot log with no ballots has no such
  file.
- The ballot log is these files concatenated in name order. Everything in
  this document applies to that concatenation: the order of the lines holds
  across files.
- `result.json`, in the same directory, is the result ("The result file").

A directory that breaks one of these rules (a missing file, a file of the
wrong length, a `.jsonl` file whose name is not the number of ballots before
it) is broken, like a malformed line; someone counting again reports it with
the code `directory`, as for a proof log.
There are no record hash lists and no fingerprint file: a ballot log is
published once and does not grow, and the result file gives the SHA-256 of
every file.

## Counting

From a valid ballot log:

1. Every ballot is verified ("Verifying a ballot").
2. **Each `scoped_id` counts once: its last valid ballot**, the valid ballot
   that is latest in the file among the lines with that `scoped_id`. Its
   earlier ballots are changes of mind and count for nothing. A `scoped_id`
   without a valid ballot counts for nothing.
3. The **votes** of a face are the number of `scoped_id`s whose last valid
   ballot names it. The **cards** of the ballot log are the number of
   `scoped_id`s that have a valid ballot. The votes of all faces add up to
   the cards.

An invalid ballot after a valid one changes nothing: the valid one still
counts.

Counting does not read the list of card faces: a face has the votes the
ballots give it, whether or not it is, or ever was, in the list.

**What counting again shows, and what it does not.** Anyone holding the
published files gets the same result, and each counted ballot was signed by
a valid citizen's primary card that has one `scoped_id` in this vote scope.
Nothing in the files proves the order of two ballots of one card, or that
the server kept every ballot it was sent: a cardholder can look for their
own ballots in the published log, and nobody else can tell that one is
missing.

## The result file

`result.json` is one line, in the same one-spelling form as a ballot: this
template, followed by one `LF`.

```
{"scope_string":"SCOPE_STRING","ballots":BALLOTS,"cards":CARDS,"faces":FACES,"files":FILES}

FACES = "[" "]"
      | "[" FACE { "," FACE } "]"
FACE  = {"face":"FACE_ID","votes":VOTES}

FILES = "[" "]"
      | "[" FILE { "," FILE } "]"
FILE  = {"name":"NAME","sha256":"SHA256"}
```

| Part | Format |
|---|---|
| `scope_string` | The vote scope string of the ballot log; its range gives the month |
| `ballots` | The number of lines of the ballot log, valid and invalid: `0`, or a decimal integer without leading zeros, at most `9007199254740991` |
| `cards` | The cards of the ballot log ("Counting"), written like `ballots` |
| `faces` | Every face with at least one vote, in ascending order of `FACE_ID` by byte values, each once. A face without a vote is not listed |
| `votes` | The votes of the face: a decimal integer from `1`, without leading zeros |
| `files` | Every file of the published ballot log, in name order |
| `name` | The file's name in the directory, such as `0000000000000000.jsonl` |
| `sha256` | SHA-256 of the file's bytes, 64 lowercase hex digits |

With no ballots, `faces` and `files` are `[]`.

Everything in the file is computed from the ballot log. Someone counting
again writes the file from their own count and compares bytes with the
published one; any difference is a problem to report. The published result
does not change afterwards.

## Test vectors

[`vectors/ballot.json`](vectors/ballot.json):

- `faces`: face IDs in the format and not, with the reason;
- `codes`: ballot codes with their preimage, its SHA-256 and the packed
  value, among them cases that differ by the face only, by the month only
  and by the challenge only; `declaration_codes` gives, for the inputs of
  the first case, the declaration codes a card proof would sign in the same
  scope string with the same challenge, each different from the ballot code;
- `well_formed_lines` and `malformed_lines`, each with the vote scope string
  of the ballot log it is read for, the malformed ones with the reason;
- `verification`: ballots with whether the proof verifies (`verifies`) and
  the CRL dates of the usable CRLs whose tree has the root (`crl_dates`, as
  in `record-rules.json`), and the result: valid, or invalid with its code;
- `ballot_logs`: ballots in the order the server received them, with each
  one's result; the ballot log file they make, the files of its directory
  with their SHA-256, the count, and the result file. Among them a card that
  changes its vote, a card whose last ballot is invalid, a card with no valid
  ballot, and the empty ballot log;
- `generated_ballot_log`: a ballot log of 2,001 ballots generated from one
  line, with the files of its directory and its result file;
- `files`: ballot log files that are valid or broken, with the line and the
  code.

The proofs are placeholder bytes, as in `record.json`: the vectors test the
formats, the order and the count, not proof verification. Lines write the
proof as a token, to be replaced by the string given under `tokens` before
testing.

[`vectors/ballot-inputs.json`](vectors/ballot-inputs.json): test cards
that signed a vote scope string and a ballot code, one for each circuit,
with the CRL, the root and the public inputs the proof of each ballot must
carry: as in [`circuit-inputs.json`](vectors/circuit-inputs.json), with the
vote scope string as `scope_packed` and the ballot code as
`declaration_code_packed`. A device makes a real proof from them.

Example:

```
iamreal-ballot-v1
iamreal:faces-2026-12:0________
blue-magpie
2026-12-10.000G40R40M30E209185GR38E1W
```

gives `V8DY50X5ZP9HE0EHDA5945P0V4FGHY4` (SHA-256 of the preimage: `437c5074…2619888c`).
