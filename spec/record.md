# Record

Status: **Draft**. Version tag: `iamreal-record-v1`.

A record is the full public content of one event in the proof log: the list
of accounts a card declares from then on, and everything needed to
re-verify it without the server. One card proof is one record. The
proof log is the list of records in order (ADR-0005). Its rules are in
[`record-rules.md`](record-rules.md).

## Principle

**A record stores only what cannot be computed from its other fields.** A
verifier rebuilds every public input of the proof from the record's fields
and the fixed tables below. It never takes a public input from the record as
given. A stored copy of a computable value would only add something to check
for consistency, and a verifier that trusted the copy instead of recomputing
it would check nothing.

Not stored, because each is computed:

| Value | Computed from |
|---|---|
| Declaration code | `scope_string`, `accounts`, `challenge` ([`declaration-code.md`](declaration-code.md)) |
| What the record did on each platform (a first declaration, a switch, a withdrawal) | The card's earlier records ([`record-rules.md`](record-rules.md)) |
| `current_time` | The date in `challenge` ([`challenge.md`](challenge.md)) |
| Date of the event | The date in `challenge` |
| Issuer modulus | `issuer` (table below) |
| The record's own hash | All fields (below) |
| The hash of the record before it, and the proof log fingerprint | The records before it ("Record hash and the proof log fingerprint") |

The time the server received the event is not stored either. Nothing proves
it, and minute-level times would make it easier to link one person's records
across scopes (the public proof log and the scopes of other services).

**Each form of a record has exactly one spelling.** Each line of a log file is a
fixed template with the field values filled in. Each value has exactly one
accepted form. Two copies of the same proof log with the same redaction history are the same bytes, and no
line can be read in two ways.

## Fields

| Field | Format |
|---|---|
| `seq` | Decimal integer from `1` to `9007199254740991` (2^53 − 1), without leading zeros |
| `scope_string` | One of the accepted scopes of this proof log ([`scope.md`](scope.md)) |
| `scoped_id` | 52 characters, in the one accepted spelling ([`scoped-id.md`](scoped-id.md)) |
| `accounts` | The account list, below |
| `challenge` | 37 characters, in the one accepted spelling ([`challenge.md`](challenge.md)) |
| `issuer` | `G2` or `G3` |
| `smt_root` | 64 lowercase hex digits encoding an unsigned big-endian integer below the [Tom-256 scalar field modulus](proof-verification.md#public-inputs) |
| `circuit` | 64 lowercase hex digits encoding the SHA-256 of the serialized Spartan2 verification key ([accepted circuits](#accepted-circuits)) |
| `proof` | Standard base64 (RFC 4648 section 4, `A–Z a–z 0–9 + /`, with `=` padding as required). Decoding and re-encoding must give the identical string |

For line format, the decoded length `L` must be one of the lengths ever
listed for this proof log in the [circuit table](proof-verification.md#circuits-and-proving-system).
The initial table contains the two circom circuits. The 14,656-byte
Noir proof length is outside this set. The base64 string has exactly
`4 × ceil(L / 3)` characters. The format check uses the same set for every
digest and issuer. A length outside the set makes the line malformed.
After launch the set of lengths only grows.

Every format is printable ASCII without `"`, `\` or any control character;
`accounts` contains `"` only where its own template puts them.

### The account list

`accounts` is the whole list of accounts the card declares once this record
is applied: zero or more accounts, at most one per platform (ADR-0017). A
platform that is not in the list is a platform the card declares no account
on. There is no field that says "declare" or "withdraw": a withdrawal is a
list without the account ([`record-rules.md`](record-rules.md)).

```
ACCOUNTS = "[" "]"
         | "[" ACCOUNT { "," ACCOUNT } "]"
ACCOUNT  = {"platform":"PLATFORM","username":"USERNAME","salt":"SALT"}
         | {"platform":"PLATFORM","commitment":"C"}
```

| Part | Format |
|---|---|
| `platform` | One of the platform IDs of this proof log, exactly as in the platform table ([`scope.md`](scope.md)) |
| `username` | The `username` format of that account's `platform` ([`scope.md`](scope.md)) |
| `salt` | The one 26-character spelling specified in [Account commitment](declaration-code.md#account-commitment) |

- **Order**: the accounts are in ascending order of `platform`, compared by
  byte values, and each `platform` is strictly greater than the one before
  it. So no platform appears twice, a set of accounts has one spelling, and
  the list has at most as many accounts as the proof log has platforms.
- The empty list is `[]`. It is not left out and it is not `null`.
- Select the template by its keys. A list may mix full and redacted accounts.
  A full account stores its username and salt. A redacted account stores
  only its platform and its commitment (64 lowercase hex digits). No
  whitespace, no escape sequence, no other key.
- Checking a `username` needs its `platform` first, because the format
  depends on it; a `username` that fits another platform's format but not
  its own makes the line malformed.

A list that breaks one of these rules (a platform outside the table or in
another spelling, a repeated platform, accounts in another order, a
`username` outside its format) makes the line malformed, like any other
value outside its format. No such list is read in a second way or
repaired: it is not sorted, and a repeated platform is not resolved to its
first or its last account.

## Lines and files

A record is one line:

```
{"seq":SEQ,"scope_string":"SCOPE_STRING","scoped_id":"SCOPED_ID","accounts":ACCOUNTS,"challenge":"CHALLENGE","issuer":"ISSUER","smt_root":"SMT_ROOT","circuit":"CIRCUIT","proof":"PROOF"}
```

followed by one `LF` (`0x0A`). The upper-case placeholders are replaced by
the field values, `ACCOUNTS` by the list written from its own template
("The account list"); nothing else changes. The keys are in this order,
there is no whitespace and no escape sequence. This is valid JSON, but
parsing it as JSON is not enough to check it.

For example, with one account: `…,"accounts":[{"platform":"threads","username":"alice","salt":"000G40R40M30E209185GR38E1W"}],"challenge":…`;
with none: `…,"accounts":[],"challenge":…`.

**Check a line** by parsing it in any way, checking every value against the
table, then writing the line again from the template and comparing bytes:
the line's bytes up to and including its `LF` must equal the template
followed by `LF`. If they differ, the line is malformed. This one comparison rejects
everything JSON would otherwise allow: other key orders, whitespace, escapes,
duplicate keys, keys in another case, `null`, numbers written as `1.0` or
`1e0`, and lines ending in `CR LF`. It applies inside `accounts` as well:
the list is written again from the parsed accounts, in the order they were
read, after the checks of "The account list"; a parser that drops or merges
something gives other bytes.

**A log file** is its lines concatenated, in `seq` order. It has no byte
order mark and no empty lines, and its last byte is the `LF` of the last
line. A proof log with no records is the empty file.

**A malformed line breaks the whole log file**, not just that record
([`record-rules.md`](record-rules.md)). A log file is valid or broken.
Only in a valid one can a single record be valid or invalid.

## Record hash and the proof log fingerprint

```
preimage    = "iamreal-record-v1" LF
              seq LF scope_string LF scoped_id LF accounts LF
              challenge LF issuer LF smt_root LF circuit LF proof
record_hash = SHA-256(preimage), written as 64 lowercase hex digits
```

- `LF` is the byte `0x0A`; there is no trailing `LF`. The eight fields other than `accounts` are written exactly as in the line.
- The fields are in the order of the line, all nine of them. `accounts` is
  written in the same order and with the same punctuation, replacing every
  account with `{"platform":"PLATFORM","commitment":"C"}`. Compute `C` from
  its platform, username and salt as in [Account commitment](declaration-code.md#account-commitment),
  or use the stored commitment for a redacted account.
  The empty list is still `[]`. This representation gives the same hash when
  only the platform and commitment are available.
- No field contains `LF`, so the preimage splits back into the fields in only
  one way.

A record hash stands for its one record. A record does not carry the hash
of the record before it (ADR-0021): that hash is computed from the line
before.

The **proof log fingerprint** stands for the whole proof log up to a point: the
records from `seq` 1 to `seq` n and their order.

```
fingerprint(0) = 64 zeros
fingerprint(n) = SHA-256("iamreal-fingerprint-v1" LF fingerprint(n − 1) LF record_hash(n)),
                 written as 64 lowercase hex digits
```

- `fingerprint(n)` is the proof log fingerprint once the record with `seq` n
  is added, and `record_hash(n)` is that record's hash.
- Inside the preimage both values are written as 64 lowercase hex digits,
  separated by `LF`; there is no trailing `LF`. A preimage is 152 bytes.
- Going from `fingerprint(c)` to `fingerprint(n)` needs only the record
  hashes from `c + 1` to `n`, so a day's fingerprint is computed from the
  day before and the new records.

What the fingerprint does: once someone has kept `fingerprint(n)`, the
maintainer cannot drop or reorder any of the first n records, or show
someone else a different proof log up to n, without the kept fingerprint
failing to match. What it does not do: records not yet published are not
covered; if nobody kept an old fingerprint, the maintainer can recompute all
of them; and someone holding only a record hash cannot tell whether the
records before it changed. Forging or altering a record is already
prevented by the proof (ADR-0004); the fingerprint is about omission, order
and equivocation (ADR-0021).

## Data domain layout

The production and test proof logs use the same layout at different URLs.
The origins and publication guarantees are in
[ADR-0027](../docs/adr/0027-public-files-on-data-subdomain.md).

```text
proof-log/
  0000000000000000.jsonl
  0000000000000100.jsonl
  redactions.jsonl
  fingerprints.jsonl
  hashes/
    0000000000000000.txt
  card-state/
    2026-11-18.jsonl
crl/
  index.jsonl
  <SHA-256>.crl
  patches/
    <previous SHA-256>-<current SHA-256>.patch
summary/
  2026-11-30.jsonl
  latest.jsonl
connection-log/
  oldest.json
count-events/
  oldest.json
count-totals/
  oldest.json
```

The paths in this layout do not carry version numbers. The record and
fingerprint format versions are in their algorithm strings. No directory
listing is needed.
The final fingerprint line's `count` identifies the required log files
and hash lists. [The CRL archive index](revocation-tree.md#archive-index)
lists the archived CRLs, and [CRL patches](revocation-tree.md#crl-patches)
are derived from the index. See [The card state file](record-rules.md#the-card-state-file),
[Declaration summary](declaration-summary.md) and
[Public files](../docs/api/card-proof/public-files.md#public-files) for
the remaining formats.

Update the layout here when a change stays within ADR-0027, such as
listing another public file without changing an existing commitment.
A change to a boundary or to an item's commitment tier needs an ADR-0027
update first. Follow [the developer commitments](../docs/developers.md#承諾)
when changing a committed path.

## The published proof log

The proof log is published as a directory of files. A full file of
100 G3 records is about 15 MB, mostly base64 proof text. Where the
directory is published is not part of this specification (ADR-0027).

**Log directory.** The log file cut every 100 lines:

- Each file is named by the number of records before it, written as 16
  decimal digits with leading zeros, followed by `.jsonl`:
  `0000000000000000.jsonl` holds `seq` 1 to 100,
  `0000000000000100.jsonl` holds `seq` 101 to 200, and so on. `seq`
  still starts at 1, so a file named `b` starts with the record of `seq`
  `b + 1`.
- Every file holds exactly 100 lines, except the last, which holds 1 to
  100. There is no empty file. A proof log with no records has no such file.
- The log file is these files concatenated in name order. Everything in
  this document and in [`record-rules.md`](record-rules.md) applies to that
  concatenation.

How the proof log is cut depends only on `seq`, so everyone holding the same
records has the same files, and a full file changes only the account forms covered by a redaction or restoration. A
directory that breaks one of these rules (a missing file, a file of the
wrong length, a file whose first `seq` is not its name plus one) is broken,
like a malformed line; a re-verifier reports it with the code `directory`.

**Record hash lists.** The subdirectory `hashes/` holds one record hash list
for each log file, with the same number in its name and `.txt` in place
of `.jsonl`: `hashes/0000000000000000.txt`, `hashes/0000000000000100.txt`,
and so on. The list of the log file named `b`, which holds k lines, is
these lines, each followed by one `LF`:

```
fingerprint(b)
record_hash(b + 1)
…
record_hash(b + k)
```

Each value is 64 lowercase hex digits. The first line is the proof log
fingerprint at the end of the file before (64 zeros for the first file), so
it is the fingerprint the fingerprint file gives for `count` `b`, if it has
a line with that count. A list has k + 1 lines; a full one (101 lines)
never changes, including when accounts in the log file are redacted or restored. There is no list without a log
file.

Someone who kept `fingerprint(c)` checks a later fingerprint from the lists
alone, without the records: in the list that holds `record_hash(c + 1)`,
the first line and the hashes before `record_hash(c + 1)` must give the kept
`fingerprint(c)`, and from there the formula gives every later fingerprint.
To check that one record is in the published proof log, start from the list
that holds its hash. What the lists alone show is that no record was
dropped or reordered and that nobody was shown a different proof log; whether
each record verifies needs the record itself.

Everything in a list is computed from the proof log, so a re-verifier holding
the proof log writes every list again and compares bytes. A list that differs,
is missing, or has no log file is a problem it reports.

**Redaction log.** `proof-log/redactions.jsonl` is append-only. Each line
uses one of these templates followed by LF, with the same byte-for-byte
check as a record. An empty log has zero bytes. The Go directory verifier reads up to 64 MiB
of history to bound the memory used for a download. This budget holds over
300,000 redact/restore pairs of the initial Threads templates at seq 1
and can grow independently of the 100-record file size.

```
{"date":"DATE","action":"redact","seq":SEQ,"platform":"PLATFORM","reason":"REASON","kind":"KIND"}
{"date":"DATE","action":"restore","seq":SEQ,"platform":"PLATFORM","reason":"REASON"}
```

The Taiwan calendar date does not go backwards. The record at `seq` must
contain the specified platform. For each such pair the actions alternate,
starting with `redact`. The reason table only grows. Its initial entries
are `law` (a legal requirement to stop providing the account name) and
`error` (correcting an operation, allowed only on `restore`). The kind
is the event table row for this entry before applying the record:
`first`, `refresh`, `switch` or `blocked`, including on invalid records.

At publication, fix the longest prefix at least as long as the previous
fixed prefix that agrees with the published records. For each (seq,
platform) in the prefix the account must exist. For every account in every published record, the file must
show the redacted form if the last action for that pair in the prefix is
`redact`, and the full form if it is `restore` or the prefix contains no
action for that pair. Each redact line must give the recorded event kind. If no eligible prefix
agrees, publish the other fields as usual and repeat the previous count
and digest (initially zero and the empty digest). This condition determines
when the publisher fixes a prefix. Independent verifiers check the digest
of the fixed prefix and reconcile the records with the entire history.
Between appending a redaction and finishing its rewrite they report `redactions`.

Check every fingerprint line against the exact prefix of N redaction lines
it fixes. Every seq in that prefix must be at most that fingerprint line's
count. A later fingerprint cannot repair an earlier out-of-range reference.

Check the format, date order and action alternation of the entire log,
including the tail after the last fixed prefix. Reconcile each account in
the published records with all applicable lines, including this tail.
For a tail line whose seq exceeds the latest published count, defer the
account and kind checks. Report the number of such lines as
`pending_redactions` in JSON and in text. They are counted by line,
including repeated references to one record.

For example, a fingerprint covers one record and zero redaction lines.
Two subsequent redactions reference records 1 and 2. Verify the first
account now and report one pending line. The next fingerprint covers both
records and both redaction lines: verify both and report zero pending.
A fingerprint fixing both lines with count 1 instead fails with
`redactions`. A redacted account requires a final
`redact`. A full account has no history or ends in `restore`. Check the
kind against the slot state, including recomputing it for restored names.
For each fingerprint line hash exactly the first N redaction lines including
their LF bytes. A missing prefix, digest mismatch, malformed history or
disagreement with a record or its kind is a directory-level problem with
code `redactions`. A consistent redaction preserves the proof, record hash
and fingerprint. A valid record with a redacted account is reported as valid
with the affected platforms marked `redacted`.

**Fingerprint file.** `fingerprints.jsonl`, in the log directory, has one
line per day on which the proof log was published, in the same one-spelling
form as a proof log line: this template, followed by one `LF`.

```
{"date":"DATE","count":COUNT,"fingerprint":"FINGERPRINT","redactions":N,"redactions_hash":"HASH"}
```

| Field | Format |
|---|---|
| `date` | The date in Taiwan on which the line was written, `YYYY-MM-DD` |
| `count` | The number of records at that moment: `0`, or a decimal integer without leading zeros, at most `9007199254740991` (2^53 − 1, the largest `seq`) |
| `fingerprint` | `fingerprint(count)`, 64 lowercase hex digits; 64 zeros for `count` `0` |
| `redactions` | Number of redaction lines fixed at publication. A nonnegative integer without leading zeros, never decreasing |
| `redactions_hash` | SHA-256 of the first N lines including their LF bytes, in lowercase hex. At zero, the digest of empty input, `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

Lines are in order of `date`, each date at most once, and `count` never
decreases. Anyone holding the proof log can check every line. The file is short
(one line per day), so it is easy to keep, and it is also copied every day to
a place of its own (ADR-0027).

A published log directory has a fingerprint file; a re-verifier reports a
directory without one. The proof log is published at most once per Taiwan date:
publishing again on the same date with the same fingerprint changes nothing,
and with more records it is refused, so that a date's line never changes.

### Timestamping a fingerprint line

The public copy of the fingerprint file publishes an OpenTimestamps proof
at `timestamps/DATE.jsonl.ots` in the
[`iamreal-tw/fingerprints` repository](https://github.com/iamreal-tw/fingerprints).
The timestamp commits to the exact bytes of that date's single line, including
its final `LF`. The line already commits to the first `count` records and their
order through its `fingerprint`, and to the fixed redaction lines through
`redactions_hash`. The job stamps the current Taiwan date's line and upgrades the
previous day's proof, if present, with a path to a Bitcoin block header. A
pending proof depends on a calendar server until it is upgraded. If stamping
or upgrading fails, the job fails and commits nothing. A missed stamp is left
missing. A subsequent line still covers the preceding records.

To check an upgraded timestamp, take the line from `fingerprints.jsonl`
as `DATE.jsonl`, its `DATE.jsonl.ots` file, and the Bitcoin block header at
the height named in the proof, from a validated Bitcoin mainnet chain.
With a synced local Bitcoin Core node and the OpenTimestamps client, run
`ots --no-cache --no-default-whitelist verify -f DATE.jsonl DATE.jsonl.ots`.
The client hashes the exact line, follows the proof's commitment operations,
and checks that the result equals the Merkle root in that block header.
Verification uses no calendar server, project signing key, or Bitcoin wallet.

A match shows the line existed by the time the block was mined. Use the
header time as an approximate upper bound on the line's existence, on the
scale of hours. Calendar batching and the block's own timestamp affect
that estimate. The proof establishes neither who wrote the line nor whether
a different line for the same date was also timestamped. To detect a
different publication, compare copies of the public fingerprint file, whose
dates are unique and whose lines are appended in order. Checking timestamps
is optional for independent verification of the proof log.

### What is published when

A full log file and its list are published when the file is full. At the
Taiwan date rollover, the Durable Object writes the following in order
([ADR-0027](../docs/adr/0027-public-files-on-data-subdomain.md#界線)):

1. The last log file, if it is not full, and its hash list, replacing the
   previous day's copies. Records are appended until the file is full. Redaction and
   restoration may replace account forms even in a full file.
2. The card state file.
3. The new fingerprint line, after the preceding writes succeed.

The directory may hold more records than the `count` of the fingerprint
file's last line because full files do not wait for the date rollover.
A re-verifier checks only up to that `count`: the extra records are not
published yet.

With the proof log, the server publishes once a day the state it keeps of
every card, as a card state file: the states after the first `count`
records of that day's line. Its format, and how a re-verifier compares it
with the states it computes from the proof log, are in
[`record-rules.md`](record-rules.md), "The card state file".

## Verifying a record

The line is already well formed. A verifier, the server or anyone
re-verifying, then:

1. Finds `circuit` in the [accepted circuits](#accepted-circuits) and
   checks that both `issuer` and the decoded proof length match that row.
   An unknown digest or either mismatch gives this record the reason
   `proof`. Verification continues with the next record in the file.
2. Rebuilds the public inputs, in the circuit's order:
   - `issuer_modulus`: the modulus for `issuer` ([`issuers.md`](issuers.md)),
     in 120-bit limbs, least significant first;
   - `smt_root`: from the record (whether the root is recognized is a
     separate record rule, [`record-rules.md`](record-rules.md));
   - `current_time`: from the challenge's date;
   - `nullifier`: the integer decoded from the canonical `scoped_id`, below 2^248;
   - `scope_packed`: `scope_string` packed as in [`scope.md`](scope.md);
   - `declaration_code_packed`: the declaration code recomputed from the
     record's `scope_string`, `accounts` and `challenge`
     ([`declaration-code.md`](declaration-code.md)), packed the same way.
3. Verifies `proof` with these public inputs under the verification key whose
   SHA-256 is `circuit`.

The accounts are not public inputs of their own. A proof is tied to its
list only by step 2: a verifier that computes the declaration code from
anything but the record's `accounts`, all of them and in their order, has
not checked what the card declared. With the right computation, a proof
made for one list fails step 3 in a record with another: an account added,
left out, moved to another platform or spelled differently.

The checks on the proof bytes and on running `spartan-verify` are in
[`proof-verification.md`](proof-verification.md).

The server also checks the challenge before appending: it issued it, it has
not expired, it is unused. It also applies the record rules. A record that
fails any check is not appended. A record in the proof log that fails one of the
three steps above is invalid, with reason `proof`
([`record-rules.md`](record-rules.md)).

## Accepted circuits

[Proof verification](proof-verification.md#circuits-and-proving-system)
lists the issuer, key digest, decoded proof length and rebuild commit for
each circuit.
After launch, adding a circuit adds a row. Keep the rows used by published
records so they can still be verified. If proofs can no longer be trusted,
apply the [record rules](record-rules.md#when-proofs-can-no-longer-be-trusted).

## Test vectors

[`vectors/record.json`](vectors/record.json):

- `fingerprint_version` and `empty_fingerprint`: the version string of the
  proof log fingerprint and `fingerprint(0)`;
- `proof_logs`: two proof logs of three records, one of the production log and
  one of a test log (only a test log has a list of two accounts),
  each record with its line, the list as written in the line
  (`accounts_text`), its preimage hash, its record hash and the proof log
  fingerprint once it is added; each proof log with its last fingerprint and
  its record hash list (`hash_list`);
- well-formed lines and malformed lines, each with the reason, among them
  the lines that are malformed because of `accounts` and a line with the
  `prev` key of a draft before ADR-0021;
- log files that are valid or broken, with the reason and, for a valid
  one, its proof log fingerprint;
- `generated_proof_log`: a proof log of 201 records generated from one line,
  the fingerprint at the counts where files begin and end, and proof log
  directories of 0, 1, 100, 101 and 201 records: the name, first
  `seq`, number of lines and SHA-256 of each log file, and the same for
  each record hash list with its first and last line, and the name and
  content of the fingerprint file of the directory published once, on
  2026-11-16, with every record;
- `fingerprint_files`: fingerprint files checked against the production
  log of `proof_logs`, valid or with the first line that fails.

Every proof log, line, file and directory has a `proof_log`, `production` or
`test`: whose accepted scopes and platform table it is read with
([`scope.md`](scope.md)). The same line can be well formed for one proof log
and malformed for the other.

[Circom record fixtures](vectors/record-circom.json) cover the same format,
hashes and fingerprints with the circom proof lengths and key digests.
They add a G2 line, a line for the second row of each issuer in the
circuit table, and rejection cases for the Noir proof length and a
scoped ID equal to 2^248. Proof tokens expand to the given ASCII block
repeated the given number of times, followed by the suffix. The Noir
fixtures remain available to the Go tests during [their migration](https://github.com/iamreal-tw/iamreal/issues/1317).

`record.json` also supplies two sets of cases for the parser migrations in
[Go](https://github.com/iamreal-tw/iamreal/issues/1317) and
[TypeScript](https://github.com/iamreal-tw/iamreal/issues/1318).

- `smt_root_format` tests the root field alone. `well_formed` is the
  Tom-256 format result. `noir_well_formed` is the earlier BN254 result
  for the same 64 digits. Neither check uses proof bytes or a circuit ID.
  Recognizing a root for an issuer and date is a separate record rule.
- `circuit_registration` uses synthetic circuit rows and proof lengths.
  Read the same two lines as one file, first with the initial table and
  again after appending the given row. Treat the empty-tree root as
  recognized and have the proof verifier return success when called.
  In both runs the file is well formed. Record 1 gets the reason `proof`
  (unknown digest before registration, wrong length after it). Only
  record 2 reaches the proof verifier and it remains valid.
