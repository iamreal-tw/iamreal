# Proof verification

Status: **Draft**.

A verifier reconstructs the expected public inputs from the record and checks
one proof against them. [Record verification](record.md#verifying-a-record)
defines the source of each value. [Circuit inputs](circuit-inputs.md)
describes how the cardholder's device obtains the same values.

## Circuits and proving system

This draft specifies the circom circuits of the [proof system migration](https://github.com/iamreal-tw/iamreal/issues/1307).
They use zero-knowledge Spartan2 with Hyrax on Tom-256. Each card proof uses one circuit. The
issuer's RSA key size selects between the circuits of one version (ADR-0013); the two
`_v2` rows also accept a certificate that holds an e-mail address (ADR-0011), and
otherwise prove the same statement as the two rows before them. A device
proves with the last row of its issuer.

Every row verifies the records that name it, for good. The production
back end takes no new record under `card_proof_rs2048` or
`card_proof_rs4096` whose challenge is dated 2027-01-02 or later, in Taiwan
(ADR-0035); the records already published under them verify as before.

| Circuit | `issuer` | Public inputs | Proof length (decoded bytes) | Verification key SHA-256 (`circuit`) | Rebuild commit |
|---|---|---:|---:|---|---|
| `card_proof_rs2048` | `G2` | 23 | 112459 | `0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1` | `2aac6014b56fc12a7bab8a960832e7fcef3073e5` |
| `card_proof_rs4096` | `G3` | 40 | 113003 | `fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35` | `2aac6014b56fc12a7bab8a960832e7fcef3073e5` |
| `card_proof_rs2048_v2` | `G2` | 23 | 112459 | `c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46` | `ba17b9b3305f7bea3cc30bd86cf27ff9fc9241d0` |
| `card_proof_rs4096_v2` | `G3` | 40 | 113003 | `dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a` | `ba17b9b3305f7bea3cc30bd86cf27ff9fc9241d0` |

The proof and verification key each use the fixed binary serialization of
their respective types in the [pinned Spartan2 revision](https://github.com/0xVikasRushi/Spartan2/tree/0578977f51cf0989dc90ec4fec5a951e5cec7fe8).
The writer uses bincode 1.3.3's `serialize_into`, as in the
[pinned key and proof writer](https://github.com/ethereum/zkID/blob/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50/wallet-unit-poc/ecdsa-spartan2/src/setup.rs).
The record's `circuit` is the SHA-256 of the complete, uncompressed
serialized verification key, written as 64 lowercase hex digits.

## Source and rebuilding

Each row names the commit of this repository that rebuilds its verification
key: the commit's circom sources, compiled and set up with the tools that
commit pins (ADR-0038). A row's commit is a full 40-digit commit ID and does
not change once records use the row.

Circuit names are unique. A record names its circuit by the `circuit` digest
only; the name is this repository's label for the row, so each
implementation can key its table by it. An issuer may have several rows. New
rows are appended, so an issuer's rows run from oldest to newest, and the
last row of an issuer is the one the current sources build, whatever the
circom source file is called.

`verifier/spartan-verify/rebuild-keys.sh <directory> --from-commits` rebuilds
every row. For each commit in the table it extracts that commit's files, runs
that commit's [rebuild command](../circuits/card-proof/README.md), hashes the
keys it wrote and fails unless every row of that commit finds its digest
among them. It writes each key to `<directory>/vk/<circuit>.vk`. The commits
must be in the clone, so a shallow clone is not enough. The sources of an
earlier row are not kept anywhere else in the repository, and no proving key
of an earlier row is kept.

Whether the verification key comes from that build or from the data domain
(ADR-0027), hash its serialized bytes and compare the result with the
selected row before using the key.

[`vectors/circuits.json`](vectors/circuits.json) holds the table's rows, and
cases for reading a table: which commits are built, each once, and which
digests each build must produce.

## Public inputs

Every public input is an unsigned integer in the Tom-256 scalar field
(the P-256 base field), in the range `0 <= x < p`, where
`p = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff`.
`K` is the number of issuer key limbs: 18 for the rows of `G2`, 35 for the
rows of `G3`.

| Index | Name | Value | From |
|---|---|---|---|
| `0` .. `K−1` | `issuer_modulus` | The issuer's RSA modulus in 120-bit limbs, least significant first | [`issuers.md`](issuers.md) |
| `K` | `smt_root` | Root of the revocation tree | [`revocation-tree.md`](revocation-tree.md) |
| `K+1` | `current_time` | The decimal integer `YYMMDDHHMMSS` (UTC) the certificate must be valid at | [`challenge.md`](challenge.md) |
| `K+2` | `nullifier` | The scoped ID | [`scoped-id.md`](scoped-id.md) |
| `K+3` | `scope_packed` | The scope string, packed | [`scope.md`](scope.md) |
| `K+4` | `declaration_code_packed` | The declaration code, packed | [`declaration-code.md`](declaration-code.md) |

The challenge is not a public input. It is bound to the proof only through
the declaration code. A verifier that does not recompute the declaration code
from the record's challenge has not checked the challenge at all.

The same holds for the accounts. Every public platform shares one scope
string (ADR-0017), so `scope_packed` and `nullifier` are the same whatever
the platforms, and the circuit knows nothing about platforms or accounts.
The record's whole account list goes into the declaration code
([`declaration-code.md`](declaration-code.md)); a verifier that does not
recompute the code from all of it has not checked which accounts the proof
was made for.

## Encoding

The caller encodes each expected public input as an unsigned 32-byte
big-endian integer. Concatenate the elements in index order, with no count,
separators or trailing bytes. The G2 input file is 23 × 32 = 736 bytes.
The G3 input file is 40 × 32 = 1,280 bytes.

## Checks before and around `spartan-verify`

The Worker performs the following checks before calling its verifier.
The independent Go verifier performs the same checks before calling
`spartan-verify` directly.

1. Select the row for the record's `circuit`. Reject an unknown digest or an
   `issuer` that differs from the row.
2. Decode the canonical padded base64 in [the record](record.md#fields).
   Reject unless the decoded proof is exactly the selected row's length.
3. Rebuild all public inputs from the record, including the declaration code
   from the scope string, the complete ordered account list and the
   challenge. Check the count for the selected row and the range
   `0 <= x < p` for each input before encoding it. Reject out-of-range
   values without reducing them modulo `p`.

The caller supplies the selected digest and the path to the uncompressed
key. `spartan-verify` checks the key bytes against that digest before
deserializing those same bytes. It verifies the decoded proof and compares
the public values returned by Spartan2 with the expected inputs, element for element in
order, including their count. Only a successful verification and an exact
match yield acceptance. The backend can also verify inside the Worker with
[`spartan-verify-stream`](../verifier/spartan-verify-stream), which reads the
same key in a compact form. It must not accept a proof `spartan-verify`
rejects. It may reject, or give no verdict on, a malformed proof that
`spartan-verify` answers; its README lists the known cases, none of which an
honest prover produces. Written back,
the compact key is byte for byte the uncompressed key, so its SHA-256 is
`circuit`; and the key digest in the transcript is the SHA3-256 of the
uncompressed key, as Spartan2 computes it. A malformed input, mismatch, error, crash or
timeout cannot count as success. The backend appends a record only after
verification succeeds and the record rules pass.

The record rules separately check challenge reuse and whether the tree
root is recognized for this issuer and date. See
[per-record checks](record-rules.md#per-record).

## What a proof guarantees

For a proof that verifies, under a verification key above, with public
inputs built as above:

- There is a certificate that the key `issuer_modulus` signed
  (RSASSA-PKCS1-v1_5, SHA-256, exponent 65537).
- The certificate passes the structural walk from its first byte: v3, signed
  with sha256WithRSAEncryption, an RSA subject key of exactly 2048 bits with
  exponent 65537 read from its position in the structure (ADR-0009), keyUsage
  exactly digitalSignature (ADR-0010), a citizen's primary card (ADR-0011):
  the certificate policy, then subjectDirectoryAttributes. Under the `_v2`
  rows, one subjectAltName may stand between the two: not critical, holding
  exactly one rfc822Name of 1 to 116 bytes, with its four lengths in
  agreement. The bytes of the address are not constrained.
  The walk does not read the two length fields of the extensions, and looks at
  no extension after subjectDirectoryAttributes.
- Under the `_v2` rows, whether there is a subjectAltName and how many bytes
  it takes are read from the signed certificate: the last byte of the
  extension's OID and its own length byte. The prover supplies neither. The
  circuit reads these extensions through a window of the certificate's first
  1047 bytes: the certificate policy starts at offset 847 at most (a serial
  number of 20 bytes, an issuer name of 127 and a subject of 255), and the
  200 bytes read from there (22, a subjectAltName of at most 129, and 49) are
  constrained to end inside the window, so no read continues at the start of
  the certificate
  ([`certificate.circom`](../circuits/card-proof/certificate.circom), `fits`
  in `HolderExtensions`). Of those 200 bytes, the first 75 + L are constrained
  to lie in the signed part, L being the length of the subjectAltName, or 0:
  the 22 of the policy, the subjectAltName, and the 53 of
  subjectDirectoryAttributes, of which the last four are its value (`signed`
  in the same template). Every byte a constraint compares is among them. The
  window takes in the 125 - L bytes after them, signed or not, because its
  size is fixed; no constraint restricts their values: they enter the second
  shift, but only its 49 outputs, the bytes from 22 + L on, are compared
  (`rest`).
- A proof under a `_v2` row does not show whether the certificate has a
  subjectAltName, or its length: the public inputs are the same, and the
  proof length of a row is fixed. The first two rows accept no
  subjectAltName, and a record's `circuit` is public: a record under one of
  them comes from a certificate without one.
- `notBefore <= current_time <= notAfter` (ADR-0008).
- The certificate's serial number is not in the tree with root `smt_root`.
- The certificate's key signed the 31 bytes of the scope string, whose first
  byte is `a`..`z` or `S` (ADR-0007, ADR-0013).
- `nullifier` is the scoped ID computed from that signature. The signature
  has exactly one accepted encoding (every limb in range, and the integer
  below the modulus), so one card has one scoped ID per scope string: one
  in the public proof log, for all its platforms (ADR-0017).
- The same key signed the 31 bytes of the declaration code, whose first byte
  is `A`..`Z` other than `S`.

It says nothing about the challenge or the accounts by itself; see "Public
inputs".

## Test vectors

The [proof verification vectors](vectors/spartan-verify/README.md) contain
one real G2 proof made with test issuer and card keys and its expected
public inputs. The unchanged pair must verify. Changing one proof bit,
substituting one public input, or supplying a proof of the wrong length
must each fail. For the command's streaming interface, see the
[spartan-verify README](../verifier/spartan-verify/README.md).
