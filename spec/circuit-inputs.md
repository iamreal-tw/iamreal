# Circuit inputs

Status: **Draft**.

The apps and the desktop web page build the same proof statement from the
cardholder's certificate, the two signed messages, their signatures, the
challenge and the revocation tree. A verifier reconstructs the expected
public inputs from the published record. See [Proof verification](proof-verification.md).

## What goes in

- **The certificate**: the card's signing certificate, as the device read
  it from the card and checked it, in DER.
- **The issuer key**: the key of [`issuers.md`](issuers.md) under which the
  certificate's signature verifies. It decides the circuit: `G2` (RSA 2048)
  `card_proof_rs2048`, `G3` (RSA 4096) `card_proof_rs4096`. `K` below is the
  number of limbs of that table: 18 or 35.
- **The path**: the proof of absence of the certificate's serial number in
  the revocation tree ([`revocation-tree.md`](revocation-tree.md), "Proof of
  absence").
- **`current_time`**: from the date of the challenge
  ([`challenge.md`](challenge.md)).
- **The scope string** and the **declaration code**, 31 bytes each
  ([`scope.md`](scope.md), [`declaration-code.md`](declaration-code.md)),
  and the card's two signatures over them (RSASSA-PKCS1-v1_5, SHA-256),
  256 bytes each.

The device computes every input itself. The only value the server chose is
the challenge, which enters through `current_time` and the declaration code;
the root comes from the tree the device built, never from a server.

## Preparing the witness

The device uses the complete DER `tbsCertificate` element (tag, length and
content) and the issuer's signature over it. That element must fit the
1,536-byte SHA-256 buffer after padding, so `tbsCertificate` can occupy at
most 1,527 bytes. The circuit reads the card's RSA-2048 modulus from the
subject public key in that element. The certificate, card public key and
signatures stay on the device.

The issuer modulus is a big-endian unsigned integer. Its public limbs are
`(modulus >> (120 * i)) & (2^120 - 1)` for `i` from 0 through `K−1`.
The device computes the scoped ID from the card's signature over the scope
string in its full 256-byte big-endian form, including leading zeros, as
specified in [Scoped ID](scoped-id.md).

The private absence path supplies 128 siblings in root-to-leaf order,
padded with zeros. The last sibling must be zero. Branches use the low
127 bits of the key. Two distinct keys with the same low 127 bits make a
CRL unusable for building the tree. The device supplies the existing leaf
or the empty-subtree indicator as specified in
[Proof of absence](revocation-tree.md#tree).

## Public inputs the device expects

Each public input is a Tom-256 scalar. The device builds the following
ordered list of `K + 5` elements (23 for G2, 40 for G3). The field
modulus and binary encoding are in [Proof verification](proof-verification.md#public-inputs).

| Index | Value |
|---|---|
| `0` .. `K−1` | `issuer_modulus`, as above |
| `K` | `smt_root` |
| `K+1` | `current_time` |
| `K+2` | The [v2 scoped ID](scoped-id.md#computation) computed from the card's scope signature |
| `K+3` | `scope` packed ([`scope.md`](scope.md)) |
| `K+4` | `declaration_code` packed ([`declaration-code.md`](declaration-code.md)) |

The Noir reference circuit uses the [Noir scoped ID](scoped-id.md#frozen-noir-reference-circuit)
at the same index.

The device compares the proof's public inputs with this list and
sends nothing if any differs: a proof whose scoped ID is not the one the
device computed, or whose declaration code is not the one the card signed,
would declare something the cardholder did not confirm.

## Test vectors

The [circuit input fixtures](vectors/circuit-inputs.json) use certificates
issued by test keys. For each issuer, one path ends at a leaf and one in an
empty subtree. The current input maps, roots and scoped IDs describe the
Noir reference circuit. For the circom circuit, rebuild the tree from each
case's named CRL using [Revocation tree](revocation-tree.md). Look up the
certificate serial in that tree to obtain both the new root and the entire
absence path, including the sibling hashes. Compute the scoped ID from
the original scope signature using [Scoped ID](scoped-id.md). The shared
expected answers for these algorithms come from the [tree migration](https://github.com/iamreal-tw/iamreal/issues/1312)
and [scoped ID migration](https://github.com/iamreal-tw/iamreal/issues/1311).

The [frozen fixture generator](https://github.com/iamreal-tw/iamreal/blob/1f47960f0cbfa6bee171da45df0dc9b7a3ad165c/web/test/generate/circuit-inputs.ts)
produces both `circuit-inputs.json` and `revocation-tree.json`. In a separate
checkout of `1f47960f0cbfa6bee171da45df0dc9b7a3ad165c`, use Node 22.23.4 and
pnpm 10.16.1. The checkout includes the compiled Noir circuits. Run from
its root:

```sh
pnpm install --frozen-lockfile
cd web
node --experimental-strip-types test/generate/circuit-inputs.ts
```

The generator uses fresh test keys, so certificates, CRL bytes and signatures
change on each run. The fixed serials produce the same Noir roots and paths.

The [circom public inputs](vectors/circuit-inputs-circom.json) give the
complete ordered list for each of the four test-card cases, keyed by CRL.
Each hex string encodes one 32-byte big-endian field element.

The [challenge vectors](vectors/challenge.json) give the expected
`current_time`. The [declaration code vectors](vectors/declaration-code.json)
cover the ordered account list, scope string and challenge.
